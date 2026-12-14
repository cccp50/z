using System;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;

namespace Замечательно;

public sealed class Vault
{
	// Логирование подменяется хост-приложением (Program.Log), чтобы ядро
	// оставалось чистой net9.0-библиотекой и тестировалось на любой ОС.
	public static Action<string>? Log;

	private const int SaltSize = 16;

	private const int NonceSize = 12;

	private const int TagSize = 16;

	// Текущее число раундов PBKDF2. Пишется в заголовок v2, поэтому может
	// расти в будущих версиях без миграции: старые файлы читаются по своему полю.
	private const int Iterations = 210000;

	private static readonly byte[] MagicV1 = "ZMKLT1"u8.ToArray();

	private static readonly byte[] MagicV2 = "ZMKLT2"u8.ToArray();

	private readonly string _dataDir;

	private readonly string _vaultPath;

	private readonly string _backupsDir;

	private readonly string _mirrorDir;

	private byte[]? _key;

	// Число раундов, которым был выведен текущий ключ (из заголовка файла).
	private int _iterations = Iterations;

	public byte[]? Salt { get; private set; }

	public string VaultPath => _vaultPath;

	public bool Exists => File.Exists(_vaultPath);

	public bool Unlocked => _key != null;

	public Vault(string dataDir)
	{
		_dataDir = dataDir;
		Directory.CreateDirectory(dataDir);
		_vaultPath = Path.Combine(dataDir, "замечательно.vault");
		_backupsDir = Path.Combine(dataDir, "backups");
		_mirrorDir = Path.Combine(dataDir, "mirror");
		Directory.CreateDirectory(_backupsDir);
		Directory.CreateDirectory(_mirrorDir);
		CleanupStaleTmp(_dataDir, _backupsDir, _mirrorDir);
	}

	/// <summary>Удаляет осиротевшие .tmp после краша между WriteAllBytes и Replace.</summary>
	public static void CleanupStaleTmp(params string[] dirs)
	{
		foreach (string dir in dirs)
		{
			try
			{
				Directory.CreateDirectory(dir);
				string[] files = Directory.GetFiles(dir, "*.tmp");
				foreach (string f in files)
				{
					try
					{
						File.Delete(f);
					}
					catch (IOException)
					{
					}
					catch (UnauthorizedAccessException)
					{
					}
				}
			}
			catch (Exception ex)
			{
				Log?.Invoke("tmp-cleanup: " + ex.Message);
			}
		}
	}

	public void CreateKey(string password)
	{
		Salt = RandomNumberGenerator.GetBytes(16);
		_iterations = Iterations;
		_key = Derive(password, Salt, _iterations);
	}

	/// <summary>Читает заголовок (v1/v2), выводит ключ с числом раундов из файла.</summary>
	public void LoadKeyFromFile(string password)
	{
		byte[] blob = File.ReadAllBytes(_vaultPath);
		(byte[] salt, int iterations) = ReadHeader(blob);
		Salt = salt;
		_iterations = iterations;
		_key = Derive(password, salt, iterations);
		// Проверка пароля фактической расшифровкой: nonce/tag/шифртекст живёт в blob.
		Decrypt(blob);
	}

	private static (byte[] salt, int iterations) ReadHeader(byte[] blob)
	{
		// 4 — под поле iterations (v2): BitConverter.ToInt32 читает 4 байта
		// после magic+salt, короче — exception не того типа.
		if (blob.Length < MagicV2.Length + SaltSize + 4)
		{
			throw new InvalidDataException("Файл хранилища повреждён.");
		}
		if (blob.AsSpan(0, MagicV2.Length).SequenceEqual(MagicV2))
		{
			// v2: magic + salt(16) + iterations(4, LE) + nonce + tag + cipher
			byte[] salt = new byte[SaltSize];
			Array.Copy(blob, MagicV2.Length, salt, 0, SaltSize);
			int it = BitConverter.ToInt32(blob, MagicV2.Length + SaltSize);
			if (it < 1000 || it > 10_000_000)
			{
				throw new InvalidDataException("Файл хранилища повреждён.");
			}
			return (salt, it);
		}
		if (blob.AsSpan(0, MagicV1.Length).SequenceEqual(MagicV1))
		{
			// v1: magic + salt(16) + nonce + tag + cipher, раунды захардкожены
			byte[] salt = new byte[SaltSize];
			Array.Copy(blob, MagicV1.Length, salt, 0, SaltSize);
			return (salt, 210000);
		}
		throw new InvalidDataException("Файл хранилища повреждён.");
	}

	private static byte[] Derive(string password, byte[] salt, int iterations)
	{
		return Rfc2898DeriveBytes.Pbkdf2(password, salt, iterations, HashAlgorithmName.SHA256, 32);
	}

	public byte[] ReadRaw()
	{
		byte[] blob = File.ReadAllBytes(_vaultPath);
		return Decrypt(blob);
	}

	public void WriteRaw(string json)
	{
		byte[] bytes = Encrypt(Encoding.UTF8.GetBytes(json));
		AtomicWrite(_vaultPath, bytes);
		AtomicWrite(Path.Combine(_backupsDir, "latest.vault"), bytes);
		AtomicWrite(Path.Combine(_mirrorDir, "замечательно.vault"), bytes);
	}

	public byte[] ReadBackup(string path)
	{
		return Decrypt(File.ReadAllBytes(path));
	}

	public string[] ListBackups()
	{
		return Directory.GetFiles(_backupsDir, "*.vault").OrderByDescending(File.GetLastWriteTime).ToArray();
	}

	/// <summary>
	/// Снимок — копия уже зашифрованного latest.vault (тот же blob, что и в
	/// основном vault): без повторной расшифровки/шифровки и без holding
	/// всего JSON в managed-куче. Вызывать из фонового потока.
	/// </summary>
	public void Snapshot()
	{
		string latest = Path.Combine(_backupsDir, "latest.vault");
		if (!File.Exists(latest))
		{
			return;
		}
		string path = Path.Combine(_backupsDir, $"замечательно-{DateTime.Now:yyyyMMdd-HHmmss}.vault");
		byte[] bytes = File.ReadAllBytes(latest);
		AtomicWrite(path, bytes);
		string[] files = Directory.GetFiles(_backupsDir, "замечательно-*.vault").OrderByDescending(File.GetLastWriteTime).ToArray();
		for (int i = 60; i < files.Length; i++)
		{
			try
			{
				File.Delete(files[i]);
			}
			catch (IOException)
			{
			}
		}
	}

	private byte[] Encrypt(byte[] plain)
	{
		if (_key == null || Salt == null)
		{
			throw new InvalidOperationException("Хранилище не разблокировано.");
		}
		byte[] nonce = RandomNumberGenerator.GetBytes(NonceSize);
		byte[] cipher = new byte[plain.Length];
		byte[] tag = new byte[TagSize];
		using AesGcm aesGcm = new AesGcm(_key, TagSize);
		aesGcm.Encrypt(nonce, plain, cipher, tag);
		using MemoryStream ms = new MemoryStream();
		ms.Write(MagicV2);
		ms.Write(Salt);
		ms.Write(BitConverter.GetBytes(_iterations));
		ms.Write(nonce);
		ms.Write(tag);
		ms.Write(cipher);
		return ms.ToArray();
	}

	private byte[] Decrypt(byte[] blob)
	{
		if (_key == null || Salt == null)
		{
			throw new InvalidOperationException("Хранилище не разблокировано.");
		}
		if (blob.Length < MagicV2.Length)
		{
			throw new InvalidDataException("Файл хранилища повреждён или это не наш файл.");
		}
		(bool isV2, int headerLen) = blob.AsSpan(0, MagicV2.Length).SequenceEqual(MagicV2)
			? (true, MagicV2.Length + SaltSize + 4)
			: (false, MagicV1.Length + SaltSize);
		if (blob.Length < headerLen + NonceSize + TagSize
			|| !(blob.AsSpan(0, MagicV2.Length).SequenceEqual(MagicV2)
				|| blob.AsSpan(0, MagicV1.Length).SequenceEqual(MagicV1)))
		{
			throw new InvalidDataException("Файл хранилища повреждён или это не наш файл.");
		}
		int saltOff = (isV2 ? MagicV2.Length : MagicV1.Length);
		byte[] salt = new byte[SaltSize];
		Array.Copy(blob, saltOff, salt, 0, SaltSize);
		if (!salt.AsSpan().SequenceEqual(Salt))
		{
			throw new InvalidDataException("Соль не совпадает.");
		}
		byte[] nonce = new byte[NonceSize];
		Array.Copy(blob, headerLen, nonce, 0, NonceSize);
		byte[] tag = new byte[TagSize];
		Array.Copy(blob, headerLen + NonceSize, tag, 0, TagSize);
		byte[] cipher = new byte[blob.Length - headerLen - NonceSize - TagSize];
		Array.Copy(blob, headerLen + NonceSize + TagSize, cipher, 0, cipher.Length);
		byte[] plain = new byte[cipher.Length];
		using AesGcm aesGcm = new AesGcm(_key, TagSize);
		aesGcm.Decrypt(nonce, cipher, tag, plain);
		return plain;
	}

	/// <summary>Атомарная запись: .tmp → Replace. Доступна и вне vault-очереди
	/// (резервные копии в rezerv/).</summary>
	public static void AtomicWriteTo(string path, byte[] bytes)
	{
		string tmp = path + ".tmp";
		File.WriteAllBytes(tmp, bytes);
		if (File.Exists(path))
		{
			File.Replace(tmp, path, null);
		}
		else
		{
			File.Move(tmp, path);
		}
	}

	private static void AtomicWrite(string path, byte[] bytes)
	{
		AtomicWriteTo(path, bytes);
	}
}
