using System.Buffers.Binary;
using System.Text;

namespace PowerlineTool.Core;

/// <summary>Pretends to be the adapters of <see cref="DemoData"/> for the messages that read details or change something.</summary>
public sealed class DemoAdapters : IBcmPort
{
    readonly Dictionary<string, Dictionary<byte, byte[]>> vars = new();
    readonly Dictionary<string, DateTime> started = new();
    /// <summary>Real time passes only as far as this allows; tests set it to 0.</summary>
    public int MaxWaitMs { get; set; } = 800;

    public List<string> Present() => DemoData.Devices(0).Select(d => d.Mac).ToList();
    public void Wait(int ms) => Thread.Sleep(Math.Min(ms, MaxWaitMs));

    public byte[] Ask(string mac, byte op, byte[] args, int timeoutMs = 800, int retries = 3)
    {
        if (!vars.TryGetValue(mac, out var v))
            vars[mac] = v = new() { [BcmControl.VarKey] = new byte[16], [BcmControl.VarLedOptions] = new byte[] { 2, 0xA0, 1, 0x12 }, [BcmControl.VarUserOptions] = new byte[2] };
        if (!started.ContainsKey(mac)) started[mac] = DateTime.Now.AddHours(-31);
        switch (op)
        {
            case BcmProtocol.OpGetVar:
                if (!v.TryGetValue(args[0], out var value)) return null;
                int size = value.Length == 16 ? 1 : value.Length;
                return Reply(op, new[] { (byte)size, (byte)(value.Length / size), (byte)0 }.Concat(value).ToArray());
            case BcmControl.OpSetVar: v[args[0]] = args[5..]; break;
            case BcmControl.OpSetKey: v[BcmControl.VarKey] = args[..16]; break;
            case BcmControl.OpRestart: started[mac] = DateTime.Now; break;
            case BcmControl.OpInfo:
                var text = Encoding.ASCII.GetBytes("Version 3.2.4 - compiled on Mon Jul 16 16:58:23 CEST 2018 by demo (-DBCM960355)");
                var up = new byte[4]; BinaryPrimitives.WriteUInt32LittleEndian(up, (uint)(DateTime.Now - started[mac]).TotalSeconds);
                return Reply(op, new byte[25].Concat(up).Append((byte)text.Length).Concat(text).Concat(new byte[] { 4, 2, 3, 0 }).ToArray());
        }
        return Reply(op, new byte[] { 0 });
    }

    static byte[] Reply(byte op, byte[] body) => BcmProtocol.Frame(new byte[6], new byte[6], BcmProtocol.Body((byte)(op + 1), 1, body));
}
