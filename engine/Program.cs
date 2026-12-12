// OndaEngine : pilote le son de Windows. Dialogue en JSON, une ligne par message, sur stdin / stdout.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace Onda.Engine
{
    static class Program
    {
        public static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        static readonly object outLock = new object();
        static readonly BlockingCollection<Dictionary<string, object>> inbox = new BlockingCollection<Dictionary<string, object>>();
        static TextWriter stdout;

        public static void SendRaw(string json) { lock (outLock) { stdout.Write(json); stdout.Write('\n'); stdout.Flush(); } }
        public static void Send(Dictionary<string, object> msg) => SendRaw(Json.Serialize(msg));
        public static void Log(string m) => Send(new Dictionary<string, object> { ["t"] = "log", ["m"] = m });

        [MTAThread]
        static int Main(string[] args)
        {
            stdout = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = false, NewLine = "\n" };
            var stdin = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
            new Thread(() =>
            {
                string line;
                while ((line = stdin.ReadLine()) != null)
                {
                    try { if (Json.DeserializeObject(line) is Dictionary<string, object> d) inbox.Add(d); }
                    catch { Log("commande illisible"); }
                }
                Environment.Exit(0); // le processus parent s'est arrêté
            }) { IsBackground = true, Name = "stdin" }.Start();

            var audio = new Audio();
            var media = new Media();
            audio.RefreshDevices();
            audio.RefreshSessions();
            media.Start();
            Send(new Dictionary<string, object> { ["t"] = "ready", ["v"] = typeof(Program).Assembly.GetName().Version.ToString(3) });

            string lastState = null;
            var clock = System.Diagnostics.Stopwatch.StartNew();
            long nextState = 0, nextRefresh = 1000, nextLevels = 0;
            bool force = true;
            while (true)
            {
                while (inbox.TryTake(out var cmd, 0))
                {
                    try { force |= Exec(cmd, audio, media); }
                    catch (Exception e) { Log("commande « " + Str(cmd, "c") + " » : " + e.Message); }
                }
                bool fading = audio.Tick();
                long now = clock.ElapsedMilliseconds;
                if (now >= nextRefresh)
                {
                    try { audio.RefreshDevices(); audio.RefreshSessions(); } catch (Exception e) { Log("actualisation : " + e.Message); }
                    nextRefresh = now + 1000;
                }
                if (force || now >= nextState)
                {
                    try
                    {
                        string json = Json.Serialize(audio.State());
                        if (force || json != lastState) { lastState = json; SendRaw(json); }
                    }
                    catch (Exception e) { Log("état : " + e.Message); nextRefresh = 0; }
                    force = false;
                    nextState = now + (fading ? 100 : 200);
                }
                if (audio.Meters && now >= nextLevels)
                {
                    try { Send(audio.Levels()); } catch { }
                    nextLevels = now + 50;
                }
                Thread.Sleep(fading ? 15 : 25);
            }
        }

        static string Str(Dictionary<string, object> d, string k) => d.TryGetValue(k, out var v) ? v as string : null;
        static float Num(Dictionary<string, object> d, string k, float def = 0) => d.TryGetValue(k, out var v) && v != null ? Convert.ToSingle(v) : def;
        static bool? Bool(Dictionary<string, object> d, string k) => d.TryGetValue(k, out var v) && v is bool b ? b : (bool?)null;

        /// <summary>Exécute une commande ; renvoie true si l'état doit être renvoyé tout de suite.</summary>
        static bool Exec(Dictionary<string, object> cmd, Audio audio, Media media)
        {
            string target = Str(cmd, "target") ?? "";
            switch (Str(cmd, "c"))
            {
                case "vol":
                    {
                        long ms = (long)Num(cmd, "ms");
                        if (ms > 0) audio.FadeTo(target, Num(cmd, "v"), ms);
                        else { audio.CancelFade(target); audio.SetVolume(target, Num(cmd, "v")); }
                        return false;
                    }
                case "mute":
                    audio.SetMute(target, Bool(cmd, "v"));
                    return true;
                case "default":
                    audio.SetDefault(Str(cmd, "id") ?? "");
                    return true;
                case "scene":
                    {
                        long ms = (long)Num(cmd, "ms", 600);
                        if (cmd.TryGetValue("items", out var arr) && arr is object[] items)
                            foreach (var o in items)
                            {
                                if (!(o is Dictionary<string, object> it)) continue;
                                string t = Str(it, "target") ?? "";
                                try
                                {
                                    if (it.ContainsKey("v") && it["v"] != null) audio.FadeTo(t, Num(it, "v"), ms);
                                    var m = Bool(it, "mute");
                                    if (m != null) audio.SetMute(t, m);
                                }
                                catch (Exception e) { Log("scène (" + t + ") : " + e.Message); }
                            }
                        return true;
                    }
                case "media":
                    media.Post(cmd);
                    return false;
                case "keys":
                    {
                        bool ok = Keys.Combo(Str(cmd, "combo"));
                        Send(new Dictionary<string, object> { ["t"] = "keys", ["ok"] = ok, ["id"] = Str(cmd, "id") });
                        return false;
                    }
                case "meters":
                    audio.SetMeters(Bool(cmd, "on") ?? false);
                    return false;
                case "state":
                    return true;
                case "quit":
                    Environment.Exit(0);
                    return false;
                default:
                    Log("commande inconnue : " + Str(cmd, "c"));
                    return false;
            }
        }
    }
}
