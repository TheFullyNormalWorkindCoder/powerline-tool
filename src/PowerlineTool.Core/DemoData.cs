namespace PowerlineTool.Core;

/// <summary>Fake devices for <c>--demo</c>: screenshots, and trying the UI without hardware. Values drift over time.</summary>
public static class DemoData
{
    const string A = "AA:BB:CC:00:00:01", B = "AA:BB:CC:00:00:02", C = "AA:BB:CC:00:00:03";

    static int Wobble(int baseValue, int tick, double phase) =>
        Math.Max(5, baseValue + (int)Math.Round(Math.Sin(tick * 0.45 + phase) * baseValue * 0.10 + Math.Sin(tick * 1.7 + phase * 3) * baseValue * 0.04));

    public static List<PlcDevice> Devices(int tick)
    {
        int ab = Wobble(223, tick, 0), ba = Wobble(145, tick, 1), ac = Wobble(48, tick, 2), ca = Wobble(61, tick, 3);
        return new List<PlcDevice>
        {
            new() { Mac = A, IsLocal = true, Role = "CCo", Firmware = "tpver_demo_1.0", Nid = "00112233445566", Tei = 1, Nic = "Ethernet", Controllable = true,
                    Links = { new PlcLink(B, ab, ba), new PlcLink(C, ac, ca) } },
            new() { Mac = B, Firmware = "tpver_demo_1.0", Nid = "00112233445566", Tei = 2, Nic = "Ethernet", Controllable = true, Links = { new PlcLink(A, ba, ab) } },
            new() { Mac = C, Firmware = "tpver_demo_1.0", Nid = "00112233445566", Tei = 3, Nic = "Ethernet", Controllable = true, Links = { new PlcLink(A, ca, ac) } },
        };
    }

    /// <summary>Example floor plan, measured sockets and a note, so those pages are not empty in the demo.</summary>
    public static void Seed(Notebook book, bool croatian)
    {
        string T(string en, string hr) => croatian ? hr : en;
        long Ago(int minutes) => UiState.Ms(DateTime.Now.AddMinutes(-minutes));
        book.AddSpot(T("By the bed, extension lead", "Uz krevet, produžni"), C, A, Ago(52), 38, 41, 22, 8, 1);
        book.AddSpot(T("Behind the wardrobe", "Iza ormara"), C, A, Ago(47), 64, 81, 57, 8, 0);
        book.AddSpot(T("Next to the door", "Kraj vrata"), C, A, Ago(41), 118, 132, 104, 8, 0);
        book.AddSpot(T("Under the window", "Ispod prozora"), C, A, Ago(36), 47, 60, 41, 8, 0);
        book.AddNote(T("Washing machine on", "Upaljena perilica"), Ago(9));
        book.PutRoom(null, T("Living room", "Dnevni boravak"), .05, .10, .40, .50);
        book.PutRoom(null, T("Kitchen", "Kuhinja"), .45, .10, .24, .50);
        book.PutRoom(null, T("Bedroom", "Spavaća soba"), .69, .10, .26, .80);
        book.PutRoom(null, T("Study", "Radna soba"), .05, .60, .64, .30);
        book.Place(A, .14, .74); book.Place(B, .38, .24); book.Place(C, .87, .70);
    }

    /// <summary>Fills a history store with the last <paramref name="points"/> samples, <paramref name="stepSec"/> apart.</summary>
    public static void Seed(HistoryStore history, int points = 90, int stepSec = 10)
    {
        var now = DateTime.Now;
        for (int i = points; i >= 1; i--)
            history.Add(now.AddSeconds(-i * stepSec), Devices(-i));
    }
}
