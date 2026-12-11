using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace DeskPip;

// Snips see the real windows. Only the level scanner substitutes last-seen
// background pixels where the sprite atlas or coin paint is present.
internal sealed class ScannerMask
{
    private static readonly System.Diagnostics.Stopwatch clock=System.Diagnostics.Stopwatch.StartNew();
    private enum Paint { Sprite, Coin, Map, Fly }
    private readonly record struct Footprint(Rectangle Bounds, Paint Ink);
    private readonly object sync = new();
    private Rectangle sprite,fly;
    private Rectangle[] coins = [], map = [];
    private readonly Queue<(long Until, Footprint Region)> recent = new();
    private long? scanStart;
    private Rectangle previousArea;
    private byte[] previous = [], current = [];

    // The capture pipeline has one outstanding scan. This buffer remains valid
    // until the companion acknowledges that scan and the next capture begins.
    internal byte[] CleanPixels => previous;
    internal int CleanStride { get; private set; }
    internal long SpritePixels { get; private set; }
    internal long MapPixels { get; private set; }
    internal long CoinPixels { get; private set; }

    internal void Sprite(Rectangle next)
    {
        lock (sync)
        {
            if (sprite == next) return;
            Retire(sprite, Paint.Sprite);
            sprite = next;
        }
    }

    internal void Fly(Rectangle next)
    {
        lock(sync)
        {
            if(fly==next)return;
            Retire(fly,Paint.Fly);
            fly=next;
        }
    }

    internal void Coins(Rectangle[] next)
    {
        lock (sync)
        {
            foreach (var old in coins) Retire(old, Paint.Coin);
            coins = next;
        }
    }

    internal void Map(Rectangle[] next)
    {
        lock (sync)
        {
            var retained = next.ToHashSet();
            foreach (var old in map) if (!retained.Contains(old)) Retire(old, Paint.Map);
            map = next;
        }
    }

    private static readonly HashSet<int> MapColors = new(MapLayer.Palette);
    private void Retire(Rectangle bounds, Paint ink)
    {
        var now = clock.ElapsedMilliseconds;
        long oldest = (scanStart ?? now) - 150;
        while (recent.Count!=0 && recent.Peek().Until < oldest) recent.Dequeue();
        if (!bounds.IsEmpty) recent.Enqueue((now, new(bounds, ink)));
    }

    internal void Begin()
    {
        lock (sync) scanStart = clock.ElapsedMilliseconds;
    }

    internal void End()
    {
        lock (sync) scanStart = null;
    }

    // The detector reads the already-cleaned BGR rows. A negative DIB height
    // stores the same top-down orientation as the capture and avoids a second
    // bitmap writeback and GDI+ encoding pass.
    internal void SaveCapture(string path,Rectangle crop)
    {
        const int headerSize=54;
        var rowBytes=crop.Width*3;
        var stride=(rowBytes+3)&~3;
        using var file=new BinaryWriter(File.Create(path));
        file.Write((ushort)0x4d42);file.Write(headerSize+stride*crop.Height);
        file.Write(0);file.Write(headerSize);file.Write(40);
        file.Write(crop.Width);file.Write(-crop.Height);
        file.Write((ushort)1);file.Write((ushort)24);
        file.Write(0);file.Write(stride*crop.Height);
        file.Write(0);file.Write(0);file.Write(0);file.Write(0);
        var padding=new byte[stride-rowBytes];
        for(int y=crop.Top;y<crop.Bottom;y++){
            file.Write(CleanPixels,y*CleanStride+crop.X*3,rowBytes);
            if(padding.Length>0)file.Write(padding);
        }
    }

    private volatile HashSet<int> spriteColors = LoadSpriteColors();
    internal void AddSpriteColors(int[] palette)
    {
        var colors=new HashSet<int>(spriteColors);
        colors.UnionWith(palette.Skip(1));
        spriteColors=colors;
    }
    private static readonly HashSet<int> CoinColors = [0x643b15, 0xffc445, 0xfff5ad, 0xb46c1c];
    private static HashSet<int> LoadSpriteColors()
    {
        var colors = new HashSet<int>();
#if MICA_ONLY
        var assets = new[] { "mica", "mica-64", "mica-32", "mica-rig" };
#else
        var assets = new[] { "pip", "cat", "mica", "mica-64", "mica-32", "mica-rig" };
#endif
        foreach (var asset in assets)
        {
            using var stream = typeof(Sprite).Assembly.GetManifestResourceStream($"DeskPip.{asset}.png")!;
            using var atlas = new Bitmap(stream);
            // GDI+ expands indexed PNGs with transparency into ARGB. Each
            // orientation uses the same colors, so read just one Mica column.
            int width=asset!="mica-rig" && asset.StartsWith("mica",StringComparison.Ordinal)?atlas.Width/8:atlas.Width;
            if(asset=="mica")colors.Add(0x97b9b0); // silk
            for (int y=0; y<atlas.Height; y++)
                for (int x=0; x<width; x++)
                {
                    var p = atlas.GetPixel(x,y);
                    if (p.A == 255) colors.Add(p.ToArgb() & 0xffffff);
                }
        }
        return colors;
    }

    private static int ColorAt(byte[] data, int i) => data[i] | data[i+1]<<8 | data[i+2]<<16;

    internal void Clean(Bitmap bitmap, Rectangle area)
    {
        Footprint[] footprints;
        lock (sync)
        {
            var oldest = (scanStart ?? clock.ElapsedMilliseconds) - 150;
            footprints = recent.Where(r => r.Until >= oldest).Select(r => r.Region)
                .Append(new(fly,Paint.Fly)).Append(new(sprite,Paint.Sprite)).Concat(coins.Select(c => new Footprint(c,Paint.Coin)))
                .Concat(map.Select(c => new Footprint(c,Paint.Map))).Distinct().ToArray();
        }

        var bits = bitmap.LockBits(new Rectangle(Point.Empty, area.Size), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
        try
        {
            int length = bits.Stride * area.Height;
            if (current.Length != length) current = new byte[length];
            Marshal.Copy(bits.Scan0, current, 0, length);
            bool hasBackground = previousArea == area && previous.Length == length;
            foreach (var item in footprints)
            {
                var rect = Rectangle.Intersect(area, item.Bounds);
                if (rect.IsEmpty) continue;
                rect.Offset(-area.Left,-area.Top);
                var colors = item.Ink switch { Paint.Fly => FlyLayer.Colors, Paint.Map => MapColors, Paint.Coin => CoinColors, _ => spriteColors };
                for (int y=rect.Top; y<rect.Bottom; y++)
                {
                    int begin=y*bits.Stride+3*rect.Left, end=begin+rect.Width*3;
                    for (int i=begin; i<end; i+=3)
                    {
                        if (!colors.Contains(ColorAt(current,i))) continue;
                        if (hasBackground)
                            Buffer.BlockCopy(previous,i,current,i,3);
                        else
                        {
                            // On a changed display there may be no prior frame.
                            int near = rect.Left>0 ? begin-3 : Math.Min(end,y*bits.Stride+(area.Width-1)*3);
                            Buffer.BlockCopy(current,near,current,i,3);
                        }
                        if (item.Ink == Paint.Map) MapPixels++; else if (item.Ink == Paint.Coin) CoinPixels++; else if (item.Ink == Paint.Sprite) SpritePixels++;
                    }
                }
            }
            (previous,current)=(current,previous);
            previousArea=area;
            CleanStride=bits.Stride;
        }
        finally { bitmap.UnlockBits(bits); }
    }
}
