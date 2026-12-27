using System.Globalization;

namespace PowerlineTool.Core;

/// <summary>A daily span during which notifications stay silent. It may cross midnight ("22:00" to "07:00").</summary>
public static class QuietHours
{
    public static bool TryParse(string s, out TimeOnly time) =>
        TimeOnly.TryParseExact(s, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out time);

    public static bool Contains(string from, string to, TimeOnly now)
    {
        if (!TryParse(from, out var a) || !TryParse(to, out var b) || a == b) return false;
        return a < b ? now >= a && now < b : now >= a || now < b;
    }
}
