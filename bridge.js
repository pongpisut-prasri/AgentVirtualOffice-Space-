#!/usr/bin/env node
// Local bridge between Claude Code and the office page. No dependencies.
//   node bridge.js  ->  open http://127.0.0.1:4317  (the page only gets the token when served from here)
// Monitoring: Claude Code hooks POST here (see claude-hooks.json, written on start).
// Creating agents: the page POSTs a task to /spawn; we run `claude -p` (acceptEdits: edits files in this folder, no shell) with the task on stdin.
const http = require("http"),
  fs = require("fs"),
  path = require("path"),
  crypto = require("crypto"),
  { spawn } = require("child_process"),
  vcs = require("./vcs");
const PORT = +process.env.PORT || 4317,
  DIR = __dirname,
  MAX_JOBS = 4;
// npm installs on Windows only put claude.cmd on PATH, which spawn cannot run without a shell: use the exe behind it
const NPM_EXE = path.join(process.env.APPDATA || "", "npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe");
const CLAUDE = process.env.CLAUDE_BIN || (fs.existsSync(NPM_EXE) ? NPM_EXE : "claude");
// workspaces the page may pick from: the folders given on the command line (first = default), else every folder next to this one.
// The page sends only a name from this list, never a path.
const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
const args = process.argv.slice(2).map((p) => path.resolve(p));
for (const p of args)
  if (!isDir(p)) {
    console.error("not a folder: " + p);
    process.exit(1);
  }
const dirs = args.length
  ? args
  : fs
      .readdirSync(path.dirname(DIR))
      .filter((n) => n[0] != ".")
      .map((n) => path.join(path.dirname(DIR), n))
      .filter(isDir);
const SPACES = new Map(
  dirs.map((p) => {
    const n = path.basename(p);
    return [dirs.filter((o) => path.basename(o) == n).length > 1 ? p : n || p, p];
  }),
);
const DEFAULT = [...SPACES.keys()].find((n) => SPACES.get(n) == (args[0] || DIR));
// folders picked with the dialog are remembered here
const PICKED = path.join(DIR, ".office-workspaces.json");
let picked = [];
try {
  picked = JSON.parse(fs.readFileSync(PICKED, "utf8")).filter(isDir);
} catch {}
const addSpace = (p) => {
  let n = [...SPACES].find((e) => e[1] == p)?.[0];
  if (!n) {
    n = path.basename(p) || p;
    if (SPACES.has(n)) n = p;
    SPACES.set(n, p);
  }
  return n;
};
picked.forEach(addSpace);
// the Explorer-style folder picker (IFileOpenDialog); FolderBrowserDialog only offers the old tree view
const PICKER = `using System; using System.Runtime.InteropServices;
[ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class Rcw {}
[ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IShellItem { void BindToHandler(); void GetParent(); void GetDisplayName(uint kind, [MarshalAs(UnmanagedType.LPWStr)] out string name); }
[ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IFileDialog {   // order must match the COM vtable
  [PreserveSig] int Show(IntPtr owner);
  void SetFileTypes(); void SetFileTypeIndex(); void GetFileTypeIndex(); void Advise(); void Unadvise();
  void SetOptions(uint o); void GetOptions(out uint o);
  void SetDefaultFolder(); void SetFolder(); void GetFolder(); void GetCurrentSelection(); void SetFileName(); void GetFileName();
  void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string t); void SetOkButtonLabel(); void SetFileNameLabel();
  void GetResult(out IShellItem item);
}
public static class FolderPicker {
  public static string Pick(string title, IntPtr owner) {
    var d = (IFileDialog)new Rcw(); uint o; d.GetOptions(out o); d.SetOptions(o | 0x20 | 0x40); d.SetTitle(title);
    if (d.Show(owner) != 0) return "";
    IShellItem item; d.GetResult(out item); string p; item.GetDisplayName(0x80058000, out p); return p;
  }
}`;
const dialog = (title) =>
  Buffer.from(
    "[Console]::OutputEncoding=[Text.Encoding]::UTF8\nAdd-Type -AssemblyName System.Windows.Forms\nAdd-Type -TypeDefinition @'\n" +
      PICKER +
      "\n'@\n$o=New-Object System.Windows.Forms.Form -Property @{TopMost=$true;Opacity=0;Text='Office';StartPosition='CenterScreen'}\n$o.Show()\n$o.Activate()\n[FolderPicker]::Pick('" +
      title +
      "', $o.Handle)",
    "utf16le",
  ).toString("base64");
const PS = path.join(process.env.SystemRoot || "C:\\Windows", "System32/WindowsPowerShell/v1.0/powershell.exe"); // not on PATH in every shell
let browsing = false;
const show = (title) =>
  new Promise((done, fail) => {
    let out = "";
    const p = spawn(PS, ["-NoProfile", "-STA", "-EncodedCommand", dialog(title)], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (d) => (out += d));
    p.on("error", fail);
    p.on("close", () => done(out.trim()));
  });
let queue = Promise.resolve(); // one dialog on screen at a time
const browse = (title) => {
  const r = queue.then(() => show(title));
  queue = r.catch(() => {});
  return r;
};

// ---- files agents create: copy them to the output folder (asked for the first time, kept in .office-config.json) ----
const CFG = path.join(DIR, ".office-config.json");
let cfg = {};
try {
  cfg = JSON.parse(fs.readFileSync(CFG, "utf8"));
} catch {}
const setOut = (p) => {
  cfg.outDir = p;
  fs.writeFileSync(CFG, JSON.stringify(cfg, null, 2));
};
const note = (id, text) => {
  if (agents.has(id)) upd(id, { note: text });
};
// found by scanning the workspace, so a file counts however the agent made it (Write, shell, subagent)
const newFiles = (dir, since, when = "birthtimeMs", out = [], depth = 0) => {
  if (depth > 6 || out.length >= 50 || (depth && dir == cfg.outDir)) return out;
  let list = [];
  try {
    list = fs.readdirSync(dir, { withFileTypes: true });
  } catch {}
  for (const e of list) {
    if (e.name[0] == "." || e.name == "node_modules") continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) newFiles(f, since, when, out, depth + 1);
    else if (e.isFile())
      try {
        if (fs.statSync(f)[when] >= since - 2000) out.push(f);
      } catch {}
  }
  return out;
};
let waiting = []; // files still to copy because no output folder was chosen yet
const flush = () => {
  if (!cfg.outDir || !isDir(cfg.outDir)) return;
  for (const { id, cwd, made } of waiting.splice(0)) {
    const done = [];
    for (const f of made)
      try {
        const want = path.join(cfg.outDir, path.basename(cwd), path.relative(cwd, f)),
          x = path.parse(want);
        let to = want;
        for (let n = 2; fs.existsSync(to); n++) to = path.join(x.dir, x.name + " (" + n + ")" + x.ext); // never overwrite
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(f, to, fs.constants.COPYFILE_EXCL);
        done.push(to);
      } catch (e) {
        done.push("⚠️ คัดลอกไม่ได้ " + f + " (" + e.code + ")");
      }
    note(id, "📤 คัดลอกไฟล์ที่สร้างไปไว้ที่:\n" + done.join("\n"));
  }
};
const keep = async (id, cwd, since) => {
  if (cfg.outDir && !path.relative(cfg.outDir, cwd)) return; // output folder is the workspace: the files are already there
  const made = newFiles(cwd, since); // new files only, not edits
  if (!made.length) return;
  waiting.push({ id, cwd, made });
  if (!cfg.outDir || !isDir(cfg.outDir)) {
    note(
      id,
      "📄 สร้างไฟล์ใหม่:\n" + made.join("\n") + "\nเลือกที่เก็บในหน้าต่างที่เด้งขึ้น (ถ้าไม่เห็นดูที่ taskbar) หรือกดที่เก็บไฟล์ในเมนูซ้าย",
    );
    const p =
      process.platform == "win32" ? await browse("Choose where to keep files created by agents").catch(() => "") : "";
    if (p && isDir(p)) setOut(p);
  }
  flush();
};
// desks, rooms and agent looks: the page's settings, kept in a file so they survive another browser or cleared data
const LAYOUT = path.join(DIR, ".office-layout.json"),
  LAYOUT_KEYS = ["layout2", "tiles", "rooms", "agentcfg", "extra", "extrasp"];
const layoutScript = () => {
  let json;
  try {
    json = JSON.stringify(JSON.parse(fs.readFileSync(LAYOUT, "utf8")));
  } catch {
    return "";
  }
  // "<" escaped so a value can never close the script tag
  return `window.LAYOUT_FROM_FILE=1;{const c=${json.replace(/</g, "\\u003c")};for(const k of ${JSON.stringify(LAYOUT_KEYS)})typeof c[k]=="string"?localStorage.setItem(k,c[k]):localStorage.removeItem(k)}`;
};
const TF = path.join(DIR, ".office-token");
let TOKEN;
try {
  TOKEN = fs.readFileSync(TF, "utf8").trim();
} catch {
  TOKEN = crypto.randomBytes(16).toString("hex");
  fs.writeFileSync(TF, TOKEN);
}

const agents = new Map(),
  clients = new Set(),
  jobSessions = new Set(),
  seen = new Map();
const send = (o) => {
  const m = `data: ${JSON.stringify(o)}\n\n`;
  clients.forEach((c) => c.write(m));
};
const upd = (id, patch) => {
  const a = Object.assign(agents.get(id) || { id, name: "?", role: "", state: "idle", text: "" }, patch);
  agents.set(id, a);
  send({ t: "upd", agent: a });
};
const gone = (id) => {
  seen.delete(id);
  if (agents.delete(id)) send({ t: "gone", id });
};

// ---- monitoring: one agent per Claude Code session, driven by hook events ----
const onHook = (h) => {
  const sid = h.session_id;
  if (!sid || jobSessions.has(sid)) return; // jobs we started are tracked from their own output
  const id = "s:" + sid,
    name = path.basename(h.cwd || "") || "session",
    ev = h.hook_event_name;
  if (ev == "SessionEnd") return gone(id);
  seen.set(id, Date.now());
  const base = { name, role: "Session" };
  if (ev == "UserPromptSubmit") upd(id, { ...base, state: "work", text: "รับงานใหม่" });
  else if (ev == "PreToolUse" || ev == "PostToolUse")
    upd(id, { ...base, state: "work", text: "ใช้ " + (h.tool_name || "tool") });
  else if (ev == "Notification") upd(id, { ...base, state: "meet", text: String(h.message || "รอคุณ").slice(0, 40) });
  else if (ev == "Stop" || ev == "SessionStart") upd(id, { ...base, state: "idle", text: "ว่าง" });
};
setInterval(() => {
  for (const [id, t] of seen) if (Date.now() - t > 15 * 60e3) gone(id);
}, 60e3); // session died without SessionEnd

// ---- import: the agents and skills a workspace defines ----
const ls = (d) => {
  try {
    return fs.readdirSync(d, { withFileTypes: true });
  } catch {
    return [];
  }
};
const entry = (kind, file, fallback) => {
  let head;
  try {
    head = (fs.readFileSync(file, "utf8").match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/) || [])[1] || "";
  } catch {
    return null;
  }
  const get = (k) =>
    ((head.match(new RegExp("^" + k + ":[ \\t]*(.*)$", "m")) || [])[1] || "").trim().replace(/^["']|["']$/g, "");
  const name = get("name") || fallback;
  return /^[\w][\w.-]{0,39}$/.test(name) ? { kind, name, desc: get("description").slice(0, 200) } : null;
};
const imports = (cwd) => {
  const a = path.join(cwd, ".claude", "agents"),
    s = path.join(cwd, ".claude", "skills");
  return [
    ...ls(a)
      .filter((e) => e.name.endsWith(".md"))
      .map((e) => entry("agent", path.join(a, e.name), e.name.slice(0, -3))),
    ...ls(s)
      .filter((e) => e.isDirectory())
      .map((e) => entry("skill", path.join(s, e.name, "SKILL.md"), e.name)),
  ].filter(Boolean);
};

// ---- reading: .md files and the pictures they use, from inside a workspace only ----
const TYPES = {
  // text is always served as plain text, so an agent's .html or .js is shown, never run
  ...Object.fromEntries(
    "md txt json csv log yml yaml xml html css js ts py sql"
      .split(" ")
      .map((x) => ["." + x, "text/plain; charset=utf-8"]),
  ),
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
};
const mdFiles = (root, dir = root, out = [], depth = 0) => {
  if (depth > 6 || out.length >= 300) return out;
  for (const e of ls(dir)) {
    if (e.name[0] == "." || e.name == "node_modules") continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) mdFiles(root, f, out, depth + 1);
    else if (e.isFile() && /\.md$/i.test(e.name)) out.push(path.relative(root, f).split(path.sep).join("/"));
  }
  return out;
};
// real path inside the workspace (symlinks resolved), no dot files, allowed type only
const inside = (cwd, p) => {
  try {
    const root = fs.realpathSync(cwd),
      f = fs.realpathSync(path.resolve(root, p)),
      rel = path.relative(root, f);
    if (
      !rel ||
      path.isAbsolute(rel) ||
      rel.split(path.sep).some((s) => s[0] == ".") ||
      !TYPES[path.extname(f).toLowerCase()] ||
      fs.statSync(f).size > 10e6
    )
      return null;
    return f;
  } catch {
    return null;
  }
};

// ---- sessions: Claude Code keeps each conversation as a .jsonl per project folder; only those of a listed workspace are read ----
const PROJECTS = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(require("os").homedir(), ".claude"), "projects");
const SID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sessFile = (cwd, id) => path.join(PROJECTS, cwd.replace(/[^a-zA-Z0-9]/g, "-"), id + ".jsonl");
const entries = (f, size, max, head) => {
  // parsed lines from the start or the end of a (possibly huge) file
  const buf = Buffer.alloc(Math.min(size, max)),
    fd = fs.openSync(f, "r");
  try {
    fs.readSync(fd, buf, 0, buf.length, head ? 0 : size - buf.length);
  } finally {
    fs.closeSync(fd);
  }
  return buf
    .toString("utf8")
    .split("\n")
    .flatMap((l) => {
      try {
        return [JSON.parse(l)];
      } catch {
        return [];
      }
    }); // cut lines just fail to parse
};
const chat = (m) => {
  if (m.isSidechain || m.isMeta || m.isCompactSummary || !m.message) return [];
  const c = m.message.content,
    blocks = typeof c == "string" ? [{ type: "text", text: c }] : c || [];
  if (m.type == "user") {
    // drop what the editor injects around the person's own words
    const t = blocks
      .filter((x) => x.type == "text")
      .map((x) => x.text)
      .join("\n")
      .replace(/<(ide_\w+|system-reminder)>[\s\S]*?<\/\1>/g, "")
      .trim();
    return t && t[0] != "<" ? [{ me: 1, t: clip(t) }] : [];
  }
  if (m.type != "assistant") return [];
  return blocks.flatMap((x) => {
    if (x.type == "text") return x.text.trim() ? [{ me: 0, t: clip(x.text) }] : [];
    if (x.type != "tool_use") return [];
    const i = x.input || {},
      v = i.file_path
        ? path.basename(String(i.file_path))
        : i.description || i.command || i.pattern || i.url || i.query || "";
    return [
      {
        me: 0,
        t:
          "🔧 " +
          x.name +
          (v
            ? " `" +
              String(v)
                .replace(/[`\s]+/g, " ")
                .slice(0, 120) +
              "`"
            : ""),
      },
    ];
  });
};
const listSessions = (cwd) => {
  const dir = path.dirname(sessFile(cwd, "x"));
  return ls(dir)
    .filter((e) => SID.test(e.name.replace(/\.jsonl$/, "")) && e.name.endsWith(".jsonl"))
    .flatMap((e) => {
      try {
        const f = path.join(dir, e.name),
          st = fs.statSync(f);
        return [{ f, id: e.name.slice(0, -6), time: st.mtimeMs, size: st.size }];
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.time - a.time)
    .slice(0, 30)
    .flatMap(({ f, id, time, size }) => {
      let title;
      try {
        title =
          entries(f, size, 65536)
            .reverse()
            .find((m) => m.type == "ai-title")?.aiTitle ||
          entries(f, size, 262144, true)
            .flatMap(chat)
            .find((m) => m.me)?.t;
      } catch {}
      return title ? [{ id, time, title: String(title).replace(/\s+/g, " ").slice(0, 80) }] : [];
    });
};
const readSession = (cwd, id) => {
  const f = sessFile(cwd, id);
  let st, all;
  try {
    st = fs.statSync(f);
    all = entries(f, st.size, 1.5e6);
  } catch {
    return null;
  }
  const last = all.findLast((m) => (m.type == "user" || m.type == "assistant") && !m.isSidechain),
    age = Date.now() - st.mtimeMs;
  // shortcut: "busy" is guessed from the file (unfinished turn written recently); a tool that runs over 10 minutes reads as idle
  const open = last && (last.type == "user" || last.message?.stop_reason != "end_turn");
  return { busy: age < 15e3 || !!(open && age < 600e3), msgs: all.flatMap(chat).slice(-80) };
};

// ---- creating agents: run `claude -p` and map its stream-json output to status ----
let jobN = 0,
  running = 0;
// workflows hand this to the next agent, so keep it long and say when it was cut (16000 Thai chars still fit the /spawn body limit)
const clip = (s) => (s.length > 16000 ? s.slice(0, 16000) + "\n…(ตัดส่วนที่เหลือ)" : s);
// running jobs by agent id, and the ones the person told to stop
const procs = new Map(),
  stopped = new Set();
// claude starts its own children (shell commands), so the whole tree has to go
const stopJob = (id) => {
  const p = procs.get(id);
  if (!p) return false;
  stopped.add(id);
  if (process.platform == "win32")
    spawn(path.join(process.env.SystemRoot || "C:\\Windows", "System32/taskkill.exe"), ["/pid", String(p.pid), "/T", "/F"]).on(
      "error",
      () => p.kill(),
    );
  else p.kill();
  return true;
};
const onLine = (id, m, key) => {
  if (stopped.has(id) && m.type != "system") return; // late output of a job being stopped
  if (m.type == "system" && m.session_id) {
    sess.set(key, m.session_id);
    jobSessions.add(m.session_id);
    gone("s:" + m.session_id);
  } else if (m.type == "assistant")
    for (const b of (m.message && m.message.content) || []) {
      upd(id, {
        state: "work",
        text: b.type == "tool_use" ? "ใช้ " + b.name : String(b.text || "").slice(0, 40) || "คิด...",
      });
    }
  else if (m.type == "result")
    upd(id, {
      state: "idle",
      text:
        (m.is_error ? "❌ " : "✅ ") +
        String(m.result || "")
          .replace(/\s+/g, " ")
          .slice(0, 50),
      result: clip(String(m.result || "")),
      done: true,
    });
};
const SPECIES = ["cat", "dog", "rabbit", "panda", "fox"];
const sess = new Map(),
  timers = new Map(),
  busy = new Set(); // per agent: last session (for --resume), removal timer, running
// target "a:<name>" = an agent already in the room, "j:<n>" = a follow-up to an earlier job, none = new job agent
// the page turns this block into a popup with buttons (js/ask.js)
const ASK_RULE =
  "When you need the user to decide something before you can continue, stop and end your reply with exactly this block, " +
  "the question on the first line and one choice per line (2 to 4 choices). Do not use any other question tool.\n" +
  "```ask\n<question>\n- <choice>\n- <choice>\n```";
// what the person ticked on the page becomes CLI flags; anything unticked is denied, which beats the project's allow rules.
// shortcut: MCP connectors are not covered, they follow the user's own Claude Code settings
const permFlags = ({ edit, shell, web }) => {
  const allow = [],
    deny = edit ? [] : ["Edit", "Write", "NotebookEdit"];
  (shell ? allow : deny).push("Bash", "PowerShell", "Monitor");
  (web ? allow : deny).push("WebFetch", "WebSearch");
  return [
    "--permission-mode",
    edit ? "acceptEdits" : "default",
    ...(allow.length ? ["--allowedTools", allow.join(",")] : []),
    ...(deny.length ? ["--disallowedTools", deny.join(",")] : []),
  ];
};
const startJob = (task, sp, target, role, cwd, use, perm) => {
  const id = target || "j:" + ++jobN,
    name = id.startsWith("a:") ? id.slice(2) : "Job" + id.slice(2),
    key = id + "\n" + cwd,
    prev = sess.get(key);
  running++;
  busy.add(id);
  clearTimeout(timers.get(id));
  upd(id, {
    name,
    role: "Task",
    state: "work",
    text: "เริ่มงาน",
    done: false,
    result: "",
    note: "",
    files: [],
    ...(SPECIES.includes(sp) ? { sp } : {}),
  });
  const p = spawn(
    CLAUDE,
    [
      "-p",
      "--output-format",
      "stream-json",
      "--verbose",
      ...permFlags(perm),
      "--max-turns",
      "15",
      "--append-system-prompt",
      ASK_RULE,
      ...(prev ? ["--resume", prev] : []),
      ...(use && use.kind == "agent" ? ["--agent", use.name] : []),
    ],
    { cwd, stdio: ["pipe", "pipe", "pipe"] },
  );
  procs.set(id, p);
  let buf = "",
    err = "";
  const since = Date.now();
  p.on("error", (e) => {
    upd(id, { state: "idle", text: "⚠️ รัน claude ไม่ได้ (" + e.code + ")", done: true });
  });
  p.stdin.on("error", () => {});
  p.stdin.end(
    !prev && use && use.kind == "skill"
      ? `/${use.name} ${task}`
      : prev || !role
        ? task
        : `คุณรับบทเป็น ${name} ตำแหน่ง ${role}\n\n${task}`,
  ); // task goes through stdin: never parsed by a shell
  p.stdout.on("data", (d) => {
    buf += d;
    let k;
    while ((k = buf.indexOf("\n")) >= 0) {
      const l = buf.slice(0, k);
      buf = buf.slice(k + 1);
      try {
        onLine(id, JSON.parse(l), key);
      } catch {}
    }
  });
  p.stderr.on("data", (d) => {
    err += d;
  });
  p.on("close", (c) => {
    running--;
    busy.delete(id);
    procs.delete(id);
    if (stopped.delete(id)) upd(id, { state: "idle", text: "⏹ หยุดแล้ว", result: "⏹ หยุดโดยผู้ใช้", done: true });
    if (id.startsWith("r:")) jobSessions.delete(sess.get(key));
    /* hooks may report it again */
    // what this job wrote or changed, for the page to open (another job in the same folder at the same time shows up too)
    const files = newFiles(cwd, since, "mtimeMs")
      .filter((f) => inside(cwd, f))
      .map((f) => path.relative(cwd, f).split(path.sep).join("/"));
    if (files.length) upd(id, { files, ws: [...SPACES].find((e) => e[1] == cwd)?.[0] });
    keep(id, cwd, since).catch((e) => note(id, "⚠️ เก็บไฟล์ไม่ได้: " + e.message));
    const a = agents.get(id);
    if (a && !a.done) upd(id, { state: "idle", text: "จบ (code " + c + ") " + err.trim().slice(0, 40), done: true });
    timers.set(
      id,
      setTimeout(() => gone(id), 5 * 60e3),
    );
  });
};

// ---- http: localhost only, token on everything, no CORS (page is served from here so it is same-origin) ----
const body = (q) =>
  new Promise((ok, no) => {
    let s = "";
    q.on("data", (d) => {
      s += d;
      if (s.length > 65536) {
        no();
        q.destroy();
      }
    });
    q.on("end", () => ok(s));
  });
http
  .createServer(async (q, r) => {
    const end = (c, t) => {
      r.writeHead(c, { "Content-Type": "text/plain; charset=utf-8" });
      r.end(t || "");
    };
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(q.headers.host || "")) return end(403); // DNS-rebinding guard
    const u = new URL(q.url, "http://x"),
      tok = q.headers["x-token"] || u.searchParams.get("token"),
      orig = q.headers.origin;
    if (q.method == "GET" && u.pathname == "/") {
      const html = fs
        .readFileSync(path.join(DIR, "index.html"), "utf8")
        .replace("<script", () => "<script>window.BRIDGE_TOKEN=" + JSON.stringify(TOKEN) + ";" + layoutScript() + "</script>\n<script");
      r.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      return r.end(html);
    }
    // the page's own code: no secrets in it, so no token needed. The pattern allows these names only, never a path
    if (q.method == "GET" && /^\/(style\.css|js\/[\w-]+\.js)$/.test(u.pathname)) {
      let code;
      try {
        code = fs.readFileSync(path.join(DIR, u.pathname));
      } catch {
        return end(404);
      }
      r.writeHead(200, {
        "Content-Type": (u.pathname.endsWith(".css") ? "text/css" : "text/javascript") + "; charset=utf-8",
        "Cache-Control": "no-store",
      });
      return r.end(code);
    }
    if (tok !== TOKEN) return end(401, "bad token");
    if (orig && orig !== "http://" + q.headers.host) return end(403);
    if (q.method == "GET" && u.pathname == "/workspaces") {
      r.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return r.end(JSON.stringify({ list: [...SPACES.keys()], current: DEFAULT }));
    }
    if (q.method == "GET" && u.pathname == "/import") {
      const cwd = SPACES.get(u.searchParams.get("ws"));
      if (!cwd) return end(400, "unknown workspace");
      r.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return r.end(JSON.stringify(imports(cwd)));
    }
    if (q.method == "GET" && (u.pathname == "/docs" || u.pathname == "/file")) {
      const cwd = SPACES.get(u.searchParams.get("ws"));
      if (!cwd) return end(400, "unknown workspace");
      if (u.pathname == "/docs") {
        r.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        return r.end(JSON.stringify(mdFiles(cwd)));
      }
      const f = inside(cwd, u.searchParams.get("p") || "");
      if (!f) return end(404, "not found");
      // sandbox: an SVG opened directly must not run script on this origin
      r.writeHead(200, {
        "Content-Type": TYPES[path.extname(f).toLowerCase()],
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "no-store",
      });
      return fs
        .createReadStream(f)
        .on("error", () => r.destroy())
        .pipe(r);
    }
    if (q.method == "GET" && (u.pathname == "/sessions" || u.pathname == "/session")) {
      const cwd = SPACES.get(u.searchParams.get("ws")),
        id = u.searchParams.get("id");
      if (!cwd) return end(400, "unknown workspace");
      const out = u.pathname == "/sessions" ? listSessions(cwd) : SID.test(id) ? readSession(cwd, id) : null;
      if (!out) return end(404, "not found");
      r.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      return r.end(JSON.stringify(out));
    }
    if (q.method == "GET" && u.pathname == "/events") {
      r.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
      r.write(`data: ${JSON.stringify({ t: "snap", agents: [...agents.values()] })}\n\n`);
      clients.add(r);
      const hb = setInterval(() => r.write(": hb\n\n"), 25e3);
      return q.on("close", () => {
        clients.delete(r);
        clearInterval(hb);
      });
    }
    if (q.method == "POST" && u.pathname == "/hook") {
      try {
        onHook(JSON.parse(await body(q)));
      } catch {
        return end(400);
      }
      return end(204);
    }
    if (q.method == "POST" && u.pathname == "/browse") {
      if (process.platform != "win32")
        return end(501, "folder dialog is Windows only: pass folders on the command line");
      if (browsing) return end(409, "dialog already open");
      let p;
      browsing = true;
      try {
        p = await browse("Choose a workspace folder");
      } catch (e) {
        return end(500, "cannot open dialog (" + e.code + ")");
      } finally {
        browsing = false;
      }
      if (!p || !isDir(p)) return end(204);
      const name = addSpace(p);
      if (!picked.includes(p)) {
        picked.push(p);
        fs.writeFileSync(PICKED, JSON.stringify(picked));
      }
      r.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return r.end(JSON.stringify({ name }));
    }
    if (q.method == "POST" && u.pathname == "/layout") {
      let j;
      try {
        j = JSON.parse(await body(q));
      } catch {
        return end(400);
      }
      const keep = Object.fromEntries(LAYOUT_KEYS.filter((k) => typeof j?.[k] == "string").map((k) => [k, j[k]]));
      fs.writeFileSync(LAYOUT, JSON.stringify(keep, null, 2));
      return end(204);
    }
    if (u.pathname == "/vcs") {
      let j = { ws: u.searchParams.get("ws") };
      if (q.method == "POST")
        try {
          j = JSON.parse(await body(q));
        } catch {
          return end(400);
        }
      const cwd = SPACES.get(j.ws);
      if (!cwd) return end(400, "unknown workspace");
      try {
        const out = q.method == "POST" ? { out: await vcs.action(cwd, j) } : await vcs.status(cwd);
        r.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        return r.end(JSON.stringify(out));
      } catch (e) {
        return end(409, e.message);
      }
    }
    if (u.pathname == "/outdir") {
      if (q.method == "POST") {
        if (process.platform != "win32")
          return end(501, "folder dialog is Windows only: set outDir in .office-config.json");
        let p;
        try {
          p = await browse("Choose where to keep files created by agents");
        } catch (e) {
          return end(500, "cannot open dialog (" + e.code + ")");
        }
        if (p && isDir(p)) {
          setOut(p);
          flush();
        }
      }
      r.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return r.end(JSON.stringify({ dir: cfg.outDir || "" }));
    }
    if (q.method == "POST" && u.pathname == "/stop") {
      let id;
      try {
        id = String(JSON.parse(await body(q)).id);
      } catch {
        return end(400);
      }
      return stopJob(id) ? end(202) : end(404, "ไม่มีงานที่กำลังทำ");
    }
    if (q.method == "POST" && u.pathname == "/spawn") {
      let task, sp, target, role, ws, use, perm;
      try {
        const j = JSON.parse(await body(q));
        task = String(j.task || "").trim();
        sp = j.sp;
        target = String(j.target || "");
        role = String(j.role || "").slice(0, 40);
        ws = String(j.ws || DEFAULT);
        use = j.use;
        perm = { edit: j.perm?.edit !== false, shell: j.perm?.shell === true, web: j.perm?.web === true };
      } catch {
        return end(400);
      }
      if (!task) return end(400, "empty task");
      if (running >= MAX_JOBS) return end(429, "too many running jobs");
      if (
        target &&
        !/^(a:[^\r\n]{1,40}|j:\d+)$/.test(target) &&
        !(target.startsWith("r:") && SID.test(target.slice(2)))
      )
        return end(400, "bad target");
      if (busy.has(target)) return end(409, "agent นี้กำลังทำงานอยู่");
      const cwd = SPACES.get(ws);
      if (!cwd) return end(400, "unknown workspace");
      if (use && !(use = imports(cwd).find((x) => x.kind == use.kind && x.name == use.name)))
        return end(400, "unknown agent/skill");
      if (target.startsWith("r:")) {
        // continue a conversation from the list: never while another window is in the middle of a turn
        const s = readSession(cwd, target.slice(2));
        if (!s) return end(404, "ไม่พบ session");
        if (s.busy && !sess.has(target + "\n" + cwd)) return end(409, "session นี้กำลังทำงานอยู่ในหน้าต่างอื่น");
        sess.set(target + "\n" + cwd, target.slice(2));
        use = null;
      }
      startJob(task, sp, target, role, cwd, use, perm);
      return end(202);
    }
    end(404);
  })
  .listen(PORT, "127.0.0.1", () => {
    const cmd = `curl -s -m 2 -X POST "http://127.0.0.1:${PORT}/hook?token=${TOKEN}" -H "Content-Type: application/json" --data-binary @-`;
    const ev = (n) => [n, [{ matcher: "*", hooks: [{ type: "command", command: cmd }] }]];
    fs.writeFileSync(
      path.join(DIR, "claude-hooks.json"),
      JSON.stringify(
        {
          hooks: Object.fromEntries(
            ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Notification", "Stop", "SessionEnd"].map(
              ev,
            ),
          ),
        },
        null,
        2,
      ),
    );
    console.log(
      `office bridge: http://127.0.0.1:${PORT}\nworkspaces: ${[...SPACES.keys()].join(", ")} (default ${DEFAULT})\nhooks for monitoring: merge claude-hooks.json into your Claude Code settings.json (hooks key)`,
    );
  });
