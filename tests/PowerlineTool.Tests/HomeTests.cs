using System.Text.RegularExpressions;
using PowerlineTool.Core;
using Xunit;

namespace PowerlineTool.Tests;

sealed class TempDir : IDisposable
{
    public string Dir { get; } = Directory.CreateDirectory(Path.Combine(Path.GetTempPath(), "plt-" + Guid.NewGuid())).FullName;
    public string File(string name) => Path.Combine(Dir, name);
    public void Dispose() => Directory.Delete(Dir, true);
}

public class NotebookTests
{
    static Spot Add(Notebook n, string name, int tx = 100) => n.AddSpot(name, "B", "A", 1, tx, 90, 80, 8, 0);

    [Fact]
    public void Roundtrips_through_its_file()
    {
        using var t = new TempDir();
        var n = new Notebook();
        Add(n, "Hallway"); n.AddNote("Fridge", 5); n.PutRoom(null, "Kitchen", .1, .2, .3, .4); n.Place("B", .5, .6);
        n.Save(t.File("notebook.json"));
        var back = Notebook.Load(t.File("notebook.json"));
        Assert.Equal(n.Spots, back.Spots);
        Assert.Equal(n.Notes, back.Notes);
        Assert.Equal(n.Rooms, back.Rooms);
        Assert.Equal(new[] { .5, .6 }, back.Places["B"]);
    }

    [Fact]
    public void A_damaged_file_is_kept_aside_not_overwritten()
    {
        using var t = new TempDir();
        File.WriteAllText(t.File("notebook.json"), "{ half");
        Assert.Empty(Notebook.Load(t.File("notebook.json")).Spots);
        Assert.Equal("{ half", File.ReadAllText(t.File("notebook.json.damaged")));
    }

    [Fact]
    public void Measuring_the_same_socket_again_replaces_the_result()
    {
        var n = new Notebook();
        Add(n, "Hallway", 50); Add(n, " hallway ", 120); Add(n, "Attic");
        Assert.Equal(2, n.Spots.Count);
        Assert.Equal(120, n.Spots[0].Tx);
    }

    [Fact]
    public void Empty_names_and_texts_are_refused_and_long_ones_cut()
    {
        var n = new Notebook();
        Assert.Null(Add(n, "   "));
        Assert.Null(n.AddNote("", 1));
        Assert.Equal(120, n.AddNote(new string('x', 500), 1).Text.Length);
    }

    [Fact]
    public void Rooms_stay_on_the_plan()
    {
        var n = new Notebook();
        var r = n.PutRoom(null, "Big", .9, -5, .5, double.NaN);
        Assert.True(r.X >= 0 && r.X + r.W <= 1.0001 && r.Y >= 0 && r.Y + r.H <= 1.0001);
        n.PutRoom(r.Id, "Renamed", .1, .1, .2, .2);
        Assert.Equal("Renamed", Assert.Single(n.Rooms).Name);
        Assert.True(n.RemoveRoom(r.Id));
    }
}

public class QuietHoursTests
{
    [Theory]
    [InlineData("22:00", "07:00", "23:30", true)]
    [InlineData("22:00", "07:00", "06:59", true)]
    [InlineData("22:00", "07:00", "07:00", false)]
    [InlineData("22:00", "07:00", "12:00", false)]
    [InlineData("13:00", "15:00", "14:00", true)]
    [InlineData("13:00", "15:00", "15:00", false)]
    [InlineData("10:00", "10:00", "10:00", false)]
    [InlineData("nonsense", "07:00", "03:00", false)]
    public void Contains(string from, string to, string now, bool expected) =>
        Assert.Equal(expected, QuietHours.Contains(from, to, TimeOnly.Parse(now)));

    [Fact]
    public void Notices_follow_the_switches()
    {
        var noon = new TimeOnly(12, 0); var night = new TimeOnly(2, 0);
        var lost = new NetworkChange(ChangeKind.DeviceLost, "A"); var low = new NetworkChange(ChangeKind.LinkLow, "A", "B", 10);
        var s = new Settings { QuietHours = true, NotifyLinks = false };
        Assert.True(s.WantsNotice(lost, noon));
        Assert.False(s.WantsNotice(low, noon));
        Assert.False(s.WantsNotice(lost, night));
        s.Notify = false;
        Assert.False(s.WantsNotice(lost, noon));
    }
}

public class NewSettingsTests
{
    [Fact]
    public void Old_or_broken_values_are_brought_into_range()
    {
        using var t = new TempDir();
        File.WriteAllText(t.File("settings.json"), "{\"Accent\":\"teal\",\"ConfirmScans\":0,\"KeepMissing\":99,\"Unit\":\"x\",\"TextSize\":7,\"QuietFrom\":\"25:99\",\"Names\":{\"M\":\"Kitchen\"}}");
        var s = Settings.Load(t.File("settings.json"));
        Assert.Equal(("graphite", 1, 20, "mbps", 100, "22:00", "Kitchen"), (s.Accent, s.ConfirmScans, s.KeepMissing, s.Unit, s.TextSize, s.QuietFrom, s.NameOf("M")));
    }
}

public class LongHistoryTests
{
    static readonly DateTime T0 = new(2026, 12, 1, 8, 0, 0);

    [Fact]
    public void Thinning_keeps_the_newest_scans_and_never_hides_an_outage()
    {
        var s = Enumerable.Range(0, 5000).Select(i => i == 700 ? new Sample(T0.AddSeconds(i * 10), 0, 0) : new Sample(T0.AddSeconds(i * 10), 200, 100)).ToList();
        var p = HistoryThinner.Thin(s, 720);
        Assert.InRange(p.Count, 360, 720);
        Assert.Equal(new long[] { UiState.Ms(s[^1].Time), 200, 100 }, p[^1]);
        Assert.Equal(p.Select(x => x[0]).OrderBy(x => x), p.Select(x => x[0]));
        var hit = Assert.Single(p, x => x.Length == 9 && x[8] > 0);
        Assert.Equal((200, 0, 1), (hit[1], hit[3], hit[8]));          // the average ignores the outage, the minimum shows it
        Assert.Equal(5000, p.Sum(x => x.Length == 9 ? x[7] : 1));     // no scan is lost
    }

    [Fact]
    public void Short_series_are_left_alone() =>
        Assert.All(HistoryThinner.Thin(new[] { new Sample(T0, 1, 2), new Sample(T0.AddSeconds(1), 3, 4) }, 720), x => Assert.Equal(3, x.Length));

    [Fact]
    public async Task Readings_come_back_from_the_log_after_a_restart()
    {
        using var t = new TempDir();
        var csv = t.File("history.csv");
        var pair = new[] { Make.Dev("A", new PlcLink("B", 200, 100)), Make.Dev("B", new PlcLink("A", 100, 200)) };
        HistoryCsv.Append(csv, T0.AddHours(-30), pair);
        HistoryCsv.Append(csv, T0.AddHours(-2), pair);
        File.AppendAllText(csv, "garbage\n2026-12-01T07:30:00,A,B,x,1\n");
        HistoryCsv.Append(csv, T0.AddHours(-1), pair);

        var c = new ScanCoordinator(new Settings(), () => new ScanResult { Devices = pair.ToList() }, () => T0);
        c.LoadHistory(csv);
        Assert.Equal(new[] { T0.AddHours(-2), T0.AddHours(-1) }, c.History.Series("A", "B").Select(x => x.Time));
        Assert.Equal((200, 100), (c.History.Series("A", "B")[0].Tx, c.History.Series("A", "B")[0].Rx));
        await c.ScanAsync();
        Assert.Equal(3, c.History.Series("A", "B").Count);

        // Cleared readings stay cleared, although the file still has them.
        c.ClearHistory();
        c.LoadHistory(csv);
        Assert.Empty(c.History.Pairs);
    }

    [Fact]
    public void Only_the_end_of_a_big_log_is_read()
    {
        using var t = new TempDir();
        for (int i = 0; i < 200; i++) HistoryCsv.Append(t.File("h.csv"), T0.AddSeconds(i), new[] { Make.Dev("A", new PlcLink("B", i, i)) });
        var rows = HistoryCsv.Load(t.File("h.csv"), DateTime.MinValue, maxBytes: 1000);
        Assert.InRange(rows.Count, 10, 60);
        Assert.Equal(199, rows[^1].Tx);
    }
}

public class RouterReportTests
{
    [Fact]
    public void Lost_pings_do_not_distort_the_times()
    {
        var r = RouterReport.From("192.168.1.1", "Ethernet", true, new long?[] { 2, null, 4, 6 });
        Assert.Equal((4, 1, 4.0, 6.0, 2.0), (r.Sent, r.Lost, r.AvgMs, r.WorstMs, r.JitterMs));
    }

    [Fact]
    public void Silence_is_not_a_crash() => Assert.Equal(2, RouterReport.From("r", "", false, new long?[] { null, null }).Lost);
}

/// <summary>The interface's own files, checked without a browser.</summary>
public class InterfaceTextTests
{
    static string Ui(string name)
    {
        var d = new DirectoryInfo(AppContext.BaseDirectory);
        while (d != null && !File.Exists(Path.Combine(d.FullName, "PowerlineTool.sln"))) d = d.Parent;
        return File.ReadAllText(Path.Combine(d!.FullName, "src", "PowerlineTool", "ui", name));
    }

    static Dictionary<string, string> Keys(string part) =>
        Regex.Matches(part, "\"([a-zA-Z0-9_.]+)\":\\s*\"((?:[^\"\\\\]|\\\\.)*)\"").ToDictionary(m => m.Groups[1].Value, m => m.Groups[2].Value);

    [Fact]
    public void English_and_Croatian_have_the_same_texts_with_the_same_placeholders()
    {
        var parts = Ui("i18n.js").Split("\n  hr: {");
        Dictionary<string, string> en = Keys(parts[0]), hr = Keys(parts[1]);
        Assert.True(en.Count > 200);
        Assert.Equal(en.Keys.Order(), hr.Keys.Order());
        static string Holes(string s) => string.Join(",", Regex.Matches(s, "\\{\\d\\}").Select(m => m.Value).Distinct().Order());
        Assert.All(en, kv => Assert.Equal(kv.Key + Holes(kv.Value), kv.Key + Holes(hr[kv.Key])));
    }

    [Fact]
    public void Every_text_the_script_asks_for_exists()
    {
        var en = Keys(Ui("i18n.js").Split("\n  hr: {")[0]);
        var asked = Regex.Matches(Ui("app.js"), "\\bt\\(\"([a-zA-Z0-9_.]+[a-zA-Z0-9_])\"[,)]").Select(m => m.Groups[1].Value).Distinct().ToList();
        Assert.True(asked.Count > 100);
        Assert.All(asked, k => Assert.True(en.ContainsKey(k), k));
    }
}
