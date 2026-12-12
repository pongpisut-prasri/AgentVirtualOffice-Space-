// ---- version control menu: what changed in the chosen workspace, commit / pull / push, GitHub and Tortoise ----
if (window.BRIDGE_TOKEN) {
  const headers = { "X-Token": BRIDGE_TOKEN, "Content-Type": "application/json" };
  const make = (tag, props, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids);
    return e;
  };
  const link = (text, href) => make("a", { textContent: text, href, target: "_blank", rel: "noopener noreferrer" });
  const call = async (url, body) => {
    const r = await fetch(url, { method: body ? "POST" : "GET", headers, body: body && JSON.stringify(body) });
    const t = await r.text();
    if (!r.ok) throw new Error(t || r.status);
    return JSON.parse(t);
  };
  // git's two status letters (trimmed) -> the word shown beside each file
  const kind = (s) =>
    s == "??" ? "Unversioned" : /U|AA|DD/.test(s) ? "Conflict" : s.includes("D") ? "Deleted" : s.includes("A") ? "Added" : "Modified";
  let ws = "";
  const say = (t) => (bar("vcsm").textContent = t);
  const run = async (body, question) => {
    if (question && !confirm(question)) return;
    const buttons = [...bar("vcs").querySelectorAll("button")];
    buttons.forEach((b) => (b.disabled = true));
    say("กำลังทำ…");
    try {
      const { out } = await call("/vcs", { ...body, ws });
      await load();
      say("✅ " + (out || "เรียบร้อย"));
    } catch (e) {
      say("⚠️ " + e.message);
    }
    buttons.forEach((b) => (b.disabled = false));
  };
  const button = (textContent, onclick) => make("button", { type: "button", textContent, onclick });
  const draw = (s) => {
    const box = bar("vcsb"),
      tort = (cmds) =>
        s.tortoise
          ? make("div", { className: "row" }, ...cmds.map((c) => button("🐢 " + c, () => run({ action: "tortoise", cmd: c }))))
          : make("div", { className: "hint" }, "ยังไม่ได้ติดตั้ง Tortoise ", link("ดาวน์โหลด", s.type == "svn" ? "https://tortoisesvn.net/downloads.html" : "https://tortoisegit.org/download/"));
    if (s.type == "svn") return box.replaceChildren(make("p", {}, "Subversion (SVN) — จัดการผ่าน TortoiseSVN"), tort(["log", "commit", "update"]));
    if (!s.type)
      return box.replaceChildren(
        make("p", {}, "โฟลเดอร์นี้ยังไม่มี version control"),
        button("➕ เริ่มใช้ git (git init)", () => run({ action: "init" }, "สร้าง git repository ในโฟลเดอร์ของ " + ws + " ?")),
      );
    const url = make("input", { placeholder: "https://github.com/ชื่อ/repo.git", value: s.remote, ariaLabel: "remote URL" }),
      msg = make("input", { placeholder: "ข้อความ commit", ariaLabel: "ข้อความ commit" }),
      rows = s.files.map((f) => {
        const c = make("input", { type: "checkbox", checked: !f.secret, value: f.path });
        const k = kind(f.s);
        return make("label", {}, c, make("b", { textContent: k, className: k }), " " + f.path, f.secret ? make("small", {}, " ⚠️ อาจมีรหัสลับ") : "");
      });
    box.replaceChildren(
      make("p", {}, "🌿 " + s.branch, s.web ? make("span", {}, " · ", link("เปิดบน GitHub / เว็บ ↗", s.web)) : ""),
      make("div", { className: "row" }, url, button("บันทึก remote", () => run({ action: "remote", url: url.value.trim() }))),
      s.remote ? "" : make("div", { className: "hint" }, "ยังไม่มี repo บน GitHub? ", link("สร้างใหม่ ↗", "https://github.com/new"), " แล้ววาง URL ด้านบน"),
      make("div", { className: "files" }, ...(rows.length ? rows : ["ไม่มีไฟล์ที่เปลี่ยน"])),
      s.more ? make("div", { className: "hint" }, "มีอีก " + s.more + " ไฟล์ที่ไม่ได้แสดง") : "",
      make(
        "div",
        { className: "row" },
        msg,
        button("✔ Commit", () => {
          const files = [...box.querySelectorAll(".files input:checked")].map((c) => c.value);
          run({ action: "commit", message: msg.value, files }, "Commit " + files.length + " ไฟล์ ?");
        }),
      ),
      make(
        "div",
        { className: "row" },
        button("⬇ Pull", () => run({ action: "pull" })),
        button("⬆ Push", () => run({ action: "push" }, "Push " + s.branch + " ไปที่ " + s.remote + " ?")),
        button("↻ รีเฟรช", () => load()),
      ),
      tort(["log", "commit", "push", "pull"]),
    );
  };
  const load = () => call("/vcs?ws=" + encodeURIComponent(ws)).then(draw);
  bar("vcsbtn").hidden = false;
  bar("vcsbtn").onclick = () => {
    ws = bar("ws").value;
    bar("vcsw").textContent = ws;
    bar("vcsb").replaceChildren("กำลังโหลด…");
    say("");
    bar("vcs").showModal();
    load().catch((e) => say("⚠️ " + e.message));
  };
}
