using System.ComponentModel;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace DeskPip;

// One top-down premultiplied bitmap is shared by GDI+ and the compositor.
// Its position, dimensions and pixels are submitted in a single operation.
internal sealed class LayerSurface : IDisposable
{
    private nint dc, dib, previous;
    private Bitmap? bitmap;
    private Graphics? graphics;
    private static readonly Blend Alpha = new() { Opacity=255, Format=1 };
    internal Size Size { get; }

    internal LayerSurface(Size size)
    {
        Size=size;
        try {
            dc=CreateCompatibleDC(0);
            if(dc==0)throw new Win32Exception();
            var header=new BitmapHeader { Length=40, Width=size.Width, Height=-size.Height, Planes=1, Depth=32 };
            dib=CreateDIBSection(dc,ref header,0,out var pixels,0,0);
            if(dib==0)throw new Win32Exception();
            previous=SelectObject(dc,dib);
            if(previous==0 || previous==-1)throw new Win32Exception();
            bitmap=new Bitmap(size.Width,size.Height,checked(size.Width*4),PixelFormat.Format32bppPArgb,pixels);
            graphics=Graphics.FromImage(bitmap);
        } catch { Dispose();throw; }
    }

    internal void Present(nint hwnd, Point where, Rectangle dirty, Action<Graphics,Rectangle> draw)
    {
        var g=graphics!;
        var state=g.Save();
        try {
            g.SetClip(dirty);
            g.CompositingMode=CompositingMode.SourceCopy;
            g.FillRectangle(Brushes.Transparent,dirty);
            g.CompositingMode=CompositingMode.SourceOver;
            draw(g,dirty);
        } finally { g.Restore(state); }
        g.Flush(FlushIntention.Sync);
        var source=Point.Empty;var size=Size;var blend=Alpha;
        if(!UpdateLayeredWindow(hwnd,0,ref where,ref size,dc,ref source,0,ref blend,2))
            throw new Win32Exception();
    }

    public void Dispose()
    {
        graphics?.Dispose();graphics=null;
        bitmap?.Dispose();bitmap=null;
        if(previous!=0 && previous!=-1){SelectObject(dc,previous);previous=0;}
        if(dib!=0){DeleteObject(dib);dib=0;}
        if(dc!=0){DeleteDC(dc);dc=0;}
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BitmapHeader {
        internal uint Length;internal int Width,Height;internal ushort Planes,Depth;
        internal uint Compression,ImageSize;internal int XPels,YPels;internal uint Colors,Important;
    }
    [StructLayout(LayoutKind.Sequential, Pack=1)]
    private struct Blend {internal byte Operation,Flags,Opacity,Format;}
    [DllImport("gdi32.dll",SetLastError=true)] private static extern nint CreateCompatibleDC(nint dc);
    [DllImport("gdi32.dll",SetLastError=true)] private static extern nint CreateDIBSection(nint dc,ref BitmapHeader info,uint usage,out nint pixels,nint section,uint offset);
    [DllImport("gdi32.dll",SetLastError=true)] private static extern nint SelectObject(nint dc,nint obj);
    [DllImport("gdi32.dll")] private static extern bool DeleteObject(nint obj);
    [DllImport("gdi32.dll")] private static extern bool DeleteDC(nint dc);
    [DllImport("user32.dll",SetLastError=true)] private static extern bool UpdateLayeredWindow(nint hwnd,nint dst,ref Point where,ref Size size,nint src,ref Point origin,uint key,ref Blend blend,uint flags);
}
