using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Threading;
using System.Windows;
using System.Windows.Automation;

namespace Lingyuan.WindowAccess {
    internal sealed class Request {
        public FormField[] fields { get; set; }
        public int[] selected { get; set; }
        public int? index { get; set; }
        public string level { get; set; }
        public string checkStatus { get; set; }
        public string expect { get; set; }
        public string amount { get; set; }
        public string op { get; set; }
        public string choice { get; set; }
        public string action { get; set; }
        public string control { get; set; }
        public string text { get; set; }
        public int offset { get; set; }
        public string match { get; set; }
        public bool interactiveOnly { get; set; }
        public bool minimized { get; set; }
        public int? x { get; set; }
        public int? y { get; set; }
        public string ticket { get; set; }
    }

    internal sealed class Page {
        internal readonly Rect Client;
        internal readonly List<Cell> Cells = new List<Cell>();
        private int remaining = 512;
        private bool shortened;
        private readonly CacheRequest cache=Cell.Metadata();
        internal Page(WindowIdentity target) {
            var root = target.Element();
            Client = Win.Bounds(target.Handle);
            if (Client.IsEmpty) throw new Block("focus", "窗口没有可见内容。");
            Visit(target, root.GetUpdatedCache(cache), 0, false, null);
            target.Check();
            if (Win.Bounds(target.Handle) != Client) throw new Block("stale", "窗口在读取期间移动，请重新观察。");
        }
        private void Visit(WindowIdentity target, AutomationElement element, int depth, bool parentDocument, Cell parent) {
            if (remaining <= 0 || depth > 22) { shortened = true; return; }
            remaining--;
            bool descend, document;
            var item = Cell.Inspect(target, element, Client, depth == 0, parentDocument, out descend, out document);
            if (item != null && !(item.Kind=="文字" && parent!=null && item.Label==parent.Label)) Cells.Add(item);
            if (!descend) return;
            var walker = TreeWalker.ControlViewWalker;
            var child = walker.GetFirstChild(element,cache);
            while (child != null) {
                if (remaining <= 0) { shortened = true; break; }
                Visit(target, child, depth + 1, document,item);
                child = walker.GetNextSibling(child,cache);
            }
        }
        internal object Public(List<Cell> items, int offset, int count, string level) {
            return new {
                width=(int)Client.Width, height=(int)Client.Height,
                controls=items.Select(c => c.Public(Client,level)).ToArray(),
                truncated=offset+items.Count<count || shortened,
                next=offset+items.Count<count ? (int?)(offset+items.Count) : null
            };
        }
        // The opaque layout guard stays in this helper. Never keep a second
        // copy of the labels or expose the rest of a filtered page.
        internal byte[] Shape() {
            if (shortened) return null;
            using (var stream = new MemoryStream())
            using (var writer = new BinaryWriter(stream))
            using (var hash = SHA256.Create()) {
                foreach (var cell in Cells) cell.WriteShape(writer);
                writer.Flush();
                stream.Position = 0;
                return hash.ComputeHash(stream);
            }
        }
    }

    internal sealed partial class Session {
        private readonly IntPtr host;
        private readonly int owner;
        private readonly Dictionary<string, WindowIdentity> candidates = new Dictionary<string,WindowIdentity>();
        private WindowIdentity target;
        private readonly Stopwatch lease = new Stopwatch();
        private readonly Stopwatch since = new Stopwatch();
        private Rect client;
        // Retaining an id never starts another read or action. A fresh
        // approval covers one step or the explicit subset of one field list.
        private sealed class Reading {
            internal readonly List<Cell> Items;
            internal readonly Stopwatch Age = new Stopwatch();
            private byte[] layout;
            private int sent;
            internal Reading(List<Cell> items, Page page) {
                Items = items;
                if (items.Count(c => c.FormAction != null) > 1) layout = page.Shape();
            }
            internal void Check(string action, Cell item) {
                if (sent > 0 && (Age.ElapsedMilliseconds >= 120000 || action != item.FormAction || sent >= 4))
                    throw Stale();
            }
            internal void Verify(Page page) {
                if (layout == null) return;
                var shape = page.Shape();
                if (shape != null && layout.SequenceEqual(shape)) return;
                if (sent > 0) throw new Block("stale", "表单布局或内容已变化。请重新观察，核对后再操作。");
                layout = null; // Keep the original one-step behaviour.
            }
            internal void RequireForm(int count) {
                if (layout == null || !Age.IsRunning || Age.ElapsedMilliseconds >= 120000 ||
                    count < 2 || sent + count > 4) throw Stale();
            }
            internal void VerifyForm(Page page, int count) {
                RequireForm(count);
                var shape = page.Shape();
                if (shape == null || !layout.SequenceEqual(shape)) throw Stale();
            }
            internal string[] Remaining(Cell used, string action) {
                if (layout == null || action != used.FormAction || ++sent >= 4 || Age.ElapsedMilliseconds >= 120000)
                    return new string[0];
                // FindCurrent built a fresh UIA view with fresh ids. SameAs
                // already matched the rectangle, so consume all its aliases.
                Items.RemoveAll(c => c.FormAction == null || c.Box == used.Box);
                return Items.Select(c => c.Id).ToArray();
            }
        }
        private Reading latest, proposed, reviewing;
        private Cell pending;
        private string level, expected;
        private bool small;
        private Cell message;
        private string ticket, action, text;
        private bool point;
        private bool restoreOffered;
        private int x,y;

        internal Session(IntPtr host, int owner) {
            this.host=host;
            this.owner=owner;
        }
        private static Block Stale() { return new Block("stale", "控件、位置或状态已经变化，请重新观察后再操作。"); }
        private static Block Focus() { return new Block("focus", "前台窗口发生变化。请回到灵元，检查目标窗口再继续。"); }
        private void CheckHost(bool foreground) {
            uint current;
            if (!Win.Visible(host) || Win.GetWindowThreadProcessId(host, out current) == 0 || current != owner)
                throw new Block("gone", "灵元主窗口已不可用。");
            if (foreground && Win.GetForegroundWindow() != host) throw Focus();
        }
        private void CheckLease() {
            if (target == null || !lease.IsRunning || lease.ElapsedMilliseconds >= 300000)
                throw new Block("gone", "窗口授权已结束，请在本机重新选择。");
        }
        private void CheckTarget(bool foreground) {
            CheckLease();
            target.Check();
            CheckHost(!foreground);
            if (foreground && Win.GetForegroundWindow() != target.Handle) throw Focus();
        }
        private void Reset() {
            restoreOffered = false;
            form = null;
            proposed = latest = reviewing = null;
            pending = null;
            message = null;
            expected = null;
            small = false;
            point = false;
            ticket = action = text = null;
        }
        private object ListWindows(Request request) {
            CheckHost(true);
            if (target != null) throw Stale();
            candidates.Clear();
            int self, session;
            using (var process = Process.GetCurrentProcess()) {
                self = process.Id; session = process.SessionId;
            }
            Win.EnumWindows(delegate(IntPtr hwnd, IntPtr param) {
                try {
                    var item = WindowIdentity.TryOpen(hwnd, owner, self, session, request.minimized);
                    if (item != null) candidates.Add(item.Token, item);
                } catch (Exception) { /* Protected or disappearing windows are not offered. */ }
                return candidates.Count < 96;
            }, IntPtr.Zero);
            if (request.minimized) {
                // Unlike visible windows, two minimized windows cannot be
                // distinguished by their position. Don't guess which to show.
                var ambiguous = candidates.Values.GroupBy(c => c.App + "\n" + Privacy.Label(c.Title),
                    StringComparer.OrdinalIgnoreCase).Where(g => g.Count() > 1).SelectMany(g => g).ToArray();
                foreach (var item in ambiguous) candidates.Remove(item.Token);
            }
            CheckHost(true);
            return new { windows=candidates.Values.Select(e => e.Public()).ToArray() };
        }
        private object Restore(Request request) {
            CheckHost(true);
            WindowIdentity selected;
            if (target != null || !candidates.TryGetValue(request.choice ?? "", out selected) || !selected.Minimized)
                throw new Block("stale", "请在本机重新选择一个最小化的窗口。");
            candidates.Clear();
            ShowSelected(selected, false);
            // A restore never grants access. A fresh local choice and
            // consent are required for the now visible window.
            selected.Minimized = false;
            selected.Token = Guid.NewGuid().ToString("N");
            candidates.Add(selected.Token, selected);
            return new { target=selected.Public() };
        }
        private void ShowSelected(WindowIdentity selected, bool authorized) {
            selected.CheckMinimized(authorized);
            CheckHost(true);
            if (authorized) CheckLease();
            if (!Win.ShowWithoutActivation(selected.Handle))
                throw new Block("invalid", "系统未接受还原请求，请手动还原窗口后刷新。");
            for (int i=0; i<48 && Win.IsIconic(selected.Handle); i++) {
                Thread.Sleep(20);
                CheckHost(true);
                if (authorized) CheckLease();
            }
            selected.CheckShown();
            CheckHost(true);
            selected.Restored = true;
        }
        // No enumeration, new target, control tree or activation. The first
        // check can offer a restore. Only a separate local click can request it.
        private object Resume(bool show) {
            bool offered = restoreOffered;
            Reset();
            CheckHost(true);
            CheckLease();
            if (show && !offered) throw Stale();
            if (!Win.IsWindow(target.Handle))
                throw new Block("gone", "原窗口已关闭，请重新选择。");
            if (Win.IsIconic(target.Handle)) {
                if (!show) {
                    target.CheckMinimized(true);
                    CheckHost(true);
                    CheckLease();
                    restoreOffered = true;
                    return new { ready=false, target=target.MinimizedLabel() };
                }
                ShowSelected(target, true);
            } else {
                // A manually restored or moved window must still be an
                // ordinary, visible target on this desktop. Check before UIA.
                target.CheckShown();
                if (offered) target.Restored = true;
            }
            CheckTarget(false);
            target.Element(); // compare with the original UIA root only once visible
            var area = Win.Bounds(target.Handle);
            target.CheckShown();
            CheckHost(true);
            CheckLease();
            if (area.IsEmpty || !area.Equals(Win.Bounds(target.Handle)))
                throw new Block("stale", "位置还在变化，请等窗口稳定后重新核对。");
            // A display request is never a resume confirmation.
            return new { ready=!show, target=target.Placement(area) };
        }
        private object Grant(Request request) {
            CheckHost(true);
            if(request.level!="full" && request.level!="form" && request.level!="view")
                throw new Block("invalid","授权范围无效。");
            WindowIdentity selected;
            if (target != null || !candidates.TryGetValue(request.choice ?? "", out selected) || selected.Minimized)
                throw new Block("gone", "可选窗口已变化，请重新选择。");
            selected.Element();
            CheckHost(true);
            target=selected;
            level=request.level;
            candidates.Clear();
            lease.Restart();
            return new { target=target.Public(),level=level };
        }
        private object Observe(Request request, bool local) {
            CheckTarget(false);
            if (!local) Reset();
            if (request.offset < 0 || request.offset > 511) throw Stale();
            var page = new Page(target);
            CheckTarget(false);
            var query = (request.match??"").Trim();
            if (query.Length>48 || Privacy.Sensitive(query))throw new Block("invalid","请按普通控件名筛选。");
            var matches=page.Cells.Where(c=>(!request.interactiveOnly||
                (level=="form"?c.FormAction!=null:c.Actions.Length>0))&&
                (query.Length==0 || (c.Label+" "+c.Kind+" "+c.State).IndexOf(query,StringComparison.OrdinalIgnoreCase)>=0)).ToList();
            var items = matches.Skip(request.offset).Take(local ? 90 : 32).ToList();
            if (!local) {
                proposed = new Reading(items, page);
                client = page.Client;
                ticket = request.ticket;
                since.Restart();
            }
            return new { surface=page.Public(items,request.offset,matches.Count,level) };
        }
        private void VerifyTicket(Request request) {
            if (String.IsNullOrEmpty(request.ticket) || request.ticket != ticket || since.ElapsedMilliseconds > 75000)
                throw Stale();
        }
        private object Accept(Request request) {
            CheckTarget(false);
            VerifyTicket(request);
            if (proposed==null || client!=Win.Bounds(target.Handle)) throw Stale();
            latest = proposed;
            latest.Age.Restart();
            proposed = null;
            ticket = null;
            return new { accepted=true };
        }
        private Cell FindCurrent(Cell reference) {
            var page = new Page(target);
            if (page.Client!=client) throw Stale();
            reviewing.Verify(page);
            if (point && page.Cells.Count(c=>c.Supports("invoke") && c.Contains(x,y))!=1)
                throw new Block("stale","此位置有多个候选控件，请重新观察并按编号操作。");
            var found = page.Cells.FirstOrDefault(c => c.SameAs(reference));
            if (found==null || !found.Permits(level,action) || !found.Contains(x,y)) throw Stale();
            if(message!=null && !page.Cells.Any(c=>c.MayVerify && c.SameAs(message)))throw Stale();
            return found;
        }

        private object Prepare(Request request) {
            CheckTarget(false);
            if (latest==null) throw Stale();
            var source = latest;
            Reset();
            if(level=="view" || (level!="full" && request.action=="point"))
                throw new Block("invalid","超出本次授权范围。");
            var choices = source.Items;
            Cell item;
            if (request.action == "point") {
                point=true;
                if (!request.x.HasValue || !request.y.HasValue || request.x.Value < 0 || request.y.Value < 0 ||
                    request.x.Value >= client.Width || request.y.Value >= client.Height)
                    throw new Block("invalid", "坐标超出授权窗口。");
                x=(int)client.Left+request.x.Value;
                y=(int)client.Top+request.y.Value;
                var hits = choices.Where(c=>c.Supports("invoke") && c.Contains(x,y)).ToList();
                if(hits.Count!=1)throw new Block("invalid", "位置没有对应唯一的可点击控件，请使用控件编号。");
                item=hits[0]; action="invoke";
            } else {
                item = choices.FirstOrDefault(c=>c.Id==request.control);
                if (item == null) throw Stale();
                action=request.action;
                x=(int)(item.Box.Left+Math.Floor(item.Box.Width/2));
                y=(int)(item.Box.Top+Math.Floor(item.Box.Height/2));
            }
            if (!item.Permits(level,action))throw new Block("invalid", "本次授权不支持该动作。");
            if(request.amount!=null){
                if(!action.StartsWith("scroll_",StringComparison.Ordinal)||
                    (request.amount!="small" && request.amount!="page"))throw Stale();
                small=request.amount=="small";
            }
            if(request.checkStatus!=null||request.expect!=null){
                if(action!="invoke"||!Cell.Signal(request.expect)||level!="full")throw Stale();
                message=choices.FirstOrDefault(c=>c.MayVerify&&c.Id==request.checkStatus);
                if(message==null)throw Stale();
                expected=request.expect;
            }
            source.Check(action, item);
            if (action=="set_value") {
                if (String.IsNullOrWhiteSpace(request.text) || request.text.Length>800 || request.text.Any(c=>char.IsControl(c)||c=='\u2028'||c=='\u2029') ||
                    Privacy.Sensitive(request.text))throw new Block("invalid", "只允许一次填写不含敏感内容的普通单行文字。");
                text=request.text;
            } else if(request.text!=null)throw Stale();
            reviewing = source;
            pending = FindCurrent(item);
            CheckTarget(false);
            ticket=request.ticket;
            since.Restart();
            return new { control=item.Public(client,level), statusControl=message==null?null:message.Public(client,level),
                x=x-(int)client.Left, y=y-(int)client.Top };
        }
        private void Activate() {
            CheckTarget(false);
            // Windows may decline the foreground request. Never attach input
            // queues, press keys, click the desktop, or force an activation.
            if (!Win.SetForegroundWindow(target.Handle)) throw Focus();
            for(int i=0;i<16;i++) {
                var foreground=Win.GetForegroundWindow();
                if (foreground==target.Handle)return;
                if (foreground!=IntPtr.Zero && foreground!=host)throw Focus();
                Thread.Sleep(15);
            }
            throw Focus();
        }
        private object Apply(Request request) {
            VerifyTicket(request);
            if (pending==null || action==null)throw Stale();
            Cell original=pending;
            ticket=null;
            pending=null;
            bool issued=false, activated=false;
            var executing=Stopwatch.StartNew();
            Reading remaining = null;
            try {
                CheckTarget(false);
                reviewing.Check(action, original);
                if(client!=Win.Bounds(target.Handle))throw Stale();
                Activate();
                activated=true;
                CheckTarget(true);
                var current=FindCurrent(original);
                if(!current.Hit(target,x,y))throw Stale();
                double? before=current.Status(target,action);
                current.Apply(action,text,small,delegate {
                    CheckTarget(true);
                    reviewing.Check(action, original);
                    if (!current.Permits(level,action) || (message!=null&&!message.StatusReady(target)) ||
                        Win.Bounds(target.Handle)!=client || !current.StillCurrent(target,client,action) ||
                        !current.Hit(target,x,y) || Win.GetForegroundWindow()!=target.Handle ||
                        since.ElapsedMilliseconds>75000 || lease.ElapsedMilliseconds>=300000 ||
                        executing.ElapsedMilliseconds>6500)throw Stale();
                    issued=true;
                });
                CheckTarget(true);
                double? after=null;
                bool appeared=false;
                // Never retry an action. Only sample a state of the same
                // control or a single expressly approved fixed status cue.
                if(message!=null && executing.ElapsedMilliseconds<6150){
                    Thread.Sleep(180);
                    CheckTarget(true);
                    if(client==Win.Bounds(target.Handle)){
                        try { appeared=message.NewSignal(target,expected); }
                        catch(Exception) { appeared=false; }
                    }
                }else if(before.HasValue){
                    for(int n=0;n<5 && executing.ElapsedMilliseconds<6300;n++){
                        if(n>0)Thread.Sleep(50);
                        CheckTarget(true);
                        if(client!=Win.Bounds(target.Handle)){after=null;break;}
                        try{ after=current.Status(target,action); }
                        catch(Exception){after=null;}
                        if(!after.HasValue || after!=before)break;
                    }
                }
                CheckTarget(true);
                if(client!=Win.Bounds(target.Handle)){after=null;appeared=false;}
                var unused = action=="set_value" || (after.HasValue && after!=before)
                    ? reviewing.Remaining(current, action):new string[0];
                if (unused.Length > 0) remaining = reviewing;
                return new { completed=true, check=new {before=before,after=after,appeared=appeared}, unused=unused };
            } catch (Exception) {
                if (issued)throw new Block("uncertain","操作已交给目标窗口，但未能核对结果。请在本机确认，勿直接重试。");
                throw;
            } finally {
                Reset();
                latest = remaining;
                if (activated && Win.GetForegroundWindow()==target.Handle && Win.Visible(host))Win.SetForegroundWindow(host);
            }
        }

        internal object Dispatch(Request request) {
            switch (request.op) {
                case "windows": return ListWindows(request);
                case "restore": return Restore(request);
                case "grant": return Grant(request);
                case "restrict":
                    CheckTarget(false);
                    if(!((level=="full" && (request.level=="form"||request.level=="view")) ||
                        (level=="form"&&request.level=="view")))
                        throw new Block("invalid","扩大授权需要重新选择窗口。");
                    Reset();
                    level=request.level;
                    return new {level=level};
                case "inspect": return Observe(request,true);
                case "observe": return Observe(request,false);
                case "accept": return Accept(request);
                case "prepare": return Prepare(request);
                case "apply": return Apply(request);
                case "prepareForm": return PrepareForm(request);
                case "applyForm": return ApplyForm(request);
                case "dropForm":
                    if (form != null && ticket == request.ticket && form.Selected == null) Reset();
                    return new { ready=true };
                case "resume": return Resume(false);
                case "restorePaused": return Resume(true);
                default: throw new Block("invalid","未知本机窗口请求。");
            }
        }
    }
}
