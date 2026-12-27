namespace PowerlineTool.Core;

static class SafeFile
{
    /// <summary>Writes next to the target and swaps it in, so a crash half way never leaves a truncated file behind.</summary>
    public static void WriteAllText(string path, string text)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var tmp = path + ".tmp";
        File.WriteAllText(tmp, text);
        File.Move(tmp, path, true);
    }
}
