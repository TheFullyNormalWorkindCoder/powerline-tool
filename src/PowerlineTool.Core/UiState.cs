using System.Text.Json;

namespace PowerlineTool.Core;

/// <summary>Things the user interface needs to know that the coordinator does not keep.</summary>
public record UiFlags(string Version, bool Demo, DateTime? NextScanAt, bool Sniffing, bool NpcapMissing, bool StartWithWindows, bool Mini = false,
    string Busy = null, Pairing Pairing = null, IReadOnlyDictionary<string, AdapterDetails> Details = null);

/// <summary>Details asked for on the Control page. Holds the start time instead of the uptime, so it stays right as time passes.</summary>
public record AdapterDetails(string Version, string Chip, string Built, long StartedAt, bool? LedsOn);

/// <summary>Turns the application state into the JSON the web interface renders. Property names are camelCase.</summary>
public static class UiState
{
    public static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase, DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.Never };

    /// <summary>Points per link sent to the UI. Older samples are gathered into slices to fit, see <see cref="HistoryThinner"/>.</summary>
    public const int HistoryPerLink = 720;

    public static long Ms(DateTime t) => t == default ? 0 : new DateTimeOffset(t.Kind == DateTimeKind.Unspecified ? DateTime.SpecifyKind(t, DateTimeKind.Local) : t).ToUnixTimeMilliseconds();

    public static object Build(ScanCoordinator c, UiFlags f)
    {
        var s = c.Settings;
        var warnings = new List<string>(c.Last.Warnings);
        if (f.NpcapMissing && !warnings.Contains("npcap_missing")) warnings.Add("npcap_missing");

        var history = new Dictionary<string, object>();
        foreach (var (a, b) in c.History.Pairs)
        {
            history[a + "|" + b] = HistoryThinner.Thin(c.History.Series(a, b), HistoryPerLink);
        }

        return new
        {
            type = "state",
            state = new
            {
                app = new { version = f.Version, demo = f.Demo, mini = f.Mini },
                scanning = c.Scanning,
                lastScan = c.LastScan is { } ls ? (long?)Ms(ls) : null,
                nextScanAt = f.NextScanAt is { } ns ? (long?)Ms(ns) : null,
                sniffing = f.Sniffing,
                nics = c.Last.Nics,
                nicSpeeds = c.Last.NicSpeeds,
                skipped = c.Last.Skipped,
                warnings,
                devices = c.Devices.Select(d => new
                {
                    mac = d.Mac, name = s.NameOf(d.Mac), local = d.IsLocal, role = d.Role, firmware = d.Firmware, nid = d.Nid, tei = d.Tei,
                    nic = d.Nic, stale = d.Stale, missed = d.Missed, linksStale = d.LinksStale, control = d.Controllable, factoryKey = BcmControl.IsFactoryNetwork(d.Nid), lastSeen = Ms(d.LastSeen),
                    links = d.Links.Select(l => new
                    {
                        peer = l.Peer, peerName = s.NameOf(l.Peer), tx = l.Tx, rx = l.Rx, quality = Quality.Of(l.Min).ToString().ToLowerInvariant(),
                    }).ToList(),
                }).ToList(),
                control = new { busy = f.Busy, pairing = f.Pairing is { } p ? new { step = p.Step.ToString().ToLowerInvariant(), mac = p.Mac } : null, details = f.Details ?? new Dictionary<string, AdapterDetails>() },
                history,
                spots = c.Notebook.Spots,
                notes = c.Notebook.Notes,
                plan = new { rooms = c.Notebook.Rooms, places = c.Notebook.Places },
                events = c.Events.Select(e => new { ts = Ms(e.Time), kind = e.Kind.ToString(), mac = e.Mac, peer = e.Peer, mbps = e.Mbps }).ToList(),
                settings = new
                {
                    s.AutoRefresh, s.IntervalSec, s.Theme, s.Language, s.Accent, s.WarnBelowMbps, s.Notify, s.MinimizeToTray,
                    StartWithWindows = f.StartWithWindows, s.LogHistory, s.ReduceMotion, s.AlwaysOnTop, Ui = s.Ui,
                    s.NotifyDevices, s.NotifyLinks, s.QuietHours, s.QuietFrom, s.QuietTo, s.ConfirmScans, s.KeepMissing,
                    s.Unit, s.TextSize, s.HideMacs, s.TrayNumber,
                },
            },
        };
    }

    public static string Serialize(ScanCoordinator c, UiFlags f) => JsonSerializer.Serialize(Build(c, f), Json);
}
