using System;
using System.Linq;
using System.Windows;

namespace OndaSetup
{
    public partial class App : Application
    {
        protected override void OnStartup(StartupEventArgs e)
        {
            base.OnStartup(e);
            var args = e.Args;
            string Arg(string name) { var i = Array.FindIndex(args, a => a.Equals(name, StringComparison.OrdinalIgnoreCase)); return i >= 0 && i + 1 < args.Length ? args[i + 1] : null; }
            bool Has(string name) => args.Any(a => a.Equals(name, StringComparison.OrdinalIgnoreCase));

            var o = new Options
            {
                Mode = Has("--uninstall") ? Mode.Uninstall : Has("--update") ? Mode.Update : Mode.Install,
                Dir = Arg("--dir"),
                Test = Has("--test"),
                Snapshot = Arg("--snapshot"),
                Page = Arg("--page"),
            };
            int.TryParse(Arg("--pid"), out o.Pid);

            if (o.Mode == Mode.Uninstall && o.Snapshot == null)
            {
                // Le désinstallateur se relance depuis %TEMP% pour pouvoir supprimer son propre dossier.
                if (o.Dir == null && Engine.RelaunchFromTemp(args)) { Shutdown(); return; }
                if (o.Dir == null) o.Dir = Engine.InstalledDir ?? Engine.DefaultDir;
                if (Has("--silent"))
                {
                    try { Engine.Uninstall(o.Dir, false, (p, s) => { }); } catch { }
                    Engine.ScheduleSelfDelete();
                    Shutdown();
                    return;
                }
            }
            else if (o.Snapshot == null && !Engine.HasPayload)
            {
                MessageBox.Show("Ce programme d’installation est incomplet. Téléchargez-le à nouveau depuis GitHub.", "Onda", MessageBoxButton.OK, MessageBoxImage.Error);
                Shutdown();
                return;
            }

            var w = new MainWindow(o);
            MainWindow = w;
            w.Show();
        }
    }
}
