namespace DeskPip;

internal sealed class CoinLayer : OverlayForm
{
    private Point[] centers = [];
    private int radius;

    public void Render(PointF[] coins, Rectangle workArea, float scale)
    {
        radius = Math.Max(3, (int)Math.Round(6 * scale));
        var points = coins.Select(coin => new Point(
            workArea.Left + (int)Math.Round(coin.X * scale),
            workArea.Top + (int)Math.Round(coin.Y * scale))).ToArray();
        var bounds = Rectangle.FromLTRB(points.Min(p => p.X) - radius - 1, points.Min(p => p.Y) - radius - 1,
            points.Max(p => p.X) + radius + 2, points.Max(p => p.Y) + radius + 2);
        bounds.Intersect(workArea);
        if (bounds.IsEmpty || bounds.Width <= 0 || bounds.Height <= 0) { Hide(); return; }
        centers = points.Select(p => new Point(p.X - bounds.Left, p.Y - bounds.Top)).ToArray();
        Present(bounds);
    }

    internal Rectangle[] Footprints() => Visible
        ? centers.Select(p => new Rectangle(Left+p.X-radius-1, Top+p.Y-radius-1, 2*radius+3, 2*radius+3)).ToArray()
        : [];

    protected override void DrawLayer(Graphics graphics,Rectangle dirty)
    {
        using var rim = new SolidBrush(Color.FromArgb(100, 59, 21));
        using var gold = new SolidBrush(Color.FromArgb(255, 196, 69));
        using var shine = new SolidBrush(Color.FromArgb(255, 245, 173));
        using var inset = new SolidBrush(Color.FromArgb(180, 108, 28));
        int r = radius, w = Math.Max(2, radius * 5 / 6), line = Math.Max(1, r / 4);
        foreach (var p in centers)
        {
            graphics.FillEllipse(rim, p.X - w, p.Y - r, 2 * w + 1, 2 * r + 1);
            graphics.FillEllipse(gold, p.X - w + line, p.Y - r + line, 2 * (w - line) + 1, 2 * (r - line) + 1);
            graphics.FillRectangle(shine, p.X - w / 2, p.Y - r / 2, line, r);
            graphics.FillRectangle(inset, p.X + 1, p.Y - r / 3, line, r);
        }
    }
}
