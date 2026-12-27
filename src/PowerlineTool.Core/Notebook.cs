using System.Text.Json;

namespace PowerlineTool.Core;

/// <summary>One measured wall socket: how the link did while the adapter was plugged in there.</summary>
/// <param name="Tx">Typical (median) rate from <paramref name="Peer"/> to <paramref name="Mac"/>, Mbps.</param>
/// <param name="Lowest">The lowest rate seen in either direction during the measurement.</param>
/// <param name="Lost">Scans during the measurement in which the adapter was unreachable.</param>
public record Spot(string Id, string Name, string Mac, string Peer, long Ts, int Tx, int Rx, int Lowest, int Samples, int Lost);

/// <summary>Something the user wrote down at a moment, shown on the history chart ("washing machine on").</summary>
public record Note(string Id, long Ts, string Text);

/// <summary>A room on the floor plan. Coordinates are fractions (0..1) of the plan.</summary>
public record Room(string Id, string Name, double X, double Y, double W, double H);

/// <summary>What the user has written down about their home: measured sockets, notes, the floor plan. Kept in notebook.json.</summary>
public class Notebook
{
    public const int MaxSpots = 100, MaxNotes = 300, MaxRooms = 40;

    public List<Spot> Spots { get; set; } = new();
    public List<Note> Notes { get; set; } = new();
    public List<Room> Rooms { get; set; } = new();
    /// <summary>Where each adapter sits on the floor plan: MAC to [x, y], fractions of the plan.</summary>
    public Dictionary<string, double[]> Places { get; set; } = new();

    public static string DefaultPath => Path.Combine(Settings.Dir, "notebook.json");

    static string NewId() => Guid.NewGuid().ToString("N")[..12];
    static string Clean(string s, int max)
    {
        s = (s ?? "").Trim();
        return s.Length > max ? s[..max] : s;
    }
    static double Unit(double v) => double.IsFinite(v) ? Math.Clamp(v, 0, 1) : 0.5;

    public Spot AddSpot(string name, string mac, string peer, long ts, int tx, int rx, int lowest, int samples, int lost)
    {
        name = Clean(name, 60);
        if (name.Length == 0 || string.IsNullOrEmpty(mac)) return null;
        // Measuring the same socket again replaces the old result.
        Spots.RemoveAll(s => s.Mac == mac && string.Equals(s.Name, name, StringComparison.CurrentCultureIgnoreCase));
        var spot = new Spot(NewId(), name, mac, peer ?? "", ts, Math.Max(0, tx), Math.Max(0, rx), Math.Max(0, lowest), Math.Max(0, samples), Math.Max(0, lost));
        Spots.Add(spot);
        if (Spots.Count > MaxSpots) Spots.RemoveRange(0, Spots.Count - MaxSpots);
        return spot;
    }

    public bool RemoveSpot(string id) => Spots.RemoveAll(s => s.Id == id) > 0;

    public Note AddNote(string text, long ts)
    {
        text = Clean(text, 120);
        if (text.Length == 0) return null;
        var note = new Note(NewId(), ts, text);
        Notes.Add(note);
        if (Notes.Count > MaxNotes) Notes.RemoveRange(0, Notes.Count - MaxNotes);
        return note;
    }

    public bool RemoveNote(string id) => Notes.RemoveAll(n => n.Id == id) > 0;

    public void Place(string mac, double x, double y)
    {
        if (!string.IsNullOrEmpty(mac)) Places[mac] = new[] { Unit(x), Unit(y) };
    }

    /// <summary>Adds a room, or changes the one with the same id.</summary>
    public Room PutRoom(string id, string name, double x, double y, double w, double h)
    {
        x = Unit(x); y = Unit(y);
        w = Math.Clamp(double.IsFinite(w) ? w : 0.2, 0.05, 1); h = Math.Clamp(double.IsFinite(h) ? h : 0.2, 0.05, 1);
        x = Math.Min(x, 1 - w); y = Math.Min(y, 1 - h);
        int i = Rooms.FindIndex(r => r.Id == id);
        if (i < 0 && Rooms.Count >= MaxRooms) return null;
        var room = new Room(i < 0 ? NewId() : id, Clean(name, 40), x, y, w, h);
        if (i < 0) Rooms.Add(room); else Rooms[i] = room;
        return room;
    }

    public bool RemoveRoom(string id) => Rooms.RemoveAll(r => r.Id == id) > 0;

    public void ClearPlan() { Places.Clear(); Rooms.Clear(); }

    public static Notebook Load(string path = null)
    {
        path ??= DefaultPath;
        try
        {
            if (File.Exists(path))
            {
                var n = JsonSerializer.Deserialize<Notebook>(File.ReadAllText(path)) ?? new Notebook();
                n.Spots ??= new(); n.Notes ??= new(); n.Rooms ??= new(); n.Places ??= new();
                foreach (var bad in n.Places.Where(p => p.Value is not { Length: 2 }).Select(p => p.Key).ToList()) n.Places.Remove(bad);
                return n;
            }
        }
        catch
        {
            // Unlike settings this holds work the user did by hand, so a damaged file is set aside instead of being overwritten.
            try { File.Copy(path, path + ".damaged", true); } catch { }
        }
        return new Notebook();
    }

    public void Save(string path = null) =>
        SafeFile.WriteAllText(path ?? DefaultPath, JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true }));
}
