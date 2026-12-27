using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace PowerlineTool.Core;

/// <summary>Result of pinging the router: how quickly and how reliably the whole path behaves, not just the powerline part.</summary>
public record RouterReport(string Router, string Via, bool Wired, int Sent, int Lost, double AvgMs, double WorstMs, double JitterMs)
{
    /// <param name="times">Round-trip times in ms, null for a ping that got no answer, in the order they were sent.</param>
    public static RouterReport From(string router, string via, bool wired, IReadOnlyList<long?> times)
    {
        var ok = times.Where(t => t.HasValue).Select(t => (double)t.Value).ToList();
        double jitter = ok.Count < 2 ? 0 : ok.Zip(ok.Skip(1), (a, b) => Math.Abs(a - b)).Average();
        return new(router, via, wired, times.Count, times.Count - ok.Count,
                   ok.Count == 0 ? 0 : Math.Round(ok.Average(), 1), ok.Count == 0 ? 0 : ok.Max(), Math.Round(jitter, 1));
    }
}

/// <summary>Pings the default gateway. Runs only when the user asks; nothing leaves the local network.</summary>
public static class RouterCheck
{
    /// <summary>The router, preferring the one behind the wired cards the powerline scan uses.</summary>
    public static IPAddress FindRouter(IReadOnlyCollection<string> preferredNics)
    {
        IPAddress GatewayOf(NetworkInterface n) => n.GetIPProperties().GatewayAddresses.Select(g => g.Address)
            .FirstOrDefault(a => a.AddressFamily == AddressFamily.InterNetwork && !a.Equals(IPAddress.Any));
        return NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback)
            .OrderByDescending(n => preferredNics.Contains(n.Name))
            .Select(GatewayOf).FirstOrDefault(a => a != null);
    }

    /// <summary>The card Windows really uses to reach an address. With Wi-Fi on as well, that may not be the cable.</summary>
    static NetworkInterface RouteTo(IPAddress target)
    {
        try
        {
            using var s = new Socket(AddressFamily.InterNetwork, SocketType.Dgram, ProtocolType.Udp);
            s.Connect(target, 9);   // UDP connect only picks a route, it sends nothing
            var local = ((IPEndPoint)s.LocalEndPoint!).Address;
            return NetworkInterface.GetAllNetworkInterfaces().FirstOrDefault(n => n.GetIPProperties().UnicastAddresses.Any(u => u.Address.Equals(local)));
        }
        catch (SocketException) { return null; }
    }

    /// <summary>Returns null when there is no router to ask.</summary>
    public static async Task<RouterReport> RunAsync(IReadOnlyCollection<string> preferredNics, int count = 20, int pauseMs = 150)
    {
        var router = FindRouter(preferredNics);
        if (router == null) return null;
        var via = RouteTo(router);
        var times = new List<long?>();
        using var ping = new Ping();
        for (int i = 0; i < count; i++)
        {
            try
            {
                var r = await ping.SendPingAsync(router, 1000);
                times.Add(r.Status == IPStatus.Success ? r.RoundtripTime : null);
            }
            catch (PingException) { times.Add(null); }
            if (i < count - 1) await Task.Delay(pauseMs);
        }
        return RouterReport.From(router.ToString(), via?.Name ?? "", via?.NetworkInterfaceType == NetworkInterfaceType.Ethernet, times);
    }
}
