using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Automation;

namespace Lingyuan.WindowAccess {
    internal sealed class Block : Exception {
        internal readonly string Code;
        internal Block(string code, string note) : base(note) { Code = code; }
    }

    internal static class Privacy {
        // No values from edit/document controls, command lines, process paths, clipboard or file data.
        private static readonly Regex protectedApp = new Regex(
            @"(?:credential|password|keepass|bitwarden|lastpass|dashlane|enpass|authenticator|logonui|winlogon|consent|vault|keychain|^mstsc$|^msrdc$|anydesk|teamviewer|^cmd$|terminal|^pwsh$|powershell|conhost|mintty|^regedit$|^taskmgr$|^mmc$|^explorer\.shell$|^lingyuan$|^electron$)",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        private static readonly Regex protectedText = new Regex(
            @"密码|口令|密钥|秘钥|私钥|凭据|凭证|验证码|一次性代码|安全码|解锁码|登录|登陆|登录名|账户名|账号|帐号|用户名|银行卡|卡号|支付|转账|支付码|助记词|恢复码|身份验证|命令提示符|终端|远程桌面|钥匙串|账户安全|授权码|令牌|安全问题|双重验证|验证身份|passkey|password|passwd|passcode|passphrase|credential|secret|api[\s_\-]?key|access[\s_\-]?token|refresh[\s_\-]?token|bearer\s|private\s?key|user[\s_\-]?name|seed\s?phrase|recovery\s?code|one.time\s?(?:code|password|pin)|two.factor|authentication|sign[\s_\-]?in|login|credit\s?card|payment|(?:^|\W)(?:pin|otp|2fa|mfa|cvv|cvc)(?:\W|$)|cookie|密保|安全验证",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        private static readonly Regex secretShape = new Regex(
            @"(?:sk|pk|nap|ghp|gho|github_pat|AKIA)[_\-][a-zA-Z0-9_\-]{6,}|new_api_refresh=|eyJ[\w\-]{5,}\.[\w\-]{5,}\.[\w\-]{5,}|(?:[a-zA-Z0-9_\-]{28,})|\d{12,}|(?:^|\s)\d{6}(?:\s|$)|[\w\-+.]+@[\w\-.]+\.\w+|[?&][^\s=]+=[^\s&]+|[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u2028-\u202E\u2066-\u2069\uFEFF]",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        internal static bool BlockApp(string name) { return String.IsNullOrWhiteSpace(name) || protectedApp.IsMatch(name); }
        internal static bool ProtectedRole(string value) {
            return !String.IsNullOrEmpty(value) && (value.Length > 2048 ||
                protectedText.IsMatch(value.Normalize(NormalizationForm.FormKC)));
        }
        internal static bool Sensitive(string text) {
            if (String.IsNullOrEmpty(text)) return false;
            if (text.Length > 2048) return true;
            var s = text.Normalize(NormalizationForm.FormKC);
            return protectedText.IsMatch(s) || secretShape.IsMatch(s);
        }
        internal static string Label(string text) {
            if (String.IsNullOrEmpty(text) || Sensitive(text)) return "";
            var name = Regex.Replace(text.Trim(), @"\s+", " ");
            if (name.Length > 96) {
                name = name.Substring(0, 95);
                if (char.IsHighSurrogate(name[name.Length - 1])) name = name.Substring(0, name.Length - 1);
                name += "…";
            }
            return name;
        }
    }

    internal static class Win {
        [StructLayout(LayoutKind.Sequential)]
        internal struct Box { public int Left, Top, Right, Bottom; }
        [StructLayout(LayoutKind.Sequential)]
        internal struct Pt {
            public int X, Y;
            internal Pt(int x, int y) { X = x; Y = y; }
        }
        internal delegate bool EnumCallback(IntPtr hwnd, IntPtr parameter);
        [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
        [DllImport("user32.dll")] private static extern IntPtr GetThreadDesktop(uint thread);
        [DllImport("user32.dll")] private static extern bool EnumDesktopWindows(IntPtr desktop, EnumCallback callback, IntPtr parameter);
        internal static void EnumWindows(EnumCallback callback, IntPtr parameter) {
            var desktop = GetThreadDesktop(GetCurrentThreadId());
            if (desktop == IntPtr.Zero) throw new Block("gone","当前本机桌面不可用。");
            EnumDesktopWindows(desktop,callback,parameter);
        }
        [DllImport("user32.dll")] internal static extern bool IsWindow(IntPtr hwnd);
        [DllImport("user32.dll")] internal static extern bool IsWindowVisible(IntPtr hwnd);
        [DllImport("user32.dll")] internal static extern bool IsWindowEnabled(IntPtr hwnd);
        [DllImport("user32.dll")] internal static extern bool IsIconic(IntPtr hwnd);
        [DllImport("user32.dll")] private static extern bool ShowWindowAsync(IntPtr hwnd, int command);
        [DllImport("user32.dll")] internal static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] internal static extern bool SetForegroundWindow(IntPtr hwnd);
        [DllImport("user32.dll")] internal static extern IntPtr GetAncestor(IntPtr hwnd, uint flag);
        [DllImport("user32.dll")] internal static extern IntPtr GetWindow(IntPtr hwnd, uint flag);
        [DllImport("user32.dll")] internal static extern IntPtr WindowFromPoint(Pt point);
        [DllImport("user32.dll", EntryPoint="SendMessageTimeoutW", SetLastError=true)]
        private static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, IntPtr w, IntPtr l,
                                                        uint flags, uint timeout, out IntPtr result);
        // The legacy UIA Win32 Button proxy attempts keyboard focus transfer.
        // Use the button's own click message, never a desktop-wide input event.
        internal static void ClickButton(IntPtr hwnd) {
            IntPtr result;
            if (SendMessageTimeout(hwnd,0x00f5,IntPtr.Zero,IntPtr.Zero,0x23,1800,out result)==IntPtr.Zero)
                throw new Block("uncertain","按钮未返回确认，请检查结果。");
        }
        [DllImport("user32.dll")] internal static extern IntPtr MonitorFromRect(ref Box rect, uint flag);
        [DllImport("user32.dll")] internal static extern bool GetClientRect(IntPtr hwnd, out Box rect);
        [DllImport("user32.dll")] internal static extern bool ClientToScreen(IntPtr hwnd, ref Pt point);
        [DllImport("user32.dll")] internal static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint process);
        [DllImport("user32.dll", CharSet=CharSet.Unicode)] internal static extern int GetClassName(IntPtr hwnd, StringBuilder text, int max);
        [DllImport("user32.dll", CharSet=CharSet.Unicode)] internal static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
        [DllImport("user32.dll", EntryPoint="GetWindowLongW")] internal static extern int Style(IntPtr hwnd, int index);
        [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr hwnd, uint attribute, out int value, int size);
        [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr context);
        [DllImport("user32.dll")] private static extern bool SetProcessDPIAware();

        internal static void Dpi() {
            try { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
            catch (EntryPointNotFoundException) { SetProcessDPIAware(); }
        }
        internal static IntPtr Root(IntPtr h) { return GetAncestor(h, 2); }
        internal static string Class(IntPtr h) {
            var s = new StringBuilder(256);
            return GetClassName(h, s, s.Capacity) > 0 ? s.ToString() : "";
        }
        internal static string Title(IntPtr h) {
            var s = new StringBuilder(513);
            int length = GetWindowText(h, s, s.Capacity);
            if (length == 0 || length >= s.Capacity - 1) return "";
            return s.ToString().Trim();
        }
        // Only the documented read-only desktop check. No desktop switching
        // or relocation. If the shell cannot confirm, leave restore to the user.
        [ComImport, Guid("a5cd92ff-29be-454c-8d04-d82879fb3f1b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IVirtualDesktopManager {
            [PreserveSig] int IsWindowOnCurrentVirtualDesktop(IntPtr window, out int here);
        }
        private static IVirtualDesktopManager desktop;
        internal static bool CurrentDesktop(IntPtr h) {
            try {
                if (desktop == null) desktop = (IVirtualDesktopManager)Activator.CreateInstance(
                    Type.GetTypeFromCLSID(new Guid("aa509086-5ca9-4c25-8f95-589d3c07b48a")));
                int here;
                return desktop.IsWindowOnCurrentVirtualDesktop(h, out here) == 0 && here != 0;
            } catch (Exception) { desktop = null; return false; }
        }
        internal static bool Offered(IntPtr h, bool minimized) {
            int cloaked;
            return h != IntPtr.Zero && IsWindow(h) && IsWindowEnabled(h) && IsWindowVisible(h)
                && IsIconic(h) == minimized && Root(h) == h
                && DwmGetWindowAttribute(h, 14, out cloaked, sizeof(int)) == 0 && cloaked == 0
                && (!minimized || CurrentDesktop(h));
        }
        internal static bool Visible(IntPtr h) { return Offered(h, false); }
        internal static bool ShowWithoutActivation(IntPtr h) {
            return ShowWindowAsync(h, 4); // SW_SHOWNOACTIVATE, never force foreground.
        }
        internal static Rect Bounds(IntPtr h) {
            Box box;
            Pt pt = new Pt(0, 0);
            if (!GetClientRect(h, out box) || !ClientToScreen(h, ref pt) || box.Right < 40 || box.Bottom < 24 ||
                box.Right > 32768 || box.Bottom > 32768) return Rect.Empty;
            box.Left = pt.X; box.Top = pt.Y;
            box.Right += pt.X; box.Bottom += pt.Y;
            if (MonitorFromRect(ref box, 0) == IntPtr.Zero) return Rect.Empty;
            return new Rect(box.Left, box.Top, box.Right-box.Left, box.Bottom-box.Top);
        }
    }

    internal sealed class WindowIdentity {
        internal IntPtr Handle;
        internal int Pid;
        internal string Title, App, Token, ClassName;
        internal bool Minimized;
        internal bool Restored;
        private long birth;
        private uint thread;
        private AutomationElement root;

        internal static WindowIdentity TryOpen(IntPtr h, int owner, int helper, int session, bool minimized) {
            if (!Win.Offered(h, minimized) || Win.GetWindow(h, 4) != IntPtr.Zero || (!minimized && Win.Bounds(h).IsEmpty) ||
                (Win.Style(h, -20) & (0x80 | 0x08000000)) != 0) return null;
            uint raw;
            uint tid = Win.GetWindowThreadProcessId(h, out raw);
            if (tid == 0 || raw == 0 || raw == owner || raw == helper) return null;
            var kind = Win.Class(h);
            if (kind.Length == 0 || kind == "#32770" || kind == "Progman" || kind == "WorkerW" ||
                kind == "Shell_TrayWnd" || kind == "ConsoleWindowClass") return null;
            using (var process = Process.GetProcessById((int)raw)) {
                string app = process.ProcessName;
                if (process.SessionId != session || Privacy.BlockApp(app)) return null;
                string title = Win.Title(h);
                if (title.Length == 0 || (minimized && title.Length > 96) || Privacy.Sensitive(title)) return null;
                return new WindowIdentity {
                    Handle = h, Pid = (int)raw, thread = tid, ClassName = kind,
                    App = app, Title = title, birth = process.StartTime.ToUniversalTime().Ticks,
                    Token = Guid.NewGuid().ToString("N"), Minimized = minimized
                };
            }
        }
        internal object MinimizedLabel() {
            return new { id=Token, app=App, title=Privacy.Label(Title), minimized=true };
        }
        internal object Public() {
            if (Minimized) return MinimizedLabel();
            return Placement(Win.Bounds(Handle));
        }
        internal object Placement(Rect client) {
            return new {
                id=Token, app=App, title=Privacy.Label(Title),
                placement=String.Format(CultureInfo.InvariantCulture, "{0} × {1}，左上角 ({2}, {3})",
                    client.Width,client.Height,client.X,client.Y)
            };
        }
        private void CheckIdentity() {
            uint pid;
            if (!Win.IsWindow(Handle) || Win.GetWindowThreadProcessId(Handle, out pid) != thread ||
                pid != Pid || Win.Class(Handle) != ClassName)
                throw new Block("gone", "授权窗口已关闭或身份变化，请重新选择。");
            using (var process = Process.GetProcessById(Pid)) {
                if (process.HasExited || process.StartTime.ToUniversalTime().Ticks != birth)
                    throw new Block("gone", "目标应用已重新启动，请重新选择。");
            }
            if (Win.Title(Handle) != Title)
                throw new Block("gone", "目标窗口标题已变化，请先核对当前文档并重新授权。");
        }
        internal void CheckMinimized(bool authorized) {
            if ((authorized ? Minimized || root == null : !Minimized) || Title.Length > 96 ||
                !Win.Offered(Handle, true) || Win.GetWindow(Handle, 4) != IntPtr.Zero ||
                (Win.Style(Handle, -20) & (0x80 | 0x08000000)) != 0)
                throw new Block("stale", "无法核对最小化的窗口。请手动还原，并将它与灵元放在同一桌面。");
            CheckIdentity();
        }
        internal void CheckShown() {
            if (!Win.Visible(Handle) || !Win.CurrentDesktop(Handle) ||
                Win.GetWindow(Handle, 4) != IntPtr.Zero || (Win.Style(Handle, -20) & (0x80 | 0x08000000)) != 0)
                throw new Block("focus", "无法确认原窗口在当前桌面可用。请将它与灵元放在同一桌面，先处理弹窗。");
            Check();
        }
        internal void Check() {
            CheckIdentity();
            if (Win.IsIconic(Handle))
                throw new Block("focus", "目标窗口已最小化。点「继续授权」核对原窗口，或手动还原后再继续。");
            if (!Win.IsWindowEnabled(Handle))
                throw new Block("focus", "目标窗口正被对话框占用，请先在本机处理，再回到灵元。");
            if (!Win.Visible(Handle) || Win.Bounds(Handle).IsEmpty)
                throw new Block("focus", "目标窗口不可见。请将窗口和灵元放在同一桌面，保持可见后再继续。");
        }
        internal AutomationElement Element() {
            Check();
            if (Restored && !Win.CurrentDesktop(Handle))
                throw new Block("focus", "无法确认已还原的窗口仍在当前桌面，请手动检查后重新选择。");
            var element = AutomationElement.FromHandle(Handle);
            if (element == null || element.Current.ProcessId != Pid ||
                (root != null && !Automation.Compare(root, element)))
                throw new Block("gone", "窗口的辅助功能对象已更换，请重新选择。");
            if (root == null) root = element;
            return element;
        }
    }
}
