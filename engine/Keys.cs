// Envoi de touches et de raccourcis clavier (touches média, raccourcis de TikTok LIVE Studio, OBS…).
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;

namespace Onda.Engine
{
    static class Keys
    {
        [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
        [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint type);
        const uint EXTENDED = 1, UP = 2;

        static readonly Dictionary<string, byte> Named = new Dictionary<string, byte>(StringComparer.OrdinalIgnoreCase)
        {
            ["ctrl"] = 0x11, ["control"] = 0x11, ["shift"] = 0x10, ["alt"] = 0x12, ["win"] = 0x5B,
            ["space"] = 0x20, ["enter"] = 0x0D, ["tab"] = 0x09, ["esc"] = 0x1B, ["escape"] = 0x1B, ["backspace"] = 0x08,
            ["up"] = 0x26, ["down"] = 0x28, ["left"] = 0x25, ["right"] = 0x27,
            ["home"] = 0x24, ["end"] = 0x23, ["pageup"] = 0x21, ["pagedown"] = 0x22, ["insert"] = 0x2D, ["delete"] = 0x2E,
            ["playpause"] = 0xB3, ["next"] = 0xB0, ["prev"] = 0xB1, ["stop"] = 0xB2,
            ["volumeup"] = 0xAF, ["volumedown"] = 0xAE, ["volumemute"] = 0xAD,
            ["printscreen"] = 0x2C, ["pause"] = 0x13, ["scrolllock"] = 0x91,
            ["num0"] = 0x60, ["num1"] = 0x61, ["num2"] = 0x62, ["num3"] = 0x63, ["num4"] = 0x64,
            ["num5"] = 0x65, ["num6"] = 0x66, ["num7"] = 0x67, ["num8"] = 0x68, ["num9"] = 0x69,
            ["num*"] = 0x6A, ["num+"] = 0x6B, ["num-"] = 0x6D, ["num."] = 0x6E, ["num/"] = 0x6F,
        };
        static readonly HashSet<byte> Extended = new HashSet<byte> { 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2D, 0x2E, 0x5B, 0x6F, 0xAD, 0xAE, 0xAF, 0xB0, 0xB1, 0xB2, 0xB3 };

        static byte? Vk(string k)
        {
            if (Named.TryGetValue(k, out byte v)) return v;
            if (k.Length == 1)
            {
                char c = char.ToUpperInvariant(k[0]);
                if ((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) return (byte)c;
            }
            if (k.Length >= 2 && (k[0] == 'f' || k[0] == 'F') && int.TryParse(k.Substring(1), out int f) && f >= 1 && f <= 24) return (byte)(0x6F + f);
            return null;
        }

        static void Press(byte vk, bool up)
        {
            uint flags = (Extended.Contains(vk) ? EXTENDED : 0) | (up ? UP : 0);
            keybd_event(vk, (byte)MapVirtualKey(vk, 0), flags, UIntPtr.Zero);
        }

        /// <summary>Envoie un raccourci du type « ctrl+shift+m » ou « f13 ». Renvoie false si une touche est inconnue.</summary>
        public static bool Combo(string combo)
        {
            if (string.IsNullOrWhiteSpace(combo) || combo.Length > 60) return false;
            var parts = combo.ToLowerInvariant().Replace(" ", "").Split(new[] { '+' }, StringSplitOptions.RemoveEmptyEntries);
            var vks = new List<byte>();
            foreach (var p in parts)
            {
                var v = Vk(p);
                if (v == null) return false;
                vks.Add(v.Value);
            }
            if (vks.Count == 0 || vks.Count > 5) return false;
            foreach (var v in vks) { Press(v, false); Thread.Sleep(12); }
            Thread.Sleep(30);
            for (int i = vks.Count - 1; i >= 0; i--) { Press(vks[i], true); Thread.Sleep(8); }
            return true;
        }

        public static void Media(string a)
        {
            byte vk = a == "next" ? (byte)0xB0 : a == "prev" ? (byte)0xB1 : a == "stop" ? (byte)0xB2 : (byte)0xB3;
            Press(vk, false); Press(vk, true);
        }
    }
}
