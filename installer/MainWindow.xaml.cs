using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Threading;

namespace OndaSetup
{
    public enum Mode { Install, Update, Uninstall }

    public sealed class Options
    {
        public Mode Mode = Mode.Install;
        public string Dir;
        public int Pid;
        public bool Test;
        public string Snapshot;
        public string Page;
    }

    public partial class MainWindow : Window
    {
        readonly Options opt;
        bool busy;
        string installDir;
        readonly CancellationTokenSource cts = new CancellationTokenSource();
        double shownProgress;

        public MainWindow(Options o)
        {
            opt = o;
            InitializeComponent();
            HeroVersion.Text = "Version " + Engine.Version;
            installDir = o.Dir ?? Engine.InstalledDir ?? Engine.DefaultDir;
            DirBox.Text = installDir;
            Card.SizeChanged += (s, e) => Card.Clip = new RectangleGeometry(new Rect(0, 0, Card.ActualWidth, Card.ActualHeight), 24, 24);
            DragBar.MouseLeftButtonDown += (s, e) => { if (e.ButtonState == MouseButtonState.Pressed) DragMove(); };
            Hero.MouseLeftButtonDown += (s, e) => { if (e.ButtonState == MouseButtonState.Pressed) DragMove(); };
            Loaded += OnLoaded;

            if (Engine.InstalledDir != null && o.Mode == Mode.Install)
            {
                WelcomeTitle.Text = "Mettre à jour Onda";
                WelcomeSub.Text = "Une version d’Onda est déjà installée. Tes scènes, raccourcis et appareils appairés sont conservés.";
                InstallBtnText.Text = "Mettre à jour";
            }
            if (o.Mode == Mode.Uninstall) Show(PageUninstall);
            if (o.Mode == Mode.Update)
            {
                ProgressEyebrow.Text = "MISE À JOUR";
                ProgressTitle.Text = "Onda passe à la version " + Engine.Version;
                Show(PageProgress);
            }
        }

        void OnLoaded(object sender, RoutedEventArgs e)
        {
            var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
            Outer.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(420)) { EasingFunction = ease });
            OuterShift.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(14, 0, TimeSpan.FromMilliseconds(520)) { EasingFunction = ease });
            Loop(Blob1, TranslateTransform.XProperty, 0, 70, 9);
            Loop(Blob1, TranslateTransform.YProperty, 0, 50, 11);
            Loop(Blob2, TranslateTransform.XProperty, 0, -60, 10);
            Loop(Blob2, TranslateTransform.YProperty, 0, -40, 13);
            Loop(Float, TranslateTransform.YProperty, -6, 6, 3.2);
            Loop(Pulse, ScaleTransform.ScaleXProperty, 0.9, 1.15, 4);
            Loop(Pulse, ScaleTransform.ScaleYProperty, 0.9, 1.15, 4);
            Shimmer.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(-120, 520, TimeSpan.FromSeconds(1.6)) { RepeatBehavior = RepeatBehavior.Forever });
            MakeStars();

            if (opt.Snapshot != null) { PrepareSnapshot(); return; }
            if (opt.Mode == Mode.Update) StartInstall();
        }

        static void Loop(Animatable target, DependencyProperty prop, double from, double to, double seconds)
        {
            target.BeginAnimation(prop, new DoubleAnimation(from, to, TimeSpan.FromSeconds(seconds))
            {
                AutoReverse = true,
                RepeatBehavior = RepeatBehavior.Forever,
                EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut },
            });
        }

        void MakeStars()
        {
            var rnd = new Random(7);
            for (int i = 0; i < 34; i++)
            {
                double s = rnd.NextDouble() * 2.2 + 0.8;
                var star = new Ellipse { Width = s, Height = s, Fill = Brushes.White, Opacity = 0.1 };
                Canvas.SetLeft(star, rnd.NextDouble() * 372);
                Canvas.SetTop(star, rnd.NextDouble() * 560);
                Stars.Children.Add(star);
                star.BeginAnimation(OpacityProperty, new DoubleAnimation(0.05, 0.25 + rnd.NextDouble() * 0.6, TimeSpan.FromSeconds(1.5 + rnd.NextDouble() * 3))
                {
                    AutoReverse = true,
                    RepeatBehavior = RepeatBehavior.Forever,
                    BeginTime = TimeSpan.FromSeconds(rnd.NextDouble() * 3),
                });
            }
        }

        void Show(Grid page)
        {
            foreach (var p in new[] { PageWelcome, PageProgress, PageDone, PageUninstall, PageError })
            {
                if (p == page)
                {
                    p.Visibility = Visibility.Visible;
                    p.Opacity = 0;
                    var tt = new TranslateTransform(18, 0);
                    p.RenderTransform = tt;
                    var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
                    p.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(380)) { EasingFunction = ease });
                    tt.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(18, 0, TimeSpan.FromMilliseconds(460)) { EasingFunction = ease });
                }
                else p.Visibility = Visibility.Collapsed;
            }
        }

        void SetProgress(double p, string status)
        {
            p = Math.Max(0, Math.Min(1, p));
            if (p < shownProgress) return;
            shownProgress = p;
            Percent.Text = ((int)Math.Round(p * 100)).ToString();
            StatusText.Text = status;
            var full = ((FrameworkElement)Bar.Parent).ActualWidth;
            Bar.BeginAnimation(WidthProperty, new DoubleAnimation(full * p, TimeSpan.FromMilliseconds(220)));
        }

        /* ───────── Actions ───────── */

        void Options_Click(object sender, RoutedEventArgs e)
        {
            bool show = OptionsPanel.Visibility != Visibility.Visible;
            OptionsPanel.Visibility = show ? Visibility.Visible : Visibility.Collapsed;
            Features.Visibility = show ? Visibility.Collapsed : Visibility.Visible;
            OptionsBtn.Content = show ? "Masquer les options" : "Options d’installation";
        }

        void Browse_Click(object sender, RoutedEventArgs e)
        {
            using (var dlg = new System.Windows.Forms.FolderBrowserDialog { Description = "Dossier d’installation d’Onda", ShowNewFolderButton = true })
            {
                if (dlg.ShowDialog() != System.Windows.Forms.DialogResult.OK) return;
                var p = dlg.SelectedPath;
                if (!p.TrimEnd('\\').EndsWith("Onda", StringComparison.OrdinalIgnoreCase)) p = System.IO.Path.Combine(p, "Onda");
                DirBox.Text = p;
            }
        }

        void Install_Click(object sender, RoutedEventArgs e) => StartInstall();
        void Retry_Click(object sender, RoutedEventArgs e) { if (opt.Mode == Mode.Uninstall) Show(PageUninstall); else StartInstall(); }

        async void StartInstall()
        {
            if (busy) return;
            var dir = DirBox.Text.Trim();
            try { dir = System.IO.Path.GetFullPath(dir); } catch { ShowError("Le dossier choisi n’est pas valide."); return; }
            installDir = dir;
            bool desktop = DesktopCheck.IsChecked == true && (opt.Mode == Mode.Install) && (Engine.InstalledDir == null || File.Exists(Engine.DesktopLink));
            busy = true;
            CloseBtn.IsEnabled = false;
            shownProgress = 0;
            Show(PageProgress);
            await Task.Delay(350);
            try
            {
                if (opt.Mode == Mode.Update) await Task.Run(() => Engine.CloseRunning(dir, opt.Pid));
                await Task.Run(() => Engine.Install(dir, desktop, opt.Mode == Mode.Update, opt.Test,
                    (p, s) => Dispatcher.BeginInvoke(new Action(() => SetProgress(p, s)), DispatcherPriority.Background), cts.Token));
                SetProgress(1, "Terminé");
                await Task.Delay(450);
                busy = false;
                CloseBtn.IsEnabled = true;
                if (opt.Mode == Mode.Update)
                {
                    if (!opt.Test) Engine.Launch(dir);
                    await Task.Delay(300);
                    Close();
                    return;
                }
                DoneSub.Text = desktop ? "Retrouve Onda dans le menu Démarrer et sur ton Bureau." : "Retrouve Onda dans le menu Démarrer.";
                Show(PageDone);
                CheckPath.BeginAnimation(Shape.StrokeDashOffsetProperty, new DoubleAnimation(12, 0, TimeSpan.FromMilliseconds(650)) { BeginTime = TimeSpan.FromMilliseconds(250), EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut } });
            }
            catch (Exception ex)
            {
                busy = false;
                CloseBtn.IsEnabled = true;
                ShowError(ex is UnauthorizedAccessException ? "Accès refusé au dossier d’installation. Fermez Onda puis réessayez, ou choisissez un autre dossier." : ex.Message);
            }
        }

        async void Uninstall_Click(object sender, RoutedEventArgs e)
        {
            if (busy) return;
            busy = true;
            CloseBtn.IsEnabled = false;
            bool removeData = RemoveDataCheck.IsChecked == true;
            ProgressEyebrow.Text = "DÉSINSTALLATION";
            ProgressTitle.Text = "Suppression d’Onda";
            shownProgress = 0;
            Show(PageProgress);
            var dir = installDir;
            try
            {
                await Task.Run(() => Engine.Uninstall(dir, removeData, (p, s) => Dispatcher.BeginInvoke(new Action(() => SetProgress(p, s)))));
                await Task.Delay(400);
                DoneTitle.Text = "Onda a été désinstallé";
                DoneSub.Text = "Tes téléphones appairés ne pourront plus piloter ce PC.";
                LaunchBtn.Content = "Fermer";
                LaunchBtn.Click -= Launch_Click;
                LaunchBtn.Click += Close_Click;
                FinishBtn.Visibility = Visibility.Collapsed;
                Show(PageDone);
                CheckPath.BeginAnimation(Shape.StrokeDashOffsetProperty, new DoubleAnimation(12, 0, TimeSpan.FromMilliseconds(650)) { BeginTime = TimeSpan.FromMilliseconds(250) });
            }
            catch (Exception ex) { ShowError(ex.Message); }
            finally { busy = false; CloseBtn.IsEnabled = true; }
        }

        void ShowError(string msg)
        {
            ErrorText.Text = msg;
            Show(PageError);
        }

        void Launch_Click(object sender, RoutedEventArgs e)
        {
            if (!opt.Test) Engine.Launch(installDir);
            Close();
        }

        void Min_Click(object sender, RoutedEventArgs e) => WindowState = WindowState.Minimized;

        void Close_Click(object sender, RoutedEventArgs e)
        {
            if (busy) return;
            var ease = new CubicEase { EasingMode = EasingMode.EaseIn };
            var a = new DoubleAnimation(1, 0, TimeSpan.FromMilliseconds(200)) { EasingFunction = ease };
            a.Completed += (s, _) => Close();
            Outer.BeginAnimation(OpacityProperty, a);
        }

        protected override void OnClosing(System.ComponentModel.CancelEventArgs e)
        {
            if (busy) { e.Cancel = true; return; }
            if (opt.Mode == Mode.Uninstall) Engine.ScheduleSelfDelete();
            base.OnClosing(e);
        }

        /* ───────── Capture (contrôle visuel automatique) ───────── */

        async void PrepareSnapshot()
        {
            switch (opt.Page)
            {
                case "options": Options_Click(null, null); break;
                case "progress": Show(PageProgress); await Task.Delay(500); SetProgress(0.62, "Installation de resources\\app.asar"); break;
                case "done": Show(PageDone); CheckPath.StrokeDashOffset = 0; break;
                case "uninstall": Show(PageUninstall); break;
                case "error": ShowError("Accès refusé au dossier d’installation."); break;
            }
            await Task.Delay(1600);
            var w = (int)Outer.ActualWidth; var h = (int)Outer.ActualHeight;
            var rtb = new RenderTargetBitmap(w * 2, h * 2, 192, 192, PixelFormats.Pbgra32);
            rtb.Render(Outer);
            var enc = new PngBitmapEncoder();
            enc.Frames.Add(BitmapFrame.Create(rtb));
            using (var fs = File.Create(opt.Snapshot)) enc.Save(fs);
            Application.Current.Shutdown();
        }
    }
}
