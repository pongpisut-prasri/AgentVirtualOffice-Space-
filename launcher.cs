// AgentOffice.exe: double-click to run bridge.js and open the page. A tray icon reopens it or stops it.
// Build: C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /codepage:65001 /target:winexe /out:AgentOffice.exe /r:System.Windows.Forms.dll /r:System.Drawing.dll launcher.cs
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class Launcher {
  static bool Listening(int port) {
    try { using (var c = new TcpClient("127.0.0.1", port)) return true; } catch (SocketException) { return false; }
  }
  static void Fail(string why) { MessageBox.Show(why, "Agent Office", MessageBoxButtons.OK, MessageBoxIcon.Error); }

  [STAThread]
  static void Main(string[] args) {
    int port; if (!int.TryParse(Environment.GetEnvironmentVariable("PORT"), out port)) port = 4317;
    var url = "http://127.0.0.1:" + port;
    bool browser = Array.IndexOf(args, "--no-browser") < 0;
    if (Listening(port)) { if (browser) Process.Start(url); return; }   // already running

    var dir = AppDomain.CurrentDomain.BaseDirectory;
    if (!File.Exists(Path.Combine(dir, "bridge.js"))) { Fail("ไม่พบ bridge.js\nต้องวาง AgentOffice.exe ไว้ในโฟลเดอร์โปรเจกต์ (ทำ shortcut ไปไว้ที่อื่นได้)"); return; }
    var errors = new StringBuilder();
    var bridge = new Process { StartInfo = new ProcessStartInfo("node", "bridge.js") { WorkingDirectory = dir, UseShellExecute = false, CreateNoWindow = true, RedirectStandardError = true, RedirectStandardOutput = true, StandardErrorEncoding = Encoding.UTF8 } };
    bridge.ErrorDataReceived += (s, e) => { if (e.Data != null && errors.Length < 2000) errors.AppendLine(e.Data); };
    bridge.OutputDataReceived += (s, e) => { };   // must be drained or node can block
    try { bridge.Start(); } catch (System.ComponentModel.Win32Exception) { Fail("ไม่พบ Node.js ติดตั้งจาก https://nodejs.org แล้วลองใหม่"); return; }
    bridge.BeginErrorReadLine(); bridge.BeginOutputReadLine();
    for (int i = 0; i < 100 && !bridge.HasExited && !Listening(port); i++) Thread.Sleep(100);
    if (bridge.HasExited || !Listening(port)) { Thread.Sleep(200); Fail("เปิด bridge ไม่สำเร็จ\n" + errors); if (!bridge.HasExited) bridge.Kill(); return; }

    var menu = new ContextMenuStrip();
    var tray = new NotifyIcon { Icon = SystemIcons.Application, Text = "Agent Office " + url, ContextMenuStrip = menu, Visible = true };
    menu.Items.Add("เปิดหน้า Office", null, (s, e) => Process.Start(url));
    menu.Items.Add("ปิดโปรแกรม (หยุด agent ทั้งหมด)", null, (s, e) => Application.Exit());
    tray.DoubleClick += (s, e) => Process.Start(url);
    var watch = new System.Windows.Forms.Timer { Interval = 2000 };
    watch.Tick += (s, e) => { if (bridge.HasExited) { watch.Stop(); Fail("bridge หยุดทำงาน\n" + errors); Application.Exit(); } };
    watch.Start();
    tray.ShowBalloonTip(3000, "Agent Office", "เปิดแล้ว ปิดได้จากไอคอนนี้", ToolTipIcon.Info);
    if (browser) Process.Start(url);
    Application.Run();
    tray.Visible = false;
    if (!bridge.HasExited)   // the whole tree: running agents are children of the bridge
      Process.Start(new ProcessStartInfo("taskkill", "/pid " + bridge.Id + " /T /F") { UseShellExecute = false, CreateNoWindow = true }).WaitForExit();
  }
}
