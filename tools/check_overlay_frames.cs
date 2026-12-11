// Run with Windows PowerShell Add-Type against the packaged .NET Framework desktop.
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public static class CheckOverlayFrames {
    private class Backdrop : Form {
        protected override bool ShowWithoutActivation { get { return true; } }
    }
    [DllImport("dwmapi.dll")] static extern int DwmFlush();
    [DllImport("gdi32.dll")] static extern bool BitBlt(IntPtr dst,int x,int y,int w,int h,IntPtr src,int sx,int sy,int rop);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr window);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr window,IntPtr dc);
    // Read only this test's solid-color panel. Count black interior patches and
    // frames with visible ink, so a hidden overlay cannot pass the check.
    public static string Run(string exe, bool allowBlack = false) {
        var assembly=Assembly.LoadFrom(exe);
        var spriteType=assembly.GetType("DeskPip.Sprite",true);
        var mapType=assembly.GetType("DeskPip.MapLayer",true);
        var line=assembly.GetType("DeskPip.MapLine",true);
        var motion=assembly.GetType("DeskPip.Motion",true);
        var render=spriteType.GetMethod("Render");
        var draw=mapType.GetMethod("Render",BindingFlags.NonPublic|BindingFlags.Instance);
        var bg=Color.FromArgb(183,219,204);
        using(var panel=new Backdrop())
        using(var sprite=(Form)Activator.CreateInstance(spriteType,true))
        using(var map=(Form)Activator.CreateInstance(mapType,true))
        using(var shot=new Bitmap(440,204,PixelFormat.Format32bppRgb))
        using(var graphics=Graphics.FromImage(shot)) {
            panel.FormBorderStyle=FormBorderStyle.None;panel.ShowInTaskbar=false;panel.TopMost=true;
            panel.StartPosition=FormStartPosition.Manual;panel.BackColor=bg;
            var work=Screen.PrimaryScreen.WorkingArea;
            panel.Bounds=new Rectangle(work.Left+work.Width/2-220,work.Top+work.Height/2-102,440,204);
            panel.Show();panel.Refresh();DwmFlush();
            var rect=panel.Bounds;int black=0,visible=0,samples=0,webInk=0;
            // The old Sprite relied on its caller to show the window.
            bool old=spriteType.BaseType.GetMethod("Present",BindingFlags.NonPublic|BindingFlags.Instance)==null;
            if(old)sprite.Show();
            var screen=GetDC(IntPtr.Zero);
            try {
                for(int i=0;i<200;i++) {
                    int x=48+(i*5)%335,y=47+(int)(37*Math.Sin(i*.09));
                    var m=Activator.CreateInstance(motion,new object[]{(double)x,(double)y,22d,26d,1,false,false,80d,0d,i%8*8+1,"spider",null,null});
                    render.Invoke(sprite,new object[]{m,rect});
                    if(i%3==0){
                        var lines=Array.CreateInstance(line,2);
                        lines.SetValue(Activator.CreateInstance(line,new object[]{170,180,x,y,3}),0);
                        lines.SetValue(Activator.CreateInstance(line,new object[]{300,150,x,y,8}),1);
                        draw.Invoke(map,new object[]{lines,rect,true});
                    }
                    if(i%39==38)map.Hide();
                    for(int phase=0;phase<2;phase++){
                        if(phase==1){Application.DoEvents();DwmFlush();}
                        var dc=graphics.GetHdc();
                        bool ok=BitBlt(dc,0,0,shot.Width,shot.Height,screen,rect.Left,rect.Top,0x40cc0020);
                        graphics.ReleaseHdc(dc);
                        if(!ok)throw new Exception("Desktop sample failed");
                        bool box=false,ink=false,silk=false;
                        for(int py=3;py<shot.Height-9;py+=4)for(int px=3;px<shot.Width-9;px+=4){
                            var c=shot.GetPixel(px,py);
                            if(c.R<150 && c.G<145 && c.B<140 && px>x-35 && px<x+55 && py>y-35 && py<y+55)ink=true;
                            if(c.R==148 && c.G==168 && c.B==172)silk=true;
                            if(c.R>2 || c.G>2 || c.B>2)continue;
                            bool solid=true;
                            for(int dy=0;dy<=8 && solid;dy+=2)for(int dx=0;dx<=8;dx+=2){
                                var q=shot.GetPixel(px+dx,py+dy);
                                if(q.R>2 || q.G>2 || q.B>2){solid=false;break;}
                            }
                            if(solid)box=true;
                        }
                        if(box)black++;if(ink)visible++;if(silk)webInk++;samples++;
                    }
                }
            }finally{ReleaseDC(IntPtr.Zero,screen);}
            if(visible<samples/3 || webInk<samples/4)throw new Exception("Overlay visibility check was inconclusive: "+visible+" / "+webInk);
            if(black!=0 && !allowBlack)throw new Exception("Opaque black patches in "+black+" of "+samples+" samples");
            return String.Format("samples={0} blackPatchFrames={1} visibleSpiderFrames={2} visibleSilkFrames={3}",samples,black,visible,webInk);
        }
    }
}
