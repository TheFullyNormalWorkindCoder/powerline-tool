using System.Globalization;
using System.Text;

namespace PowerlineTool.Core;

public record Sample(DateTime Time, int Tx, int Rx)
{
    public bool IsDown => Tx == 0 && Rx == 0;
}

public record HistoryRow(DateTime Time, string From, string To, int Tx, int Rx);

/// <summary>Rate history per link. Samples are stored from the point of view of the lower MAC.</summary>
public class HistoryStore
{
    readonly Dictionary<string, List<Sample>> data = new();
    readonly int capacity;

    /// <param name="capacity">Samples kept per link. 9000 is a full day at the default 10 s interval.</param>
    public HistoryStore(int capacity = 9000) => this.capacity = capacity;

    static bool Ordered(string a, string b) => string.CompareOrdinal(a, b) <= 0;
    static string Key(string a, string b) => Ordered(a, b) ? a + "|" + b : b + "|" + a;

    public void Add(DateTime time, IEnumerable<PlcDevice> devices) =>
        Add(time, devices.SelectMany(d => d.Links.Select(l => new HistoryRow(time, d.Mac, l.Peer, l.Tx, l.Rx))));

    void Add(DateTime time, IEnumerable<HistoryRow> rows)
    {
        // Both ends report a link; the lower MAC's reading wins so the two never alternate.
        var tick = new Dictionary<string, (int Tx, int Rx, bool Authoritative)>();
        foreach (var r in rows)
        {
            bool lower = Ordered(r.From, r.To);
            var (tx, rx) = lower ? (r.Tx, r.Rx) : (r.Rx, r.Tx);
            var key = Key(r.From, r.To);
            if (!tick.TryGetValue(key, out var have) || (lower && !have.Authoritative)) tick[key] = (tx, rx, lower);
        }
        foreach (var (key, v) in tick)
        {
            if (!data.TryGetValue(key, out var list)) data[key] = list = new List<Sample>();
            list.Add(new Sample(time, v.Tx, v.Rx));
            if (list.Count > capacity) list.RemoveRange(0, list.Count - capacity);
        }
    }

    /// <summary>Puts rows from an earlier run (the CSV log) into an empty store.</summary>
    public void Import(IEnumerable<HistoryRow> rows)
    {
        foreach (var g in rows.GroupBy(r => r.Time).OrderBy(g => g.Key)) Add(g.Key, g);
    }

    public IEnumerable<(string A, string B)> Pairs =>
        data.Keys.OrderBy(k => k, StringComparer.Ordinal).Select(k => { var p = k.Split('|'); return (p[0], p[1]); });

    /// <summary>Samples oriented so that Tx means "from <paramref name="a"/> to <paramref name="b"/>".</summary>
    public IReadOnlyList<Sample> Series(string a, string b)
    {
        if (!data.TryGetValue(Key(a, b), out var list)) return Array.Empty<Sample>();
        return Ordered(a, b) ? list : list.Select(s => s with { Tx = s.Rx, Rx = s.Tx }).ToList();
    }

    public void Clear() => data.Clear();
}

/// <summary>
/// Shrinks a long series for the chart: the newest samples stay as they are, older ones are gathered into equal slices of time.
/// Raw point: [ms, tx, rx]. Slice: [ms, avgTx, avgRx, minTx, minRx, maxTx, maxRx, samples, samplesDown].
/// Averages leave out "no link" samples; the minimum does not, so an outage still shows.
/// </summary>
public static class HistoryThinner
{
    public static List<long[]> Thin(IReadOnlyList<Sample> s, int maxPoints)
    {
        static long[] Raw(Sample x) => new[] { UiState.Ms(x.Time), x.Tx, x.Rx };
        if (s.Count <= maxPoints) return s.Select(Raw).ToList();

        int slices = maxPoints / 2, old = s.Count - (maxPoints - slices);
        var t0 = s[0].Time; var span = Math.Max(1, (s[old - 1].Time - t0).Ticks);
        var result = new List<long[]>(maxPoints);
        foreach (var g in s.Take(old).GroupBy(x => (int)Math.Min(slices - 1, (double)(x.Time - t0).Ticks / span * slices)))
        {
            var all = g.ToList(); var up = all.Where(x => !x.IsDown).ToList();
            result.Add(new[]
            {
                (UiState.Ms(all[0].Time) + UiState.Ms(all[^1].Time)) / 2,
                up.Count == 0 ? 0 : (long)Math.Round(up.Average(x => x.Tx)), up.Count == 0 ? 0 : (long)Math.Round(up.Average(x => x.Rx)),
                all.Min(x => x.Tx), all.Min(x => x.Rx), all.Max(x => x.Tx), all.Max(x => x.Rx), all.Count, all.Count - up.Count,
            });
        }
        result.AddRange(s.Skip(old).Select(Raw));
        return result;
    }
}

public static class HistoryCsv
{
    public const string Header = "time,from,to,tx_mbps,rx_mbps";

    public static string Lines(DateTime time, IEnumerable<PlcDevice> devices)
    {
        var sb = new StringBuilder();
        foreach (var d in devices)
            foreach (var l in d.Links)
                sb.Append(time.ToString("s", CultureInfo.InvariantCulture)).Append(',').Append(d.Mac).Append(',')
                  .Append(l.Peer).Append(',').Append(l.Tx).Append(',').Append(l.Rx).Append('\n');
        return sb.ToString();
    }

    public static void Append(string path, DateTime time, IEnumerable<PlcDevice> devices)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        if (!File.Exists(path)) File.WriteAllText(path, Header + "\n");
        File.AppendAllText(path, Lines(time, devices));
    }

    /// <summary>Reads back rows newer than <paramref name="since"/>. Only the end of a large file is read; unreadable lines are skipped.</summary>
    public static List<HistoryRow> Load(string path, DateTime since, int maxBytes = 16 * 1024 * 1024)
    {
        var rows = new List<HistoryRow>();
        if (!File.Exists(path)) return rows;
        using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        bool cut = fs.Length > maxBytes;
        if (cut) fs.Seek(-maxBytes, SeekOrigin.End);
        using var reader = new StreamReader(fs);
        if (cut) reader.ReadLine();   // most likely half a line
        while (reader.ReadLine() is { } line)
        {
            var p = line.Split(',');
            if (p.Length != 5 || p[1].Length == 0 || p[2].Length == 0) continue;
            if (!DateTime.TryParseExact(p[0], "s", CultureInfo.InvariantCulture, DateTimeStyles.None, out var t) || t < since) continue;
            if (int.TryParse(p[3], out var tx) && int.TryParse(p[4], out var rx)) rows.Add(new HistoryRow(t, p[1], p[2], tx, rx));
        }
        return rows;
    }
}
