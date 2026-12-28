using System.Buffers.Binary;

namespace PowerlineTool.Core;

/// <summary>The few things <see cref="AdapterControl"/> needs from the network, so it can be tested without one.</summary>
public interface IBcmPort
{
    /// <summary>One request to one adapter; null when it did not answer.</summary>
    byte[] Ask(string mac, byte op, byte[] args, int timeoutMs = 800, int retries = 3);
    /// <summary>Addresses of all adapters that answer right now. The one at this computer comes first.</summary>
    List<string> Present();
    void Wait(int ms);
}

/// <summary>Talks through one network card. Opens it anew for every call: restarting the adapter next to the computer also drops the cable link.</summary>
public sealed class NicPort : IBcmPort
{
    readonly string nic; readonly Action<string> log;
    public NicPort(string nic, Action<string> log) { this.nic = nic; this.log = log; }

    T With<T>(Func<NicSession, T> use, T none)
    {
        try
        {
            var n = Scanner.ListNics().FirstOrDefault(n => n.Name == nic);
            if (n == null) return none;
            using var s = new NicSession(n.Device, n.Name, n.Mac) { Log = log };
            return use(s);
        }
        catch (SharpPcap.PcapException) { return none; }   // the card is going down or coming up
    }

    public byte[] Ask(string mac, byte op, byte[] args, int timeoutMs, int retries) => With(s =>
    {
        byte id = (byte)Random.Shared.Next(1, 255);
        return s.BcmRequest(MacUtil.Parse(mac), BcmProtocol.Body(op, id, args), (byte)(op + 1), id, timeoutMs, retries).FirstOrDefault();
    }, null);

    public List<string> Present() => With(s => s.BcmRequest(NicSession.Broadcast, BcmProtocol.Hello, BcmProtocol.OpHello + 1, null, 900, 1, multi: true)
        .OrderBy(r => r[23]).Select(r => MacUtil.Format(r[6..12])).ToList(), new List<string>());

    public void Wait(int ms) => Thread.Sleep(ms);
}

/// <param name="Done">Adapters that did what was asked.</param>
/// <param name="Failed">Adapters that refused or did not answer; nothing changed on them.</param>
/// <param name="Missing">Adapters that accepted, but did not come back in time.</param>
public record ControlResult(List<string> Done, List<string> Failed, List<string> Missing)
{
    public bool Ok => Failed.Count == 0 && Missing.Count == 0;
}

/// <summary>
/// Restart, lights and network password. The order matters: the adapter at this computer always goes last, because the others
/// are reached through it.
/// </summary>
public class AdapterControl
{
    readonly IBcmPort port;
    public AdapterControl(IBcmPort port) => this.port = port;

    /// <summary>How long an adapter may take to start and find its partners again.</summary>
    public int BackWithinMs { get; set; } = 45000;
    const int PollMs = 1000;

    byte[] Read(string mac, byte var) => BcmControl.TryParseValue(port.Ask(mac, BcmProtocol.OpGetVar, new byte[] { var, 0 }), out var v) ? v : null;

    public byte[] ReadKey(string mac) => Read(mac, BcmControl.VarKey) is { Length: 16 } k ? k : null;

    public AdapterInfo Info(string mac)
    {
        var info = BcmControl.ParseInfo(port.Ask(mac, BcmControl.OpInfo, Array.Empty<byte>()));
        return info == null ? null : info with { LedsOn = LedsOn(mac) };
    }

    bool? LedsOn(string mac) => Read(mac, BcmControl.VarLedOptions) is { Length: 4 } v ? (BinaryPrimitives.ReadUInt32LittleEndian(v) & BcmControl.LedEnabledBit) != 0 : null;

    /// <summary>Not repeated when the answer gets lost, so that an adapter is not restarted twice.</summary>
    bool RestartOne(string mac) => BcmControl.Accepted(port.Ask(mac, BcmControl.OpRestart, Array.Empty<byte>(), 1500, 1));

    static List<string> LocalLast(IEnumerable<string> macs, string local) => macs.Distinct().OrderBy(m => m == local).ToList();

    public ControlResult Restart(IEnumerable<string> macs, string local)
    {
        var others = port.Present();
        List<string> ok = new(), failed = new();
        foreach (var m in LocalLast(macs, local)) (RestartOne(m) ? ok : failed).Add(m);
        var missing = ok.Count == 0 ? new List<string>() : AwaitBack(ok.Union(others));
        return new ControlResult(ok.Except(missing).ToList(), failed, missing);
    }

    /// <summary>The adapter reads its light settings only while starting, so this restarts it. tpPLC does the same.</summary>
    public ControlResult SetLeds(IEnumerable<string> macs, string local, bool on)
    {
        var others = port.Present();
        List<string> ok = new(), failed = new(), restarted = new();
        foreach (var m in LocalLast(macs, local))
        {
            if (LedsOn(m) == on) { ok.Add(m); continue; }
            if (WriteLeds(m, on) && RestartOne(m)) restarted.Add(m); else failed.Add(m);
        }
        var missing = restarted.Count == 0 ? new List<string>() : AwaitBack(restarted.Union(others));
        foreach (var m in restarted.Except(missing)) (LedsOn(m) == on ? ok : failed).Add(m);
        return new ControlResult(ok, failed, missing);
    }

    bool WriteLeds(string mac, bool on)
    {
        var user = Read(mac, BcmControl.VarUserOptions); var led = Read(mac, BcmControl.VarLedOptions);
        if (user is not { Length: 2 } || led is not { Length: 4 }) return false;   // not the layout we know: leave it alone
        ushort u = BinaryPrimitives.ReadUInt16LittleEndian(user); uint l = BinaryPrimitives.ReadUInt32LittleEndian(led);
        BinaryPrimitives.WriteUInt16LittleEndian(user, on ? (ushort)(u & ~BcmControl.LedsOffOptions) : (ushort)(u | BcmControl.LedsOffOptions));
        BinaryPrimitives.WriteUInt32LittleEndian(led, on ? l | BcmControl.LedEnabledBit : l & ~BcmControl.LedEnabledBit);
        return BcmControl.Accepted(port.Ask(mac, BcmControl.OpSetVar, BcmControl.SetVarArgs(BcmControl.VarUserOptions, 2, user)))
            && BcmControl.Accepted(port.Ask(mac, BcmControl.OpSetVar, BcmControl.SetVarArgs(BcmControl.VarLedOptions, 4, led)));
    }

    /// <summary>
    /// Gives every adapter the same new key. Stops before changing anything unless all of them answer first. An adapter with the new
    /// key can no longer be reached until the one at this computer has it too, so once one has changed, the rest must follow.
    /// </summary>
    public ControlResult SetKey(IEnumerable<string> macs, string local, byte[] key)
    {
        var all = LocalLast(macs, local);
        var silent = all.Where(m => ReadKey(m) == null).ToList();
        if (silent.Count > 0) return new ControlResult(new(), silent, new());

        List<string> ok = new(), failed = new();
        foreach (var m in all)
        {
            if (m == local && ok.Count == 0 && all.Count > 1) { failed.Add(m); break; }   // nobody else changed: stay with them
            (WriteKey(m, key) ? ok : failed).Add(m);
        }
        var missing = ok.Count == 0 ? new List<string>() : AwaitBack(ok);
        return new ControlResult(ok.Except(missing).ToList(), failed, missing);
    }

    public bool WriteKey(string mac, byte[] key)
    {
        if (BcmControl.Accepted(port.Ask(mac, BcmControl.OpSetKey, BcmControl.SetKeyArgs(key), 1500, 2))) return true;
        // The answer can get lost because the adapter has already moved to the new network. If it still talks to us, look; if not, it has moved.
        port.Wait(500);
        return ReadKey(mac) is not { } now || now.AsSpan().SequenceEqual(key);
    }

    /// <summary>Waits until all of them answer again and returns those that did not.</summary>
    List<string> AwaitBack(IEnumerable<string> macs)
    {
        var want = macs.ToList(); var missing = want;
        port.Wait(2500);   // they still answer for a moment after accepting a restart
        for (int waited = 2500; waited < BackWithinMs; waited += PollMs)
        {
            var here = port.Present();
            missing = want.Except(here).ToList();
            if (missing.Count == 0) break;
            port.Wait(PollMs);
        }
        return missing;
    }
}

public enum PairStep { Swap, Found, Back, Done }

/// <summary>
/// Adding an adapter with the cable: remember this network's key, let the user plug the cable into the new adapter, write the key
/// there, and wait for the two to find each other. The key stays in memory and only until this object is dropped.
/// </summary>
public class Pairing
{
    readonly byte[] key; readonly string home;
    public PairStep Step { get; private set; } = PairStep.Swap;
    public string Mac { get; private set; } = "";
    public DateTime Started { get; }

    public Pairing(string home, byte[] key, DateTime now) { this.home = home; this.key = key; Started = now; }

    /// <param name="scan">Adapters from the latest scan only, not remembered ones.</param>
    public void Seen(IReadOnlyCollection<PlcDevice> scan)
    {
        var here = scan.FirstOrDefault(d => d.IsLocal && d.Controllable);
        switch (Step)
        {
            case PairStep.Swap or PairStep.Found:
                if (here != null && here.Mac != home) { Step = PairStep.Found; Mac = here.Mac; }
                else { Step = PairStep.Swap; Mac = ""; }
                break;
            case PairStep.Back:
                if (scan.Any(d => d.Mac == home) && scan.Any(d => d.Mac == Mac)) Step = PairStep.Done;
                break;
        }
    }

    /// <summary>Only ever writes to the adapter found at the end of the cable, never to one heard over the mains: that could be a neighbour's.</summary>
    public bool Write(AdapterControl control)
    {
        if (Step != PairStep.Found || !control.WriteKey(Mac, key)) return false;
        Step = PairStep.Back;
        return true;
    }
}
