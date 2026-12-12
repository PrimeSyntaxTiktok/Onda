// Modèle du mixeur Windows : périphériques, volumes, sessions par application et niveaux.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;

namespace Onda.Engine
{
    sealed class Endpoint
    {
        public string Id, Name;
        public EDataFlow Flow;
        public IMMDevice Dev;
        public IAudioEndpointVolume Vol;
        public IAudioMeterInformation Meter;
        public IAudioSessionManager2 Sessions;
    }

    sealed class Session
    {
        public string Iid, Key, DeviceId;
        public uint Pid;
        public bool System;
        public IAudioSessionControl2 Ctl;
        public ISimpleAudioVolume Vol;
        public IAudioMeterInformation Meter;
        public bool Seen;
    }

    sealed class AppInfo { public string Key, Name, Path; }

    sealed class Fade { public string Target; public float From, To; public long Start, Ms; }

    sealed class Audio
    {
        static readonly PROPERTYKEY FriendlyName = new PROPERTYKEY(new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), 14);
        readonly IMMDeviceEnumerator en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCom();
        readonly Dictionary<string, Endpoint> eps = new Dictionary<string, Endpoint>();
        readonly Dictionary<string, Session> sessions = new Dictionary<string, Session>();
        readonly Dictionary<uint, AppInfo> procs = new Dictionary<uint, AppInfo>();
        readonly Dictionary<string, AppInfo> apps = new Dictionary<string, AppInfo>();
        readonly HashSet<string> iconSent = new HashSet<string>();
        readonly List<Fade> fades = new List<Fade>();
        readonly Stopwatch clock = Stopwatch.StartNew();
        public string DefOut, DefIn;
        readonly MicMonitor mic = new MicMonitor();
        public bool Meters;

        /* ───────── Périphériques ───────── */

        public void RefreshDevices()
        {
            var seen = new HashSet<string>();
            foreach (var flow in new[] { EDataFlow.Render, EDataFlow.Capture })
            {
                if (en.EnumAudioEndpoints(flow, CA.DEVICE_STATE_ACTIVE, out var col) != 0 || col == null) continue;
                col.GetCount(out uint n);
                for (uint i = 0; i < n; i++)
                {
                    if (col.Item(i, out var dev) != 0 || dev == null) continue;
                    try
                    {
                        dev.GetId(out string id);
                        seen.Add(id);
                        if (eps.ContainsKey(id)) continue;
                        var ep = new Endpoint { Id = id, Flow = flow, Dev = dev, Name = DeviceName(dev) };
                        ep.Vol = CA.Activate<IAudioEndpointVolume>(dev, CA.IID_IAudioEndpointVolume);
                        ep.Meter = CA.Activate<IAudioMeterInformation>(dev, CA.IID_IAudioMeterInformation);
                        if (flow == EDataFlow.Render) ep.Sessions = CA.Activate<IAudioSessionManager2>(dev, CA.IID_IAudioSessionManager2);
                        eps[id] = ep;
                    }
                    catch (Exception e) { Program.Log("périphérique ignoré : " + e.Message); }
                }
            }
            foreach (var id in eps.Keys.Where(k => !seen.Contains(k)).ToList()) eps.Remove(id);
            DefOut = DefaultId(EDataFlow.Render);
            DefIn = DefaultId(EDataFlow.Capture);
            if (Meters) mic.Attach(DefIn != null && eps.TryGetValue(DefIn, out var m) ? m : null);
        }

        string DefaultId(EDataFlow flow)
        {
            if (en.GetDefaultAudioEndpoint(flow, ERole.Console, out var dev) != 0 || dev == null) return null;
            try { dev.GetId(out string id); return id; } catch { return null; }
        }

        static string DeviceName(IMMDevice dev)
        {
            try
            {
                dev.OpenPropertyStore(0, out var store);
                var key = FriendlyName;
                store.GetValue(ref key, out var pv);
                string s = pv.vt == 31 ? Marshal.PtrToStringUni(pv.p) : null;
                CA.PropVariantClear(ref pv);
                return string.IsNullOrWhiteSpace(s) ? "Périphérique audio" : s;
            }
            catch { return "Périphérique audio"; }
        }

        public void SetDefault(string id)
        {
            if (!eps.ContainsKey(id)) return;
            var pc = (IPolicyConfig)new PolicyConfigCom();
            foreach (ERole r in new[] { ERole.Console, ERole.Multimedia, ERole.Communications }) pc.SetDefaultEndpoint(id, r);
            RefreshDevices();
        }

        /* ───────── Sessions par application ───────── */

        public void RefreshSessions()
        {
            foreach (var s in sessions.Values) s.Seen = false;
            foreach (var ep in eps.Values.Where(e => e.Sessions != null))
            {
                try
                {
                    if (ep.Sessions.GetSessionEnumerator(out var se) != 0 || se == null) continue;
                    se.GetCount(out int n);
                    for (int i = 0; i < n; i++)
                    {
                        try { AddSession(ep, se, i); }
                        catch (Exception e) { Program.Log("session ignorée : " + e.Message); }
                    }
                }
                catch (Exception e) { Program.Log("sessions : " + e.Message); }
            }
            foreach (var k in sessions.Where(p => !p.Value.Seen).Select(p => p.Key).ToList()) sessions.Remove(k);
            foreach (var key in sessions.Values.Select(s => s.Key).Distinct())
                if (iconSent.Add(key)) SendIcon(apps[key]);
        }

        void AddSession(Endpoint ep, IAudioSessionEnumerator se, int i)
        {
            if (se.GetSession(i, out object o) != 0 || o == null) return;
            if (!(o is IAudioSessionControl2 ctl)) return;
            ctl.GetState(out int st);
            if (st == 2) return; // expirée
            ctl.GetSessionInstanceIdentifier(out string iid);
            if (string.IsNullOrEmpty(iid)) return;
            iid = ep.Id + "|" + iid;
            if (sessions.TryGetValue(iid, out var known)) { known.Seen = true; return; }
            var vol = o as ISimpleAudioVolume;
            if (vol == null) return;
            ctl.GetProcessId(out uint pid);
            bool sys = ctl.IsSystemSoundsSession() == 0;
            var app = sys ? SystemApp() : AppFor(pid, ctl);
            if (app == null) return;
            sessions[iid] = new Session { Iid = iid, Key = app.Key, DeviceId = ep.Id, Pid = pid, System = sys, Ctl = ctl, Vol = vol, Meter = o as IAudioMeterInformation, Seen = true };
        }

        AppInfo SystemApp()
        {
            if (!apps.TryGetValue("#system", out var a)) apps["#system"] = a = new AppInfo { Key = "#system", Name = "Sons système" };
            return a;
        }

        AppInfo AppFor(uint pid, IAudioSessionControl2 ctl)
        {
            if (procs.TryGetValue(pid, out var cached)) return cached;
            string path = ProcessPath(pid), name = null, key;
            if (path != null)
            {
                key = Path.GetFileName(path).ToLowerInvariant();
                try { name = FileVersionInfo.GetVersionInfo(path).FileDescription; } catch { }
                if (string.IsNullOrWhiteSpace(name) || name.Length > 40) name = null;
            }
            else
            {
                try { key = Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant() + ".exe"; }
                catch { return null; }
            }
            if (name == null && ctl.GetDisplayName(out string dn) == 0 && !string.IsNullOrWhiteSpace(dn) && !dn.StartsWith("@")) name = dn;
            if (name == null) name = Pretty(Path.GetFileNameWithoutExtension(key));
            name = Known(key) ?? name;
            if (!apps.TryGetValue(key, out var app)) apps[key] = app = new AppInfo { Key = key, Name = name, Path = path };
            else if (app.Path == null) app.Path = path;
            procs[pid] = app;
            return app;
        }

        static string Known(string key)
        {
            switch (key)
            {
                case "spotify.exe": return "Spotify";
                case "chrome.exe": return "Google Chrome";
                case "msedge.exe": return "Microsoft Edge";
                case "firefox.exe": return "Firefox";
                case "discord.exe": return "Discord";
                case "tiktok live studio.exe": return "TikTok LIVE Studio";
                case "obs64.exe": return "OBS Studio";
                case "deezer.exe": return "Deezer";
                case "vlc.exe": return "VLC";
                case "applemusic.exe": return "Apple Music";
                case "tidal.exe": return "TIDAL";
                default: return null;
            }
        }

        static string Pretty(string s) => string.IsNullOrEmpty(s) ? "Application" : char.ToUpperInvariant(s[0]) + s.Substring(1);

        [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
        [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder sb, ref int size);

        static string ProcessPath(uint pid)
        {
            IntPtr h = OpenProcess(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION
            if (h == IntPtr.Zero) return null;
            try
            {
                var sb = new StringBuilder(1024); int size = sb.Capacity;
                return QueryFullProcessImageName(h, 0, sb, ref size) ? sb.ToString() : null;
            }
            finally { CloseHandle(h); }
        }

        void SendIcon(AppInfo app)
        {
            if (app.Path == null) return;
            try
            {
                using (var ico = Icon.ExtractAssociatedIcon(app.Path))
                using (var bmp = ico.ToBitmap())
                using (var ms = new MemoryStream())
                {
                    bmp.Save(ms, ImageFormat.Png);
                    Program.Send(new Dictionary<string, object> { ["t"] = "icon", ["key"] = app.Key, ["png"] = Convert.ToBase64String(ms.ToArray()) });
                }
            }
            catch { }
        }

        /* ───────── Lecture de l'état ───────── */

        static object Ep(Endpoint e)
        {
            if (e == null) return null;
            e.Vol.GetMasterVolumeLevelScalar(out float v);
            e.Vol.GetMute(out bool m);
            return new Dictionary<string, object> { ["id"] = e.Id, ["name"] = e.Name, ["vol"] = R(v), ["mute"] = m };
        }

        public Dictionary<string, object> State()
        {
            eps.TryGetValue(DefOut ?? "", out var o);
            eps.TryGetValue(DefIn ?? "", out var i);
            var list = new List<object>();
            foreach (var g in sessions.Values.GroupBy(s => s.Key))
            {
                float vol = -1; bool allMuted = true, active = false; int n = 0;
                foreach (var s in g)
                {
                    try
                    {
                        s.Vol.GetMasterVolume(out float v); s.Vol.GetMute(out bool m); s.Ctl.GetState(out int st);
                        if (st == 1 && !active) { vol = v; active = true; }
                        else if (vol < 0) vol = v;
                        if (!m) allMuted = false;
                        n++;
                    }
                    catch { }
                }
                if (n == 0) continue;
                var app = apps[g.Key];
                list.Add(new Dictionary<string, object> { ["key"] = app.Key, ["name"] = app.Name, ["vol"] = R(vol), ["mute"] = allMuted, ["active"] = active, ["sys"] = app.Key == "#system" });
            }
            return new Dictionary<string, object>
            {
                ["t"] = "state",
                ["out"] = Ep(o),
                ["in"] = Ep(i),
                ["outs"] = eps.Values.Where(e => e.Flow == EDataFlow.Render).Select(e => new Dictionary<string, object> { ["id"] = e.Id, ["name"] = e.Name }).ToList(),
                ["ins"] = eps.Values.Where(e => e.Flow == EDataFlow.Capture).Select(e => new Dictionary<string, object> { ["id"] = e.Id, ["name"] = e.Name }).ToList(),
                ["apps"] = list,
            };
        }

        public Dictionary<string, object> Levels()
        {
            mic.Drain();
            var a = new Dictionary<string, object>();
            foreach (var g in sessions.Values.GroupBy(s => s.Key))
            {
                float p = 0;
                foreach (var s in g) { try { if (s.Meter != null && s.Meter.GetPeakValue(out float v) == 0) p = Math.Max(p, v); } catch { } }
                a[g.Key] = R(p);
            }
            return new Dictionary<string, object> { ["t"] = "lv", ["o"] = Peak(DefOut), ["i"] = Peak(DefIn), ["a"] = a };
        }

        float Peak(string id)
        {
            if (id == null || !eps.TryGetValue(id, out var e)) return 0;
            try { return e.Meter.GetPeakValue(out float v) == 0 ? R(v) : 0; } catch { return 0; }
        }

        static float R(float v) => (float)Math.Round(v, 3);

        public void SetMeters(bool on)
        {
            Meters = on;
            mic.Attach(on && DefIn != null && eps.TryGetValue(DefIn, out var m) ? m : null);
        }

        /* ───────── Commandes ───────── */

        public float? GetVolume(string target)
        {
            if (target == "out" || target == "in")
            {
                var e = Target(target); if (e == null) return null;
                e.Vol.GetMasterVolumeLevelScalar(out float v); return v;
            }
            if (target.StartsWith("app:"))
            {
                var s = sessions.Values.FirstOrDefault(x => x.Key == target.Substring(4));
                if (s == null) return null;
                s.Vol.GetMasterVolume(out float v); return v;
            }
            return null;
        }

        Endpoint Target(string t)
        {
            string id = t == "out" ? DefOut : t == "in" ? DefIn : null;
            return id != null && eps.TryGetValue(id, out var e) ? e : null;
        }

        public void SetVolume(string target, float v)
        {
            v = Math.Max(0, Math.Min(1, v));
            var ctx = CA.Ctx;
            if (target == "out" || target == "in") { Target(target)?.Vol.SetMasterVolumeLevelScalar(v, ref ctx); return; }
            if (target.StartsWith("app:"))
            {
                string key = target.Substring(4);
                foreach (var s in sessions.Values.Where(x => x.Key == key)) { try { s.Vol.SetMasterVolume(v, ref ctx); } catch { } }
            }
        }

        public bool? GetMute(string target)
        {
            if (target == "out" || target == "in") { var e = Target(target); if (e == null) return null; e.Vol.GetMute(out bool m); return m; }
            if (target.StartsWith("app:"))
            {
                var list = sessions.Values.Where(x => x.Key == target.Substring(4)).ToList();
                if (list.Count == 0) return null;
                return list.All(s => { s.Vol.GetMute(out bool m); return m; });
            }
            return null;
        }

        public void SetMute(string target, bool? mute)
        {
            bool m = mute ?? !(GetMute(target) ?? false);
            var ctx = CA.Ctx;
            if (target == "out" || target == "in") { Target(target)?.Vol.SetMute(m, ref ctx); return; }
            if (target.StartsWith("app:"))
            {
                string key = target.Substring(4);
                foreach (var s in sessions.Values.Where(x => x.Key == key)) { try { s.Vol.SetMute(m, ref ctx); } catch { } }
            }
        }

        public void FadeTo(string target, float to, long ms)
        {
            fades.RemoveAll(f => f.Target == target);
            float? from = GetVolume(target);
            if (from == null) return;
            if (ms <= 0) { SetVolume(target, to); return; }
            fades.Add(new Fade { Target = target, From = from.Value, To = to, Start = clock.ElapsedMilliseconds, Ms = ms });
        }

        public void CancelFade(string target) => fades.RemoveAll(f => f.Target == target);

        public bool Tick()
        {
            if (fades.Count == 0) return false;
            long now = clock.ElapsedMilliseconds;
            foreach (var f in fades.ToList())
            {
                double k = Math.Min(1, (now - f.Start) / (double)f.Ms);
                k = k < .5 ? 2 * k * k : 1 - Math.Pow(-2 * k + 2, 2) / 2; // easeInOutQuad
                try { SetVolume(f.Target, (float)(f.From + (f.To - f.From) * k)); } catch { }
                if (now - f.Start >= f.Ms) fades.Remove(f);
            }
            return true;
        }
    }

    /// <summary>Ouvre un flux de capture partagé sur le micro pour que son VU-mètre Windows soit actif.</summary>
    sealed class MicMonitor
    {
        string id;
        IAudioClient client;
        IAudioCaptureClient cap;

        public void Attach(Endpoint ep)
        {
            if (ep?.Id == id) return;
            Detach();
            if (ep == null) return;
            try
            {
                var c = CA.Activate<IAudioClient>(ep.Dev, CA.IID_IAudioClient);
                Marshal.ThrowExceptionForHR(c.GetMixFormat(out IntPtr fmt));
                try { Marshal.ThrowExceptionForHR(c.Initialize(0, 0, 10_000_000, 0, fmt, IntPtr.Zero)); }
                finally { CA.CoTaskMemFree(fmt); }
                var iid = CA.IID_IAudioCaptureClient;
                Marshal.ThrowExceptionForHR(c.GetService(ref iid, out object svc));
                cap = (IAudioCaptureClient)svc;
                Marshal.ThrowExceptionForHR(c.Start());
                client = c; id = ep.Id;
            }
            catch (Exception e) { Program.Log("micro (niveaux) : " + e.Message); client = null; cap = null; id = ep.Id; }
        }

        public void Detach()
        {
            try { client?.Stop(); } catch { }
            if (client != null) Marshal.ReleaseComObject(client);
            client = null; cap = null; id = null;
        }

        public void Drain()
        {
            if (cap == null) return;
            try
            {
                for (int guard = 0; guard < 64; guard++)
                {
                    if (cap.GetNextPacketSize(out uint n) != 0 || n == 0) break;
                    if (cap.GetBuffer(out _, out uint frames, out _, out _, out _) != 0) break;
                    cap.ReleaseBuffer(frames);
                }
            }
            catch { Detach(); }
        }
    }
}
