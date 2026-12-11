namespace DeskPip;

internal sealed class DesktopLayout
{
    internal readonly Rectangle Bounds, Primary;
    internal readonly Rectangle[] Areas;
    internal double Scale => 960.0/Primary.Width;

    private DesktopLayout(Rectangle primary,Rectangle[] areas)
    {
        Primary=primary;Areas=areas;Bounds=areas.Aggregate(Rectangle.Union);
    }
    internal static DesktopLayout Read()
    {
        var screens=Screen.AllScreens;
        var primary=(screens.FirstOrDefault(s=>s.Primary)??screens[0]).WorkingArea;
        return new DesktopLayout(primary,screens.Select(s=>s.WorkingArea).Distinct()
            .OrderBy(r=>r.Left).ThenBy(r=>r.Top).ToArray());
    }
    internal bool Same(DesktopLayout other)=>Primary==other.Primary && Areas.SequenceEqual(other.Areas);
    internal Rectangle Local(Rectangle area)=>new(area.X-Bounds.X,area.Y-Bounds.Y,area.Width,area.Height);
    internal bool Contains(Point p)=>Areas.Any(a=>a.Contains(p));
    internal object Describe()=>new {
        originX=Bounds.Left,originY=Bounds.Top,width=Bounds.Width,height=Bounds.Height,
        referenceWidth=Primary.Width,referenceHeight=Primary.Height,
        spawnX=Primary.X-Bounds.X+Primary.Width*.13,spawnY=Primary.Bottom-Bounds.Y-1,
        monitors=Areas.Select(a=>new {x=a.X-Bounds.X,y=a.Y-Bounds.Y,width=a.Width,height=a.Height})
    };
}
