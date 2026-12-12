using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Threading;
using Microsoft.Win32;

namespace OndaSetup
{
    /// <summary>Installation, mise à jour et désinstallation d’Onda (par utilisateur, sans droits administrateur).</summary>
    internal static class Engine
    {
        public const string AppName = "Onda";
        public const string ExeName = "Onda.exe";
        public const string UninstallerName = "Désinstaller Onda.exe";
        const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Onda";
        static readonly byte[] Magic = Encoding.ASCII.GetBytes("ONDAPAK1");

        public static string Version
        {
            get
            {
                var v = Assembly.GetExecutingAssembly().GetCustomAttribute<AssemblyInformationalVersionAttribute>();
                var s = v != null ? v.InformationalVersion : "2.0.0";
                var plus = s.IndexOf('+');
                return plus > 0 ? s.Substring(0, plus) : s;
            }
        }

        public static string SelfPath => Process.GetCurrentProcess().MainModule.FileName;

        public static string DefaultDir => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", AppName);

        public static string InstalledDir
        {
            get
            {
                try
                {
                    using (var k = Registry.CurrentUser.OpenSubKey(UninstallKey))
                    {
                        var p = k?.GetValue("InstallLocation") as string;
                        if (!string.IsNullOrEmpty(p) && File.Exists(Path.Combine(p, ExeName))) return p;
                    }
                }
                catch { }
                return null;
            }
        }

        public static string UserDataDir => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), AppName);

        /* ───────── Charge utile (archive zip ajoutée à la fin de l'exécutable) ───────── */

        public static bool TryPayload(out long offset, out long length)
        {
            offset = length = 0;
            try
            {
                using (var fs = File.OpenRead(SelfPath))
                {
                    if (fs.Length < 16) return false;
                    fs.Seek(-16, SeekOrigin.End);
                    var tail = new byte[16];
                    fs.Read(tail, 0, 16);
                    if (!tail.Skip(8).SequenceEqual(Magic)) return false;
                    length = BitConverter.ToInt64(tail, 0);
                    offset = fs.Length - 16 - length;
                    return length > 0 && offset > 0;
                }
            }
            catch { return false; }
        }

        public static bool HasPayload => TryPayload(out _, out _);

        /* ───────── Installation ───────── */

        public static void Install(string dir, bool desktopShortcut, bool isUpdate, bool test, Action<double, string> progress, CancellationToken ct)
        {
            if (!TryPayload(out var offset, out var length)) throw new InvalidOperationException("Programme d'installation incomplet.");
            progress(0.01, "Préparation…");
            CloseRunning(dir);
            if (Directory.Exists(dir) && Directory.EnumerateFileSystemEntries(dir).Any() && !File.Exists(Path.Combine(dir, ExeName)))
                throw new InvalidOperationException("Ce dossier contient déjà d’autres fichiers. Choisissez un dossier vide ou un dossier « Onda ».");
            Directory.CreateDirectory(dir);
            progress(0.03, "Nettoyage de l'ancienne version…");
            CleanDir(dir);

            using (var fs = File.OpenRead(SelfPath))
            using (var sub = new SubStream(fs, offset, length))
            using (var zip = new ZipArchive(sub, ZipArchiveMode.Read))
            {
                long total = zip.Entries.Sum(e => e.Length), done = 0;
                var buffer = new byte[1 << 16];
                var root = Path.GetFullPath(dir).TrimEnd('\\') + "\\";
                foreach (var e in zip.Entries)
                {
                    ct.ThrowIfCancellationRequested();
                    var target = Path.GetFullPath(Path.Combine(dir, e.FullName));
                    if (!target.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue;
                    if (string.IsNullOrEmpty(e.Name)) { Directory.CreateDirectory(target); continue; }
                    Directory.CreateDirectory(Path.GetDirectoryName(target));
                    using (var src = e.Open())
                    using (var dst = File.Create(target))
                    {
                        int n;
                        while ((n = src.Read(buffer, 0, buffer.Length)) > 0)
                        {
                            dst.Write(buffer, 0, n);
                            done += n;
                            progress(0.05 + 0.88 * done / Math.Max(1, total), "Installation de " + Shorten(e.FullName));
                        }
                    }
                }
            }

            progress(0.95, "Finalisation…");
            WriteUninstaller(dir, offset);
            if (!test)
            {
                CreateShortcut(StartMenuLink, Path.Combine(dir, ExeName), dir);
                if (desktopShortcut) CreateShortcut(DesktopLink, Path.Combine(dir, ExeName), dir);
                Register(dir);
            }
            progress(1, "Terminé");
        }

        static string Shorten(string p)
        {
            var name = p.Replace('/', '\\');
            return name.Length > 44 ? "…" + name.Substring(name.Length - 43) : name;
        }

        static void WriteUninstaller(string dir, long stubLength)
        {
            var dest = Path.Combine(dir, UninstallerName);
            using (var src = File.OpenRead(SelfPath))
            using (var dst = File.Create(dest))
            {
                var buf = new byte[1 << 16];
                long left = stubLength;
                while (left > 0)
                {
                    int n = src.Read(buf, 0, (int)Math.Min(buf.Length, left));
                    if (n <= 0) break;
                    dst.Write(buf, 0, n);
                    left -= n;
                }
            }
        }

        public static void CloseRunning(string dir, int pid = 0)
        {
            if (pid > 0)
            {
                try { var p = Process.GetProcessById(pid); if (!p.WaitForExit(15000)) p.Kill(); } catch { }
            }
            var full = Path.GetFullPath(dir).TrimEnd('\\') + "\\";
            foreach (var p in Process.GetProcessesByName("Onda").Concat(Process.GetProcessesByName("OndaEngine")))
            {
                try
                {
                    var path = p.MainModule.FileName;
                    if (!path.StartsWith(full, StringComparison.OrdinalIgnoreCase)) continue;
                    p.CloseMainWindow();
                    if (!p.WaitForExit(4000)) { p.Kill(); p.WaitForExit(4000); }
                }
                catch { }
            }
        }

        static void CleanDir(string dir)
        {
            foreach (var attempt in Enumerable.Range(0, 6))
            {
                try
                {
                    foreach (var f in Directory.GetFiles(dir)) File.Delete(f);
                    foreach (var d in Directory.GetDirectories(dir)) Directory.Delete(d, true);
                    return;
                }
                catch when (attempt < 5) { Thread.Sleep(600); }
            }
        }

        /* ───────── Raccourcis et inscription Windows ───────── */

        public static string StartMenuLink => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), AppName + ".lnk");
        public static string DesktopLink => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), AppName + ".lnk");

        static void CreateShortcut(string link, string target, string workDir)
        {
            var type = Type.GetTypeFromProgID("WScript.Shell");
            var shell = Activator.CreateInstance(type);
            try
            {
                var sc = type.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { link });
                var st = sc.GetType();
                st.InvokeMember("TargetPath", BindingFlags.SetProperty, null, sc, new object[] { target });
                st.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, sc, new object[] { workDir });
                st.InvokeMember("IconLocation", BindingFlags.SetProperty, null, sc, new object[] { target + ",0" });
                st.InvokeMember("Description", BindingFlags.SetProperty, null, sc, new object[] { "Onda — télécommande audio pour les lives" });
                st.InvokeMember("Save", BindingFlags.InvokeMethod, null, sc, null);
                System.Runtime.InteropServices.Marshal.FinalReleaseComObject(sc);
            }
            finally { System.Runtime.InteropServices.Marshal.FinalReleaseComObject(shell); }
        }

        static void Register(string dir)
        {
            long size = 0;
            try { size = new DirectoryInfo(dir).EnumerateFiles("*", SearchOption.AllDirectories).Sum(f => f.Length) / 1024; } catch { }
            using (var k = Registry.CurrentUser.CreateSubKey(UninstallKey))
            {
                var un = Path.Combine(dir, UninstallerName);
                k.SetValue("DisplayName", AppName);
                k.SetValue("DisplayVersion", Version);
                k.SetValue("Publisher", "PrimeSyntax");
                k.SetValue("DisplayIcon", Path.Combine(dir, ExeName) + ",0");
                k.SetValue("InstallLocation", dir);
                k.SetValue("UninstallString", "\"" + un + "\" --uninstall");
                k.SetValue("QuietUninstallString", "\"" + un + "\" --uninstall --silent");
                k.SetValue("URLInfoAbout", "https://github.com/PrimeSyntaxTiktok/PrimePass");
                k.SetValue("EstimatedSize", (int)Math.Min(int.MaxValue, size), RegistryValueKind.DWord);
                k.SetValue("NoModify", 1, RegistryValueKind.DWord);
                k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
        }

        /* ───────── Désinstallation ───────── */

        public static void Uninstall(string dir, bool removeData, Action<double, string> progress)
        {
            progress(0.1, "Fermeture d’Onda…");
            CloseRunning(dir);
            progress(0.3, "Suppression des fichiers…");
            if (File.Exists(Path.Combine(dir, ExeName)))
                try { CleanDir(dir); Directory.Delete(dir, true); } catch { }
            progress(0.7, "Suppression des raccourcis…");
            foreach (var l in new[] { StartMenuLink, DesktopLink }) try { if (File.Exists(l)) File.Delete(l); } catch { }
            try { Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false); } catch { }
            if (removeData)
            {
                progress(0.85, "Suppression des données locales…");
                try { if (Directory.Exists(UserDataDir)) Directory.Delete(UserDataDir, true); } catch { }
            }
            progress(1, "Terminé");
        }

        /// <summary>Le désinstallateur se copie dans %TEMP% pour pouvoir supprimer son propre dossier.</summary>
        public static bool RelaunchFromTemp(string[] args)
        {
            var self = SelfPath;
            var temp = Path.GetTempPath();
            if (self.StartsWith(temp, StringComparison.OrdinalIgnoreCase)) return false;
            var dir = Path.GetDirectoryName(self);
            var copy = Path.Combine(temp, "Onda-uninstall-" + Guid.NewGuid().ToString("N").Substring(0, 8) + ".exe");
            File.Copy(self, copy, true);
            var rest = string.Join(" ", args.Select(a => "\"" + a + "\""));
            Process.Start(new ProcessStartInfo(copy, rest + " --dir \"" + dir + "\"") { UseShellExecute = false });
            return true;
        }

        public static void ScheduleSelfDelete()
        {
            try
            {
                var self = SelfPath;
                if (!self.StartsWith(Path.GetTempPath(), StringComparison.OrdinalIgnoreCase)) return;
                Process.Start(new ProcessStartInfo("cmd.exe", "/c ping 127.0.0.1 -n 3 > nul & del /f /q \"" + self + "\"") { CreateNoWindow = true, UseShellExecute = false, WindowStyle = ProcessWindowStyle.Hidden });
            }
            catch { }
        }

        public static void Launch(string dir)
        {
            try { Process.Start(new ProcessStartInfo(Path.Combine(dir, ExeName)) { WorkingDirectory = dir, UseShellExecute = true }); } catch { }
        }
    }

    /// <summary>Vue en lecture seule d'une portion d'un flux (la charge utile zip).</summary>
    internal sealed class SubStream : Stream
    {
        readonly Stream inner; readonly long start, len; long pos;
        public SubStream(Stream inner, long start, long len) { this.inner = inner; this.start = start; this.len = len; }
        public override bool CanRead => true;
        public override bool CanSeek => true;
        public override bool CanWrite => false;
        public override long Length => len;
        public override long Position { get => pos; set => pos = Math.Max(0, Math.Min(len, value)); }
        public override void Flush() { }
        public override int Read(byte[] buffer, int offset, int count)
        {
            if (pos >= len) return 0;
            count = (int)Math.Min(count, len - pos);
            inner.Seek(start + pos, SeekOrigin.Begin);
            int n = inner.Read(buffer, offset, count);
            pos += n;
            return n;
        }
        public override long Seek(long offset, SeekOrigin origin)
        {
            Position = origin == SeekOrigin.Begin ? offset : origin == SeekOrigin.Current ? pos + offset : len + offset;
            return pos;
        }
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }
}
