using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Threading;
using System.Windows;
using System.Windows.Automation;

namespace Lingyuan.WindowAccess {
    internal sealed class Request {
        public string op { get; set; }
        public string choice { get; set; }
        public string action { get; set; }
        public string control { get; set; }
        public string text { get; set; }
        public int offset { get; set; }
        public string match { get; set; }
        public bool interactiveOnly { get; set; }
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
        internal object Public(List<Cell> items, int offset, int count) {
            return new {
                width=(int)Client.Width, height=(int)Client.Height,
                controls=items.Select(c => c.Public(Client)).ToArray(),
                truncated=offset+items.Count<count || shortened,
                next=offset+items.Count<count ? (int?)(offset+items.Count) : null
            };
        }
    }

    internal sealed class Session {
        private readonly IntPtr host;
        private readonly int owner;
        private readonly Dictionary<string, WindowIdentity> candidates = new Dictionary<string,WindowIdentity>();
        private WindowIdentity target;
        private readonly Stopwatch lease = new Stopwatch();
        private readonly Stopwatch since = new Stopwatch();
        private Rect client;
        private List<Cell> latest, proposed;
        private Cell pending;
        private string ticket, action, text;
        private bool point;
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
        private void CheckTarget(bool foreground) {
            if (target == null || !lease.IsRunning || lease.ElapsedMilliseconds >= 300000)
                throw new Block("gone", "窗口授权已结束，请在本机重新选择。");
            target.Check();
            CheckHost(!foreground);
            if (foreground && Win.GetForegroundWindow() != target.Handle) throw Focus();
        }
        private void Reset() {
            proposed = latest = null;
            pending = null;
            point = false;
            ticket = action = text = null;
        }
        private object ListWindows() {
            CheckHost(true);
            if (target != null) throw Stale();
            candidates.Clear();
            int self, session;
            using (var process = Process.GetCurrentProcess()) {
                self = process.Id; session = process.SessionId;
            }
            Win.EnumWindows(delegate(IntPtr hwnd, IntPtr param) {
                try {
                    var item = WindowIdentity.TryOpen(hwnd, owner, self, session);
                    if (item != null) candidates.Add(item.Token, item);
                } catch (Exception) { /* Protected or disappearing windows are not offered. */ }
                return candidates.Count < 96;
            }, IntPtr.Zero);
            CheckHost(true);
            return new { windows=candidates.Values.Select(e => e.Public()).ToArray() };
        }
        private object Grant(Request request) {
            CheckHost(true);
            WindowIdentity selected;
            if (target != null || !candidates.TryGetValue(request.choice ?? "", out selected))
                throw new Block("gone", "可选窗口已变化，请重新选择。");
            selected.Element();
            CheckHost(true);
            target=selected;
            candidates.Clear();
            lease.Restart();
            return new { target=target.Public() };
        }
        private object Observe(Request request, bool local) {
            CheckTarget(false);
            if (request.offset < 0 || request.offset > 511) throw Stale();
            var page = new Page(target);
            CheckTarget(false);
            var query = (request.match??"").Trim();
            if (query.Length>48 || Privacy.Sensitive(query))throw new Block("invalid","请按普通控件名筛选。");
            var matches=page.Cells.Where(c=>(!request.interactiveOnly||c.Actions.Length>0)&&
                (query.Length==0 || (c.Label+" "+c.Kind+" "+c.State).IndexOf(query,StringComparison.OrdinalIgnoreCase)>=0)).ToList();
            var items = matches.Skip(request.offset).Take(local ? 90 : 32).ToList();
            if (!local) {
                Reset();
                proposed = items;
                client = page.Client;
                ticket = request.ticket;
                since.Restart();
            }
            return new { surface=page.Public(items,request.offset,matches.Count) };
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
            proposed = null;
            ticket = null;
            return new { accepted=true };
        }
        private Cell FindCurrent(Cell reference) {
            var page = new Page(target);
            if (page.Client!=client) throw Stale();
            if (point && page.Cells.Count(c=>c.Supports("invoke") && c.Contains(x,y))!=1)
                throw new Block("stale","此位置有多个候选控件，请重新观察并按编号操作。");
            var found = page.Cells.FirstOrDefault(c => c.SameAs(reference));
            if (found==null || !found.Supports(action) || !found.Contains(x,y)) throw Stale();
            return found;
        }

        private object Prepare(Request request) {
            CheckTarget(false);
            if (latest==null) throw Stale();
            var choices = latest;
            Reset();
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
            if (!item.Supports(action))throw new Block("invalid", "此控件不支持请求的动作。");
            if (action=="set_value") {
                if (String.IsNullOrWhiteSpace(request.text) || request.text.Length>800 || request.text.Any(c=>char.IsControl(c)||c=='\u2028'||c=='\u2029') ||
                    Privacy.Sensitive(request.text))throw new Block("invalid", "只允许一次填写不含敏感内容的普通单行文字。");
                text=request.text;
            } else if(request.text!=null)throw Stale();
            pending = FindCurrent(item);
            CheckTarget(false);
            ticket=request.ticket;
            since.Restart();
            return new { control=item.Public(client), x=x-(int)client.Left, y=y-(int)client.Top };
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
            try {
                CheckTarget(false);
                if(client!=Win.Bounds(target.Handle))throw Stale();
                Activate();
                activated=true;
                CheckTarget(true);
                var current=FindCurrent(original);
                if(!current.Hit(target,x,y))throw Stale();
                string after=current.Apply(action,text,delegate {
                    CheckTarget(true);
                    if (Win.Bounds(target.Handle)!=client || !current.StillCurrent(target,client,action) ||
                        !current.Hit(target,x,y) || Win.GetForegroundWindow()!=target.Handle ||
                        since.ElapsedMilliseconds>75000 || lease.ElapsedMilliseconds>=300000 ||
                        executing.ElapsedMilliseconds>6500)throw Stale();
                    issued=true;
                });
                CheckTarget(true);
                return new { completed=true, state=after };
            } catch (Exception) {
                if (issued)throw new Block("uncertain","操作已交给目标窗口，但未能核对结果。请在本机确认，勿直接重试。");
                throw;
            } finally {
                Reset();
                if (activated && Win.GetForegroundWindow()==target.Handle && Win.Visible(host))Win.SetForegroundWindow(host);
            }
        }

        internal object Dispatch(Request request) {
            switch (request.op) {
                case "windows": return ListWindows();
                case "grant": return Grant(request);
                case "inspect": return Observe(request,true);
                case "observe": return Observe(request,false);
                case "accept": return Accept(request);
                case "prepare": return Prepare(request);
                case "apply": return Apply(request);
                case "resume": CheckTarget(false); target.Element(); Reset(); return new { ready=true };
                default: throw new Block("invalid","未知本机窗口请求。");
            }
        }
    }
}
