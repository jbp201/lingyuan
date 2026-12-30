using System;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace Lingyuan.LocalConsole
{
    // Windows 10 1809+ pseudoconsole. Only the trusted System32 shell is
    // started. The selected project is the working directory, never shell text.
    internal static class Native
    {
        internal const uint Sync = 0x00100000, Suspended = 4, Extended = 0x00080000;
        internal const uint KillOnClose = 0x2000;
        internal const int AttributeConsole = 0x00020016, AttributeJobs = 0x0002000D;
        [StructLayout(LayoutKind.Sequential)]
        internal struct Coord { internal short X, Y; }
        [StructLayout(LayoutKind.Sequential)]
        internal struct Startup {
            internal int cb;
            internal IntPtr reserved, desktop, title;
            internal int x, y, sizeX, sizeY, width, height, fill, flags;
            internal short show, bytes;
            internal IntPtr reserved2, input, output, error;
        }
        [StructLayout(LayoutKind.Sequential)]
        internal struct Ex { internal Startup info; internal IntPtr attributes; }
        [StructLayout(LayoutKind.Sequential)]
        internal struct Process {
            internal IntPtr process, thread;
            internal uint processId, threadId;
        }
        [StructLayout(LayoutKind.Sequential)]
        internal struct Limits {
            internal long processTime, jobTime;
            internal uint flags;
            internal UIntPtr minWorking, maxWorking;
            internal uint count;
            internal UIntPtr affinity;
            internal uint priority, schedule;
        }
        [StructLayout(LayoutKind.Sequential)]
        internal struct ExtendedLimits {
            internal Limits basic;
            internal ulong reads, writes, other, readBytes, writtenBytes, otherBytes;
            internal UIntPtr processMemory, jobMemory, peakProcess, peakJob;
        }
        [DllImport("kernel32.dll", SetLastError=true)]
        internal static extern bool CreatePipe(out IntPtr read, out IntPtr write, IntPtr security, uint size);
        [DllImport("kernel32.dll")]
        internal static extern int CreatePseudoConsole(Coord size, IntPtr input, IntPtr output, uint flags, out IntPtr console);
        [DllImport("kernel32.dll")]
        internal static extern int ResizePseudoConsole(IntPtr console, Coord size);
        [DllImport("kernel32.dll")]
        internal static extern void ClosePseudoConsole(IntPtr console);
        [DllImport("kernel32.dll", SetLastError=true)]
        internal static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, uint flags, ref IntPtr size);
        [DllImport("kernel32.dll", SetLastError=true)]
        internal static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr key, IntPtr value, IntPtr bytes, IntPtr previous, IntPtr returned);
        [DllImport("kernel32.dll")]
        internal static extern void DeleteProcThreadAttributeList(IntPtr list);
        [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
        internal static extern bool CreateProcessW(string path, StringBuilder command, IntPtr processSecurity, IntPtr threadSecurity, bool inherit, uint flags, IntPtr environment, string directory, ref Ex startup, out Process process);
        [DllImport("kernel32.dll", SetLastError=true)]
        internal static extern IntPtr CreateJobObjectW(IntPtr attributes, IntPtr name);
        [DllImport("kernel32.dll", SetLastError=true)]
        internal static extern bool SetInformationJobObject(IntPtr job, int infoClass, ref ExtendedLimits settings, uint size);
        [DllImport("kernel32.dll", SetLastError=true)]
        internal static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool inside);
        [DllImport("kernel32.dll", SetLastError=true)]
        internal static extern bool TerminateJobObject(IntPtr job, uint result);
        [DllImport("kernel32.dll")]
        internal static extern bool TerminateProcess(IntPtr process, uint result);
        [DllImport("kernel32.dll")]
        internal static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
        [DllImport("kernel32.dll")]
        internal static extern bool CloseHandle(IntPtr handle);
        [DllImport("kernel32.dll")]
        internal static extern IntPtr GetStdHandle(int identifier);
        [DllImport("kernel32.dll")]
        internal static extern bool SetStdHandle(int identifier, IntPtr handle);
        [DllImport("kernel32.dll")]
        internal static extern bool SetHandleInformation(IntPtr handle, uint mask, uint flags);
        [DllImport("kernel32.dll")]
        internal static extern uint ResumeThread(IntPtr thread);
        [DllImport("kernel32.dll")]
        internal static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
        [DllImport("kernel32.dll")]
        internal static extern bool GetExitCodeProcess(IntPtr process, out uint result);
    }

    internal sealed class Tab
    {
        readonly Stream output = Console.OpenStandardOutput();
        readonly object outputGate = new object();
        readonly object consoleGate = new object();
        volatile bool stopping;
        IntPtr console, parent, job, inputRead, inputWrite, outputRead, outputWrite;
        Native.Process process;
        Thread draining;
        byte stage = 1;

        static void Check(bool valid) { if (!valid) throw new IOException(); }
        static void Close(ref IntPtr h) {
            if (h != IntPtr.Zero) Native.CloseHandle(h);
            h = IntPtr.Zero;
        }
        static Native.Coord Size(int columns, int rows) {
            Check(columns >= 12 && columns <= 400 && rows >= 3 && rows <= 160);
            return new Native.Coord { X = (short)columns, Y = (short)rows };
        }
        static bool Fill(Stream stream, byte[] bytes, int count) {
            int offset = 0;
            while (offset < count) {
                int n = stream.Read(bytes, offset, count - offset);
                if (n <= 0) return false;
                offset += n;
            }
            return true;
        }
        // Header = one ASCII type plus an unsigned little-endian length.
        // Terminal bytes never pass through a text reader or logging library.
        void Emit(char type, byte[] data, int length) {
            if (!Monitor.TryEnter(outputGate, 500)) return;
            try {
                output.WriteByte((byte)type);
                output.Write(BitConverter.GetBytes(length), 0, 4);
                if (length != 0) output.Write(data, 0, length);
                output.Flush();
            } finally { Monitor.Exit(outputGate); }
        }
        void Drain() {
            try {
                using (var reader = new FileStream(new SafeFileHandle(outputRead, false), FileAccess.Read, 16384, false)) {
                    var chunk = new byte[16384];
                    for (;;) {
                        int count = reader.Read(chunk, 0, chunk.Length);
                        if (count <= 0) break;
                        Emit('D', chunk, count);
                    }
                }
            } catch { stopping = true; }
        }
        void Pump() {
            try {
                using (var input = Console.OpenStandardInput())
                using (var writer = new FileStream(new SafeFileHandle(inputWrite, false), FileAccess.Write, 4096, false)) {
                    var header = new byte[5];
                    var bytes = new byte[65536];
                    while (!stopping && Fill(input, header, 5)) {
                        int length = BitConverter.ToInt32(header, 1);
                        if (length < 0 || length > bytes.Length || !Fill(input, bytes, length)) break;
                        if (header[0] == 'Q') break;
                        if (header[0] == 'I' && length > 0) {
                            writer.Write(bytes, 0, length);
                            writer.Flush();
                            Array.Clear(bytes, 0, length);
                        } else if (header[0] == 'S' && length == 4) {
                            var size = Size(BitConverter.ToUInt16(bytes, 0), BitConverter.ToUInt16(bytes, 2));
                            lock (consoleGate) {
                                if (stopping || console == IntPtr.Zero) break;
                                Check(Native.ResizePseudoConsole(console, size) >= 0);
                            }
                        } else break;
                    }
                }
            } catch { } finally { stopping = true; }
        }
        void Start(string directory, int columns, int rows, uint owner) {
            Check(Path.IsPathRooted(directory) && Directory.Exists(directory));
            parent = Native.OpenProcess(Native.Sync, false, owner);
            Check(parent != IntPtr.Zero);
            Check(Native.CreatePipe(out inputRead, out inputWrite, IntPtr.Zero, 0));
            Check(Native.CreatePipe(out outputRead, out outputWrite, IntPtr.Zero, 0));
            Check(Native.CreatePseudoConsole(Size(columns, rows), inputRead, outputWrite, 0, out console) >= 0);

            // Attach the job atomically as part of CreateProcess. A shell may
            // not run unless Windows has placed it under our own lifetime.
            stage = 2;
            job = Native.CreateJobObjectW(IntPtr.Zero, IntPtr.Zero);
            Check(job != IntPtr.Zero);
            var limits = new Native.ExtendedLimits();
            limits.basic.flags = Native.KillOnClose;
            Check(Native.SetInformationJobObject(job, 9, ref limits, (uint)Marshal.SizeOf(limits)));
            var startup = new Native.Ex();
            startup.info.cb = Marshal.SizeOf(startup);
            IntPtr size = IntPtr.Zero;
            Native.InitializeProcThreadAttributeList(IntPtr.Zero, 2, 0, ref size);
            Check(size.ToInt64() > 0 && size.ToInt64() < 65536);
            var jobs = Marshal.AllocHGlobal(IntPtr.Size);
            var attributes = Marshal.AllocHGlobal(size);
            bool initialized = false;
            try {
                startup.attributes = attributes;
                Marshal.WriteIntPtr(jobs, job);
                initialized = Native.InitializeProcThreadAttributeList(attributes, 2, 0, ref size);
                Check(initialized);
                Check(Native.UpdateProcThreadAttribute(attributes, 0, new IntPtr(Native.AttributeConsole), console, new IntPtr(IntPtr.Size), IntPtr.Zero, IntPtr.Zero));
                Check(Native.UpdateProcThreadAttribute(attributes, 0, new IntPtr(Native.AttributeJobs), jobs, new IntPtr(IntPtr.Size), IntPtr.Zero, IntPtr.Zero));

                stage = 3;
                var shell = Path.Combine(Environment.SystemDirectory, "cmd.exe");
                var command = new StringBuilder("\"" + shell + "\" /D");
                Check(Native.WaitForSingleObject(parent, 0) == 258);
                // The host itself has redirected standard streams. Keep the
                // helper protocol entirely out of the child's console table.
                var inherited = new IntPtr[3];
                for (int i = 0; i < inherited.Length; i++) {
                    inherited[i] = Native.GetStdHandle(-10-i);
                    if (inherited[i] != IntPtr.Zero && inherited[i] != new IntPtr(-1))
                        Native.SetHandleInformation(inherited[i], 1, 0);
                    Check(Native.SetStdHandle(-10-i, IntPtr.Zero));
                }
                try {
                    Check(Native.CreateProcessW(shell, command, IntPtr.Zero, IntPtr.Zero, false, Native.Extended | Native.Suspended, IntPtr.Zero, directory, ref startup, out process));
                } finally {
                    for (int i = 0; i < inherited.Length; i++) Native.SetStdHandle(-10-i, inherited[i]);
                }
                bool inside;
                if (!Native.IsProcessInJob(process.process, job, out inside) || !inside) {
                    Native.TerminateProcess(process.process, 1);
                    throw new IOException();
                }
            } finally {
                if (initialized) Native.DeleteProcThreadAttributeList(attributes);
                Marshal.FreeHGlobal(attributes);
                Marshal.FreeHGlobal(jobs);
            }
            Close(ref inputRead);
            Close(ref outputWrite);
            stage = 4;
            Emit('R', null, 0);
            draining = new Thread(Drain) { IsBackground = true };
            draining.Start();
            new Thread(Pump) { IsBackground = true }.Start();
            Check(Native.ResumeThread(process.thread) != UInt32.MaxValue);
            Close(ref process.thread);
        }
        void Shut() {
            stopping = true;
            if (job != IntPtr.Zero) Native.TerminateJobObject(job, 1);
            Close(ref job);
            Close(ref inputRead);
            Close(ref outputWrite);
            Close(ref process.thread);
            Close(ref process.process);
            Close(ref parent);
            // Older Windows may block in ClosePseudoConsole while draining
            // final VT output. Keep the reader running on its own thread.
            var close = new Thread(delegate() {
                lock (consoleGate) {
                    if (console != IntPtr.Zero) {
                        Native.ClosePseudoConsole(console);
                        console = IntPtr.Zero;
                    }
                }
            }) { IsBackground = true };
            close.Start();
            close.Join(1700);
            if (draining != null) draining.Join(700);
            // Process termination releases any remaining synchronous pipe
            // handles. Never recycle one still referenced by a blocked reader.
        }
        int Run(string[] args) {
            uint result = 1;
            byte fault = 0;
            try {
                Check(args.Length == 4);
                Start(args[0], int.Parse(args[1], CultureInfo.InvariantCulture), int.Parse(args[2], CultureInfo.InvariantCulture), uint.Parse(args[3], CultureInfo.InvariantCulture));
                while (!stopping && Native.WaitForSingleObject(parent, 0) == 258) {
                    uint state = Native.WaitForSingleObject(process.process, 125);
                    if (state == 0) {
                        Check(Native.GetExitCodeProcess(process.process, out result));
                        break;
                    }
                    Check(state == 258);
                }
                if (stopping && Native.WaitForSingleObject(process.process, 0) == 0)
                    Check(Native.GetExitCodeProcess(process.process, out result));
            } catch { fault = stage; }
            finally { Shut(); }
            try {
                if (fault != 0) Emit('F', new byte[]{fault}, 1);
                else Emit('X', BitConverter.GetBytes(result), 4);
            } catch { }
            return fault == 0 ? 0 : 1;
        }
        public static int Main(string[] args) {
            try { return new Tab().Run(args); }
            catch { return 1; }
        }
    }
}
