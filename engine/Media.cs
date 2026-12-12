// Lecture en cours et contrôles média via les sessions média de Windows (Spotify, navigateurs, etc.).
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using Windows.Media.Control;

namespace Onda.Engine
{
    sealed class Media
    {
        readonly BlockingCollection<Dictionary<string, object>> queue = new BlockingCollection<Dictionary<string, object>>();
        readonly HashSet<string> covers = new HashSet<string>();
        GlobalSystemMediaTransportControlsSessionManager mgr;
        string last;

        public void Start()
        {
            var t = new Thread(Run) { IsBackground = true, Name = "media" };
            t.SetApartmentState(ApartmentState.MTA);
            t.Start();
        }

        public void Post(Dictionary<string, object> cmd) => queue.Add(cmd);

        void Run()
        {
            try { mgr = GlobalSystemMediaTransportControlsSessionManager.RequestAsync().AsTask().Result; }
            catch (Exception e) { Program.Log("sessions média indisponibles : " + e.Message); }
            while (true)
            {
                if (queue.TryTake(out var cmd, 1000))
                {
                    try { Exec(cmd); } catch (Exception e) { Program.Log("média : " + e.Message); }
                    Thread.Sleep(250);
                }
                try { Poll(); } catch (Exception e) { Program.Log("média (lecture) : " + e.Message); }
            }
        }

        void Exec(Dictionary<string, object> cmd)
        {
            string a = cmd.TryGetValue("a", out var x) ? x as string : "toggle";
            string app = cmd.TryGetValue("app", out var y) ? y as string : null;
            var s = mgr == null ? null : (app != null ? mgr.GetSessions().FirstOrDefault(z => z.SourceAppUserModelId == app) : null) ?? mgr.GetCurrentSession();
            if (s == null) { Keys.Media(a); return; }
            bool ok;
            switch (a)
            {
                case "play": ok = s.TryPlayAsync().AsTask().Result; break;
                case "pause": ok = s.TryPauseAsync().AsTask().Result; break;
                case "next": ok = s.TrySkipNextAsync().AsTask().Result; break;
                case "prev": ok = s.TrySkipPreviousAsync().AsTask().Result; break;
                case "stop": ok = s.TryStopAsync().AsTask().Result; break;
                default: ok = s.TryTogglePlayPauseAsync().AsTask().Result; break;
            }
            if (!ok) Keys.Media(a);
        }

        void Poll()
        {
            if (mgr == null) return;
            var cur = mgr.GetCurrentSession();
            var list = new List<object>();
            foreach (var s in mgr.GetSessions())
            {
                string title = "", artist = "", cover = null;
                try
                {
                    var t = s.TryGetMediaPropertiesAsync().AsTask();
                    if (t.Wait(1500) && t.Result != null)
                    {
                        title = t.Result.Title ?? ""; artist = t.Result.Artist ?? "";
                        if (string.IsNullOrEmpty(artist)) artist = t.Result.AlbumArtist ?? "";
                        if (t.Result.Thumbnail != null && title != "") cover = Cover(s.SourceAppUserModelId, title, artist, t.Result.Thumbnail);
                    }
                }
                catch { }
                var pb = s.GetPlaybackInfo();
                string status = pb == null ? "stopped" : pb.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing ? "playing"
                    : pb.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Paused ? "paused" : "stopped";
                list.Add(new Dictionary<string, object>
                {
                    ["app"] = s.SourceAppUserModelId,
                    ["name"] = AppName(s.SourceAppUserModelId),
                    ["title"] = title,
                    ["artist"] = artist,
                    ["status"] = status,
                    ["cover"] = cover,
                    ["prev"] = pb?.Controls?.IsPreviousEnabled ?? true,
                    ["next"] = pb?.Controls?.IsNextEnabled ?? true,
                });
            }
            var msg = new Dictionary<string, object> { ["t"] = "media", ["current"] = cur?.SourceAppUserModelId, ["sessions"] = list };
            string json = Program.Json.Serialize(msg);
            if (json == last) return;
            last = json;
            Program.SendRaw(json);
        }

        string Cover(string app, string title, string artist, Windows.Storage.Streams.IRandomAccessStreamReference thumb)
        {
            string id;
            using (var sha = SHA1.Create())
                id = BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(app + "\n" + title + "\n" + artist))).Replace("-", "").Substring(0, 16).ToLowerInvariant();
            if (covers.Contains(id)) return id;
            try
            {
                var t = thumb.OpenReadAsync().AsTask();
                if (!t.Wait(2000)) return null;
                using (var st = t.Result.AsStreamForRead())
                using (var ms = new MemoryStream())
                {
                    st.CopyTo(ms);
                    if (ms.Length == 0 || ms.Length > 600_000) return null;
                    string mime = string.IsNullOrEmpty(t.Result.ContentType) ? "image/png" : t.Result.ContentType;
                    Program.Send(new Dictionary<string, object> { ["t"] = "cover", ["id"] = id, ["data"] = "data:" + mime + ";base64," + Convert.ToBase64String(ms.ToArray()) });
                }
                covers.Add(id);
                return id;
            }
            catch { return null; }
        }

        static string AppName(string aumid)
        {
            string a = (aumid ?? "").ToLowerInvariant();
            if (a.Contains("spotify")) return "Spotify";
            if (a.Contains("chrome")) return "Google Chrome";
            if (a.Contains("msedge")) return "Microsoft Edge";
            if (a.Contains("firefox") || a.Contains("308046b0af4a39cb")) return "Firefox";
            if (a.Contains("deezer")) return "Deezer";
            if (a.Contains("applemusic") || a.Contains("apple")) return "Apple Music";
            if (a.Contains("tidal")) return "TIDAL";
            if (a.Contains("vlc")) return "VLC";
            if (a.Contains("zunemusic") || a.Contains("media.player")) return "Lecteur multimédia";
            string s = aumid ?? "";
            int bang = s.LastIndexOf('!'); if (bang >= 0) s = s.Substring(bang + 1);
            if (s.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) s = s.Substring(0, s.Length - 4);
            return s == "" ? "Média" : char.ToUpperInvariant(s[0]) + s.Substring(1);
        }
    }
}
