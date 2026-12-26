// Read-only Windows adapter for the Codex new-project page. The marker is a
// per-panel CSS class, independent of the private connection/session key.
using System;
using System.Diagnostics;
using System.Text;
using System.Threading;
using System.Windows.Automation;

internal static class ProjectContext
{
    static Condition Equal(AutomationProperty key, object value)
    {
        return new PropertyCondition(key, value);
    }

    static bool Visible(AutomationElement element)
    {
        return !element.Current.IsOffscreen && !element.Current.BoundingRectangle.IsEmpty;
    }

    static AutomationElement FindPanel(Condition marker)
    {
        AutomationElement result = null;
        foreach (var process in Process.GetProcessesByName("ChatGPT"))
        using (process)
        {
            if (process.MainWindowHandle == IntPtr.Zero) continue;
            var file = process.MainModule.FileName;
            if (!file.Contains(@"\WindowsApps\OpenAI.Codex_") || !file.EndsWith(@"\app\ChatGPT.exe")) continue;
            var windows = AutomationElement.RootElement.FindAll(TreeScope.Children,
                Equal(AutomationElement.ProcessIdProperty, process.Id));
            foreach (AutomationElement window in windows)
            {
                if (!Visible(window)) continue;
                var owner = window.FindFirst(TreeScope.Descendants, marker);
                if (owner == null || !Visible(owner)) continue;
                if (result != null) return null;
                result = window;
            }
        }
        return result;
    }

    static string ReadProject(AutomationElement window)
    {
        // Only request names for the project selector, never the conversation,
        // sidebar history or contents of input controls.
        var cache = new CacheRequest();
        cache.Add(AutomationElement.ClassNameProperty);
        AutomationElementCollection buttons;
        using (cache.Activate())
            buttons = window.FindAll(TreeScope.Descendants,
                Equal(AutomationElement.ControlTypeProperty, ControlType.Button));
        string label = null, selected = null;
        foreach (AutomationElement button in buttons)
        {
            var css = button.Cached.ClassName;
            if (css.Contains("group/folder-row") &&
                css.Contains("[--color-text:var(--color-text-emphasis)]") && Visible(button))
            {
                if (selected != null) return null;
                selected = button.Current.Name.Trim();
            }
            if (!css.Contains("align-baseline") || !css.Contains("decoration-dotted") ||
                !css.Contains("underline-offset-4") || !css.Contains("decoration-text-tertiary") ||
                !Visible(button)) continue;
            if (label != null) return null;
            label = button.Current.Name.Trim();
        }
        return selected != null && (label == selected || label == selected + "?" || label == selected + "？")
            ? selected : null;
    }

    [MTAThread]
    static int Main(string[] args)
    {
        Guid markerId;
        if (args.Length != 1 || !Guid.TryParseExact(args[0], "D", out markerId)) return 1;
        try
        {
            // During loading the marker is on the logo. Once loaded, use the
            // project button itself, since UIA can flatten its child image.
            var token = "gtb-probe-" + markerId;
            var marker = new OrCondition(
                Equal(AutomationElement.ClassNameProperty, token),
                Equal(AutomationElement.ClassNameProperty, "project " + token));
            for (int i = 0; i < 4; ++i)
            {
                if (i > 0) Thread.Sleep(160);
                var window = FindPanel(marker);
                if (window == null) continue;
                var label = ReadProject(window);
                if (String.IsNullOrWhiteSpace(label)) continue;
                Thread.Sleep(100);
                var owner = window.FindFirst(TreeScope.Descendants, marker);
                if (owner == null || !Visible(owner) || ReadProject(window) != label) return 1;
                Console.OutputEncoding = new UTF8Encoding(false);
                Console.Write(label);
                return 0;
            }
        }
        catch (Exception) { return 1; }
        return 1;
    }
}
