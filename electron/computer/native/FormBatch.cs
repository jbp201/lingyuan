using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace Lingyuan.WindowAccess {
    internal sealed class FormField {
        public string control { get; set; }
        public string action { get; set; }
        public string text { get; set; }
        public bool? @checked { get; set; }
    }

    internal sealed partial class Session {
        private sealed class FormItem {
            internal Cell Original;
            internal string Action, Text;
            internal bool? Desired;
        }
        private sealed class FormPlan {
            internal readonly List<FormItem> Items = new List<FormItem>();
            internal readonly Stopwatch Executing = new Stopwatch();
            internal readonly Stopwatch BatchTime = new Stopwatch();
            internal Reading Source;
            internal int[] Selected;
            internal int Cursor;
            internal bool Activated;
        }
        private FormPlan form;
        private static readonly Regex restrictedChoice = new Regex(
            @"提交|付款|签署|签约|授予权限|授权|删除|同意(?:条款|协议|并)|接受(?:条款|协议)|submit|authorize|confirm (?:order|purchase)|accept (?:the )?terms|delete",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

        private static string FieldKey(Cell cell) {
            return cell.Label.Normalize(NormalizationForm.FormKC);
        }
        private static Block Ambiguous() {
            return new Block("invalid","同页填写需要清晰、唯一的字段标签和位置。请重新观察，逐项核对。");
        }
        private static Cell Unique(Page page, FormItem row) {
            var prior=row.Original;
            if (String.IsNullOrWhiteSpace(prior.Label) || prior.Label.EndsWith("…",StringComparison.Ordinal))
                throw Ambiguous();
            string key=FieldKey(prior);
            Cell current=null;
            foreach (var cell in page.Cells) {
                if (cell.Kind!="输入框" && cell.Kind!="复选框" && cell.Kind!="单选项") continue;
                if (!String.Equals(FieldKey(cell),key,StringComparison.OrdinalIgnoreCase)) continue;
                if (current!=null) throw Ambiguous();
                current=cell;
            }
            if (current==null || !current.SameAs(prior) || current.FormAction!=row.Action) throw Stale();
            if (page.Cells.Any(c=>c!=current && c.FormAction!=null && c.Box.IntersectsWith(current.Box)))
                throw Ambiguous();
            return current;
        }

        private object PrepareForm(Request request) {
            CheckTarget(false);
            var source=latest;
            Reset();
            if (source==null || (level!="form" && level!="full") || request.fields==null ||
                String.IsNullOrEmpty(request.ticket)) throw Stale();
            source.RequireForm(request.fields.Length);
            if (!Win.CurrentDesktop(target.Handle)) throw Focus();
            var plan=new FormPlan {Source=source};
            bool radio=false;
            var seen=new HashSet<string>(StringComparer.Ordinal);
            foreach (var field in request.fields) {
                if (field==null || !seen.Add(field.control)) throw Stale();
                var prior=source.Items.SingleOrDefault(c=>c.Id==field.control);
                if (prior==null) throw Stale();
                var row=new FormItem { Original=prior };
                switch(field.action) {
                    case "set_value":
                        if (field.@checked.HasValue || String.IsNullOrWhiteSpace(field.text) ||
                            field.text.Length>160 || field.text.Any(c=>Char.IsControl(c) ||
                            Char.GetUnicodeCategory(c)==System.Globalization.UnicodeCategory.Format) ||
                            Privacy.Sensitive(field.text))
                            throw new Block("invalid","只允许普通、非敏感的单行文字。");
                        row.Text=field.text;
                        row.Action="set_value";
                        break;
                    case "set_checked":
                        if (!field.@checked.HasValue || field.text!=null ||
                            (prior.State!="已勾选" && prior.State!="未勾选")) throw Stale();
                        row.Desired=field.@checked;
                        row.Action="toggle";
                        break;
                    case "select":
                        if (radio || field.@checked.HasValue || field.text!=null || prior.State!="未选中") throw Stale();
                        radio=true;
                        row.Desired=true;
                        row.Action="select";
                        break;
                    default: throw Stale();
                }
                if (prior.FormAction!=row.Action || !prior.Permits(level,row.Action)) throw Stale();
                if(row.Action!="set_value" && restrictedChoice.IsMatch(FieldKey(prior)))
                    throw new Block("invalid","提交、授权或其他敏感确认不能加入批量填写。");
                plan.Items.Add(row);
            }
            var page=new Page(target);
            if(page.Client!=client)throw Stale();
            source.VerifyForm(page,plan.Items.Count);
            foreach(var item in plan.Items) Unique(page,item);
            CheckTarget(false);
            form=plan;
            ticket=request.ticket;
            since.Restart();
            return new { target=target.Public(),fields=plan.Items.Select(row=>row.Original.Public(client,level)).ToArray() };
        }

        private void FormGuard(FormPlan plan, bool foreground) {
            CheckTarget(foreground);
            if (since.ElapsedMilliseconds>=75000 || plan.Source.Age.ElapsedMilliseconds>=120000 ||
                plan.Executing.ElapsedMilliseconds>=6500 || plan.BatchTime.ElapsedMilliseconds>=20000)
                throw new Block("expired","本次表单填写已超时。");
            plan.Source.RequireForm(plan.Items.Count);
            if(!Win.CurrentDesktop(target.Handle))throw Focus();
            if ((level!="form" && level!="full") || client!=Win.Bounds(target.Handle))throw Stale();
        }

        private Cell PendingField(FormPlan plan, bool foreground) {
            FormGuard(plan,foreground);
            var page=new Page(target);
            if(page.Client!=client)throw Stale();
            plan.Source.VerifyForm(page,plan.Items.Count);
            // A previously verified checkbox must still be in the approved
            // state. Other visible editable controls must retain their
            // original metadata. The contents of edits are never queried.
            foreach(var before in plan.Source.Items) {
                if(before.FormAction==null)continue;
                var current=page.Cells.FirstOrDefault(item=>item.SameIdentity(before));
                if(current==null)throw Stale();
                var done=plan.Selected.Take(plan.Cursor).Select(i=>plan.Items[i]).FirstOrDefault(row=>row.Original==before);
                if(done!=null && done.Desired.HasValue) {
                    var wanted=done.Action=="select"?"已选中":done.Desired.Value?"已勾选":"未勾选";
                    if(current.State!=wanted)throw Stale();
                }else if(current.State!=before.State || current.FormAction!=before.FormAction)throw Stale();
            }
            Cell next=null;
            // Check every remaining selected target before touching the next.
            // A change in an unselected control's permission must not be used
            // to substitute that control for a selected one.
            for(int i=plan.Cursor;i<plan.Selected.Length;i++){
                var row=plan.Items[plan.Selected[i]];
                var found=Unique(page,row);
                if(!found.Permits(level,row.Action))throw Stale();
                if(foreground && !found.Hit(target,(int)(found.Box.Left+found.Box.Width/2),
                    (int)(found.Box.Top+found.Box.Height/2)))throw Stale();
                if(i==plan.Cursor)next=found;
            }
            FormGuard(plan,foreground);
            return next;
        }
        private static void SelectFields(FormPlan plan, int[] chosen) {
            if(chosen==null || chosen.Length==0 || chosen.Length>plan.Items.Count)throw Stale();
            int prior=-1;
            foreach(int i in chosen) {
                if(i<=prior || i>=plan.Items.Count)throw Stale();
                prior=i;
            }
            plan.Selected=(int[])chosen.Clone();
            plan.BatchTime.Start();
        }

        // The native plan consumes a single ordered selection. Between steps
        // only the trusted host can ask for the next index; it cannot add a
        // new field or change a value. Retain focus only on this exact target.
        private object ApplyForm(Request request) {
            var plan=form;
            if(plan==null)throw Stale();
            bool keep=false, issued=false;
            try {
                VerifyTicket(request);
                bool first=plan.Selected==null;
                if(first)SelectFields(plan,request.selected);
                else if(request.selected!=null)throw Stale();
                plan.Executing.Restart();
                int index=plan.Selected[plan.Cursor];
                if(!request.index.HasValue || request.index.Value!=index)throw Stale();
                if(first){
                    PendingField(plan,false);
                    Activate();
                    plan.Activated=true;
                }
                var row=plan.Items[index];
                var current=PendingField(plan,true);
                int cx=(int)(current.Box.Left+Math.Floor(current.Box.Width/2));
                int cy=(int)(current.Box.Top+Math.Floor(current.Box.Height/2));
                if(!current.Hit(target,cx,cy))throw Stale();
                string result="sent";
                bool already=false;
                if(row.Desired.HasValue) {
                    var before=current.Status(target,row.Action);
                    var original=row.Original.State=="已勾选"?1:0;
                    if(!before.HasValue || before.Value!=original)throw Stale();
                    already=before.Value==(row.Desired.Value?1:0);
                }
                if(already){
                    if(!current.StillCurrent(target,client,row.Action))throw Stale();
                    result="satisfied";
                }else{
                    current.Apply(row.Action,row.Text,false,delegate {
                        if(!PendingField(plan,true).SameAs(current))throw Stale();
                        if(!current.Permits(level,row.Action) || !current.StillCurrent(target,client,row.Action) ||
                            !current.Hit(target,cx,cy) || Win.GetForegroundWindow()!=target.Handle ||
                            lease.ElapsedMilliseconds>=300000 || since.ElapsedMilliseconds>=75000 ||
                            plan.Executing.ElapsedMilliseconds>=6500 || plan.BatchTime.ElapsedMilliseconds>=20000)throw Stale();
                        plan.Source.RequireForm(plan.Items.Count);
                        issued=true;
                    },true);
                    FormGuard(plan,true);
                    // Never read the value of an edit, before or after writing.
                    if(row.Desired.HasValue){
                        bool found=false;
                        for(int n=0;n<5;n++){
                            if(n>0)Thread.Sleep(40);
                            FormGuard(plan,true);
                            var state=current.Status(target,row.Action);
                            if(!state.HasValue)break;
                            if(state.Value==(row.Desired.Value?1:0)){found=true;break;}
                        }
                        if(!found)throw Stale();
                        result="verified";
                    }
                }
                FormGuard(plan,true);
                plan.Cursor++;
                keep=plan.Cursor<plan.Selected.Length;
                return new { index=index,formStatus=result,more=keep };
            } catch (Exception e) {
                var problem=e as Block;
                return new { index=request.index,formStatus=issued?"uncertain":"blocked",more=false,
                    failure=problem==null?"stale":problem.Code };
            } finally {
                if(!keep) {
                    Reset();
                    if(plan.Activated && Win.GetForegroundWindow()==target.Handle) {
                        try { CheckHost(false); if(Win.GetForegroundWindow()==target.Handle)Win.SetForegroundWindow(host); }
                        catch(Block) { /* No transfer when the host is gone or hidden. */ }
                    }
                }
            }
        }
    }
}
