// Version control for a workspace (used by bridge.js). git is run without a shell; the page chooses from fixed actions only.
const fs = require("fs"),
  path = require("path"),
  { execFile, spawn } = require("child_process");

const TORTOISE = { git: "TortoiseGit/bin/TortoiseGitProc.exe", svn: "TortoiseSVN/bin/TortoiseProc.exe" };
const tortoise = (type) => {
  const exe = path.join(process.env.ProgramFiles || "C:\\Program Files", TORTOISE[type]);
  return fs.existsSync(exe) ? exe : null;
};
// left unticked in the commit list: things that usually hold a password or token (.office-* and claude-hooks.json are ours)
const SECRET = /(^|\/)(\.env[^/]*|\.office-[^/]*|claude-hooks\.json|settings(\.local)?\.json|id_rsa[^/]*|[^/]*(secret|token|credential)[^/]*|[^/]*\.(pem|key|pfx|p12))$/i;
// https or ssh only: git's ext:: and similar "protocols" can run programs
const REMOTE = /^(https:\/\/[\w.-]+\/[\w./-]+|git@[\w.-]+:[\w./-]+)$/;

const git = (cwd, args, input) =>
  new Promise((done, fail) => {
    const p = execFile(
      "git",
      ["-c", "core.fsmonitor=false", "-c", "core.quotepath=false", ...args],
      { cwd, timeout: 120e3, maxBuffer: 8e6, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
      (e, out, err) => (e ? fail(new Error((err || out || e.message).trim().slice(0, 800))) : done((out + err).trim())),
    );
    p.stdin.on("error", () => {});
    p.stdin.end(input || "");
  });
const webUrl = (remote) => {
  const m = /^(?:git@|https:\/\/(?:[^@/]+@)?)([\w.-]+)[:/]([\w./-]+?)(?:\.git)?\/?$/.exec(remote);
  return m ? "https://" + m[1] + "/" + m[2] : "";
};

async function status(cwd) {
  const svn = fs.existsSync(path.join(cwd, ".svn"));
  let root;
  try {
    root = path.resolve(await git(cwd, ["rev-parse", "--show-toplevel"]));
  } catch {
    const type = svn ? "svn" : null;
    return { type, files: [], tortoise: !!tortoise(type || "git") };
  }
  const out = await git(root, ["status", "--porcelain=v1", "-z", "-b", "--no-renames", "--untracked-files=all", "--", cwd]);
  const [head, ...rows] = out.split("\0").filter(Boolean);
  const files = rows.map((r) => ({ s: r.slice(0, 2).trim(), path: r.slice(3), secret: SECRET.test(r.slice(3)) }));
  const remote = await git(root, ["remote", "get-url", "origin"]).catch(() => "");
  return {
    type: "git",
    root,
    branch: head.replace(/^## (No commits yet on )?/, ""),
    remote: remote.replace(/\/\/[^@/]+@/, "//"), // never show a password kept in the URL
    web: webUrl(remote),
    files: files.slice(0, 300),
    more: Math.max(0, files.length - 300),
    tortoise: !!tortoise("git"),
  };
}

async function action(cwd, { action, message, files, url, cmd }) {
  const s = await status(cwd);
  if (action == "tortoise") {
    const type = s.type || "git",
      exe = tortoise(type),
      ok = type == "svn" ? ["log", "commit", "update"] : ["log", "commit", "push", "pull"];
    if (!exe || !ok.includes(cmd)) throw new Error("ไม่พบ Tortoise หรือคำสั่งไม่ถูกต้อง");
    spawn(exe, ["/command:" + cmd, "/path:" + cwd], { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
    return "เปิดหน้าต่าง Tortoise แล้ว";
  }
  if (action == "init") {
    if (s.type) throw new Error("มี version control อยู่แล้ว");
    return git(cwd, ["init"]);
  }
  if (s.type != "git") throw new Error("โฟลเดอร์นี้ยังไม่ใช่ git repository");
  if (action == "remote") {
    if (!REMOTE.test(url || "")) throw new Error("ใช้ได้เฉพาะ https://… หรือ git@…");
    return (await git(s.root, ["remote", s.remote ? "set-url" : "add", "origin", url])) || "บันทึก remote แล้ว";
  }
  if (action == "pull") return git(s.root, ["pull", "--ff-only"]);
  if (action == "push") {
    const upstream = await git(s.root, ["rev-parse", "--abbrev-ref", "@{u}"]).catch(() => "");
    return git(s.root, upstream ? ["push"] : ["push", "-u", "origin", "HEAD"]);
  }
  if (action == "commit") {
    const picked = s.files.map((f) => f.path).filter((p) => Array.isArray(files) && files.includes(p));
    if (!picked.length || !String(message || "").trim()) throw new Error("เลือกไฟล์และใส่ข้อความ commit");
    const spec = ["--pathspec-from-file=-", "--pathspec-file-nul"],
      list = picked.join("\0");
    await git(s.root, ["--literal-pathspecs", "add", "-A", ...spec], list);
    return git(s.root, ["--literal-pathspecs", "commit", "-m", String(message).trim(), ...spec], list); // only the ticked files
  }
  throw new Error("unknown action");
}

module.exports = { status, action };
