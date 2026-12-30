using System;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;

namespace Lingyuan.WindowAccess {
    internal static class Program {
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true)]
        private static extern uint QueryDosDeviceW(string name, StringBuilder target, int capacity);

        // Only examine one local DOS device name. Never open a path or
        // resolve a network mapping. This mode has no UI automation session.
        private static bool LocalVolume(string letter) {
            if(letter.Length!=1 || letter[0]<'A' || letter[0]>'Z')return false;
            var target=new StringBuilder(1024);
            if(QueryDosDeviceW(letter+":",target,target.Capacity)==0)return false;
            const string prefix=@"\Device\HarddiskVolume";
            var value=target.ToString();
            if(!value.StartsWith(prefix,StringComparison.OrdinalIgnoreCase) || value.Length<=prefix.Length)return false;
            for(int i=prefix.Length;i<value.Length;i++)
                if(value[i]<'0' || value[i]>'9')return false;
            return true;
        }

        [MTAThread]
        internal static int Main(string[] args) {
            if(args.Length==2 && args[0]=="--local-drive")return LocalVolume(args[1]) ? 0 : 4;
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
