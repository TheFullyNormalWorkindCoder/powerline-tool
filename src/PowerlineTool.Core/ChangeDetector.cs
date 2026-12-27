namespace PowerlineTool.Core;

public enum ChangeKind { DeviceAppeared, DeviceLost, LinkLow, LinkRecovered, LinkDown }

public record NetworkChange(ChangeKind Kind, string Mac, string Peer = "", int Mbps = 0)
{
    public bool IsLinkChange => Kind is ChangeKind.LinkLow or ChangeKind.LinkRecovered or ChangeKind.LinkDown;
    public bool IsBad => Kind is ChangeKind.DeviceLost or ChangeKind.LinkLow or ChangeKind.LinkDown;
}

/// <summary>
/// Follows the network from scan to scan and reports what a user would want to be told about.
/// The first scan that finds anything is the baseline and reports nothing.
/// </summary>
public class ChangeDetector
{
    enum Level { Ok, Low, Down }

    sealed class LinkTrack { public Level Told; public Level Seen; public int Streak; }

    readonly HashSet<string> devices = new();
    readonly Dictionary<string, LinkTrack> links = new();
    bool primed;

    static string Key(string a, string b) => string.CompareOrdinal(a, b) < 0 ? a + "|" + b : b + "|" + a;

    static Level LevelOf(PlcLink l, int warnBelow) => l.IsDown ? Level.Down : l.Min < warnBelow ? Level.Low : Level.Ok;

    /// <param name="confirmScans">How many scans in a row must agree before a link change is reported. Rates jump around, so 1 is noisy.</param>
    public List<NetworkChange> Update(IReadOnlyCollection<PlcDevice> now, int warnBelowMbps, int confirmScans = 1)
    {
        var changes = new List<NetworkChange>();
        var macs = now.Select(d => d.Mac).ToHashSet();
        bool baseline = !primed;

        if (!baseline)
        {
            foreach (var m in macs.Where(m => !devices.Contains(m))) changes.Add(new(ChangeKind.DeviceAppeared, m));
            foreach (var m in devices.Where(m => !macs.Contains(m)))
            {
                changes.Add(new(ChangeKind.DeviceLost, m));
                foreach (var k in links.Keys.Where(k => k.Split('|').Contains(m)).ToList()) links.Remove(k);
            }
        }
        devices.Clear(); devices.UnionWith(macs);
        if (macs.Count > 0) primed = true;

        // Both ends report the same link. When one end says 0/0 and the other has a rate, the rate is right.
        var current = new Dictionary<string, (string Mac, PlcLink Link)>();
        foreach (var d in now.Where(d => !d.Stale && !d.LinksStale))
            foreach (var l in d.Links)
            {
                var key = Key(d.Mac, l.Peer);
                if (!current.TryGetValue(key, out var have) || (have.Link.IsDown && !l.IsDown)) current[key] = (d.Mac, l);
            }

        foreach (var (key, (mac, link)) in current)
        {
            var level = LevelOf(link, warnBelowMbps);
            if (!links.TryGetValue(key, out var t))
            {
                // A link we have never seen counts as "was fine", except in the baseline scan.
                links[key] = t = new LinkTrack { Told = baseline ? level : Level.Ok, Seen = Level.Ok };
            }
            if (level == t.Told) { t.Seen = level; t.Streak = 0; continue; }
            t.Streak = level == t.Seen && t.Streak > 0 ? t.Streak + 1 : 1;
            t.Seen = level;
            if (t.Streak < confirmScans) continue;
            t.Told = level; t.Streak = 0;
            changes.Add(new(level switch { Level.Down => ChangeKind.LinkDown, Level.Low => ChangeKind.LinkLow, _ => ChangeKind.LinkRecovered }, mac, link.Peer, link.Min));
        }
        return changes;
    }
}
