// remote/windows/MacaroonieRemote.cs
//
// Macaroonie Remote for Windows: remote access to a venue PC from Store tech >
// Remote access (migration 239; the messages in shared/remote.js). install.ps1
// carries this file (the API puts it in when it serves the installer), writes
// it to C:\ProgramData\Macaroonie\Remote and compiles it there with the C#
// compiler that comes with Windows (.NET Framework 4, csc.exe, C# 5 only), so
// nothing is downloaded but text and there is nothing to sign.
//
// One program, four ways to run it:
//
//   MacaroonieRemote.exe --service   the Windows service MacaroonieRemote ("Macaroonie remote"):
//                                    LocalSystem, starts with Windows. It keeps the agent running
//                                    in the session at the screen (the console session), as SYSTEM,
//                                    so the agent can see and use the sign-in screen and the
//                                    secure desktop (UAC) too; it starts it again when it stops or
//                                    someone else signs in. It also presses Ctrl+Alt+Del for the
//                                    agent (only a service may).
//   MacaroonieRemote.exe --agent     the agent: its live link to the API (WebSocket), the consent
//                                    window, the bar saying who is connected, the screen's pictures
//                                    (JPEG, the next after the viewer has drawn the last) and the
//                                    viewer's mouse and keys (SendInput), on the input desktop.
//   MacaroonieRemote.exe --link      shows a code to type in Store tech and waits until it is linked
//                                    (the installer runs it); --unlink, --status, --version.
//   MacaroonieRemote.exe --console   the service's work in a terminal (tests).
//
// Its files are in its folder (--home DIR, else the folder it is in):
// remote.json (the link: API address, device id, secret; only SYSTEM and
// administrators can read the folder) and remote.log.
//
// C# 5 only (no $"", no ?., no nameof, no expression bodies): the compiler
// Windows has is the old one.

using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Net;
using System.Net.WebSockets;
using System.Runtime.InteropServices;
using System.ServiceProcess;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace Macaroonie
{
    public static class Program
    {
        public const string Version = "1.0";
        public const string ServiceName = "MacaroonieRemote";
        public const string SasEventName = "Global\\MacaroonieRemoteSAS";
        public static string Home;

        [STAThread]
        public static int Main(string[] args)
        {
            string mode = args.Length > 0 ? args[0] : "--help";
            Home = Path.GetDirectoryName(Path.GetFullPath(System.Reflection.Assembly.GetExecutingAssembly().Location));
            string api = null;
            for (int i = 1; i < args.Length - 1; i++)
            {
                if (args[i] == "--home") Home = Path.GetFullPath(args[i + 1]);
                if (args[i] == "--api") api = args[i + 1];
            }
            try { ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12; } catch { }

            if (mode == "--version") { Console.WriteLine(Version); return 0; }
            if (mode == "--service") { ServiceBase.Run(new RemoteService()); return 0; }
            if (mode == "--console")
            {
                RemoteService s = new RemoteService();
                s.InTerminal = true;
                s.Begin();
                Console.WriteLine("Running. Press Enter to stop.");
                Console.ReadLine();
                s.End("stopped from the terminal");
                return 0;
            }
            if (mode == "--agent") return Agent.Run();
            if (mode == "--link") return Linking.Link(api);
            if (mode == "--unlink") return Linking.Unlink();
            if (mode == "--status") return Linking.Status();
            Console.WriteLine("Macaroonie Remote " + Version + ": --service | --agent | --link [--api URL] | --unlink | --status | --console | --version  [--home DIR]");
            return mode == "--help" ? 0 : 1;
        }

        // ---- the log (one file for the service and the agent) ---------------

        static readonly object logGate = new object();
        public static bool LogToConsole;

        public static void Log(string who, string line)
        {
            string text = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ") + "  " + who + ": " + line;
            if (LogToConsole) Console.WriteLine(text);
            lock (logGate)
            {
                for (int attempt = 0; attempt < 3; attempt++)
                {
                    try
                    {
                        string file = Path.Combine(Home, "remote.log");
                        FileInfo f = new FileInfo(file);
                        if (f.Exists && f.Length > 1024 * 1024)
                        {
                            string old = file + ".1";
                            if (File.Exists(old)) File.Delete(old);
                            File.Move(file, old);
                        }
                        File.AppendAllText(file, text + Environment.NewLine);
                        return;
                    }
                    catch { Thread.Sleep(20); }
                }
            }
        }
    }

    // =========================================================================
    // The link: remote.json, and talking to the API over https
    // =========================================================================

    public class LinkInfo
    {
        public string Api;
        public string AgentId;
        public string Secret;
        public string Name;

        static string FilePath { get { return Path.Combine(Program.Home, "remote.json"); } }

        public static LinkInfo Load()
        {
            try
            {
                if (!File.Exists(FilePath)) return null;
                Dictionary<string, object> d = Json.Parse(File.ReadAllText(FilePath));
                LinkInfo l = new LinkInfo();
                l.Api = Json.Str(d, "api");
                l.AgentId = Json.Str(d, "agent_id");
                l.Secret = Json.Str(d, "secret");
                l.Name = Json.Str(d, "name");
                return string.IsNullOrEmpty(l.Api) ? null : l;
            }
            catch { return null; }
        }

        public void Save()
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["api"] = Api;
            d["agent_id"] = AgentId;
            d["secret"] = Secret;
            d["name"] = Name;
            string tmp = FilePath + ".tmp";
            File.WriteAllText(tmp, Json.Write(d));
            if (File.Exists(FilePath)) File.Delete(FilePath);
            File.Move(tmp, FilePath);
        }

        public bool Linked { get { return !string.IsNullOrEmpty(AgentId) && !string.IsNullOrEmpty(Secret); } }
    }

    public static class Http
    {
        /// <summary>A request to the API: { status, body (parsed JSON or null) }.</summary>
        public static int Call(string method, string url, string auth, object body, out Dictionary<string, object> result)
        {
            result = null;
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.Method = method;
            req.Timeout = 20000;
            req.UserAgent = "MacaroonieRemote/" + Program.Version;
            req.Accept = "application/json";
            if (auth != null) req.Headers["Authorization"] = auth;
            if (body != null)
            {
                byte[] data = Encoding.UTF8.GetBytes(Json.Write(body));
                req.ContentType = "application/json";
                req.ContentLength = data.Length;
                using (Stream s = req.GetRequestStream()) s.Write(data, 0, data.Length);
            }
            HttpWebResponse res;
            try { res = (HttpWebResponse)req.GetResponse(); }
            catch (WebException e)
            {
                res = e.Response as HttpWebResponse;
                if (res == null) throw;
            }
            using (res)
            using (StreamReader r = new StreamReader(res.GetResponseStream(), Encoding.UTF8))
            {
                string text = r.ReadToEnd();
                try { result = Json.Parse(text); } catch { result = null; }
                return (int)res.StatusCode;
            }
        }
    }

    public static class Json
    {
        static readonly JavaScriptSerializer serializer = new JavaScriptSerializer { MaxJsonLength = 1024 * 1024 };
        public static Dictionary<string, object> Parse(string text)
        {
            return serializer.Deserialize<Dictionary<string, object>>(text);
        }
        public static string Write(object o) { return serializer.Serialize(o); }
        public static string Str(Dictionary<string, object> d, string key)
        {
            object v;
            return d != null && d.TryGetValue(key, out v) && v != null ? Convert.ToString(v) : null;
        }
        public static double Num(Dictionary<string, object> d, string key, double fallback)
        {
            object v;
            if (d == null || !d.TryGetValue(key, out v) || v == null) return fallback;
            try { return Convert.ToDouble(v, System.Globalization.CultureInfo.InvariantCulture); } catch { return fallback; }
        }
        public static bool Bool(Dictionary<string, object> d, string key)
        {
            object v;
            return d != null && d.TryGetValue(key, out v) && v is bool && (bool)v;
        }
        public static Dictionary<string, object> Obj(Dictionary<string, object> d, string key)
        {
            object v;
            return d != null && d.TryGetValue(key, out v) ? v as Dictionary<string, object> : null;
        }
    }

    public static class Linking
    {
        public static int Link(string api)
        {
            Program.LogToConsole = false;
            LinkInfo old = LinkInfo.Load();
            if (api == null && old != null) api = old.Api;
            if (string.IsNullOrEmpty(api)) { Console.WriteLine("Give the API's address: --api https://pos.macaroonie.com"); return 1; }
            api = api.TrimEnd('/');
            Dictionary<string, object> device = DeviceInfo.Describe();
            DateTime until = DateTime.UtcNow.AddMinutes(60);
            while (DateTime.UtcNow < until)
            {
                Dictionary<string, object> body = new Dictionary<string, object>();
                body["platform"] = "windows";
                body["device"] = device;
                Dictionary<string, object> p;
                int status;
                try { status = Http.Call("POST", api + "/remote-api/pairings", null, body, out p); }
                catch (Exception e) { Console.WriteLine("Can't reach " + api + ": " + e.Message + ". Trying again in 10 s."); Thread.Sleep(10000); continue; }
                if (status != 201 || p == null) { Console.WriteLine("The API answered " + status + ". Trying again in 10 s."); Thread.Sleep(10000); continue; }
                string id = Json.Str(p, "id"), code = Json.Str(p, "code"), secret = Json.Str(p, "secret");
                Console.WriteLine();
                Console.WriteLine("  Link this computer in Store tech > Remote access > Link a device, with the code:");
                Console.WriteLine();
                Console.WriteLine("        " + code);
                Console.WriteLine();
                Console.WriteLine("  (The code works for 15 minutes; a new one comes after that.)");
                DateTime codeUntil = DateTime.UtcNow.AddMinutes(15);
                while (DateTime.UtcNow < codeUntil)
                {
                    Thread.Sleep(3000);
                    Dictionary<string, object> s;
                    try { status = Http.Call("GET", api + "/remote-api/pairings/" + id, "Pairing " + secret, null, out s); }
                    catch { continue; }
                    string st = Json.Str(s, "status");
                    if (st == "linked")
                    {
                        LinkInfo l = new LinkInfo();
                        l.Api = api;
                        l.AgentId = Json.Str(s, "agent_id");
                        l.Secret = secret;
                        l.Name = Json.Str(s, "name");
                        l.Save();
                        Console.WriteLine();
                        Console.WriteLine("  Linked as " + l.Name + " at " + Json.Str(s, "venue_name") + " (" + Json.Str(s, "tenant_name") + ").");
                        return 0;
                    }
                    if (st == "expired" || status == 404) break;
                }
            }
            Console.WriteLine("Not linked: run the setup again when you are ready.");
            return 2;
        }

        public static int Unlink()
        {
            LinkInfo l = LinkInfo.Load();
            if (l == null || !l.Linked) { Console.WriteLine("Not linked."); return 0; }
            try
            {
                Dictionary<string, object> r;
                Http.Call("POST", l.Api + "/remote-api/disconnect", "Remote " + l.AgentId + "." + l.Secret, new Dictionary<string, object>(), out r);
            }
            catch (Exception e) { Console.WriteLine("Couldn't tell the API (" + e.Message + "); forgetting the link here anyway."); }
            l.AgentId = null;
            l.Secret = null;
            l.Name = null;
            l.Save();
            Console.WriteLine("Unlinked.");
            return 0;
        }

        public static int Status()
        {
            LinkInfo l = LinkInfo.Load();
            if (l == null || !l.Linked) { Console.WriteLine("{\"linked\":false}"); return 1; }
            try
            {
                Dictionary<string, object> me;
                int status = Http.Call("GET", l.Api + "/remote-api/me", "Remote " + l.AgentId + "." + l.Secret, null, out me);
                if (status != 200) { Console.WriteLine("{\"linked\":false,\"status\":" + status + "}"); return 1; }
                me["linked"] = true;
                Console.WriteLine(Json.Write(me));
                return 0;
            }
            catch (Exception e) { Console.WriteLine("{\"linked\":true,\"error\":" + Json.Write(e.Message) + "}"); return 1; }
        }
    }

    // =========================================================================
    // The service: keeps the agent running in the console session
    // =========================================================================

    public class RemoteService : ServiceBase
    {
        public bool InTerminal;
        readonly ManualResetEvent stopping = new ManualResetEvent(false);
        Thread worker, sasThread;
        IntPtr job = IntPtr.Zero;
        IntPtr agentProcess = IntPtr.Zero;
        EventWaitHandle sasEvent;

        public RemoteService()
        {
            ServiceName = Program.ServiceName;
            CanStop = true;
            CanShutdown = true;
            AutoLog = false;
        }

        protected override void OnStart(string[] args) { Begin(); }
        protected override void OnStop() { End("the service was stopped"); }
        protected override void OnShutdown() { End("Windows is shutting down"); }

        void Log(string line) { Program.LogToConsole = InTerminal; Program.Log("service", line); }

        public void Begin()
        {
            stopping.Reset();
            Log("Macaroonie Remote " + Program.Version + " starting in " + Program.Home);
            job = Native.NewKillOnCloseJob();
            try
            {
                sasEvent = new EventWaitHandle(false, EventResetMode.AutoReset, Program.SasEventName);
                sasThread = new Thread(SasLoop);
                sasThread.IsBackground = true;
                sasThread.Start();
            }
            catch (Exception e) { Log("Ctrl+Alt+Del won't be available: " + e.Message); }
            worker = new Thread(Run);
            worker.IsBackground = true;
            worker.Start();
        }

        public void End(string why)
        {
            Log("Stopping: " + why);
            stopping.Set();
            StopAgent();
            if (job != IntPtr.Zero) { Native.CloseHandle(job); job = IntPtr.Zero; }
            if (worker != null) worker.Join(10000);
            Log("Stopped");
        }

        void SasLoop()
        {
            WaitHandle[] both = new WaitHandle[] { stopping, sasEvent };
            while (WaitHandle.WaitAny(both) == 1)
            {
                try { Native.SendSAS(false); Log("Ctrl+Alt+Del pressed for the remote session"); }
                catch (Exception e) { Log("Couldn't press Ctrl+Alt+Del: " + e.Message); }
            }
        }

        void Run()
        {
            int quick = 0;
            while (!stopping.WaitOne(0))
            {
                uint session = Native.WTSGetActiveConsoleSessionId();
                if (session == 0xFFFFFFFF) { if (stopping.WaitOne(2000)) break; continue; }
                DateTime started = DateTime.UtcNow;
                if (!StartAgent(session))
                {
                    if (stopping.WaitOne(10000)) break;
                    continue;
                }
                // Wait until it stops or someone else is at the screen.
                while (!stopping.WaitOne(0))
                {
                    if (Native.WaitForSingleObject(agentProcess, 2000) == 0) { Log("The agent stopped"); break; }
                    uint now = Native.WTSGetActiveConsoleSessionId();
                    if (now != session && now != 0xFFFFFFFF) { Log("The session at the screen changed (" + session + " to " + now + ")"); break; }
                }
                StopAgent();
                if (stopping.WaitOne(0)) break;
                quick = (DateTime.UtcNow - started).TotalSeconds < 30 ? Math.Min(quick + 1, 6) : 0;
                int wait = quick == 0 ? 1000 : Math.Min(60000, 2000 << quick);
                if (stopping.WaitOne(wait)) break;
            }
        }

        bool StartAgent(uint session)
        {
            string exe = System.Reflection.Assembly.GetExecutingAssembly().Location;
            string cmd = "\"" + exe + "\" --agent --home \"" + Program.Home + "\"";
            try
            {
                if (InTerminal && !Native.IsSystem())
                {
                    // In a terminal as a person: the agent in this session, as them.
                    Process p = Process.Start(new ProcessStartInfo(exe, "--agent --home \"" + Program.Home + "\"") { UseShellExecute = false, CreateNoWindow = true });
                    agentProcess = Native.OpenProcess(0x00100000 | 0x0001, false, (uint)p.Id);
                    if (job != IntPtr.Zero) Native.AssignProcessToJobObject(job, agentProcess);
                    Log("Agent started in this terminal's session (pid " + p.Id + ")");
                    return true;
                }
                agentProcess = Native.StartAsSystemInSession(cmd, session, Program.Home, job);
                Log("Agent started in session " + session);
                return true;
            }
            catch (Exception e)
            {
                Log("Couldn't start the agent in session " + session + ": " + e.Message);
                return false;
            }
        }

        void StopAgent()
        {
            if (agentProcess == IntPtr.Zero) return;
            try { Native.TerminateProcess(agentProcess, 0); } catch { }
            Native.CloseHandle(agentProcess);
            agentProcess = IntPtr.Zero;
        }
    }

    // =========================================================================
    // The agent
    // =========================================================================

    public static class Agent
    {
        static LinkInfo link;
        static string consent = "ask";
        static UiHost ui;
        static Desk desk;
        static ClientWebSocket ws;
        static readonly SemaphoreSlim sendGate = new SemaphoreSlim(1, 1);
        static volatile string sessionId;
        static volatile bool viewOnly;
        static volatile bool acked = true;
        static volatile string quality = "normal";
        static volatile int screenIndex;
        static DateTime lastPong = DateTime.UtcNow;
        static readonly AutoResetEvent wake = new AutoResetEvent(false);

        static void Log(string line) { Program.Log("agent", line); }

        public static int Run()
        {
            Native.BeDpiAware();
            Log("Agent " + Program.Version + " starting (session " + Process.GetCurrentProcess().SessionId + ")");
            ui = new UiHost();
            desk = new Desk();
            Thread uiThread = new Thread(ui.Run);
            uiThread.SetApartmentState(ApartmentState.STA);
            uiThread.IsBackground = true;
            uiThread.Start();
            Thread frames = new Thread(FrameLoop);
            frames.IsBackground = true;
            frames.Start();
            ConnectLoop();
            return 0;
        }

        // ---- the live link ------------------------------------------------

        static void ConnectLoop()
        {
            int backoff = 2000;
            while (true)
            {
                link = LinkInfo.Load();
                if (link == null || !link.Linked)
                {
                    Log("Not linked: run the setup to link this computer. Looking again in a minute");
                    Thread.Sleep(60000);
                    continue;
                }
                int closeCode = 0;
                try { closeCode = ConnectOnce().GetAwaiter().GetResult(); backoff = 2000; }
                catch (Exception e) { Log("Link lost: " + e.Message); }
                EndSession(false);
                int wait = closeCode == 4003 || closeCode == 4004 ? 60000 : backoff;
                if (closeCode == 4003) Log("The API doesn't know this link any more (removed in Store tech?): run the setup to link it again");
                Thread.Sleep(wait);
                backoff = Math.Min(30000, backoff * 2);
            }
        }

        static async Task<int> ConnectOnce()
        {
            string baseUrl = link.Api.Replace("https://", "wss://").Replace("http://", "ws://");
            Uri uri = new Uri(baseUrl + "/ws?remote_agent=" + Uri.EscapeDataString(link.AgentId) + "&secret=" + Uri.EscapeDataString(link.Secret));
            ws = new ClientWebSocket();
            ws.Options.KeepAliveInterval = TimeSpan.FromSeconds(20);
            using (CancellationTokenSource cts = new CancellationTokenSource(TimeSpan.FromSeconds(20)))
                await ws.ConnectAsync(uri, cts.Token);
            Log("Connected to " + link.Api);
            lastPong = DateTime.UtcNow;
            System.Threading.Timer pinger = new System.Threading.Timer(delegate
            {
                if ((DateTime.UtcNow - lastPong).TotalSeconds > 60) { try { ws.Abort(); } catch { } return; }
                SendText("{\"type\":\"ping\"}");
            }, null, 25000, 25000);
            try
            {
                byte[] buf = new byte[64 * 1024];
                MemoryStream message = new MemoryStream();
                while (ws.State == WebSocketState.Open)
                {
                    WebSocketReceiveResult r = await ws.ReceiveAsync(new ArraySegment<byte>(buf), CancellationToken.None);
                    if (r.MessageType == WebSocketMessageType.Close)
                    {
                        int code = r.CloseStatus.HasValue ? (int)r.CloseStatus.Value : 0;
                        Log("The API closed the link (" + code + " " + r.CloseStatusDescription + ")");
                        return code;
                    }
                    message.Write(buf, 0, r.Count);
                    if (message.Length > 256 * 1024) { message.SetLength(0); continue; }
                    if (!r.EndOfMessage) continue;
                    if (r.MessageType == WebSocketMessageType.Text)
                    {
                        string text = Encoding.UTF8.GetString(message.ToArray());
                        try { Handle(Json.Parse(text)); } catch (Exception e) { Log("Message not understood: " + e.Message); }
                    }
                    message.SetLength(0);
                }
                return 0;
            }
            finally
            {
                pinger.Dispose();
                try { ws.Dispose(); } catch { }
            }
        }

        public static void SendText(string text)
        {
            ClientWebSocket s = ws;
            if (s == null || s.State != WebSocketState.Open) return;
            byte[] data = Encoding.UTF8.GetBytes(text);
            sendGate.Wait();
            try { s.SendAsync(new ArraySegment<byte>(data), WebSocketMessageType.Text, true, CancellationToken.None).Wait(15000); }
            catch { }
            finally { sendGate.Release(); }
        }

        static void SendJson(Dictionary<string, object> m) { SendText(Json.Write(m)); }

        static bool SendBinary(byte[] data)
        {
            ClientWebSocket s = ws;
            if (s == null || s.State != WebSocketState.Open) return false;
            sendGate.Wait();
            try { return s.SendAsync(new ArraySegment<byte>(data), WebSocketMessageType.Binary, true, CancellationToken.None).Wait(30000); }
            catch { return false; }
            finally { sendGate.Release(); }
        }

        static Dictionary<string, object> Msg(string type)
        {
            Dictionary<string, object> m = new Dictionary<string, object>();
            m["type"] = type;
            return m;
        }

        // ---- what the API says ------------------------------------------

        static void Handle(Dictionary<string, object> m)
        {
            string type = Json.Str(m, "type");
            if (type == "pong") { lastPong = DateTime.UtcNow; return; }
            if (type == "connected")
            {
                consent = Json.Str(m, "consent") ?? consent;
                Dictionary<string, object> hello = Msg("hello");
                Dictionary<string, object> info = DeviceInfo.Describe();
                info["screens"] = desk.ScreenList();
                hello["info"] = info;
                SendJson(hello);
                return;
            }
            if (type == "settings") { consent = Json.Str(m, "consent") ?? consent; return; }
            if (type == "removed") { Log("Removed in Store tech"); EndSession(false); return; }
            if (type == "session.request")
            {
                string id = Json.Str(m, "session_id");
                bool ask = Json.Bool(m, "ask");
                bool vo = Json.Bool(m, "view_only");
                string by = Json.Str(m, "by") ?? "Someone";
                string group = Json.Str(m, "group") ?? "";
                EndSession(false);
                Log("Session asked for by " + by + (ask ? " (asking)" : ""));
                if (!ask) { StartSession(id, by, vo); return; }
                ui.Ask(id, by, group, vo, delegate(bool allowed)
                {
                    if (allowed) StartSession(id, by, vo);
                    else
                    {
                        Dictionary<string, object> d = Msg("session.decline");
                        d["session_id"] = id;
                        SendJson(d);
                        Log("Not allowed at the screen");
                    }
                });
                return;
            }
            string sid = Json.Str(m, "session_id");
            if (type == "session.end")
            {
                ui.CloseAsk(sid);
                if (sid == sessionId) { Log("Session ended (" + Json.Str(m, "reason") + ")"); EndSession(false); }
                return;
            }
            if (sid == null || sid != sessionId) return;
            if (type == "ack") { acked = true; wake.Set(); return; }
            if (type == "quality") { quality = Json.Str(m, "value") ?? "normal"; wake.Set(); return; }
            if (type == "input" && !viewOnly)
            {
                Dictionary<string, object> e = Json.Obj(m, "e");
                if (e == null) return;
                if (Json.Str(e, "kind") == "screen")
                {
                    screenIndex = (int)Json.Num(e, "index", 0);
                    acked = true;
                    wake.Set();
                    return;
                }
                if (Json.Str(e, "kind") == "sas")
                {
                    try { using (EventWaitHandle h = EventWaitHandle.OpenExisting(Program.SasEventName)) h.Set(); }
                    catch (Exception x) { Log("Ctrl+Alt+Del isn't available: " + x.Message); }
                    return;
                }
                desk.Post(delegate { desk.Input(e, screenIndex); });
            }
        }

        static void StartSession(string id, string by, bool vo)
        {
            sessionId = id;
            viewOnly = vo;
            acked = true;
            quality = "normal";
            screenIndex = desk.PrimaryIndex();
            Dictionary<string, object> m = Msg("session.accept");
            m["session_id"] = id;
            SendJson(m);
            ui.ShowBar(by, vo, delegate
            {
                if (sessionId != id) return;
                Dictionary<string, object> d = Msg("session.end");
                d["session_id"] = id;
                SendJson(d);
                Log("Stopped at the screen");
                EndSession(false);
            });
            Log("Session started for " + by + (vo ? " (view only)" : ""));
            wake.Set();
        }

        static void EndSession(bool tell)
        {
            string id = sessionId;
            sessionId = null;
            ui.HideBar();
            if (id != null) desk.Post(delegate { desk.ReleaseAll(); });
            if (tell && id != null)
            {
                Dictionary<string, object> d = Msg("session.end");
                d["session_id"] = id;
                SendJson(d);
            }
        }

        // ---- pictures of the screen ---------------------------------------

        static void FrameLoop()
        {
            DateTime lastSent = DateTime.MinValue, lastShot = DateTime.MinValue;
            int lastHash = 0, lastW = 0, lastH = 0, lastIndex = -1;
            string lastSession = null;
            while (true)
            {
                string id = sessionId;
                if (id == null) { wake.WaitOne(1000); continue; }
                if (id != lastSession) { lastSession = id; lastHash = 0; lastW = 0; lastIndex = -1; }
                // The next picture once the viewer has drawn the last (or after 3 s), at most 15 a second.
                if (!acked && (DateTime.UtcNow - lastSent).TotalMilliseconds < 3000) { wake.WaitOne(100); continue; }
                double since = (DateTime.UtcNow - lastShot).TotalMilliseconds;
                if (since < 66) { Thread.Sleep((int)(66 - since)); continue; }
                lastShot = DateTime.UtcNow;
                Shot shot = null;
                string q = quality;
                int index = screenIndex;
                desk.Run(delegate { shot = desk.Capture(index, q); });
                if (shot == null) { Thread.Sleep(250); continue; }
                bool changed = shot.Hash != lastHash || shot.Width != lastW || shot.Height != lastH;
                if (!changed && (DateTime.UtcNow - lastSent).TotalSeconds < 5) { wake.WaitOne(120); continue; }
                if (shot.Width != lastW || shot.Height != lastH || shot.Index != lastIndex)
                {
                    Dictionary<string, object> s = Msg("screen");
                    s["session_id"] = id;
                    s["w"] = shot.Width;
                    s["h"] = shot.Height;
                    s["index"] = shot.Index;
                    s["screens"] = desk.ScreenList();
                    SendJson(s);
                    lastW = shot.Width; lastH = shot.Height; lastIndex = shot.Index;
                }
                if (sessionId != id) continue;
                acked = false;
                if (SendBinary(shot.Jpeg)) { lastSent = DateTime.UtcNow; lastHash = shot.Hash; }
                else { acked = true; Thread.Sleep(500); }
            }
        }
    }

    public class Shot
    {
        public byte[] Jpeg;
        public int Width, Height, Index, Hash;
    }

    // =========================================================================
    // The input desktop: pictures and input happen on one thread that follows
    // the desktop at the screen (Default, the sign-in screen, UAC). That thread
    // never makes a window (SetThreadDesktop refuses a thread that has one).
    // =========================================================================

    public class Desk
    {
        readonly BlockingCollection<Action> work = new BlockingCollection<Action>();
        IntPtr current = IntPtr.Zero;
        string currentName = "";
        readonly HashSet<ushort> keysDown = new HashSet<ushort>();
        uint buttonDown;
        bool warned;
        string lastError;
        DateTime lastErrorAt;

        public Desk()
        {
            Thread t = new Thread(delegate ()
            {
                foreach (Action a in work.GetConsumingEnumerable())
                {
                    try { Follow(); }
                    catch (Exception e) { if (!warned) Program.Log("agent", "Can't follow the desktop at the screen: " + e.Message); warned = true; }
                    try { a(); }
                    catch (Exception e)
                    {
                        // The same failure once a minute, not four times a second.
                        if (e.Message != lastError || (DateTime.UtcNow - lastErrorAt).TotalSeconds > 60)
                        {
                            Program.Log("agent", "Desktop work failed: " + e.Message);
                            lastError = e.Message;
                            lastErrorAt = DateTime.UtcNow;
                        }
                    }
                }
            });
            t.IsBackground = true;
            t.Start();
        }

        public void Post(Action a) { work.Add(a); }

        public void Run(Action a)
        {
            using (ManualResetEventSlim done = new ManualResetEventSlim(false))
            {
                work.Add(delegate { try { a(); } finally { done.Set(); } });
                done.Wait(10000);
            }
        }

        void Follow()
        {
            IntPtr d = Native.OpenInputDesktop(0, false, 0x10000000 /* GENERIC_ALL */);
            if (d == IntPtr.Zero) return;
            string name = Native.DesktopName(d);
            if (name == currentName && current != IntPtr.Zero) { Native.CloseDesktop(d); return; }
            if (Native.SetThreadDesktop(d))
            {
                if (current != IntPtr.Zero) Native.CloseDesktop(current);
                current = d;
                currentName = name;
                Program.Log("agent", "Following the desktop at the screen: " + name);
            }
            else
            {
                Native.CloseDesktop(d);
                if (!warned) Program.Log("agent", "Can't follow the desktop at the screen (error " + Marshal.GetLastWin32Error() + ")");
                warned = true;
            }
        }

        // ---- screens ----

        public List<Rectangle> Screens(out int primary)
        {
            List<Rectangle> list = new List<Rectangle>();
            int p = 0;
            Native.EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate (IntPtr h, IntPtr dc, ref Native.RECT r, IntPtr data)
            {
                Native.MONITORINFO mi = new Native.MONITORINFO();
                mi.cbSize = Marshal.SizeOf(typeof(Native.MONITORINFO));
                if (Native.GetMonitorInfo(h, ref mi))
                {
                    if ((mi.dwFlags & 1) != 0) p = list.Count;
                    list.Add(Rectangle.FromLTRB(mi.rcMonitor.left, mi.rcMonitor.top, mi.rcMonitor.right, mi.rcMonitor.bottom));
                }
                return true;
            }, IntPtr.Zero);
            if (list.Count == 0)
            {
                list.Add(new Rectangle(0, 0, Native.GetSystemMetrics(0), Native.GetSystemMetrics(1)));
                p = 0;
            }
            primary = p;
            return list;
        }

        public int PrimaryIndex()
        {
            int p = 0;
            Run(delegate { Screens(out p); });
            return p;
        }

        public List<object> ScreenList()
        {
            List<object> outList = new List<object>();
            Run(delegate
            {
                int p;
                List<Rectangle> s = Screens(out p);
                for (int i = 0; i < s.Count; i++)
                {
                    Dictionary<string, object> d = new Dictionary<string, object>();
                    d["w"] = s[i].Width;
                    d["h"] = s[i].Height;
                    d["primary"] = i == p;
                    outList.Add(d);
                }
            });
            return outList;
        }

        Rectangle ScreenAt(int index)
        {
            int p;
            List<Rectangle> s = Screens(out p);
            return s[index >= 0 && index < s.Count ? index : p];
        }

        // ---- a picture ----

        static ImageCodecInfo jpegCodec;

        public Shot Capture(int index, string quality)
        {
            int p;
            List<Rectangle> all = Screens(out p);
            if (index < 0 || index >= all.Count) index = p;
            Rectangle b = all[index];
            if (b.Width <= 0 || b.Height <= 0) return null;
            int maxW = quality == "low" ? 960 : quality == "high" ? 1920 : 1280;
            long jq = quality == "low" ? 45 : quality == "high" ? 75 : 60;
            using (Bitmap full = new Bitmap(b.Width, b.Height, PixelFormat.Format32bppRgb))
            {
                using (Graphics g = Graphics.FromImage(full))
                {
                    if (!Grab(g, b)) return null;
                    try { DrawCursor(g, b); } catch { }
                }
                int w = Math.Min(b.Width, maxW);
                int h = Math.Max(1, (int)Math.Round(b.Height * (double)w / b.Width));
                using (Bitmap small = w == b.Width ? (Bitmap)full.Clone() : new Bitmap(w, h, PixelFormat.Format32bppRgb))
                {
                    if (w != b.Width)
                        using (Graphics g2 = Graphics.FromImage(small))
                        {
                            g2.InterpolationMode = InterpolationMode.Bilinear;
                            g2.PixelOffsetMode = PixelOffsetMode.HighSpeed;
                            g2.DrawImage(full, 0, 0, w, h);
                        }
                    Shot s = new Shot();
                    s.Width = w; s.Height = h; s.Index = index;
                    s.Hash = HashOf(small);
                    if (jpegCodec == null)
                        foreach (ImageCodecInfo c in ImageCodecInfo.GetImageEncoders()) if (c.MimeType == "image/jpeg") jpegCodec = c;
                    using (EncoderParameters ep = new EncoderParameters(1))
                    using (MemoryStream ms = new MemoryStream())
                    {
                        ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, jq);
                        small.Save(ms, jpegCodec, ep);
                        s.Jpeg = ms.ToArray();
                    }
                    return s;
                }
            }
        }

        string grabError;
        DateTime grabErrorAt;
        bool firstShot = true;

        /// <summary>Copy the screen into the bitmap: GDI+ first, then a plain BitBlt of the screen.</summary>
        bool Grab(Graphics g, Rectangle b)
        {
            string why;
            try
            {
                g.CopyFromScreen(b.X, b.Y, 0, 0, b.Size, CopyPixelOperation.SourceCopy | CopyPixelOperation.CaptureBlt);
                if (firstShot) { firstShot = false; Program.Log("agent", "First picture of the screen taken (" + b.Width + " x " + b.Height + ")"); }
                return true;
            }
            catch (Exception e) { why = "copy: " + e.Message; }
            IntPtr screen = Native.GetDC(IntPtr.Zero);
            if (screen != IntPtr.Zero)
            {
                IntPtr dest = g.GetHdc();
                try
                {
                    if (Native.BitBlt(dest, 0, 0, b.Width, b.Height, screen, b.X, b.Y, 0x00CC0020 /* SRCCOPY */ | 0x40000000 /* CAPTUREBLT */)) return true;
                    why += "; BitBlt error " + Marshal.GetLastWin32Error();
                }
                finally { g.ReleaseHdc(dest); Native.ReleaseDC(IntPtr.Zero, screen); }
            }
            else why += "; no screen to copy";
            if (why != grabError || (DateTime.UtcNow - grabErrorAt).TotalSeconds > 60)
            {
                Program.Log("agent", "Couldn't take a picture of the screen (" + why + ")");
                grabError = why;
                grabErrorAt = DateTime.UtcNow;
            }
            return false;
        }

        static void DrawCursor(Graphics g, Rectangle b)
        {
            Native.CURSORINFO ci = new Native.CURSORINFO();
            ci.cbSize = Marshal.SizeOf(typeof(Native.CURSORINFO));
            if (!Native.GetCursorInfo(ref ci) || (ci.flags & 1) == 0 || ci.hCursor == IntPtr.Zero) return;
            int hx = 0, hy = 0;
            Native.ICONINFO ii;
            if (Native.GetIconInfo(ci.hCursor, out ii))
            {
                hx = ii.xHotspot; hy = ii.yHotspot;
                if (ii.hbmMask != IntPtr.Zero) Native.DeleteObject(ii.hbmMask);
                if (ii.hbmColor != IntPtr.Zero) Native.DeleteObject(ii.hbmColor);
            }
            int x = ci.ptScreenPos.x - b.X - hx, y = ci.ptScreenPos.y - b.Y - hy;
            if (x < -64 || y < -64 || x > b.Width || y > b.Height) return;
            IntPtr hdc = g.GetHdc();
            try { Native.DrawIconEx(hdc, x, y, ci.hCursor, 0, 0, 0, IntPtr.Zero, 3); }
            finally { g.ReleaseHdc(hdc); }
        }

        static int HashOf(Bitmap bmp)
        {
            Rectangle r = new Rectangle(0, 0, bmp.Width, bmp.Height);
            BitmapData d = bmp.LockBits(r, ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
            try
            {
                int bytes = Math.Abs(d.Stride) * d.Height;
                byte[] buf = new byte[bytes];
                Marshal.Copy(d.Scan0, buf, 0, bytes);
                unchecked
                {
                    int h = (int)2166136261;
                    for (int i = 0; i < bytes; i += 4)
                    {
                        h = (h ^ (buf[i] | (buf[i + 1] << 8) | (buf[i + 2] << 16))) * 16777619;
                    }
                    return h;
                }
            }
            finally { bmp.UnlockBits(d); }
        }

        // ---- input ----

        public void Input(Dictionary<string, object> e, int index)
        {
            string kind = Json.Str(e, "kind");
            if (kind == "pointer") Pointer(e, index);
            else if (kind == "wheel") Wheel(e, index);
            else if (kind == "key") Key(e);
            else if (kind == "text") Text(Json.Str(e, "text") ?? "");
        }

        void MoveTo(double x, double y, int index, uint extra, uint data)
        {
            Rectangle s = ScreenAt(index);
            int vx = Native.GetSystemMetrics(76), vy = Native.GetSystemMetrics(77);
            int vw = Math.Max(2, Native.GetSystemMetrics(78)), vh = Math.Max(2, Native.GetSystemMetrics(79));
            double px = s.X + Math.Max(0, Math.Min(1, x)) * (s.Width - 1);
            double py = s.Y + Math.Max(0, Math.Min(1, y)) * (s.Height - 1);
            Native.INPUT i = new Native.INPUT();
            i.type = 0;
            i.u.mi.dx = (int)Math.Round((px - vx) * 65535.0 / (vw - 1));
            i.u.mi.dy = (int)Math.Round((py - vy) * 65535.0 / (vh - 1));
            i.u.mi.mouseData = data;
            i.u.mi.dwFlags = 0x0001 /* MOVE */ | 0x8000 /* ABSOLUTE */ | 0x4000 /* VIRTUALDESK */ | extra;
            Native.Send(i);
        }

        void Pointer(Dictionary<string, object> e, int index)
        {
            string action = Json.Str(e, "action");
            double x = Json.Num(e, "x", 0), y = Json.Num(e, "y", 0);
            int button = (int)Json.Num(e, "button", 0);
            uint down = button == 2 ? 0x0008u : button == 1 ? 0x0020u : 0x0002u;
            uint up = button == 2 ? 0x0010u : button == 1 ? 0x0040u : 0x0004u;
            if (action == "move") MoveTo(x, y, index, 0, 0);
            else if (action == "down") { MoveTo(x, y, index, down, 0); buttonDown = up; }
            else if (action == "up") { MoveTo(x, y, index, up, 0); buttonDown = 0; }
            else if (action == "cancel" && buttonDown != 0) { MoveTo(x, y, index, buttonDown, 0); buttonDown = 0; }
        }

        void Wheel(Dictionary<string, object> e, int index)
        {
            double x = Json.Num(e, "x", 0), y = Json.Num(e, "y", 0);
            int dy = (int)Json.Num(e, "dy", 0), dx = (int)Json.Num(e, "dx", 0);
            if (dy != 0) MoveTo(x, y, index, 0x0800 /* WHEEL */, unchecked((uint)(-dy * 120)));
            if (dx != 0) MoveTo(x, y, index, 0x1000 /* HWHEEL */, unchecked((uint)(dx * 120)));
        }

        void Key(Dictionary<string, object> e)
        {
            bool isDown = Json.Str(e, "action") == "down";
            string key = Json.Str(e, "key") ?? "";
            string code = Json.Str(e, "code") ?? "";
            bool combo = Json.Bool(e, "ctrl") || Json.Bool(e, "alt") || Json.Bool(e, "meta");
            // A character typed on its own goes as that character, whatever this PC's keyboard layout.
            if (key.Length == 1 && !combo && !code.StartsWith("Numpad"))
            {
                if (isDown) Unicode(key[0]);
                return;
            }
            bool extended;
            ushort vk = Keys.FromCode(code, key, out extended);
            if (vk == 0) return;
            KeyEvent(vk, !isDown, extended);
            if (isDown) keysDown.Add(vk); else keysDown.Remove(vk);
        }

        void KeyEvent(ushort vk, bool keyUp, bool extended)
        {
            Native.INPUT i = new Native.INPUT();
            i.type = 1;
            i.u.ki.wVk = vk;
            i.u.ki.wScan = (ushort)Native.MapVirtualKey(vk, 0);
            i.u.ki.dwFlags = (keyUp ? 0x0002u : 0u) | (extended ? 0x0001u : 0u);
            Native.Send(i);
        }

        void Unicode(char c)
        {
            if (c == '\n' || c == '\r') { KeyEvent(0x0D, false, false); KeyEvent(0x0D, true, false); return; }
            if (c == '\t') { KeyEvent(0x09, false, false); KeyEvent(0x09, true, false); return; }
            for (int pass = 0; pass < 2; pass++)
            {
                Native.INPUT i = new Native.INPUT();
                i.type = 1;
                i.u.ki.wVk = 0;
                i.u.ki.wScan = c;
                i.u.ki.dwFlags = 0x0004u /* UNICODE */ | (pass == 1 ? 0x0002u : 0u);
                Native.Send(i);
            }
        }

        void Text(string text)
        {
            foreach (char c in text) Unicode(c);
        }

        public void ReleaseAll()
        {
            foreach (ushort vk in new List<ushort>(keysDown)) KeyEvent(vk, true, Keys.IsExtended(vk));
            keysDown.Clear();
            if (buttonDown != 0)
            {
                Native.INPUT i = new Native.INPUT();
                i.type = 0;
                i.u.mi.dwFlags = buttonDown;
                Native.Send(i);
                buttonDown = 0;
            }
        }
    }

    /// <summary>Browser key codes (KeyboardEvent.code) to Windows virtual keys.</summary>
    public static class Keys
    {
        static readonly Dictionary<string, ushort> map = new Dictionary<string, ushort>
        {
            { "Enter", 0x0D }, { "NumpadEnter", 0x0D }, { "Backspace", 0x08 }, { "Tab", 0x09 }, { "Escape", 0x1B },
            { "Space", 0x20 }, { "PageUp", 0x21 }, { "PageDown", 0x22 }, { "End", 0x23 }, { "Home", 0x24 },
            { "ArrowLeft", 0x25 }, { "ArrowUp", 0x26 }, { "ArrowRight", 0x27 }, { "ArrowDown", 0x28 },
            { "Insert", 0x2D }, { "Delete", 0x2E }, { "ShiftLeft", 0xA0 }, { "ShiftRight", 0xA1 },
            { "ControlLeft", 0xA2 }, { "ControlRight", 0xA3 }, { "AltLeft", 0xA4 }, { "AltRight", 0xA5 },
            { "MetaLeft", 0x5B }, { "MetaRight", 0x5C }, { "ContextMenu", 0x5D }, { "CapsLock", 0x14 },
            { "PrintScreen", 0x2C }, { "Pause", 0x13 }, { "ScrollLock", 0x91 }, { "NumLock", 0x90 },
            { "Minus", 0xBD }, { "Equal", 0xBB }, { "BracketLeft", 0xDB }, { "BracketRight", 0xDD },
            { "Backslash", 0xDC }, { "Semicolon", 0xBA }, { "Quote", 0xDE }, { "Backquote", 0xC0 },
            { "Comma", 0xBC }, { "Period", 0xBE }, { "Slash", 0xBF }, { "IntlBackslash", 0xE2 },
            { "NumpadMultiply", 0x6A }, { "NumpadAdd", 0x6B }, { "NumpadSubtract", 0x6D }, { "NumpadDecimal", 0x6E }, { "NumpadDivide", 0x6F },
        };
        static readonly HashSet<ushort> extended = new HashSet<ushort> { 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2D, 0x2E, 0xA3, 0xA5, 0x5B, 0x5C, 0x5D, 0x6F, 0x90, 0x2C };

        public static bool IsExtended(ushort vk) { return extended.Contains(vk); }

        public static ushort FromCode(string code, string key, out bool isExtended)
        {
            ushort vk = 0;
            if (code.StartsWith("Key") && code.Length == 4) vk = (ushort)char.ToUpperInvariant(code[3]);
            else if (code.StartsWith("Digit") && code.Length == 6) vk = (ushort)code[5];
            else if (code.StartsWith("Numpad") && code.Length == 7 && char.IsDigit(code[6])) vk = (ushort)(0x60 + (code[6] - '0'));
            else if (code.Length >= 2 && code[0] == 'F' && char.IsDigit(code[1]))
            {
                int n;
                if (int.TryParse(code.Substring(1), out n) && n >= 1 && n <= 24) vk = (ushort)(0x6F + n);
            }
            else map.TryGetValue(code, out vk);
            if (vk == 0 && key.Length == 1)
            {
                char c = char.ToUpperInvariant(key[0]);
                if ((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) vk = c;
            }
            isExtended = vk != 0 && extended.Contains(vk) && code != "NumpadEnter";
            if (code == "NumpadEnter") isExtended = true;
            return vk;
        }
    }

    // =========================================================================
    // The windows the person at the screen sees: asking first, and who is connected
    // =========================================================================

    public class UiHost
    {
        Form host;
        Form askForm;
        string askId;
        Form bar;
        readonly ManualResetEvent ready = new ManualResetEvent(false);

        public void Run()
        {
            try
            {
                Application.EnableVisualStyles();
                // A window that is never shown: other threads hand it work (BeginInvoke).
                host = new Form();
                IntPtr h = host.Handle;
                ready.Set();
                Application.Run();
            }
            catch (Exception e)
            {
                host = null;
                Program.Log("agent", "No windows can be shown here: " + e.Message);
            }
            finally { ready.Set(); }
        }

        void OnUi(Action a)
        {
            ready.WaitOne(10000);
            if (host == null) return;
            try { host.BeginInvoke(a); } catch (Exception e) { Program.Log("agent", "Window work failed: " + e.Message); }
        }

        static readonly Color Brand = Color.FromArgb(0x63, 0x08, 0x12);

        public void Ask(string id, string by, string group, bool viewOnly, Action<bool> answer)
        {
            OnUi(delegate
            {
                CloseAskNow();
                bool answered = false;
                Action<bool> once = delegate(bool yes) { if (answered) return; answered = true; answer(yes); };
                Form f = new Form();
                f.Text = "Macaroonie remote support";
                f.FormBorderStyle = FormBorderStyle.FixedDialog;
                f.StartPosition = FormStartPosition.CenterScreen;
                f.MinimizeBox = false; f.MaximizeBox = false; f.TopMost = true; f.ShowInTaskbar = true;
                f.ClientSize = new Size(520, 230);
                f.Font = new Font("Segoe UI", 11f);
                f.BackColor = Color.White;
                Label title = new Label();
                title.Text = "Allow remote support?";
                title.Font = new Font("Segoe UI Semibold", 15f);
                title.ForeColor = Brand;
                title.SetBounds(24, 18, 470, 34);
                Label body = new Label();
                body.Text = by + (string.IsNullOrEmpty(group) ? "" : " (" + group + ")") + " wants to " + (viewOnly ? "see" : "see and control") + " this screen.";
                body.SetBounds(24, 58, 470, 52);
                Label count = new Label();
                count.ForeColor = Color.DimGray;
                count.SetBounds(24, 112, 470, 26);
                Button allow = new Button();
                allow.Text = "Allow";
                allow.SetBounds(24, 152, 200, 52);
                allow.BackColor = Brand; allow.ForeColor = Color.White; allow.FlatStyle = FlatStyle.Flat;
                Button no = new Button();
                no.Text = "Don't allow";
                no.SetBounds(240, 152, 200, 52);
                f.Controls.AddRange(new Control[] { title, body, count, allow, no });
                // Enter or Esc never allow by accident.
                f.AcceptButton = no;
                f.CancelButton = no;
                int left = 40;
                count.Text = "Closes by itself in " + left + " s.";
                System.Windows.Forms.Timer t = new System.Windows.Forms.Timer();
                t.Interval = 1000;
                t.Tick += delegate
                {
                    left--;
                    count.Text = "Closes by itself in " + left + " s.";
                    if (left <= 0) { t.Stop(); once(false); f.Close(); }
                };
                allow.Click += delegate { t.Stop(); once(true); f.Close(); };
                no.Click += delegate { t.Stop(); once(false); f.Close(); };
                f.FormClosed += delegate { t.Stop(); t.Dispose(); if (askForm == f) { askForm = null; askId = null; } if (!answered) once(false); };
                askForm = f;
                askId = id;
                t.Start();
                f.Show();
                f.Activate();
            });
        }

        void CloseAskNow()
        {
            if (askForm == null) return;
            Form f = askForm;
            askForm = null;
            askId = null;
            try { f.Close(); } catch { }
        }

        /// <summary>The session ended before anyone answered: close its question without answering.</summary>
        public void CloseAsk(string id)
        {
            OnUi(delegate
            {
                if (askForm == null || (id != null && askId != id)) return;
                Form f = askForm;
                askForm = null;
                askId = null;
                try { f.Hide(); f.Dispose(); } catch { }
            });
        }

        public void ShowBar(string by, bool viewOnly, Action stop)
        {
            OnUi(delegate
            {
                HideBarNow();
                Form b = new NoActivateForm();
                b.FormBorderStyle = FormBorderStyle.None;
                b.TopMost = true;
                b.ShowInTaskbar = false;
                b.BackColor = Brand;
                b.StartPosition = FormStartPosition.Manual;
                Rectangle wa = Screen.PrimaryScreen.WorkingArea;
                b.Size = new Size(440, 48);
                b.Location = new Point(wa.X + (wa.Width - b.Width) / 2, wa.Y);
                Label l = new Label();
                l.Text = by + (viewOnly ? " can see this screen" : " is connected");
                l.ForeColor = Color.White;
                l.Font = new Font("Segoe UI", 10.5f);
                l.AutoEllipsis = true;
                l.SetBounds(14, 0, 300, 48);
                l.TextAlign = ContentAlignment.MiddleLeft;
                Button s = new Button();
                s.Text = "Stop";
                s.SetBounds(330, 6, 100, 36);
                s.BackColor = Color.White; s.ForeColor = Brand; s.FlatStyle = FlatStyle.Flat;
                s.Click += delegate { stop(); };
                b.Controls.Add(l);
                b.Controls.Add(s);
                b.Show();
                // Leave it out of the pictures sent (Windows 10 2004 and later), so it never hides anything.
                Native.SetWindowDisplayAffinity(b.Handle, 0x11);
                bar = b;
            });
        }

        public void HideBar() { OnUi(HideBarNow); }

        void HideBarNow()
        {
            if (bar == null) return;
            try { bar.Close(); } catch { }
            bar = null;
        }

        class NoActivateForm : Form
        {
            protected override bool ShowWithoutActivation { get { return true; } }
            protected override CreateParams CreateParams
            {
                get
                {
                    CreateParams p = base.CreateParams;
                    p.ExStyle |= 0x08000000 /* WS_EX_NOACTIVATE */ | 0x00000008 /* WS_EX_TOPMOST */ | 0x00000080 /* WS_EX_TOOLWINDOW */;
                    return p;
                }
            }
        }
    }

    // =========================================================================
    // About this PC
    // =========================================================================

    public static class DeviceInfo
    {
        public static Dictionary<string, object> Describe()
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            string os = "Windows";
            try
            {
                using (Microsoft.Win32.RegistryKey k = Microsoft.Win32.Registry.LocalMachine.OpenSubKey("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion"))
                {
                    if (k != null)
                    {
                        string name = Convert.ToString(k.GetValue("ProductName") ?? "Windows");
                        object build = k.GetValue("CurrentBuildNumber");
                        int b;
                        // Windows 11 still calls itself Windows 10 in ProductName.
                        if (build != null && int.TryParse(Convert.ToString(build), out b) && b >= 22000) name = name.Replace("Windows 10", "Windows 11");
                        string disp = Convert.ToString(k.GetValue("DisplayVersion") ?? "");
                        os = name + (disp.Length > 0 ? " " + disp : "");
                    }
                }
            }
            catch { }
            d["os"] = os;
            d["hostname"] = Environment.MachineName;
            d["version"] = Program.Version;
            return d;
        }
    }

    // =========================================================================
    // Windows itself
    // =========================================================================

    public static class Native
    {
        // ---- processes, sessions, tokens ----

        [DllImport("kernel32.dll")] public static extern uint WTSGetActiveConsoleSessionId();
        [DllImport("kernel32.dll", SetLastError = true)] public static extern uint WaitForSingleObject(IntPtr h, uint ms);
        [DllImport("kernel32.dll", SetLastError = true)] public static extern bool CloseHandle(IntPtr h);
        [DllImport("kernel32.dll", SetLastError = true)] public static extern bool TerminateProcess(IntPtr h, uint code);
        [DllImport("kernel32.dll", SetLastError = true)] public static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
        [DllImport("kernel32.dll", SetLastError = true)] static extern uint ResumeThread(IntPtr h);
        [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
        [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
        [DllImport("advapi32.dll", SetLastError = true)]
        static extern bool DuplicateTokenEx(IntPtr token, uint access, IntPtr attrs, int level, int type, out IntPtr dup);
        [DllImport("advapi32.dll", SetLastError = true)]
        static extern bool SetTokenInformation(IntPtr token, int infoClass, ref uint info, int length);

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct STARTUPINFO
        {
            public int cb;
            public string lpReserved, lpDesktop, lpTitle;
            public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
            public short wShowWindow, cbReserved2;
            public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
        }
        [StructLayout(LayoutKind.Sequential)]
        struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }

        [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        static extern bool CreateProcessAsUser(IntPtr token, string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit,
            uint flags, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);

        public static bool IsSystem()
        {
            using (System.Security.Principal.WindowsIdentity id = System.Security.Principal.WindowsIdentity.GetCurrent())
                return id.IsSystem;
        }

        /// <summary>Start a command as this process's user (SYSTEM) in another session, inside the job.</summary>
        public static IntPtr StartAsSystemInSession(string cmd, uint session, string cwd, IntPtr job)
        {
            IntPtr token, dup;
            if (!OpenProcessToken(GetCurrentProcess(), 0x000F01FF, out token)) throw new Win32Exception(Marshal.GetLastWin32Error());
            try
            {
                if (!DuplicateTokenEx(token, 0x02000000, IntPtr.Zero, 2, 1, out dup)) throw new Win32Exception(Marshal.GetLastWin32Error());
            }
            finally { CloseHandle(token); }
            try
            {
                if (!SetTokenInformation(dup, 12 /* TokenSessionId */, ref session, 4)) throw new Win32Exception(Marshal.GetLastWin32Error());
                STARTUPINFO si = new STARTUPINFO();
                si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
                si.lpDesktop = "winsta0\\default";
                PROCESS_INFORMATION pi;
                const uint flags = 0x08000000 /* CREATE_NO_WINDOW */ | 0x00000004 /* CREATE_SUSPENDED */;
                if (!CreateProcessAsUser(dup, null, new StringBuilder(cmd), IntPtr.Zero, IntPtr.Zero, false, flags, IntPtr.Zero, cwd, ref si, out pi))
                    throw new Win32Exception(Marshal.GetLastWin32Error());
                if (job != IntPtr.Zero) AssignProcessToJobObject(job, pi.hProcess);
                ResumeThread(pi.hThread);
                CloseHandle(pi.hThread);
                return pi.hProcess;
            }
            finally { CloseHandle(dup); }
        }

        // ---- the job: the agent ends with the service ----

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateJobObject(IntPtr attributes, string name);
        [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint length);
        [DllImport("kernel32.dll", SetLastError = true)] public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

        [StructLayout(LayoutKind.Sequential)]
        struct JOBOBJECT_BASIC_LIMIT_INFORMATION
        {
            public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
            public uint LimitFlags;
            public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint PriorityClass, SchedulingClass;
        }
        [StructLayout(LayoutKind.Sequential)]
        struct IO_COUNTERS { public ulong a, b, c, d, e, f; }
        [StructLayout(LayoutKind.Sequential)]
        struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
            public IO_COUNTERS IoInfo;
            public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
        }

        public static IntPtr NewKillOnCloseJob()
        {
            try
            {
                IntPtr j = CreateJobObject(IntPtr.Zero, null);
                if (j == IntPtr.Zero) return IntPtr.Zero;
                JOBOBJECT_EXTENDED_LIMIT_INFORMATION info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
                info.BasicLimitInformation.LimitFlags = 0x2000; // KILL_ON_JOB_CLOSE
                int size = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
                IntPtr ptr = Marshal.AllocHGlobal(size);
                try
                {
                    Marshal.StructureToPtr(info, ptr, false);
                    if (!SetInformationJobObject(j, 9, ptr, (uint)size)) { CloseHandle(j); return IntPtr.Zero; }
                }
                finally { Marshal.FreeHGlobal(ptr); }
                return j;
            }
            catch { return IntPtr.Zero; }
        }

        [DllImport("sas.dll")] public static extern void SendSAS(bool asUser);

        // ---- desktops ----

        [DllImport("user32.dll", SetLastError = true)] public static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
        [DllImport("user32.dll", SetLastError = true)] public static extern bool SetThreadDesktop(IntPtr desk);
        [DllImport("user32.dll", SetLastError = true)] public static extern bool CloseDesktop(IntPtr desk);
        [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        static extern bool GetUserObjectInformation(IntPtr obj, int index, StringBuilder info, int length, out int needed);

        public static string DesktopName(IntPtr desk)
        {
            StringBuilder sb = new StringBuilder(256);
            int needed;
            return GetUserObjectInformation(desk, 2 /* UOI_NAME */, sb, sb.Capacity * 2, out needed) ? sb.ToString() : "";
        }

        // ---- screens and the cursor ----

        [StructLayout(LayoutKind.Sequential)] public struct RECT { public int left, top, right, bottom; }
        [StructLayout(LayoutKind.Sequential)] public struct POINT { public int x, y; }
        [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor, rcWork; public uint dwFlags; }
        public delegate bool MonitorEnumProc(IntPtr monitor, IntPtr dc, ref RECT rect, IntPtr data);
        [DllImport("user32.dll")] public static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonitorEnumProc proc, IntPtr data);
        [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);
        [DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);

        [StructLayout(LayoutKind.Sequential)] public struct CURSORINFO { public int cbSize; public int flags; public IntPtr hCursor; public POINT ptScreenPos; }
        [StructLayout(LayoutKind.Sequential)] public struct ICONINFO { public bool fIcon; public int xHotspot, yHotspot; public IntPtr hbmMask, hbmColor; }
        [DllImport("user32.dll")] public static extern bool GetCursorInfo(ref CURSORINFO info);
        [DllImport("user32.dll")] public static extern bool GetIconInfo(IntPtr icon, out ICONINFO info);
        [DllImport("user32.dll")] public static extern bool DrawIconEx(IntPtr dc, int x, int y, IntPtr icon, int w, int h, int step, IntPtr brush, int flags);
        [DllImport("gdi32.dll")] public static extern bool DeleteObject(IntPtr obj);
        [DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr hwnd);
        [DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr hwnd, IntPtr dc);
        [DllImport("gdi32.dll", SetLastError = true)]
        public static extern bool BitBlt(IntPtr dest, int x, int y, int w, int h, IntPtr src, int sx, int sy, uint rop);
        [DllImport("user32.dll")] public static extern bool SetWindowDisplayAffinity(IntPtr hwnd, uint affinity);

        // ---- input ----

        [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr dwExtraInfo; }
        [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
        [StructLayout(LayoutKind.Explicit)] public struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
        [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public InputUnion u; }
        [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
        [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint code, uint mapType);

        public static void Send(INPUT i)
        {
            SendInput(1, new INPUT[] { i }, Marshal.SizeOf(typeof(INPUT)));
        }

        // ---- DPI: real pixels, not scaled ones ----

        [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
        [DllImport("shcore.dll")] static extern int SetProcessDpiAwareness(int value);

        public static void BeDpiAware()
        {
            try { if (SetProcessDpiAwareness(2) == 0) return; } catch { }
            try { SetProcessDPIAware(); } catch { }
        }
    }
}
