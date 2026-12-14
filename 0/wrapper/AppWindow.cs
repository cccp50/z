using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Channels;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Замечательно;

public class AppWindow : Form
{
    private static readonly Color NotebookColor = Color.FromArgb(6, 6, 7);

    private readonly Vault _vault;

    private WebView2 _web;

    private System.Windows.Forms.Timer? _snapshotTimer;

    private volatile bool _dirtySinceSnapshot;

    private readonly bool _backupOnExit;

    // ── Одиночный фоновый воркер для всего дискового I/O хранилища ──
    // Все операции (save/snapshot/rezerv/drain) сериализуются через очередь:
    // UI-поток никогда не блокируется на шифровании/записи, и файл хранилища
    // всегда трогает ровно один поток.
    private readonly Channel<object> _vaultQueue = Channel.CreateUnbounded<object>(new UnboundedChannelOptions
    {
        SingleReader = true,
        SingleWriter = false,
    });

    private Task? _vaultWorker;

    private readonly object _saveLock = new();

    private string? _pendingSavePayload;

    private readonly List<string> _pendingSaveIds = new();

    private sealed record SaveMarker;

    private sealed record SnapshotRequest;

    private sealed record RezervRequest(TaskCompletionSource<string?> Done);

    private sealed record DrainRequest(TaskCompletionSource<bool> Done);

    public AppWindow(Vault vault)
    {
        _vault = vault;
        _backupOnExit = File.Exists(Path.Combine(Program.DataDir, "exit-backup.on"));
        Text = "Замечательно";
        BackColor = NotebookColor;
        ClientSize = new Size(1280, 800);
        StartPosition = FormStartPosition.CenterScreen;
        StartVaultWorker();

        string iconPath = Path.Combine(Program.BaseDir, "app.ico");
        if (File.Exists(iconPath))
        {
            Icon = new Icon(iconPath);
        }
        else
        {
            // Single-file публикация не оставляет app.ico рядом с exe,
            // поэтому берём его из ресурсов сборки (см. Zame.csproj).
            try
            {
                using Stream? resource = typeof(AppWindow).Assembly.GetManifestResourceStream("app.ico");
                if (resource != null)
                {
                    Icon = new Icon(resource);
                }
                else
                {
                    Icon? embedded = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                    if (embedded != null)
                    {
                        Icon = embedded;
                    }
                }
            }
            catch (Exception ex)
            {
                Program.Log("icon: " + ex.Message);
            }
        }
        FormBorderStyle = FormBorderStyle.None;
        MaximizedBounds = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1280, 800);
        WindowState = FormWindowState.Maximized;
        _web = new WebView2
        {
            Dock = DockStyle.Fill,
            BackColor = NotebookColor,
            DefaultBackgroundColor = NotebookColor
        };
        Controls.Add(_web);
        Load += async delegate
        {
            try
            {
                await InitWeb();
            }
            catch (Exception ex)
            {

                Program.Log("init: " + ex);
                MessageBox.Show(this, "Не удалось инициализировать WebView2." + Environment.NewLine + Environment.NewLine + ex.Message + Environment.NewLine + Environment.NewLine + "Обычно помогает установка Microsoft Edge WebView2 Runtime (evergreen). Подробности — в журнале data\\log.txt.", "Замечательно — ошибка WebView2", MessageBoxButtons.OK, MessageBoxIcon.Hand);
            }
        };

        FormClosing += async delegate(object? _, FormClosingEventArgs e)
        {
            if (e.CloseReason == CloseReason.WindowsShutDown)
            {
                _snapshotTimer?.Stop();
                // ExecuteScriptAsync требует прокачки очереди сообщений STA-потока:
                //await-продолжения не выполнятся без pump. Граница — 2 секунды,
                // pump запускается один раз, повторный вход закрыт флагом ниже.
                try
                {
                    Task flush = FlushWeb();
                    DateTime until = DateTime.UtcNow.AddSeconds(2);
                    while (!flush.IsCompleted && DateTime.UtcNow < until)
                    {
                        Application.DoEvents();
                        Thread.Sleep(10);
                    }
                }
                catch
                {
                }
                try
                {
                    DrainVault(5000);
                }
                catch
                {
                }
                FinishExit();
                return;
            }
            if (_finishDone)
            {

                return;
            }

            e.Cancel = true;
            if (_flushing || _finishing)
            {
                return;
            }
            if (_flushed)
            {

                _finishing = true;
                try
                {
                    await Task.Run(delegate { FinishExit(); });
                }
                finally
                {
                    _finishing = false;
                }
                _finishDone = true;
                Close();
                return;
            }
            _flushing = true;

            _snapshotTimer?.Stop();
            try
            {
                await FlushWeb();
            }
            finally
            {
                _flushing = false;
            }
            _flushed = true;
            Close();
        };
    }

    private bool _flushed;

    private bool _flushing;

    private bool _finishing;

    private bool _finishDone;

    private TaskCompletionSource<bool>? _flushTcs;

    private void StartVaultWorker()
    {
        if (_vaultWorker != null)
        {
            return;
        }
        _vaultWorker = Task.Run(async delegate
        {
            while (await _vaultQueue.Reader.WaitToReadAsync())
            {
                while (_vaultQueue.Reader.TryRead(out object? req))
                {
                    // id батча, чья запись не удалась: catch обязан ответить именно
                    // этим ждущим страницам, а не перечитывать _pendingSaveIds
                    // (там уже могут лежать id более нового, ни в чём не виноватого сейва).
                    List<string>? failedSaveIds = null;
                    try
                    {
                        switch (req)
                        {
                        case SaveMarker:
                        {
                            string payload;
                            List<string> ids;
                            lock (_saveLock)
                            {
                                payload = _pendingSavePayload ?? "";
                                ids = new List<string>(_pendingSaveIds);
                                _pendingSavePayload = null;
                                _pendingSaveIds.Clear();
                            }
                            if (ids.Count == 0)
                            {
                                break;
                            }
                            failedSaveIds = ids;
                            // Пишем только последнее состояние, отвечаем каждому ждущему id.
                            _vault.WriteRaw(payload);
                            BeginInvoke(delegate
                            {
                                foreach (string savedId in ids)
                                {
                                    Reply(savedId, ok: true, "");
                                }
                            });
                            break;
                        }
                        case SnapshotRequest:
                            if (_dirtySinceSnapshot)
                            {
                                _vault.Snapshot();
                                _dirtySinceSnapshot = false;
                            }
                            break;
                        case RezervRequest r:
                        {
                            string? copied = CopyVaultToRezerv();
                            r.Done.TrySetResult(copied);
                            break;
                        }
                        case DrainRequest d:
                            d.Done.TrySetResult(true);
                            break;
                        }
                    }
                    catch (Exception ex)
                    {
                        Program.Log("vault-worker: " + ex);
                        switch (req)
                        {
                        case SaveMarker:
                        {
                            List<string> failedIds = failedSaveIds ?? new List<string>();
                            BeginInvoke(delegate
                            {
                                foreach (string failedId in failedIds)
                                {
                                    Reply(failedId, ok: false, "Не удалось сохранить");
                                }
                            });
                            break;
                        }
                        case RezervRequest r2:
                            r2.Done.TrySetResult(null);
                            break;
                        case DrainRequest d2:
                            d2.Done.TrySetResult(false);
                            break;
                        }
                    }
                }
            }
        });
    }

    /// <summary>Ждёт, пока воркер разберёт всё, что уже в очереди (не более ms).</summary>
    private bool DrainVault(int ms)
    {
        TaskCompletionSource<bool> tcs = new(TaskCreationOptions.RunContinuationsAsynchronously);
        _vaultQueue.Writer.TryWrite(new DrainRequest(tcs));
        return tcs.Task.Wait(ms);
    }

    private async Task FlushWeb()
    {
        try
        {
            if (_web.CoreWebView2 != null)
            {
                _flushTcs = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);

                string ack = await _web.ExecuteScriptAsync(
                    "(function(){try{return !!(window.__zameFlush&&window.__zameFlush(true))}catch(e){return false}})()");
                string trimmed = (ack ?? string.Empty).Trim();
                if (trimmed == "true" || trimmed == "1")
                {

                    await Task.WhenAny(_flushTcs.Task, Task.Delay(10000));
                }
            }
        }
        catch (Exception ex)
        {
            Program.Log("flush: " + ex.Message);
        }
    }

    private void FinishExit()
    {
        // Дождаться всех незавершённых записей хранилища, потом снять
        // финальный снапшот и (если включено) резервную копию.
        try
        {
            DrainVault(10000);
        }
        catch
        {
        }
        if (_dirtySinceSnapshot)
        {
            try
            {
                _vault.Snapshot();
            }
            catch (Exception ex)
            {
                Program.Log("snapshot: " + ex.Message);
            }
        }
        if (_backupOnExit)
        {
            CopyVaultToRezerv();
        }
    }

    protected override CreateParams CreateParams
    {
        get
        {
            CreateParams cp = base.CreateParams;
            cp.Style |= 0x00020000;
            cp.Style |= 0x00080000;
            return cp;
        }
    }

    private async Task InitWeb()
    {
        string fixedRuntime = Path.Combine(Program.BaseDir, "WebView2Runtime");
        CoreWebView2EnvironmentOptions? options = (Directory.Exists(fixedRuntime) ? new CoreWebView2EnvironmentOptions() : null);
        CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(Directory.Exists(fixedRuntime) ? fixedRuntime : null, Path.Combine(Program.BaseDir, "runtime-data"), options);
        await _web.EnsureCoreWebView2Async(environment);
        _web.DefaultBackgroundColor = NotebookColor;
        CoreWebView2 coreWebView = _web.CoreWebView2;
        coreWebView.SetVirtualHostNameToFolderMapping("app.local", Program.AppDir, CoreWebView2HostResourceAccessKind.Allow);
        coreWebView.NewWindowRequested += delegate(object? _, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
        };
        coreWebView.NavigationStarting += delegate(object? _, CoreWebView2NavigationStartingEventArgs e)
        {
            if (new Uri(e.Uri).Host != "app.local")
            {
                e.Cancel = true;
            }
        };
        coreWebView.DownloadStarting += delegate(object? _, CoreWebView2DownloadStartingEventArgs e)
        {
            string exportsDir = Path.Combine(Program.DataDir, "exports");
            Directory.CreateDirectory(exportsDir);
            string fileName = Path.GetFileName(new Uri(e.ResultFilePath).LocalPath);
            e.ResultFilePath = Path.Combine(exportsDir, string.IsNullOrWhiteSpace(fileName) ? "выгрузка.json" : fileName);
        };
        coreWebView.WebMessageReceived += OnWebMessage;
        coreWebView.Settings.AreDefaultContextMenusEnabled = false;
        coreWebView.Settings.IsZoomControlEnabled = false;
        coreWebView.Settings.AreBrowserAcceleratorKeysEnabled = false;
        try
        {

            await coreWebView.Profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.DiskCache);
        }
        catch
        {
        }
        // В статическом экспорте index.html — это лендинг с кнопкой
        // «скачать», а само приложение лежит в app/index.html.
        _web.Source = new Uri("https://app.local/app/index.html");
        _snapshotTimer = new System.Windows.Forms.Timer
        {
            Interval = 30000
        };
        _snapshotTimer.Tick += delegate
        {
            if (!_dirtySinceSnapshot)
            {
                return;
            }
            _vaultQueue.Writer.TryWrite(new SnapshotRequest());
        };
        _snapshotTimer.Start();
    }

    private void OnWebMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        string payload = "";
        string id;
        string op;
        try
        {
            using JsonDocument jsonDocument = JsonDocument.Parse(e.WebMessageAsJson);
            id = jsonDocument.RootElement.GetProperty("id").GetInt32().ToString();
            op = jsonDocument.RootElement.GetProperty("op").GetString() ?? "";
            if (jsonDocument.RootElement.TryGetProperty("payload", out var value) && value.ValueKind == JsonValueKind.String)
            {
                payload = value.GetString() ?? "";
            }
        }
        catch
        {
            return;
        }
        try
        {
            switch (op)
            {
            case "load":
            {
                if (!_vault.Exists)
                {
                    Reply(id, ok: false, "new");
                    break;
                }
                if (!_vault.Unlocked)
                {
                    Reply(id, ok: false, "locked");
                    break;
                }
                string data = Encoding.UTF8.GetString(_vault.ReadRaw());
                Reply(id, ok: true, data);
                break;
            }
            case "unlock":
                try
                {
                    _vault.LoadKeyFromFile(payload);
                    Reply(id, ok: true, "unlocked");
                    break;
                }
                catch (Exception ex)
                {
                    // Неверный пароль или битый файл: пишем в журнал, чтобы
                    // отличать их от реальных сбоев.
                    Program.Log("unlock: " + ex.Message);
                    Reply(id, ok: false, "bad");
                    break;
                }
            case "create":
                try
                {
                    if (payload.Length < 4)
                    {
                        Reply(id, ok: false, "short");
                        break;
                    }
                    _vault.CreateKey(payload);
                    _vault.WriteRaw("{}");
                    Reply(id, ok: true, "created");
                    break;
                }
                catch (Exception ex)
                {
                    Program.Log("create: " + ex.Message);
                    Reply(id, ok: false, "fail");
                    break;
                }
            case "save":
                if (!_vault.Unlocked)
                {
                    Reply(id, ok: false, "locked");
                    break;
                }
                if (!string.IsNullOrEmpty(payload))
                {
                    // Коалесинг: если страница шлёт save чаще, чем диск успевает
                    // писать, в файл попадает последнее состояние, а ответ
                    // получает каждый ждущий id. I/O — только в фоновом воркере.
                    lock (_saveLock)
                    {
                        _pendingSavePayload = payload;
                        _pendingSaveIds.Add(id);
                    }
                    _dirtySinceSnapshot = true;
                    _vaultQueue.Writer.TryWrite(new SaveMarker());
                    break;
                }
                Reply(id, ok: true, "");
                break;
            case "backupNow":
            {
                TaskCompletionSource<string?> tcs = new(TaskCreationOptions.RunContinuationsAsynchronously);
                _vaultQueue.Writer.TryWrite(new RezervRequest(tcs));
                tcs.Task.ContinueWith(delegate(Task<string?> t)
                {
                    BeginInvoke(delegate
                    {
                        if (t.Result != null)
                        {
                            Reply(id, ok: true, t.Result);
                        }
                        else
                        {
                            Reply(id, ok: false, "Хранилище ещё не создано");
                        }
                    });
                });
                break;
            }
            case "backupOnExit":
            {
                if (payload == "get")
                {
                    Reply(id, ok: true, File.Exists(Path.Combine(Program.DataDir, "exit-backup.on")) ? "1" : "0");
                    break;
                }
                string flagPath = Path.Combine(Program.DataDir, "exit-backup.on");
                if (payload == "1")
                {
                    File.WriteAllText(flagPath, "1");
                }
                else if (File.Exists(flagPath))
                {
                    File.Delete(flagPath);
                }
                Reply(id, ok: true, "");
                break;
            }
            case "flushed":

                _flushTcs?.TrySetResult(true);
                break;
            case "close":
                Reply(id, ok: true, "");
                BeginInvoke(Close);
                break;
            default:
                Reply(id, ok: false, "Неизвестная операция");
                break;
            }
        }
        catch (Exception ex)
        {
            Reply(id, ok: false, ex.Message);
        }
    }

    private string? CopyVaultToRezerv()
    {
        try
        {
            if (!_vault.Exists) return null;
            string rezervDir = Path.Combine(Program.BaseDir, "rezerv");
            Directory.CreateDirectory(rezervDir);
            Vault.CleanupStaleTmp(rezervDir);
            string latestPath = Path.Combine(rezervDir, "замечательно-копия.vault");
            // Полное чтение + запись через AtomicWrite: File.Copy не атомарен,
            // частичный .tmp при Replace заменил бы хорошую копию битой.
            byte[] bytes = File.ReadAllBytes(_vault.VaultPath);
            Vault.AtomicWriteTo(latestPath, bytes);
            string stamped = Path.Combine(rezervDir, $"замечательно-{DateTime.Now:yyyyMMdd-HHmmss}.vault");
            if (!File.Exists(stamped))
            {
                Vault.AtomicWriteTo(stamped, bytes);
            }
            FileInfo[] stampedFiles = new DirectoryInfo(rezervDir).GetFiles("замечательно-20*.vault").OrderByDescending((FileInfo f) => f.LastWriteTime).ToArray();
            for (int i = 10; i < stampedFiles.Length; i++)
            {
                try
                {
                    stampedFiles[i].Delete();
                }
                catch
                {
                }
            }
            return latestPath;
        }
        catch (Exception ex)
        {
            Program.Log("rezerv: " + ex.Message);
            return null;
        }
    }

    private void Reply(string id, bool ok, string data)
    {
        try
        {
            string webMessageAsJson = JsonSerializer.Serialize(new
            {
                id = int.Parse(id),
                ok = ok,
                data = data
            });
            _web.CoreWebView2.PostWebMessageAsJson(webMessageAsJson);
        }
        catch (Exception ex)
        {
            Program.Log("reply: " + ex.Message);
        }
    }
}
