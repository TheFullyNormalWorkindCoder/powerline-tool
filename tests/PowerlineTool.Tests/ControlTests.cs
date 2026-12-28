using System.Buffers.Binary;
using PowerlineTool.Core;
using Xunit;

namespace PowerlineTool.Tests;

public class ControlTests
{
    const string A = "AA:BB:CC:00:00:01", B = "AA:BB:CC:00:00:02", C = "AA:BB:CC:00:00:03";

    /// <summary>Adapters that behave like the real ones: one with another key than the local adapter can no longer be reached.</summary>
    class FakeNet : IBcmPort
    {
        public readonly Dictionary<string, byte[]> Key = new();
        public readonly Dictionary<string, byte[]> Led = new(), User = new();
        public readonly List<string> Writes = new();
        public readonly HashSet<string> Dead = new(), Refuses = new(), LosesReply = new(), NeverReturns = new();
        readonly HashSet<string> gone = new();
        public readonly string Local;

        public FakeNet(string local, params string[] others)
        {
            Local = local;
            foreach (var m in others.Prepend(local)) { Key[m] = new byte[16]; Led[m] = new byte[] { 2, 0xA0, 1, 0x12 }; User[m] = new byte[2]; }
        }

        bool Reachable(string m) => Key.ContainsKey(m) && !Dead.Contains(m) && !gone.Contains(m) && (m == Local || Key[m].SequenceEqual(Key[Local]));
        public List<string> Present() => Key.Keys.Where(Reachable).ToList();
        public void Wait(int ms) { }

        static byte[] Reply(byte op, params byte[] body) => BcmProtocol.Frame(new byte[6], new byte[6], BcmProtocol.Body((byte)(op + 1), 1, body));

        public byte[] Ask(string mac, byte op, byte[] args, int timeoutMs = 800, int retries = 3)
        {
            if (!Reachable(mac)) return null;
            if (op == BcmProtocol.OpGetVar)
            {
                var v = args[0] switch { BcmControl.VarKey => Key[mac], BcmControl.VarLedOptions => Led[mac], BcmControl.VarUserOptions => User[mac], _ => null };
                if (v == null) return null;
                int size = v.Length == 16 ? 1 : v.Length;
                return Reply(op, new[] { (byte)size, (byte)(v.Length / size), (byte)0 }.Concat(v).ToArray());
            }
            if (Refuses.Contains(mac)) return Reply(op, 1);
            Writes.Add($"{mac[^1]}:{op:X2}");
            if (op == BcmControl.OpSetKey) Key[mac] = args[..16];
            if (op == BcmControl.OpSetVar) (args[0] == BcmControl.VarLedOptions ? Led : User)[mac] = args[5..];
            if (op == BcmControl.OpRestart && NeverReturns.Contains(mac)) gone.Add(mac);
            return LosesReply.Contains(mac) ? null : Reply(op, 0);
        }
    }

    static readonly byte[] NewKey = BcmControl.KeyFrom("correct horse battery");

    [Fact]
    public void Key_derivation_matches_the_published_default()
    {
        // "HomePlugAV" and its key are public: every adapter ships with them.
        Assert.Equal("50D3E4933F855B7040784DF815AA8DB7", Convert.ToHexString(BcmControl.KeyFrom("HomePlugAV")));
    }

    [Theory]
    [InlineData("B0F2E695666B03", true)]
    [InlineData("B0F2E695666B13", true)]     // same network, other security level
    [InlineData("B0F2E695666B04", false)]
    [InlineData("00112233445566", false)]
    [InlineData("", false)]
    [InlineData("not hex at all", false)]
    [InlineData(null, false)]
    public void Recognizes_the_factory_network(string nid, bool factory) => Assert.Equal(factory, BcmControl.IsFactoryNetwork(nid));

    [Theory]
    [InlineData("elevenchars", false)]
    [InlineData("twelve chars", true)]
    [InlineData("šifra sa kvačicama", false)]
    [InlineData(" leading space here", false)]
    [InlineData("tab\tinside password", false)]
    [InlineData(null, false)]
    public void Checks_passwords(string p, bool ok) => Assert.Equal(ok, BcmControl.IsValidPassword(p));

    [Fact]
    public void Password_length_has_an_upper_limit()
    {
        Assert.True(BcmControl.IsValidPassword(new string('x', 64)));
        Assert.False(BcmControl.IsValidPassword(new string('x', 65)));
    }

    [Fact]
    public void Messages_look_like_the_ones_tpPLC_sends()
    {
        Assert.Equal("3F0004010002A00102", Convert.ToHexString(BcmControl.SetVarArgs(0x3F, 4, new byte[] { 2, 0xA0, 1, 2 })));
        Assert.Equal("95000201004700", Convert.ToHexString(BcmControl.SetVarArgs(0x95, 2, new byte[] { 0x47, 0 })));
        Assert.Equal(18, BcmControl.SetKeyArgs(new byte[16]).Length);
        Assert.Throws<ArgumentException>(() => BcmControl.SetKeyArgs(new byte[15]));
    }

    [Fact]
    public void Reads_the_details_of_a_real_reply()
    {
        // From a TL-PA7017, text shortened.
        var text = System.Text.Encoding.ASCII.GetBytes("Version 3.2.4 (svn 14077) - compiled on Mon Jul 16 16:58:23 CEST 2018 by client (-DRELEASE_BCM960355)");
        var body = Convert.FromHexString("C0047F410500F080FD3600007F014C40C1360000C13600000A" + string.Concat(Enumerable.Repeat("01BB2C0000", 10)) + "70020000")
            .Append((byte)text.Length).Concat(text).Concat(Convert.FromHexString("04020300110000001720C2000101")).ToArray();
        var frame = BcmProtocol.Frame(new byte[6], new byte[6], BcmProtocol.Body(0x4D, 1, body));
        Assert.Equal(new AdapterInfo("3.2.4", "BCM60355", "16 Jul 2018", 624, null), BcmControl.ParseInfo(frame));
        for (int n = 0; n < frame.Length; n++) BcmControl.ParseInfo(frame[..n]);   // a cut-off reply must not throw
        Assert.Null(BcmControl.ParseInfo(null));
    }

    [Fact]
    public void Lights_off_and_on_touch_only_their_own_bits_and_restart()
    {
        var net = new FakeNet(A, B); net.User[B] = new byte[] { 0, 0x80 };
        var c = new AdapterControl(net);
        Assert.True(c.SetLeds(new[] { A, B }, A, false).Ok);
        Assert.Equal(new byte[] { 2, 0xA0, 1, 2 }, net.Led[B]); Assert.Equal(new byte[] { 0x47, 0x80 }, net.User[B]);
        Assert.Equal(new[] { "2:58", "2:58", "2:20", "1:58", "1:58", "1:20" }, net.Writes);   // the local one last
        Assert.True(c.SetLeds(new[] { A, B }, A, true).Ok);
        Assert.Equal(new byte[] { 2, 0xA0, 1, 0x12 }, net.Led[B]); Assert.Equal(new byte[] { 0, 0x80 }, net.User[B]);
        net.Writes.Clear();
        Assert.True(c.SetLeds(new[] { A, B }, A, true).Ok);
        Assert.Empty(net.Writes);   // already on: no pointless restart
    }

    [Fact]
    public void Restart_reports_refusals_and_adapters_that_stay_away()
    {
        var net = new FakeNet(A, B, C); net.Refuses.Add(B); net.NeverReturns.Add(C);
        var r = new AdapterControl(net).Restart(new[] { A, B, C }, A);
        Assert.Equal(new[] { A }, r.Done); Assert.Equal(new[] { B }, r.Failed); Assert.Equal(new[] { C }, r.Missing);
    }

    [Fact]
    public void New_password_goes_to_the_far_adapters_first()
    {
        var net = new FakeNet(A, B, C);
        var r = new AdapterControl(net).SetKey(new[] { A, B, C }, A, NewKey);
        Assert.True(r.Ok); Assert.Equal(3, r.Done.Count);
        Assert.All(net.Key.Values, k => Assert.Equal(NewKey, k));
        Assert.Equal("1:18", net.Writes[^1]);
    }

    [Fact]
    public void Password_change_does_not_start_when_somebody_is_silent()
    {
        var net = new FakeNet(A, B, C); net.Dead.Add(C);
        var r = new AdapterControl(net).SetKey(new[] { A, B, C }, A, NewKey);
        Assert.Equal(new[] { C }, r.Failed); Assert.Empty(r.Done); Assert.Empty(net.Writes);
    }

    [Fact]
    public void Local_adapter_keeps_the_old_password_when_nobody_else_took_the_new_one()
    {
        var net = new FakeNet(A, B); net.Refuses.Add(B);
        var r = new AdapterControl(net).SetKey(new[] { A, B }, A, NewKey);
        Assert.Empty(r.Done); Assert.Equal(new byte[16], net.Key[A]);
    }

    [Fact]
    public void Local_adapter_follows_when_only_some_changed()
    {
        var net = new FakeNet(A, B, C); net.Refuses.Add(C);
        var r = new AdapterControl(net).SetKey(new[] { A, B, C }, A, NewKey);
        Assert.Equal(new[] { B, A }, r.Done); Assert.Equal(new[] { C }, r.Failed); Assert.Equal(NewKey, net.Key[A]);
    }

    [Fact]
    public void A_lost_answer_does_not_look_like_a_failed_change()
    {
        var net = new FakeNet(A, B); net.LosesReply.Add(B);
        Assert.True(new AdapterControl(net).SetKey(new[] { A, B }, A, NewKey).Ok);
    }

    static PlcDevice Dev(string mac, bool local = false) => new() { Mac = mac, IsLocal = local, Controllable = true };

    [Fact]
    public void Pairing_follows_the_cable()
    {
        var net = new FakeNet(C); var control = new AdapterControl(net); var p = new Pairing(A, NewKey, DateTime.Now);
        p.Seen(new[] { Dev(A, true), Dev(B) }); Assert.Equal(PairStep.Swap, p.Step);
        Assert.False(p.Write(control)); Assert.Empty(net.Writes);                       // nothing at the cable yet
        p.Seen(new[] { Dev(B) }); Assert.Equal(PairStep.Swap, p.Step);                  // heard over the mains only: not ours to change
        p.Seen(new[] { Dev(C, true) }); Assert.Equal((PairStep.Found, C), (p.Step, p.Mac));
        p.Seen(Array.Empty<PlcDevice>()); Assert.Equal(PairStep.Swap, p.Step);          // unplugged again
        p.Seen(new[] { Dev(C, true) });
        Assert.True(p.Write(control)); Assert.Equal(NewKey, net.Key[C]); Assert.Equal(PairStep.Back, p.Step);
        p.Seen(new[] { Dev(A, true) }); Assert.Equal(PairStep.Back, p.Step);
        p.Seen(new[] { Dev(A, true), Dev(C) }); Assert.Equal(PairStep.Done, p.Step);
    }

    [Fact]
    public void Captures_do_not_contain_keys()
    {
        byte[] F(byte op, params byte[] body) => BcmProtocol.Frame(new byte[6], new byte[6], BcmProtocol.Body(op, 1, body));
        var secret = Enumerable.Repeat((byte)0xEE, 16).ToArray();
        Assert.DoesNotContain((byte)0xEE, BcmControl.Redact(F(0x18, secret)));
        Assert.DoesNotContain((byte)0xEE, BcmControl.Redact(F(0x10, secret)));
        Assert.DoesNotContain((byte)0xEE, BcmControl.Redact(F(0x5D, new byte[] { 1, 16, 0 }.Concat(secret).ToArray())));
        Assert.DoesNotContain((byte)0xEE, BcmControl.Redact(F(0x5D, 4, 1, 0, 0xEE, 0xEE, 0xEE, 0xEE)));
        var harmless = F(0x5D, 1, 7, 0, 1, 2, 3, 4, 5, 6, 7);
        Assert.Same(harmless, BcmControl.Redact(harmless));
    }

    [Fact]
    public void Demo_adapters_can_be_controlled_too()
    {
        var c = new AdapterControl(new DemoAdapters { MaxWaitMs = 0 }); var macs = DemoData.Devices(0).Select(d => d.Mac).ToList();
        Assert.Equal(new AdapterInfo("3.2.4", "BCM60355", "16 Jul 2018", 31 * 3600, true), c.Info(macs[0]));
        Assert.True(c.SetLeds(macs, macs[0], false).Ok); Assert.False(c.Info(macs[1])!.LedsOn);
        Assert.True(c.SetKey(macs, macs[0], NewKey).Ok);
    }

    [Fact]
    public async Task Nothing_scans_while_adapters_are_being_changed()
    {
        var coord = new ScanCoordinator(new Settings(), () => new ScanResult());
        var release = new ManualResetEventSlim();
        var job = coord.ExclusiveAsync(() => { release.Wait(); return 7; });
        Assert.Null(await coord.ScanAsync());
        release.Set();
        Assert.Equal(7, await job);
        Assert.NotNull(await coord.ScanAsync());
        await Assert.ThrowsAsync<InvalidOperationException>(() => coord.ExclusiveAsync<int>(() => throw new InvalidOperationException()));
        Assert.False(coord.Scanning);
    }
}
