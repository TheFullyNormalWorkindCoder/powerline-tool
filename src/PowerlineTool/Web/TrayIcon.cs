using System.Drawing.Text;
using System.Runtime.InteropServices;

namespace PowerlineTool.Web;

/// <summary>Swaps the tray picture between the app icon and the slowest link's speed drawn as a number.</summary>
sealed class TrayIcon : IDisposable
{
    readonly NotifyIcon tray;
    readonly Icon plain;
    Icon drawn;
    (int Mbps, bool Low)? shown;

    public TrayIcon(NotifyIcon tray, Icon plain) { this.tray = tray; this.plain = plain; tray.Icon = plain; }

    public void Show(int? mbps, int warnBelow)
    {
        (int, bool)? want = mbps is { } m ? (Math.Min(m, 999), m < warnBelow) : null;
        if (want == shown) return;
        shown = want;
        var old = drawn;
        drawn = want is { } w ? Draw(w.Item1, w.Item2) : null;
        tray.Icon = drawn ?? plain;
        Release(old);
    }

    static Icon Draw(int value, bool low)
    {
        using var bmp = new Bitmap(32, 32);
        using (var g = Graphics.FromImage(bmp))
        {
            g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            using var back = new SolidBrush(low ? Color.FromArgb(0xB3, 0x2A, 0x1F) : Color.FromArgb(0x2B, 0x30, 0x34));
            g.FillRectangle(back, 0, 0, 32, 32);
            var text = value.ToString();
            using var font = new Font("Bahnschrift SemiBold Condensed", text.Length > 2 ? 20 : 25, FontStyle.Regular, GraphicsUnit.Pixel);
            using var fmt = new StringFormat(StringFormat.GenericTypographic) { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };
            g.DrawString(text, font, Brushes.White, new RectangleF(0, 1, 32, 32), fmt);
        }
        return Icon.FromHandle(bmp.GetHicon());
    }

    // Icon.FromHandle does not own its handle, so it has to be destroyed by hand.
    static void Release(Icon icon)
    {
        if (icon == null) return;
        var h = icon.Handle;
        icon.Dispose();
        DestroyIcon(h);
    }

    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr handle);

    public void Dispose() => Release(drawn);
}
