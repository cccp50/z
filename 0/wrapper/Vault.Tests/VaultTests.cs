using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using Xunit;

namespace Замечательно.Tests;

public class VaultTests : IDisposable
{
	private readonly string _dir;

	private readonly Vault _vault;

	public VaultTests()
	{
		_dir = Path.Combine(Path.GetTempPath(), "vault-tests-" + Guid.NewGuid().ToString("N"));
		_vault = new Vault(_dir);
	}

	public void Dispose()
	{
		try
		{
			Directory.Delete(_dir, recursive: true);
		}
		catch
		{
		}
	}

	[Fact]
	public void RoundTrip_WriteThenRead()
	{
		_vault.CreateKey("пароль-123");
		string json = "{\"boards\":[{\"title\":\"Тест\"}]}";
		_vault.WriteRaw(json);
		Assert.Equal(json, Encoding.UTF8.GetString(_vault.ReadRaw()));
	}

	[Fact]
	public void WriteRaw_CreatesVaultBackupsAndMirror()
	{
		_vault.CreateKey("пароль");
		_vault.WriteRaw("{\"a\":1}");
		string latest = Path.Combine(_dir, "backups", "latest.vault");
		string mirror = Path.Combine(_dir, "mirror", "замечательно.vault");
		Assert.True(File.Exists(_vault.VaultPath));
		Assert.True(File.Exists(latest));
		Assert.True(File.Exists(mirror));
		Assert.Equal("{\"a\":1}", Encoding.UTF8.GetString(_vault.ReadBackup(latest)));
		Assert.Equal("{\"a\":1}", Encoding.UTF8.GetString(_vault.ReadBackup(mirror)));
	}

	[Fact]
	public void NewInstance_LoadKeyFromFile_ReadsV2Header()
	{
		_vault.CreateKey("секрет");
		string json = "{\"key\":\"значение\"}";
		_vault.WriteRaw(json);
		Vault second = new Vault(_dir);
		second.LoadKeyFromFile("секрет");
		Assert.Equal(json, Encoding.UTF8.GetString(second.ReadRaw()));
	}

	[Fact]
	public void V1File_IsReadableBackwardCompat()
	{
		// Готовим ключ и salt через текущий Vault, но собираем blob в формате v1
		// (magic ZMKLT1, без поля итераций, 210000 раундов).
		_vault.CreateKey("старый-пароль");
		byte[] salt = _vault.Salt!;
		string json = "{\"legacy\":true}";
		byte[] blob = BuildV1Blob(json, salt, "старый-пароль");
		File.WriteAllBytes(_vault.VaultPath, blob);

		Vault legacy = new Vault(Path.Combine(_dir, "legacy"));
		File.WriteAllBytes(legacy.VaultPath, blob);
		legacy.LoadKeyFromFile("старый-пароль");
		Assert.Equal(json, Encoding.UTF8.GetString(legacy.ReadRaw()));
	}

	[Fact]
	public void WrongPassword_Fails()
	{
		_vault.CreateKey("правильный");
		_vault.WriteRaw("{}");
		Vault second = new Vault(_dir);
		Assert.ThrowsAny<CryptographicException>(() => second.LoadKeyFromFile("неправильный"));
	}

	[Fact]
	public void TamperedCipher_Fails()
	{
		_vault.CreateKey("пароль");
		_vault.WriteRaw("{\"data\":123}");
		byte[] blob = File.ReadAllBytes(_vault.VaultPath);
		blob[^1] ^= 0xFF;
		File.WriteAllBytes(_vault.VaultPath, blob);
		Vault second = new Vault(_dir);
		// LoadKeyFromFile проверяет пароль фактической расшифровкой —
		// испорченный шифртекст роняет её ещё там.
		Assert.ThrowsAny<CryptographicException>(() => second.LoadKeyFromFile("пароль"));
	}

	[Fact]
	public void CorruptFile_ThrowsInvalidData()
	{
		File.WriteAllBytes(_vault.VaultPath, Encoding.UTF8.GetBytes("это вообще не vault"));
		Vault second = new Vault(_dir);
		Assert.ThrowsAny<InvalidDataException>(() => second.LoadKeyFromFile("пароль"));
	}

	[Fact]
	public void Snapshot_CopiesLatestAndPrunes()
	{
		_vault.CreateKey("пароль");
		_vault.WriteRaw("{\"snap\":1}");
		_vault.Snapshot();
		string[] stamped = Directory.GetFiles(Path.Combine(_dir, "backups"), "замечательно-*.vault");
		Assert.NotEmpty(stamped);
		// Снапшот — копия зашифрованного latest.vault: содержимое расшифровывается.
		Assert.Equal("{\"snap\":1}", Encoding.UTF8.GetString(_vault.ReadBackup(stamped[0])));
	}

	[Fact]
	public void Snapshot_PruneKeepsAtMost60()
	{
		_vault.CreateKey("пароль");
		_vault.WriteRaw("{}");
		// 65 «старых» снапшотов с разнесёнными временами изменения — без sleep.
		string backups = Path.Combine(_dir, "backups");
		for (int i = 0; i < 65; i++)
		{
			string path = Path.Combine(backups, $"замечательно-2025010{i / 10}-0000{i % 10}.vault");
			File.WriteAllBytes(path, new byte[] { 1 });
			File.SetLastWriteTime(path, DateTime.Now.AddDays(-70 + i));
		}
		_vault.Snapshot();
		string[] stamped = Directory.GetFiles(backups, "замечательно-*.vault");
		Assert.True(stamped.Length <= 60, $"ожидалось <= 60, получено {stamped.Length}");
		Assert.Contains(stamped, (string f) => new FileInfo(f).Length > 1);
	}

	[Fact]
	public void CleanupStaleTmp_DeletesTmpKeepsVault()
	{
		string tmp = Path.Combine(_dir, "замечательно.vault.tmp");
		File.WriteAllBytes(tmp, new byte[] { 1 });
		string real = Path.Combine(_dir, "замечательно.vault");
		File.WriteAllBytes(real, new byte[] { 2, 3 });
		Vault.CleanupStaleTmp(_dir);
		Assert.False(File.Exists(tmp));
		Assert.True(File.Exists(real));
	}

	[Fact]
	public void AtomicWriteTo_ReplacesExistingAtomically()
	{
		string path = Path.Combine(_dir, "atomic.bin");
		Vault.AtomicWriteTo(path, new byte[] { 1, 2, 3 });
		Vault.AtomicWriteTo(path, new byte[] { 9 });
		Assert.Equal(new byte[] { 9 }, File.ReadAllBytes(path));
		Assert.Empty(Directory.GetFiles(_dir, "*.tmp"));
	}

	[Fact]
	public void UnlockedVault_BeforeCreateKey_Throws()
	{
		Assert.Throws<InvalidOperationException>(() => _vault.WriteRaw("{}"));
	}

	/// <summary>Собирает blob в устаревшем формате v1 теми же крипто-примитивами.</summary>
	private static byte[] BuildV1Blob(string plaintext, byte[] salt, string password)
	{
		byte[] key = Rfc2898DeriveBytes.Pbkdf2(password, salt, 210000, HashAlgorithmName.SHA256, 32);
		byte[] nonce = RandomNumberGenerator.GetBytes(12);
		byte[] plain = Encoding.UTF8.GetBytes(plaintext);
		byte[] cipher = new byte[plain.Length];
		byte[] tag = new byte[16];
		using AesGcm gcm = new AesGcm(key, 16);
		gcm.Encrypt(nonce, plain, cipher, tag);
		using MemoryStream ms = new MemoryStream();
		ms.Write("ZMKLT1"u8.ToArray());
		ms.Write(salt);
		ms.Write(nonce);
		ms.Write(tag);
		ms.Write(cipher);
		return ms.ToArray();
	}
}
