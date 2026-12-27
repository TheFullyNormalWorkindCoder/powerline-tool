using System.Text.Json;

namespace PowerlineTool.Core;

/// <summary>User settings and device names, stored as JSON in %APPDATA%\PowerlineTool.</summary>
public class Settings
{
    public bool AutoRefresh { get; set; }
    public int IntervalSec { get; set; } = 10;
    public string Theme { get; set; } = "system";       // system | light | dark
    public string Language { get; set; } = "auto";      // auto | en | hr
    public int WarnBelowMbps { get; set; } = 50;
    public bool Notify { get; set; } = true;
    public bool MinimizeToTray { get; set; }
    public bool LogHistory { get; set; }
    public string Accent { get; set; } = DefaultAccent;
    public bool ReduceMotion { get; set; }
    public bool AlwaysOnTop { get; set; }
    public string Ui { get; set; } = "web";             // web | classic
    /// <summary>Which notifications to show when <see cref="Notify"/> is on.</summary>
    public bool NotifyDevices { get; set; } = true;
    public bool NotifyLinks { get; set; } = true;
    public bool QuietHours { get; set; }
    public string QuietFrom { get; set; } = "22:00";
    public string QuietTo { get; set; } = "07:00";
    /// <summary>Scans in a row that must agree before a slow or lost link is reported.</summary>
    public int ConfirmScans { get; set; } = 2;
    /// <summary>Scans an adapter may miss before it is taken off the list.</summary>
    public int KeepMissing { get; set; } = 3;
    public string Unit { get; set; } = "mbps";          // mbps | mbs (megabytes per second)
    public int TextSize { get; set; } = 100;            // percent
    public bool HideMacs { get; set; }
    /// <summary>Show the slowest link's speed as the tray icon.</summary>
    public bool TrayNumber { get; set; }
    /// <summary>"Clear history" does not touch the CSV log; older rows are just not loaded again.</summary>
    public DateTime HistoryClearedAt { get; set; }
    public int Width { get; set; } = 1040;
    public int Height { get; set; } = 700;
    public Dictionary<string, string> Names { get; set; } = new();

    public const string DefaultAccent = "graphite";
    public static readonly string[] Accents = { DefaultAccent, "blue", "green", "orange", "violet", "pink" };
    public static readonly int[] TextSizes = { 90, 100, 115, 130, 150 };

    /// <summary>Unknown names, including the old default "teal", become the current default.</summary>
    public static string ValidAccent(string a) => Accents.Contains(a) ? a : DefaultAccent;

    public static string Dir => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PowerlineTool");
    public static string DefaultPath => Path.Combine(Dir, "settings.json");
    public static string HistoryPath => Path.Combine(Dir, "history.csv");

    static readonly JsonSerializerOptions Json = new() { WriteIndented = true };

    /// <summary>Back to defaults for every preference. Device names and the window size are kept.</summary>
    public void ResetPreferences()
    {
        var fresh = new Settings();
        AutoRefresh = fresh.AutoRefresh; IntervalSec = fresh.IntervalSec; Theme = fresh.Theme; Language = fresh.Language;
        WarnBelowMbps = fresh.WarnBelowMbps; Notify = fresh.Notify; MinimizeToTray = fresh.MinimizeToTray; LogHistory = fresh.LogHistory;
        Accent = fresh.Accent; ReduceMotion = fresh.ReduceMotion; AlwaysOnTop = fresh.AlwaysOnTop; Ui = fresh.Ui;
        NotifyDevices = fresh.NotifyDevices; NotifyLinks = fresh.NotifyLinks;
        QuietHours = fresh.QuietHours; QuietFrom = fresh.QuietFrom; QuietTo = fresh.QuietTo;
        ConfirmScans = fresh.ConfirmScans; KeepMissing = fresh.KeepMissing;
        Unit = fresh.Unit; TextSize = fresh.TextSize; HideMacs = fresh.HideMacs; TrayNumber = fresh.TrayNumber;
    }

    public string NameOf(string mac) => Names.TryGetValue(mac, out var n) && n.Length > 0 ? n : MacUtil.DefaultName(mac);

    public static Settings Load(string path = null)
    {
        path ??= DefaultPath;
        try
        {
            if (File.Exists(path))
                return Normalize(JsonSerializer.Deserialize<Settings>(File.ReadAllText(path)) ?? new Settings());

            // Version 1.0 kept only the device names, in names.json.
            var legacy = Path.Combine(Path.GetDirectoryName(path)!, "names.json");
            if (File.Exists(legacy))
            {
                var s = new Settings();
                foreach (var kv in JsonSerializer.Deserialize<Dictionary<string, string>>(File.ReadAllText(legacy)) ?? new()) s.Names[kv.Key] = kv.Value;
                return s;
            }
        }
        catch { /* corrupt file: fall back to defaults rather than refusing to start */ }
        return new Settings();
    }

    static Settings Normalize(Settings s)
    {
        s.IntervalSec = Math.Clamp(s.IntervalSec, 3, 600);
        s.WarnBelowMbps = Math.Clamp(s.WarnBelowMbps, 1, 1000);
        s.Width = Math.Clamp(s.Width, 760, 4000);
        s.Height = Math.Clamp(s.Height, 460, 3000);
        s.Names ??= new();
        s.Accent = ValidAccent(s.Accent);
        s.ConfirmScans = Math.Clamp(s.ConfirmScans, 1, 5);
        s.KeepMissing = Math.Clamp(s.KeepMissing, 1, 20);
        s.Unit = s.Unit == "mbs" ? "mbs" : "mbps";
        if (!TextSizes.Contains(s.TextSize)) s.TextSize = 100;
        if (!Core.QuietHours.TryParse(s.QuietFrom, out _)) s.QuietFrom = "22:00";
        if (!Core.QuietHours.TryParse(s.QuietTo, out _)) s.QuietTo = "07:00";
        return s;
    }

    /// <summary>Should this change raise a notification right now?</summary>
    public bool WantsNotice(NetworkChange c, TimeOnly now) =>
        Notify && (c.IsLinkChange ? NotifyLinks : NotifyDevices) && !(QuietHours && Core.QuietHours.Contains(QuietFrom, QuietTo, now));

    public void Save(string path = null) => SafeFile.WriteAllText(path ?? DefaultPath, JsonSerializer.Serialize(this, Json));
}
