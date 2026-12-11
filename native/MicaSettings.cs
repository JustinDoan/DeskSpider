#if MICA_ONLY
using System.Text.Json;

namespace DeskPip;

internal sealed class MicaSettings : Form
{
    private readonly string path;
    private readonly Dictionary<string, (NumericUpDown Input, decimal Default)> fields = new();

    internal MicaSettings(string project, string data, Icon? icon)
    {
        Text = "Mica’s behavior";
        Icon = icon;
        Font = SystemFonts.MessageBoxFont;
        AutoScaleMode = AutoScaleMode.Font;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        AutoSize = true;
        AutoSizeMode = AutoSizeMode.GrowAndShrink;
        path = Path.Combine(data, "spider-weights.json");

        var layout = new TableLayoutPanel
        {
            ColumnCount = 3, AutoSize = true, Padding = new Padding(14), Dock = DockStyle.Fill
        };
        Controls.Add(layout);
        var current = ReadValues();
        using var presets = JsonDocument.Parse(File.ReadAllText(Path.Combine(project, "tools", "presets.json")));
        var defaults = presets.RootElement.GetProperty("standardWeights");
        foreach (var item in presets.RootElement.GetProperty("connections").EnumerateArray())
        {
            var id = item.GetProperty("id").GetString()!;
            var label = item.GetProperty("label").GetString();
            var min = item.GetProperty("min").GetDecimal();
            var max = item.GetProperty("max").GetDecimal();
            var step = item.GetProperty("step").GetDecimal();
            var original = defaults.GetProperty(id).GetDecimal();
            var value = current.TryGetValue(id, out var saved) && saved >= min && saved <= max ? saved : original;
            var precision = Math.Max(Scale(step), Scale(value));
            var input = new NumericUpDown
            {
                AccessibleName = label, Width = 86, Anchor = AnchorStyles.Left,
                Minimum = min, Maximum = max, Increment = step, DecimalPlaces = precision, Value = value
            };
            var slider = new TrackBar
            {
                AccessibleName = label, Width = 192, TickStyle = TickStyle.None,
                AutoSize = false, Height = 30, Maximum = (int)Math.Round((max - min) / step),
                Value = (int)Math.Round((value - min) / step)
            };
            bool syncing = false;
            slider.ValueChanged += (_, _) =>
            {
                if (syncing) return;
                input.Value = Math.Min(max, min + slider.Value * step);
            };
            input.ValueChanged += (_, _) =>
            {
                syncing = true;
                slider.Value = (int)Math.Round((input.Value - min) / step);
                syncing = false;
            };
            fields.Add(id, (input, original));
            layout.Controls.Add(new Label { Text = label, AutoSize = true, Anchor = AnchorStyles.Left });
            layout.Controls.Add(slider);
            layout.Controls.Add(input);
        }

        var reset = new Button { Text = "Restore defaults", AutoSize = true };
        reset.Click += (_, _) => { foreach (var field in fields.Values) field.Input.Value = field.Default; };
        var save = new Button { Text = "Apply", AutoSize = true };
        save.Click += (_, _) => SaveValues();
        var cancel = new Button { Text = "Cancel", AutoSize = true, DialogResult = DialogResult.Cancel };
        cancel.Click += (_, _) => Close();
        AcceptButton = save;
        CancelButton = cancel;
        var buttons = new FlowLayoutPanel { AutoSize = true, Anchor = AnchorStyles.Right, Margin = new Padding(0, 12, 0, 0) };
        buttons.Controls.AddRange([reset, cancel, save]);
        layout.Controls.Add(buttons);
        layout.SetColumnSpan(buttons, 3);
    }

    private static int Scale(decimal step) => (decimal.GetBits(step)[3] >> 16) & 255;

    private Dictionary<string, decimal> ReadValues()
    {
        try
        {
            return JsonSerializer.Deserialize<Dictionary<string, decimal>>(File.ReadAllText(path)) ?? new();
        }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException)
        {
            return new();
        }
    }

    private void SaveValues()
    {
        var temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            var values = fields.ToDictionary(pair => pair.Key, pair => pair.Value.Input.Value);
            File.WriteAllText(temp, JsonSerializer.Serialize(values));
            if (File.Exists(path)) File.Replace(temp, path, null);
            else File.Move(temp, path);
            Close();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            MessageBox.Show(this, e.Message, "Couldn’t save Mica’s behavior", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        finally
        {
            try { File.Delete(temp); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
    }
}
#endif
