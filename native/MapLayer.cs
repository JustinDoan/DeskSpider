using System.Drawing.Drawing2D;

namespace DeskPip;

internal readonly record struct MapLine(int X1, int Y1, int X2, int Y2, int Kind)
{
    internal Rectangle Ink => Rectangle.FromLTRB(Math.Min(X1,X2)-2, Math.Min(Y1,Y2)-2,
        Math.Max(X1,X2)+3, Math.Max(Y1,Y2)+3);
}

internal sealed class MapLayer : OverlayForm
{
    internal static readonly int[] Palette = [0xffb748, 0x56dce5, 0xb5ed70, 0x94a8ac, 0xe1d9bf, 0x33383a, 0xe38563, 0xcfede7, 0xc1cfd0, 0x819699];
    private MapLine[] lines = [];
    private HashSet<MapLine> visibleLines = [];
    internal int FullUpdates { get; private set; }
    internal int PartialUpdates { get; private set; }

    internal Rectangle[] Render(MapLine[] geometry, Rectangle area, bool silkOnly=false)
    {
        if(silkOnly && geometry.Length>0){
            var ink=geometry[0].Ink;
            foreach(var line in geometry)ink=Rectangle.Union(ink,line.Ink);
            // Align to 64px blocks, so a vibrating silk edge seldom resizes
            // the transparent window. Most webs fit in a few desktop tiles.
            var local=Rectangle.Intersect(new Rectangle(Point.Empty,area.Size),
                Rectangle.FromLTRB(Math.Max(0,ink.Left/64*64),Math.Max(0,ink.Top/64*64),
                    (ink.Right+63)/64*64,(ink.Bottom+63)/64*64));
            if(local.IsEmpty){Hide(); return [];}
            geometry=geometry.Select(l=>new MapLine(l.X1-local.Left,l.Y1-local.Top,
                l.X2-local.Left,l.Y2-local.Top,l.Kind)).ToArray();
            area=new Rectangle(area.Left+local.Left,area.Top+local.Top,local.Width,local.Height);
        }
        bool full = !Visible || Bounds != area;
        var next = geometry.ToHashSet();
        visibleLines.SymmetricExceptWith(next);
        var changed = visibleLines;
        visibleLines = next;
        lines = geometry;
        if (full)
        {
            Present(area);FullUpdates++;
        }
        else if(changed.Count>0){
            var dirty=changed.First().Ink;
            foreach(var line in changed)dirty=Rectangle.Union(dirty,line.Ink);
            Present(area,dirty);PartialUpdates++;
        }
        return next.Select(line => { var rect = line.Ink; rect.Offset(area.Location); return rect; }).ToArray();
    }

    protected override void DrawLayer(Graphics graphics,Rectangle dirty)
    {
        graphics.SmoothingMode = SmoothingMode.None;
        using var solid = new Pen(Color.FromArgb(unchecked((int)0xff000000) | Palette[0]), 2);
        using var open = new Pen(Color.FromArgb(unchecked((int)0xff000000) | Palette[1]), 1) { DashStyle = DashStyle.Dash };
        using var floor = new Pen(Color.FromArgb(unchecked((int)0xff000000) | Palette[2]), 2);
        using var silk=new Pen(Color.FromArgb(unchecked((int)0xff000000)|Palette[3]),1);
        using var fresh=new Pen(Color.FromArgb(unchecked((int)0xff000000)|Palette[4]),1);
        using var prey=new Pen(Color.FromArgb(unchecked((int)0xff000000)|Palette[5]),1);
        using var eye=new Pen(Color.FromArgb(unchecked((int)0xff000000)|Palette[6]),1);
        using var wing=new Pen(Color.FromArgb(unchecked((int)0xff000000)|Palette[7]),1);
        using var frame=new Pen(Color.FromArgb(unchecked((int)0xff000000)|Palette[8]),1);
        using var infill=new Pen(Color.FromArgb(unchecked((int)0xff000000)|Palette[9]),1);
        foreach (var line in lines)
        {
            if (dirty.IntersectsWith(line.Ink))
                graphics.DrawLine(line.Kind switch {9=>infill,8=>frame,7=>wing,6=>eye,5=>prey,4=>fresh,3=>silk,2=>floor,1=>open,_=>solid}, line.X1, line.Y1, line.X2, line.Y2);
        }
    }
}
