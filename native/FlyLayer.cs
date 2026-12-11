namespace DeskPip;

internal sealed class FlyLayer : OverlayForm
{
    private static readonly int[] Palette=[0xcfede7,0x587f80,0x263139,0xe38563];
    internal static readonly HashSet<int> Colors=new(Palette);
    private readonly SolidBrush[] brushes=Palette.Select(rgb=>new SolidBrush(Color.FromArgb(rgb|unchecked((int)0xff000000)))).ToArray();
    private string ink="";
    private bool mirror;
    private float unit;
    private Rectangle clip;

    internal void Render(Rectangle area,double x,double y,double size,bool left,string pixels,double scale)
    {
        if(pixels.Length!=66)return;
        ink=pixels;mirror=left;
        unit=(float)(size/scale);
        var box=new Rectangle(area.Left+(int)Math.Round(x/scale-5*unit),
            area.Top+(int)Math.Round(y/scale-3*unit),(int)Math.Ceiling(11*unit),(int)Math.Ceiling(6*unit));
        clip=Rectangle.Intersect(area,box);clip.Offset(-box.X,-box.Y);
        Present(box);
    }

    protected override void DrawLayer(Graphics graphics,Rectangle dirty)
    {
        graphics.SetClip(clip,System.Drawing.Drawing2D.CombineMode.Intersect);
        for(int i=0;i<ink.Length;i++){
            int color=ink[i]-'1';
            if(color<0 || color>=brushes.Length)continue;
            int x=mirror?10-i%11:i%11,y=i/11;
            int left=(int)Math.Round(x*unit),top=(int)Math.Round(y*unit);
            graphics.FillRectangle(brushes[color],left,top,(int)Math.Round((x+1)*unit)-left,(int)Math.Round((y+1)*unit)-top);
        }
    }
    protected override void Dispose(bool disposing)
    {
        if(disposing)foreach(var brush in brushes)brush.Dispose();
        base.Dispose(disposing);
    }
}
