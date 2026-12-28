using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace PowerlineTool.Core;

/// <summary>What an adapter says about itself. <see cref="LedsOn"/> is null when it did not answer that question.</summary>
public record AdapterInfo(string Version, string Chip, string Built, long UptimeSec, bool? LedsOn);

/// <summary>
/// Messages that read details from, or change something on, a Broadcom adapter. Everything here was either captured from tpPLC or
/// documented by the pla-util project, and then checked on a pair of TL-PA7017. See docs/PROTOCOL.md.
/// </summary>
public static class BcmControl
{
    public const byte OpSetKey = 0x18, OpRestart = 0x20, OpInfo = 0x4C, OpSetVar = 0x58, OpAuthorize = 0x10;
    public const byte VarKey = 0x24, VarLedOptions = 0x3F, VarUserOptions = 0x95;

    // Lights off, as tpPLC does it: these user options on, this bit of the LED options off. Read when the adapter starts.
    public const uint LedEnabledBit = 0x10000000;
    public const ushort LedsOffOptions = 0x0047;

    public const int MinPassword = 12, MaxPassword = 64;

    /// <summary>Network ID that belongs to the password "HomePlugAV", which adapters of every brand have when they leave the factory.</summary>
    static readonly byte[] FactoryNid = { 0xB0, 0xF2, 0xE6, 0x95, 0x66, 0x6B, 0x03 };

    public static bool IsFactoryNetwork(string nid)
    {
        if (nid == null || nid.Length != 14) return false;
        byte[] n;
        try { n = Convert.FromHexString(nid); } catch (FormatException) { return false; }
        n[6] &= 0xCF;   // these two bits hold the security level, not the identity
        return n.AsSpan().SequenceEqual(FactoryNid);
    }

    /// <summary>The 16-byte network key for a password, by the HomePlug AV recipe, so the same password also works in tpPLC.</summary>
    public static byte[] KeyFrom(string password)
    {
        var h = SHA256.HashData(Encoding.ASCII.GetBytes(password).Concat(new byte[] { 0x08, 0x85, 0x6D, 0xAF, 0x7C, 0xF5, 0x81, 0x86 }).ToArray());
        for (int i = 1; i < 1000; i++) h = SHA256.HashData(h);
        return h[..16];
    }

    public static bool IsValidPassword(string p) => p != null && p.Length is >= MinPassword and <= MaxPassword && p.All(c => c is >= ' ' and <= '~') && p.Trim() == p;

    /// <summary>Arguments of a Set Key message: key, network ID derived from the key (0), and the level that keeps the Pair button working (0).</summary>
    public static byte[] SetKeyArgs(byte[] key)
    {
        if (key.Length != 16) throw new ArgumentException("A network key has 16 bytes.", nameof(key));
        return key.Concat(new byte[] { 0, 0 }).ToArray();
    }

    public static byte[] SetVarArgs(byte var, byte elementSize, byte[] value)
    {
        int n = value.Length / elementSize;
        return new byte[] { var, 0, elementSize, (byte)n, (byte)(n >> 8) }.Concat(value).ToArray();
    }

    /// <summary>Value of a Get Variable reply with elements of any size (<see cref="BcmProtocol.TryParseVar"/> handles single bytes only).</summary>
    public static bool TryParseValue(byte[] r, out byte[] value)
    {
        value = null;
        if (r == null || r.Length < 26 || r[15] != BcmProtocol.OpGetVar + 1) return false;
        int len = r[23] * (r[24] | r[25] << 8);
        if (len == 0 || 26 + len > r.Length) return false;
        value = r[26..(26 + len)];
        return true;
    }

    /// <summary>A Set or Restart reply carries one status byte; zero means it was accepted.</summary>
    public static bool Accepted(byte[] r) => r != null && r.Length >= 24 && r[23] == 0;

    public static AdapterInfo ParseInfo(byte[] r)
    {
        const int start = 23, counters = start + 24;
        if (r == null || r.Length <= counters || r[15] != OpInfo + 1) return null;
        int o = counters + 1 + r[counters] * 5;                        // a list of small code blocks, 5 bytes each
        if (o + 5 > r.Length) return null;
        long uptime = BinaryPrimitives.ReadUInt32LittleEndian(r.AsSpan(o));
        int len = r[o + 4]; o += 5;
        if (o + len + 4 > r.Length) return null;
        var text = Encoding.ASCII.GetString(r, o, len); o += len;
        var built = Regex.Match(text, @"Compiled on \w+ (\w+) +(\d+) [\d:]+ \w+ (\d{4})", RegexOptions.IgnoreCase);
        return new AdapterInfo($"{r[o + 2]}.{r[o + 1]}.{r[o]}", Regex.Match(text, @"BCM9?(\d{5})") is { Success: true } m ? "BCM" + m.Groups[1].Value : "",
            built.Success ? $"{built.Groups[2].Value} {built.Groups[1].Value} {built.Groups[3].Value}" : "", uptime, null);
    }

    /// <summary>Frames that carry a network key or device password are blanked before a capture is written to disk.</summary>
    public static byte[] Redact(byte[] frame)
    {
        if (frame.Length < 26 || frame[12] != 0x89 || frame[13] != 0x12) return frame;
        int from = frame[15] switch
        {
            OpSetKey or OpAuthorize => 23,
            // Keys are 16 single bytes; device passwords come in four pieces of one 4-byte element, like some harmless values.
            BcmProtocol.OpGetVar + 1 when (frame[23] == 1 && frame[24] == 16) || frame[23] == 4 => 26,
            _ => -1,
        };
        if (from < 0) return frame;
        var copy = (byte[])frame.Clone();
        Array.Clear(copy, from, copy.Length - from);
        return copy;
    }
}
