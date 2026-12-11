namespace DeskPip;

// Each occupied tile records the tight bounding rectangle of its changed pixels,
// relative to the tile. Right and bottom are exclusive. Empty tiles are zero.
internal sealed record PixelDamage(int width, int height, int tile, byte[] bounds)
{
    internal const int Side = 32;

    // Level inference needs exact dirty bounds. The spider's home instead
    // tracks visible scene changes, ignoring low-level compositor flicker.
    internal static double SceneFraction(byte[] baseline, byte[] current, Size size, int stride)
    {
        int weight=0,samples=0;
        for(int y=2;y<size.Height;y+=6)
        for(int x=2;x<size.Width;x+=6)
        {
            int i=y*stride+x*3;
            int contrast=Math.Max(Math.Abs(current[i]-baseline[i]),
                Math.Max(Math.Abs(current[i+1]-baseline[i+1]),Math.Abs(current[i+2]-baseline[i+2])));
            weight+=contrast>=40?5:contrast>=16?1:0;
            samples++;
        }
        return weight/(5.0*Math.Max(1,samples));
    }

    internal static PixelDamage Compare(byte[] baseline, byte[] current, Size size, int stride, out int changedSpan)
    {
        int columns = (size.Width + Side - 1) / Side;
        var bounds = new byte[columns * ((size.Height + Side - 1) / Side) * 4];
        changedSpan = 0;
        for (int y = 0; y < size.Height; y++)
        {
            var a = baseline.AsSpan(y * stride, size.Width * 3);
            var b = current.AsSpan(y * stride, size.Width * 3);
            if (a.SequenceEqual(b)) continue;
            for (int x = 0; x < size.Width; x += Side)
            {
                int bytes = Math.Min(Side, size.Width - x) * 3;
                var before = a.Slice(x * 3, bytes);
                var after = b.Slice(x * 3, bytes);
                int first = before.CommonPrefixLength(after);
                if (first == bytes) continue;
                int last = bytes - 1;
                while (before[last] == after[last]) last--;
                int left = first / 3, right = last / 3 + 1, row = y % Side;
                changedSpan += right - left;
                int i = ((y / Side) * columns + x / Side) * 4;
                if (bounds[i+3] == 0)
                {
                    bounds[i] = (byte)left;
                    bounds[i+1] = (byte)row;
                }
                else bounds[i] = (byte)Math.Min(bounds[i], left);
                bounds[i+2] = (byte)Math.Max(bounds[i+2], right);
                bounds[i+3] = (byte)(row + 1);
            }
        }
        return new(size.Width, size.Height, Side, bounds);
    }
}
