// ---- click an agent (in the room or in the side menu) to give it a task ----
let picked = null;
const bubble = (a) => a.el.querySelector(".bubble").textContent;
// small Markdown renderer. All input (agent replies, workspace files) is untrusted: it is HTML-escaped first, and
// only local images are loaded (a remote image URL could leak data), shown as links instead.
const esc = (s) => s.replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";"),
  unesc = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n));
const imgTag = (src, alt, base) => {
  let u = unesc(src).trim().replace(/^<|>$/g, "");
  if (/^https?:/i.test(u))
    return `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">🖼 ${alt || "รูปจากเว็บ"}</a>`;
  if (!/^data:image\//i.test(u)) {
    if (!window.BRIDGE_TOKEN) return alt;
    try {
      u = decodeURIComponent(u);
    } catch (e) {}
    u = u.replace(/^file:\/+/i, "");
    const abs = /^([a-z]:|[\\/])/i.test(u);
    u =
      "/file?token=" +
      BRIDGE_TOKEN +
      "&ws=" +
      encodeURIComponent((window.docWs || bar("ws").value)) +
      "&p=" +
      encodeURIComponent(abs || !base ? u : base + "/" + u);
  }
  return `<img src="${esc(u)}" alt="${alt}">`;
};
const inline = (t, base) => {
  const keep = [],
    hold = (h) => "\0" + (keep.push(h) - 1) + "\0";
  t = esc(t)
    .replace(/`([^`]+)`/g, (_, c) => hold("<code>" + c + "</code>"))
    .replace(/!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g, (_, u) => hold(imgTag(u, "", base)))
    .replace(/!\[([^\]]*)\]\(((?:[^()]|\([^()]*\))+?)(?:\s+&#34;.*?&#34;)?\)/g, (_, a, u) => hold(imgTag(u, a, base)))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, a, u) =>
      /^https?:/i.test(u)
        ? hold(`<a href="${u}" target="_blank" rel="noopener noreferrer">${a}</a>`)
        : /\.md(#.*)?$/i.test(u)
          ? hold(`<a href="#" data-md="${esc((base ? base + "/" : "") + unesc(u).replace(/#.*$/, ""))}">${a}</a>`)
          : a,
    )
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>");
  return t.replace(/\0(\d+)\0/g, (_, i) => keep[i]);
};
const md = (src, base = "") => {
  const L = src.replace(/\r/g, "").replace(/\0/g, "").split("\n"),
    out = [];
  let i = 0;
  const row = (l) =>
      l
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((c) => c.trim()),
    isItem = (l) => /^\s*([-*+]|\d+\.)\s+/.test(l),
    starts = (l) => /^(#{1,6}\s|```|&gt;|>|\s*([-*_])\2{2,}\s*$)/.test(l) || isItem(l);
  while (i < L.length) {
    const l = L[i];
    let m;
    if (/^```/.test(l)) {
      const c = [];
      for (i++; i < L.length && !/^```/.test(L[i]); i++) c.push(L[i]);
      i++;
      out.push("<pre>" + esc(c.join("\n")) + "</pre>");
    } else if ((m = l.match(/^(#{1,6})\s+(.*)/))) {
      out.push(`<h${Math.min(4, m[1].length)}>${inline(m[2], base)}</h${Math.min(4, m[1].length)}>`);
      i++;
    } else if (/^\s*([-*_])\1{2,}\s*$/.test(l)) {
      out.push("<hr>");
      i++;
    } else if (l.includes("|") && /^[\s|:-]*-[\s|:-]*$/.test(L[i + 1] || "") && L[i + 1].includes("|")) {
      const t = [
        "<table><tr>" +
          row(l)
            .map((c) => "<th>" + inline(c, base) + "</th>")
            .join("") +
          "</tr>",
      ];
      for (i += 2; i < L.length && L[i].includes("|"); i++)
        t.push(
          "<tr>" +
            row(L[i])
              .map((c) => "<td>" + inline(c, base) + "</td>")
              .join("") +
            "</tr>",
        );
      out.push(t.join("") + "</table>");
    } else if (/^>/.test(l)) {
      const q = [];
      for (; i < L.length && /^>/.test(L[i]); i++) q.push(inline(L[i].replace(/^>\s?/, ""), base));
      out.push("<blockquote>" + q.join("<br>") + "</blockquote>");
    } else if (isItem(l)) {
      const tag = /^\s*\d/.test(l) ? "ol" : "ul",
        it = [];
      for (; i < L.length && isItem(L[i]); i++)
        it.push(
          `<li style="margin-left:${Math.floor(L[i].match(/^\s*/)[0].length / 2) * 16}px">${inline(L[i].replace(/^\s*([-*+]|\d+\.)\s+/, ""), base)}</li>`,
        );
      out.push(`<${tag}>${it.join("")}</${tag}>`);
    } else if (!l.trim()) i++;
    else {
      const p = [inline(l, base)];
      for (i++; i < L.length && L[i].trim() && !starts(L[i]); i++) p.push(inline(L[i], base));
      out.push("<p>" + p.join("<br>") + "</p>");
    }
  }
  return out.join("");
};
const say = (a, me, t) => {
  (a.log = a.log || []).push({ me, t });
  if (a == picked || watched.has(a.n)) showPanel();
};
let shown = "";
// character screens under the room: any number of agents, remembered by name
let watched = new Set();
try {
  watched = new Set(JSON.parse(localStorage.getItem("watch")) || []);
} catch (e) {}
const watch = (a, on) => {
  on ? watched.add(a.n) : watched.delete(a.n);
  localStorage.setItem("watch", JSON.stringify([...watched]));
};
const unwatch = (a) => {
  watch(a, false);
  if (picked == a) pick(AGENTS.find((o) => watched.has(o.n)) || null);
  else showPanel();
};
// the files a finished job wrote or changed, as buttons that open them
const fileRow = (a, files) => {
  const row = document.createElement("div");
  row.className = "files";
  const button = (text, path) => {
    const b = document.createElement("button");
    b.textContent = text;
    b.title = path;
    b.onclick = (e) => {
      e.stopPropagation();
      seen(a);
      window.openFiles?.(files, a.filesWs, path);
      showPanel();
    };
    return b;
  };
  row.append(...files.slice(0, 2).map((f) => button("📄 " + f.split("/").pop(), f)));
  if (files.length > 2) row.append(button("+" + (files.length - 2), files[2]));
  return row;
};
const stopButton = (a) => {
  const b = document.createElement("button");
  b.className = "stop";
  b.textContent = "⏹ หยุดงาน";
  b.onclick = (e) => {
    e.stopPropagation();
    b.disabled = true;
    b.textContent = "กำลังหยุด…";
    window.stopJob?.(a);
  };
  return b;
};
let hudSig = "";
const showHud = () => {
  const data = AGENTS.filter((a) => watched.has(a.n)).map((a) => {
    const now = bubble(a), // often repeats the state word
      state = STATES[a.s].t,
      last = (a.log || []).findLast((m) => !m.me)?.t.replace(/\s+/g, " ").slice(0, 200);
    return {
      a,
      face: svg(a),
      text: now && !state.startsWith(now) ? state + " · " + now : state,
      last: last ? "ล่าสุด: " + last : "ยังไม่มีผลงาน",
      noti: a.el.dataset.noti,
      job: a.job && !a.remote?.startsWith("s:"), // only jobs started from this page can be stopped
      files: a.files || [],
      perm: bar("ws").value ? "🔐 " + permText(permOf(bar("ws").value, a.remote)) : "",
    };
  });
  // redrawing restarts the walk animation, so only when something a card shows has changed
  const sig = JSON.stringify(data.map((d) => [d.a.n, d.a.s, d.face, d.text, d.last, d.perm, d.noti, d.files, d.job, d.a == picked]));
  if (sig == hudSig) return;
  hudSig = sig;
  const make = (tag, className, ...kids) => {
    const e = document.createElement(tag);
    e.className = className;
    e.append(...kids);
    return e;
  };
  bar("cards").replaceChildren(
    ...data.map(({ a, face, text, last, perm, noti, files, job }) => {
      const screen = make("div", a.s == "work" ? "screen walk" : "screen"), // legs move while working
        dot = make("i", ""),
        close = make("button", "", "✖");
      screen.innerHTML = face;
      dot.style.background = STATES[a.s].c;
      close.title = "เอาออกจากด้านล่าง";
      close.onclick = (e) => {
        e.stopPropagation();
        unwatch(a);
      };
      const card = make(
        "div",
        "card" + (a == picked ? " on" : "") + (noti ? " noti" : ""),
        screen,
        make(
          "div",
          "info",
          make("b", "", a.n + " · " + a.role),
          noti ? make("em", "", noti) : "",
          make("span", "state", dot, text),
          job ? stopButton(a) : "",
          files.length ? fileRow(a, files) : "",
          make("small", "", last),
          make("small", "", perm),
        ),
        close,
      );
      card.tabIndex = 0;
      card.title = "คลิกเพื่อแชทกับ " + a.n;
      card.onclick = () => {
        seen(a);
        pick(a);
      };
      card.onkeydown = (e) => e.key == "Enter" && e.target == card && card.onclick();
      return card;
    }),
  );
};
const showPanel = () => {
  const a = AGENTS.includes(picked) ? picked : null,
    log = (a && a.log) || [];
  bar("pn").textContent = a ? "💬 " + a.n + " · " + a.role : "💬 แชท";
  showHud();
  [...bar("list").children].forEach((b, i) => {
    const on = !!AGENTS[i] && watched.has(AGENTS[i].n);
    b.classList.toggle("noti", !!AGENTS[i]?.el.dataset.noti);
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on);
  });
  bar("ps").textContent = (a ? bubble(a) : "") + (bar("ws").value ? "  ·  📁 " + bar("ws").value : "");
  const sig = (a ? a.n : "") + ":" + log.length;
  if (sig != shown) {
    shown = sig;
    bar("pr").replaceChildren(
      ...log.map((m) => {
        const d = document.createElement("div");
        d.className = m.me ? "me" : "md";
        if (m.me) d.textContent = m.t;
        else d.innerHTML = md(m.t);
        return d;
      }),
    );
    bar("pr").scrollTop = 1e9;
  }
  const why = !a
    ? "คลิก agent ในห้องหรือในแถบรายชื่อเพื่อเริ่มแชท"
    : !window.BRIDGE_TOKEN
      ? "แชทได้เมื่อเปิดผ่าน node bridge.js"
      : a.remote && a.remote.startsWith("s:")
        ? "session ที่คุณเปิดเอง สั่งจากหน้านี้ไม่ได้"
        : a.job
          ? "กำลังทำงานอยู่ รอให้ตอบก่อน"
          : a.busy
            ? "session นี้กำลังทำงานอยู่ในหน้าต่างอื่น"
            : !window.bridgeLive
              ? "กด เชื่อม Claude Code ก่อน"
              : "";
  bar("pg").disabled = bar("pt").disabled = !!why;
  bar("pt").placeholder = why || "พิมพ์ถึง " + a.n;
};
// the person looked at it (a click; a workflow picking an agent by itself does not count)
const seen = (a) => a && delete a.el.dataset.noti;
const pick = (a) => {
  picked = a;
  if (a) watch(a, true); // picking an agent also puts its screen up
  AGENTS.forEach((o) => o.el.classList.toggle("sel", o == a));
  showPanel();
};
off.addEventListener("click", (e) => {
  if (edit) return;
  const el = e.target.closest(".agent");
  if (!el) return;
  const a = AGENTS.find((o) => o.el == el);
  seen(a);
  pick(a);
});
let listSig = "";
const drawList = () => {
  const sig = AGENTS.map((a) => a.n + "|" + bubble(a)).join();
  if (sig == listSig) return;
  listSig = sig;
  bar("list").replaceChildren(
    ...AGENTS.map((a) => {
      const b = document.createElement("button");
      b.textContent = a.n + " — " + bubble(a);
      b.onclick = () => {
        seen(a);
        watched.has(a.n) ? unwatch(a) : pick(a);
      };
      return b;
    }),
  );
  showPanel();
};
setInterval(drawList, 500);
drawList();
showPanel();
// what agents may do, chosen per workspace (and per picked session); bridge.js enforces it
let PERM = {};
try {
  PERM = JSON.parse(localStorage.getItem("perm")) || {};
} catch (e) {}
const permKey = (ws, target) => (target?.startsWith("r:") ? ws + "/" + target : ws);
const permOf = (ws, target) => PERM[permKey(ws, target)] || PERM[ws] || { edit: true, shell: false, web: false };
const permText = (p) => ["อ่าน", p.edit && "แก้ไฟล์", p.shell && "รันคำสั่ง", p.web && "เว็บ"].filter(Boolean).join(" + ");
const showWs = () => (bar("wsl").textContent = "📁 " + bar("ws").value + " · " + permText(permOf(bar("ws").value)));
const askPerm = (ws, target, name) => {
  const p = permOf(ws, target);
  bar("permt").textContent = "🔐 สิทธิ์ของ " + name;
  bar("pme").checked = p.edit;
  bar("pms").checked = p.shell;
  bar("pmw").checked = p.web;
  bar("pmok").onclick = () => {
    PERM[permKey(ws, target)] = { edit: bar("pme").checked, shell: bar("pms").checked, web: bar("pmw").checked };
    localStorage.setItem("perm", JSON.stringify(PERM));
    showWs();
    bar("perm").close();
  };
  bar("perm").showModal();
};
const post = (body, btn, ok) =>
  fetch("/spawn", {
    method: "POST",
    headers: { "X-Token": BRIDGE_TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, ws: bar("ws").value, perm: permOf(bar("ws").value, body.target) }),
  })
    .then((r) =>
      r.ok
        ? ok()
        : r.text().then((x) => {
            throw x || r.status;
          }),
    )
    .catch((x) => {
      const o = btn.textContent;
      btn.textContent = "⚠️ " + String(x).slice(0, 40);
      setTimeout(() => (btn.textContent = o), 2500);
    });
const jobFor = (a, t) => ({
  task: t,
  target: a.remote || "a:" + a.n,
  role: a.imp ? "" : a.role,
  use: a.imp && { kind: a.imp.kind, name: a.imp.name },
});
const sendPicked = () => {
  const a = picked,
    t = bar("pt").value.trim();
  if (!a || !t || bar("pg").disabled) return;
  post(jobFor(a, t), bar("pg"), () => {
    say(a, 1, t);
    bar("pt").value = "";
  });
};
bar("pg").onclick = sendPicked;
bar("pt").onkeydown = (e) => {
  if (e.key == "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    sendPicked();
  }
};
// ---- Setting Agent: room, animal and shirt colour ----
const roomOf = (it) => rid(Math.floor((it.x + it.w / 2) / TS), Math.floor((it.y + it.d / 2) / TS));
const loadAgent = () => {
  const a = AGENTS.find((o) => o.n == bar("asa").value);
  bar("asok").disabled = !a;
  bar("asm").textContent = a ? "" : "ยังไม่มี agent";
  if (!a) return;
  bar("asr").value = roomOf(ITEMS.find((o) => o.a == a));
  bar("ass").value = a.sp;
  bar("ash").value = a.shirt;
  bar("asu").value = a.suit ? "1" : "";
};
bar("asb").onclick = () => {
  bar("asa").replaceChildren(...AGENTS.map((a) => new Option(a.n + " · " + a.role, a.n)));
  if (AGENTS.includes(picked)) bar("asa").value = picked.n;
  bar("asr").replaceChildren(new Option("สถานีหลัก", 0), ...ROOMS.map((_, k) => new Option("ROOM " + (k + 1), k + 1)));
  loadAgent();
  bar("agentset").showModal();
};
bar("asa").onchange = loadAgent;
bar("asok").onclick = () => {
  const a = AGENTS.find((o) => o.n == bar("asa").value);
  if (!a) return;
  const it = ITEMS.find((o) => o.a == a),
    room = +bar("asr").value,
    text = bubble(a);
  if (roomOf(it) != room) {
    const old = { r: it.r, w: it.w, d: it.d };
    Object.assign(it, { r: 0, w: 110, d: 60 });
    a.rot = 0;
    const s = freeSpot(it, room);
    if (!s) {
      Object.assign(it, old);
      a.rot = old.r;
      bar("asm").textContent = "⚠️ ห้องนั้นไม่มีที่ว่างสำหรับโต๊ะ";
      return;
    }
    [it.x, it.y] = s;
    place(it);
    save();
  }
  a.sp = bar("ass").value;
  a.fur = FUR[a.sp];
  a.shirt = bar("ash").value;
  a.suit = !!bar("asu").value;
  a.fr.innerHTML = svg(a);
  a.bk.innerHTML = svgBack(a);
  set(a, a.s);
  a.el.querySelector(".bubble").textContent = text;
  AC[a.n] = { sp: a.sp, shirt: a.shirt, suit: a.suit, room };
  localStorage.setItem("agentcfg", JSON.stringify(AC));
  bar("agentset").close();
};
// ---- chat width: drag the grip (or focus it and use the arrow keys); remembered ----
let chatW = +localStorage.getItem("chatw") || 320;
const sizeChat = (w) => {
  chatW = w;
  // on screen: at least 260px, and the room keeps some width too
  const shown = Math.round(Math.max(260, Math.min(w, innerWidth - bar("side").offsetWidth - 300)));
  document.documentElement.style.setProperty("--chat", shown + "px");
  bar("grip").setAttribute("aria-valuenow", shown);
};
const keepChat = (w) => {
  sizeChat(w);
  localStorage.setItem("chatw", parseInt(bar("grip").getAttribute("aria-valuenow")));
};
bar("grip").onpointerdown = (e) => {
  e.preventDefault();
  const grip = bar("grip");
  grip.setPointerCapture(e.pointerId);
  grip.classList.add("drag");
  grip.onpointermove = (m) => sizeChat(innerWidth - m.clientX);
  grip.onlostpointercapture = () => {
    grip.onpointermove = null;
    grip.classList.remove("drag");
    keepChat(chatW);
  };
};
bar("grip").ondblclick = () => keepChat(320);
bar("grip").onkeydown = (e) => {
  const step = { ArrowLeft: 40, ArrowRight: -40 }[e.key];
  if (!step) return;
  e.preventDefault();
  keepChat(bar("grip").ariaValueNow * 1 + step);
};
addEventListener("resize", () => sizeChat(chatW));
sizeChat(chatW);
// ---- "agent finished" sound: two generated notes, no audio files ----
let soundOn = localStorage.getItem("sound") != "0",
  audio = null;
// browsers only allow sound after the person has interacted with the page
const unlockAudio = () => {
  audio ||= window.AudioContext && new AudioContext();
  audio?.resume?.();
};
addEventListener("pointerdown", unlockAudio);
addEventListener("keydown", unlockAudio);
const chime = (ok) => {
  if (!soundOn || !audio) return;
  (ok ? [660, 990] : [330, 220]).forEach((hz, i) => {
    const osc = audio.createOscillator(),
      vol = audio.createGain(),
      at = audio.currentTime + i * 0.14;
    osc.type = "square"; // 8-bit like the rest of the station
    osc.frequency.value = hz;
    vol.gain.setValueAtTime(0.08, at);
    vol.gain.exponentialRampToValueAtTime(0.001, at + 0.13);
    osc.connect(vol).connect(audio.destination);
    osc.start(at);
    osc.stop(at + 0.14);
  });
};
const showSound = () => {
  bar("snd").textContent = soundOn ? "🔔 เสียง" : "🔕 ปิดเสียง";
  bar("snd").setAttribute("aria-pressed", soundOn);
};
bar("snd").onclick = () => {
  soundOn = !soundOn;
  localStorage.setItem("sound", soundOn ? "1" : "0");
  showSound();
  unlockAudio();
  chime(true); // lets the person hear it (silent when just turned off)
};
showSound();
// ---- side menu: fold to icons; remembered ----
const foldMenu = (mini) => {
  bar("side").classList.toggle("mini", mini);
  document.documentElement.style.setProperty("--menu", mini ? "64px" : "210px");
  const b = bar("fold");
  b.textContent = mini ? "»" : "« หุบเมนู";
  b.title = mini ? "ขยายเมนู" : "หุบเมนู";
  b.setAttribute("aria-expanded", !mini);
  // folded buttons show only an icon, so the name moves to the tooltip and the screen reader label
  bar("side")
    .querySelectorAll("button.menu")
    .forEach((m) => {
      m.title = m.querySelector("span").firstChild.textContent.trim();
      m.setAttribute("aria-label", m.title);
    });
  sizeChat(chatW); // the chat may now have more or less room
};
bar("fold").onclick = () => {
  const mini = !bar("side").classList.contains("mini");
  localStorage.setItem("menumini", mini ? "1" : "0");
  foldMenu(mini);
};
foldMenu(localStorage.getItem("menumini") == "1");
