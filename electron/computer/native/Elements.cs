using System;
using System.Collections.Generic;
using System.Globalization;
using System.Windows;
using System.Windows.Automation;

namespace Lingyuan.WindowAccess {
    internal sealed class Cell {
        internal readonly AutomationElement Node;
        internal readonly Rect Box;
        internal readonly string Id, Label, Kind, State;
        internal readonly string[] Actions;
        private readonly string automationId;
        private readonly ControlType type;
        private readonly bool status;

        Cell(AutomationElement node, Rect box, string label, string kind, string state,
             List<string> actions, string tag, ControlType type, bool status) {
            Node = node;
            Box = box;
            Label = label;
            Kind = kind;
            State = state;
            Actions = actions.ToArray();
            automationId = tag;
            this.type = type;
            this.status = status;
            Id = "c" + Guid.NewGuid().ToString("N").Substring(0, 14);
        }

        internal object Public(Rect client,string level) {
            return new {
                id=Id, kind=Kind, name=Label, state=State, actions=Array.FindAll(Actions,op=>Permits(level,op)),
                x=(int)(Box.Left - client.Left), y=(int)(Box.Top - client.Top),
                width=(int)Box.Width, height=(int)Box.Height
            };
        }
        internal bool Supports(string op) { return Array.IndexOf(Actions, op) >= 0; }
        internal bool Permits(string level,string op) {
            return Supports(op) && (level=="full" || (level=="form" && op==FormAction));
        }
        internal bool MayVerify { get { return status; } }
        // Only these three field patterns may refer back to an approved page.
        // Invoking, opening a list, changing tabs and scrolling always end it.
        internal string FormAction {
            get {
                if (type == ControlType.Edit && Supports("set_value")) return "set_value";
                if (type == ControlType.CheckBox && Supports("toggle")) return "toggle";
                if (type == ControlType.RadioButton && Supports("select")) return "select";
                return null;
            }
        }
        internal void WriteShape(System.IO.BinaryWriter writer) {
            // Only already-inspected metadata. Do not query any UIA values.
            writer.Write(type.Id); writer.Write(automationId);
            writer.Write(Kind); writer.Write(Label);
            writer.Write(Box.X); writer.Write(Box.Y); writer.Write(Box.Width); writer.Write(Box.Height);
            // A check or radio change is expected. A disabled field or a
            // different tab/page, on the other hand, invalidates continuation.
            if (type == ControlType.CheckBox || type == ControlType.RadioButton)
                writer.Write(State == "不可用");
            else writer.Write(State);
        }
        internal bool SameIdentity(Cell other) {
            return other != null && other.type == type && other.automationId == automationId &&
                other.Kind == Kind && other.Label == Label && other.Box == Box &&
                Automation.Compare(Node, other.Node);
        }
        internal bool SameAs(Cell other) {
            return SameIdentity(other) && other.State == State;
        }

        private static T Pattern<T>(AutomationElement node, AutomationPattern pattern) where T:class {
            object value;
            return node.TryGetCurrentPattern(pattern, out value) ? value as T : null;
        }
        internal static Block Private() {
            return new Block("private", "该窗口含有受保护的输入或敏感提示。请改选不含登录、支付或凭据的窗口。");
        }
        // Prefetch metadata only. In particular, Name and all text/value
        // properties are intentionally absent from this cache.
        internal static CacheRequest Metadata() {
            var cache = new CacheRequest { TreeScope = TreeScope.Element };
            foreach (var prop in new [] {
                AutomationElement.ProcessIdProperty, AutomationElement.NativeWindowHandleProperty,
                AutomationElement.IsPasswordProperty, AutomationElement.IsOffscreenProperty,
                AutomationElement.IsEnabledProperty, AutomationElement.ControlTypeProperty,
                AutomationElement.BoundingRectangleProperty, AutomationElement.AutomationIdProperty,
                AutomationElement.LocalizedControlTypeProperty
            }) cache.Add(prop);
            return cache;
        }
        private static bool Password(bool protectedInput, IntPtr handle) {
            if (protectedInput) return true;
            if (handle == IntPtr.Zero) return false;
            string name = Win.Class(handle);
            return name.IndexOf("edit", StringComparison.OrdinalIgnoreCase) >= 0 &&
                (Win.Style(handle, -16) & 0x20) != 0;
        }
        private static string InputLabel(AutomationElement node, WindowIdentity target, Rect client) {
            var label = node.Current.LabeledBy;
            if (label == null || label.Current.ProcessId != target.Pid || label.Current.IsOffscreen ||
                label.Current.ControlType != ControlType.Text || !label.Current.BoundingRectangle.IntersectsWith(client)) return "";
            var hwnd = new IntPtr(label.Current.NativeWindowHandle);
            if (hwnd != IntPtr.Zero && Win.Root(hwnd) != target.Handle) return "";
            if (hwnd==IntPtr.Zero) {
                var at=label;
                for(int i=0;i<24 && at!=null && hwnd==IntPtr.Zero;i++){
                    if(at.Current.ProcessId!=target.Pid)return "";
                    hwnd=new IntPtr(at.Current.NativeWindowHandle);
                    if(hwnd==IntPtr.Zero)at=TreeWalker.RawViewWalker.GetParent(at);
                }
                if(hwnd==IntPtr.Zero||Win.Root(hwnd)!=target.Handle)return "";
            }
            if (Password(label.Current.IsPassword, hwnd)) throw Private();
            string text = label.Current.Name;
            if (Privacy.Sensitive(text)) throw Private();
            return Privacy.Label(text);
        }

        internal static Cell Inspect(WindowIdentity target, AutomationElement node, Rect client, bool root,
                                     bool inDocument, out bool visitChildren, out bool document) {
            visitChildren = false;
            document = inDocument;
            var info=node.Cached;
            if (info.ProcessId != target.Pid) return null;
            var handle = new IntPtr(info.NativeWindowHandle);
            if (handle != IntPtr.Zero && Win.Root(handle) != target.Handle) return null;
            if (info.IsOffscreen) return null;
            // Check native and accessibility flags before asking for any label.
            if (Password(info.IsPassword, handle)) throw Private();
            var type = info.ControlType;
            if (type == ControlType.Window && !root) return null;
            // An editable combo or grid row may expose its current contents
            // through child text elements just as a document can.
            if (type == ControlType.Document || type == ControlType.ComboBox || type == ControlType.DataItem)
                document = true;
            bool edit = type == ControlType.Edit;
            // Never descend into text editors, even when their provider splits values into child nodes.
            visitChildren = !edit;
            Rect bounds = info.BoundingRectangle;
            if (bounds.IsEmpty || !bounds.IntersectsWith(client)) return null;
            bounds.Intersect(client);
            double left = Math.Ceiling(bounds.Left), top = Math.Ceiling(bounds.Top);
            double width = Math.Floor(bounds.Right) - left, height = Math.Floor(bounds.Bottom) - top;
            if (!(width >= 2 && height >= 2)) return null;
            bounds = new Rect(left, top, width, height);
            string tag = info.AutomationId ?? "";
            if (Privacy.ProtectedRole(tag) || Privacy.ProtectedRole(info.LocalizedControlType)) throw Private();
            bool enabled = info.IsEnabled;
            string kind = "", state = "";
            var actions = new List<string>();

            if (edit) {
                kind = "输入框";
                // An absent flag must not make an unknown, windowless input writable.
                object protection=node.GetCachedPropertyValue(AutomationElement.IsPasswordProperty,true);
                if (!(protection is bool) && (handle==IntPtr.Zero ||
                    Win.Class(handle).IndexOf("edit",StringComparison.OrdinalIgnoreCase)<0)) return null;
                var value = Pattern<ValuePattern>(node, ValuePattern.Pattern);
                if (value != null && !value.Current.IsReadOnly) actions.Add("set_value");
                else state = "只读或不支持替换";
            } else if (type == ControlType.RadioButton || type == ControlType.TabItem ||
                       type == ControlType.ListItem || type == ControlType.TreeItem ||
                       type == ControlType.DataItem) {
                kind = type == ControlType.RadioButton ? "单选项" : type == ControlType.TabItem ? "页签" : "选项";
                var item = Pattern<SelectionItemPattern>(node, SelectionItemPattern.Pattern);
                if (item != null) {
                    state = item.Current.IsSelected ? "已选中" : "未选中";
                    if (!item.Current.IsSelected) actions.Add("select");
                }
            } else if (type == ControlType.CheckBox || type == ControlType.Button ||
                       type == ControlType.SplitButton || type == ControlType.Hyperlink ||
                       type == ControlType.MenuItem) {
                kind = type == ControlType.CheckBox ? "复选框" : type == ControlType.Hyperlink ? "链接" :
                    type == ControlType.MenuItem ? "菜单项" : "按钮";
                var toggle = Pattern<TogglePattern>(node, TogglePattern.Pattern);
                if (toggle != null) {
                    state = ToggleLabel(toggle.Current.ToggleState);
                    actions.Add("toggle");
                } else if (Pattern<InvokePattern>(node, InvokePattern.Pattern) != null) {
                    actions.Add("invoke");
                }
            } else if (type == ControlType.ComboBox) {
                kind = "下拉框";
            } else if (type == ControlType.Text && !inDocument) {
                kind = "文字";
            } else if (type == ControlType.StatusBar) {
                kind = "状态栏";
            }
            if (type == ControlType.ComboBox || type == ControlType.TreeItem || type == ControlType.MenuItem ||
                type == ControlType.SplitButton) {
                var ex = Pattern<ExpandCollapsePattern>(node, ExpandCollapsePattern.Pattern);
                if (ex != null) {
                    var mode = ex.Current.ExpandCollapseState;
                    if (mode == ExpandCollapseState.Expanded || mode == ExpandCollapseState.PartiallyExpanded) {
                        state = "已展开";
                        actions.Add("collapse");
                    } else if (mode == ExpandCollapseState.Collapsed) {
                        state = "已收起";
                        actions.Add("expand");
                    }
                }
            }
            if (root || type == ControlType.List || type == ControlType.Pane || type == ControlType.Tree ||
                type == ControlType.Document || type == ControlType.DataGrid || type == ControlType.Table) {
                var scroll = Pattern<ScrollPattern>(node, ScrollPattern.Pattern);
                if (scroll != null) {
                    if (scroll.Current.VerticallyScrollable) {
                        if (scroll.Current.VerticalScrollPercent > 0) actions.Add("scroll_up");
                        if (scroll.Current.VerticalScrollPercent < 100) actions.Add("scroll_down");
                    }
                    if (scroll.Current.HorizontallyScrollable) {
                        if (scroll.Current.HorizontalScrollPercent > 0) actions.Add("scroll_left");
                        if (scroll.Current.HorizontalScrollPercent < 100) actions.Add("scroll_right");
                    }
                    if (actions.Count > 0) { kind = "滚动区"; state = ScrollLabel(scroll); }
                }
            }
            if (kind.Length == 0) return null;
            // In particular, do not call ValuePattern.Current.Value, TextPattern, or GetWindowText
            // on an edit. Some providers also expose the current value as its accessible name.
            bool hideName = edit || type == ControlType.ComboBox || type == ControlType.Document || kind=="滚动区" ||
                type == ControlType.DataItem || root;
            string raw = hideName ? "" : node.Current.Name;
            if (Privacy.Sensitive(raw)) throw Private();
            string label = hideName ? (edit ? InputLabel(node, target, client) : "") : Privacy.Label(raw);
            if (!enabled) { state = "不可用"; actions.Clear(); }
            if (actions.Count > 0 && !hideName && raw != null && raw.Length > 96)
                actions.Clear(); // A shortened label is not an unambiguous action preview.
            if (label.Length == 0 && actions.Count == 0 && state.Length == 0) return null;
            bool status=!root && !inDocument && enabled && actions.Count==0 &&
                (type==ControlType.Text || type==ControlType.StatusBar) && !String.IsNullOrWhiteSpace(raw) &&
                raw.Length<=96 && raw.Trim()==label;
            return new Cell(node, bounds, label, kind, state, actions, tag, type, status);
        }

        private static string ToggleLabel(ToggleState value) {
            return value == ToggleState.On ? "已勾选" : value == ToggleState.Off ? "未勾选" : "部分勾选";
        }
        private static string ScrollLabel(ScrollPattern scroller) {
            var value = new List<string>();
            if (scroller.Current.VerticallyScrollable)
                value.Add("垂直 " + scroller.Current.VerticalScrollPercent.ToString("R",CultureInfo.InvariantCulture) + "%");
            if (scroller.Current.HorizontallyScrollable)
                value.Add("水平 " + scroller.Current.HorizontalScrollPercent.ToString("R",CultureInfo.InvariantCulture) + "%");
            return String.Join("，", value);
        }
        internal bool Hit(WindowIdentity target, int x, int y) {
            if (!Contains(x,y) || Win.Root(Win.WindowFromPoint(new Win.Pt(x,y))) != target.Handle) return false;
            AutomationElement at = AutomationElement.FromPoint(new Point(x,y));
            for (int i = 0; at != null && i < 16; i++) {
                if (at.Current.ProcessId != target.Pid || at.Current.IsPassword) return false;
                if (Automation.Compare(at, Node)) return true;
                var handle = new IntPtr(at.Current.NativeWindowHandle);
                if (handle == target.Handle) return false;
                at = TreeWalker.ControlViewWalker.GetParent(at);
            }
            return false;
        }
        internal bool Contains(int x, int y) { return x >= Box.Left && x < Box.Right && y >= Box.Top && y < Box.Bottom; }
        internal bool StillCurrent(WindowIdentity window, Rect client,string action) {
            bool children,document;
            var next=Inspect(window,Node.GetUpdatedCache(Metadata()),client,
                new IntPtr(Node.Cached.NativeWindowHandle)==window.Handle,false,out children,out document);
            return SameAs(next) && next.Supports(action);
        }
        // A check can only revisit this exact, approved visible object.
        // Do not read a Name while resolving its identity or ancestry.
        private bool Here(WindowIdentity window, bool checkLabel) {
            if (Node.Current.ControlType!=type || (Node.Current.AutomationId??"")!=automationId ||
                Node.Current.NativeWindowHandle!=Node.Cached.NativeWindowHandle || !Node.Current.IsEnabled)
                return false;
            var bounds=Node.Current.BoundingRectangle;
            if(bounds.IsEmpty || !bounds.Contains(Box.Left+1,Box.Top+1))return false;
            if(checkLabel && (!status || !Hit(window,(int)(Box.Left+Box.Width/2),(int)(Box.Top+Box.Height/2)))) return false;
            var node=Node;
            for(int depth=0; depth<24 && node!=null; depth++){
                var info=node.Current;
                var h=new IntPtr(info.NativeWindowHandle);
                var role=info.ControlType;
                if(info.ProcessId!=window.Pid || info.IsOffscreen ||
                    Password(info.IsPassword,h) || Privacy.ProtectedRole(info.AutomationId) ||
                    Privacy.ProtectedRole(info.LocalizedControlType) ||
                    (h!=IntPtr.Zero && Win.Root(h)!=window.Handle))return false;
                if (checkLabel && (role==ControlType.Edit || role==ControlType.ComboBox ||
                    role==ControlType.DataItem || role==ControlType.Document))return false;
                if(h==window.Handle && Automation.Compare(node,window.Element())) return true;
                node=TreeWalker.ControlViewWalker.GetParent(node);
            }
            return false;
        }
        internal static bool Signal(string name) {
            return name=="saved" || name=="exported" || name=="completed";
        }
        private static bool Match(string word,string expected) {
            if(expected=="saved")return word=="已保存" || word=="保存成功" || word=="Saved";
            if(expected=="exported")return word=="导出完成" || word=="导出成功" || word=="Exported";
            if(expected=="completed")return word=="已完成" || word=="操作完成" || word=="Completed";
            return false;
        }
        internal bool StatusReady(WindowIdentity target) {
            return Here(target,true) && Node.Current.Name==Label;
        }
        internal bool NewSignal(WindowIdentity target,string expected) {
            if (!Here(target,true))return false;
            string label=Node.Current.Name;
            return !Privacy.Sensitive(label) && !Match(Label,expected) && Match(label,expected) && Here(target,true);
        }
        internal double? Status(WindowIdentity target,string action) {
            if(action=="invoke" || action=="set_value") return null;
            if(!Here(target,false))return null;
            if(action=="toggle"){
                var p=Pattern<TogglePattern>(Node,TogglePattern.Pattern);
                if(p!=null)return (int)p.Current.ToggleState;
            }else if(action=="select"){
                var p=Pattern<SelectionItemPattern>(Node,SelectionItemPattern.Pattern);
                if(p!=null)return p.Current.IsSelected?1:0;
            }else if(action=="expand"||action=="collapse"){
                var p=Pattern<ExpandCollapsePattern>(Node,ExpandCollapsePattern.Pattern);
                if(p!=null)return (int)p.Current.ExpandCollapseState;
            }else if(action.StartsWith("scroll_",StringComparison.Ordinal)){
                var p=Pattern<ScrollPattern>(Node,ScrollPattern.Pattern);
                if(p!=null){
                    double pos=action=="scroll_up"||action=="scroll_down"
                        ? p.Current.VerticalScrollPercent:p.Current.HorizontalScrollPercent;
                    if(pos>=0 && pos<=100)return pos;
                }
            }
            return null;
        }
        internal void Apply(string action, string text, bool small, Action guard, bool fieldOnly = false) {
            // Obtain only the pattern which was present during review. Verify
            // focus again immediately before that one provider call.
            if (!Supports(action) || (fieldOnly && action != FormAction))
                throw new Block("stale", "控件已不支持指定操作。");
            var handle = new IntPtr(Node.Current.NativeWindowHandle);
            if(!fieldOnly && handle!=IntPtr.Zero && (action=="toggle" || action=="invoke" || action=="select") &&
                (type==ControlType.Button || type==ControlType.CheckBox || type==ControlType.RadioButton)) {
                string native = Win.Class(handle);
                if(native.Equals("Button",StringComparison.OrdinalIgnoreCase) ||
                   native.StartsWith("WindowsForms10.BUTTON.",StringComparison.OrdinalIgnoreCase)) {
                    guard();
                    Win.ClickButton(handle);
                    return;
                }
            }
            switch(action) {
                case "invoke": {
                    var p = (InvokePattern)Node.GetCurrentPattern(InvokePattern.Pattern);
                    guard(); p.Invoke(); break;
                }
                case "set_value": {
                    var p = (ValuePattern)Node.GetCurrentPattern(ValuePattern.Pattern);
                    if (p.Current.IsReadOnly || Node.Current.IsPassword || Privacy.Sensitive(text))
                        throw new Block("private", "不能向这个输入框写入。");
                    guard(); p.SetValue(text); break;
                }
                case "toggle": {
                    var p = (TogglePattern)Node.GetCurrentPattern(TogglePattern.Pattern);
                    guard(); p.Toggle(); break;
                }
                case "select": {
                    var p = (SelectionItemPattern)Node.GetCurrentPattern(SelectionItemPattern.Pattern);
                    guard(); p.Select(); break;
                }
                case "expand":
                case "collapse": {
                    var p = (ExpandCollapsePattern)Node.GetCurrentPattern(ExpandCollapsePattern.Pattern);
                    guard();
                    if (action == "expand") p.Expand(); else p.Collapse();
                    break;
                }
                case "scroll_up":
                case "scroll_down":
                case "scroll_left":
                case "scroll_right": {
                    var p = (ScrollPattern)Node.GetCurrentPattern(ScrollPattern.Pattern);
                    var none = ScrollAmount.NoAmount;
                    var less=small?ScrollAmount.SmallDecrement:ScrollAmount.LargeDecrement;
                    var more=small?ScrollAmount.SmallIncrement:ScrollAmount.LargeIncrement;
                    var horizontal = action == "scroll_left" ? less : action == "scroll_right" ? more : none;
                    var vertical = action == "scroll_up" ? less : action == "scroll_down" ? more : none;
                    guard(); p.Scroll(horizontal, vertical); break;
                }
                default: throw new Block("invalid", "未知窗口动作。");
            }
        }
    }
}
