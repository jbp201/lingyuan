using System;
using System.Globalization;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;

namespace Lingyuan.WindowAccess {
    internal static class Program {
        [MTAThread]
        internal static int Main(string[] args) {
            long hwnd;
            int pid;
            if (args.Length != 2 || !Int64.TryParse(args[0], out hwnd) || hwnd==0 ||
                !Int32.TryParse(args[1],out pid) || pid<=0 || !Console.IsInputRedirected || !Console.IsOutputRedirected)
                return 2;
            Win.Dpi();
            Console.InputEncoding = new UTF8Encoding(false);
            Console.OutputEncoding = new UTF8Encoding(false);
            var serializer = new JavaScriptSerializer { MaxJsonLength=262144, RecursionLimit=10 };
            var session = new Session(new IntPtr(hwnd), pid);
            string line;
            while ((line=Console.ReadLine())!=null) {
                if(line.Length>8192)return 3;
                object answer;
                try {
                    var request=serializer.Deserialize<Request>(line);
                    answer=new { ok=true, value=session.Dispatch(request) };
                } catch (Block error) {
                    answer=new { ok=false, code=error.Code, note=error.Message };
                } catch (ElementNotAvailableException) {
                    answer=new { ok=false, code="stale", note="目标控件已移除，请重新观察。" };
                } catch (Exception) {
                    answer=new { ok=false, code="unavailable", note="无法读取或操作此应用的控件。请检查窗口和系统权限。" };
                }
                Console.WriteLine(serializer.Serialize(answer));
                Console.Out.Flush();
            }
            return 0;
        }
    }
}
