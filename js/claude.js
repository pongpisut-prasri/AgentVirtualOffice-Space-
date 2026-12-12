// ---- Claude Code bridge: only when the page is served by bridge.js (it injects BRIDGE_TOKEN) ----
// sessions seen by hooks and jobs started from the box below each become a desk + agent (not saved; they vanish when the session ends)
if (window.BRIDGE_TOKEN) {
  const T = BRIDGE_TOKEN,
    cc = bar("cc"),
    box = bar("ccbox"),
    remote = new Map();
  let es = null;
  cc.hidden = false;
  const dropAgent = (a) => {
    const it = ITEMS.find((o) => o.a == a);
    if (it) {
      it.els.forEach((e) => e.remove());
      it.lbl.remove();
      ITEMS.splice(ITEMS.indexOf(it), 1);
    }
    AGENTS.splice(AGENTS.indexOf(a), 1);
    a.el.remove();
  };
  const show = (a, r) => {
    if (a.s != r.state) set(a, r.state);
    a.el.querySelector(".bubble").textContent = r.text || STATES[r.state].t;
    a.job = r.id[0] != "s" && !r.done;
    if (r.note && a.note !== r.note) {
      a.note = r.note;
      say(a, 0, r.note);
      window.onNote && window.onNote();
    }
    if (r.id[0] != "s") {
      if (!r.done) {
        unask("q:" + a.n);
        delete a.el.dataset.noti;
        a.replied = false;
        a.note = "";
      } else if (!a.replied) {
        a.replied = true;
        // a job the person stopped needs no badge or sound
        if (!String(r.text).startsWith("⏹")) {
          a.el.dataset.noti = String(r.text).startsWith("✅") ? "🔔 เสร็จแล้ว!" : "⚠️ ไม่สำเร็จ"; // until the person clicks it
          chime(String(r.text).startsWith("✅"));
        }
        say(a, 0, r.result || r.text);
        if (!(run && run.id == r.id && run.phase != "done")) question(a, r.result); // workflow steps ask through render()
      }
    }
    if (!r.done) a.files = [];
    else if (r.files?.length) {
      a.files = r.files;
      a.filesWs = r.ws;
    }
    showPanel();
  };
  // an agent's own question: its choices become buttons, and the answer goes back to the same agent
  const question = (a, text) => {
    const q = parseAsk(text),
      ws = bar("ws").value;
    if (!q) return;
    const reply = (t, b) => {
      if (!t) return;
      if (bar("ws").value != ws) return (b.textContent = "⚠️ สลับกลับไป workspace " + ws + " ก่อน");
      post(jobFor(a, t), b, () => {
        say(a, 1, t);
        unask("q:" + a.n);
      });
    };
    ask({
      key: "q:" + a.n,
      title: "❓ " + a.n + " ต้องการให้คุณตัดสินใจ",
      text: q.q,
      input: "หรือพิมพ์คำตอบเอง",
      buttons: [...q.choices.map((c) => ({ label: c, run: (_, b) => reply(c, b) })), { label: "ส่งคำตอบ ▶", run: reply }],
    });
  };
  window.stopJob = (a) =>
    fetch("/stop", {
      method: "POST",
      headers: { "X-Token": T, "Content-Type": "application/json" },
      body: JSON.stringify({ id: a.remote || "a:" + a.n }),
    }).catch(() => {});
  const release = (a) => {
    a.hold = a.job = false;
    if (a == picked) showPanel();
  };
  const drop = (id) => {
    unask(id);
    const a = remote.get(id);
    if (a) {
      dropAgent(a);
      remote.delete(id);
    } else if (id.startsWith("a:")) {
      const l = AGENTS.find((o) => o.n == id.slice(2));
      if (l) release(l);
    }
  };
  const apply = (r) => {
    if (r.id.startsWith("r:")) {
      const l = AGENTS.find((o) => o.remote == r.id);
      if (l) {
        if (r.done) {
          l.err = String(r.text).startsWith("✅") ? "" : r.text;
          l.sig = "";
        } else l.err = "";
        show(l, r);
        wfHook(r);
      }
      return;
    }
    if (r.id.startsWith("a:")) {
      const l = AGENTS.find((o) => !o.remote && o.n == r.id.slice(2));
      if (l) {
        l.hold = true;
        show(l, r);
        wfHook(r);
      }
      return;
    }
    let a = remote.get(r.id);
    if (!a) {
      if (remote.size >= 12) return;
      let h = 0;
      for (const ch of r.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      const p = POOL[h % POOL.length];
      let n = r.name.slice(0, 12),
        k = 1;
      while (AGENTS.some((o) => o.n == n)) n = r.name.slice(0, 10) + "#" + ++k;
      a = {
        n,
        role: r.role || "Claude Code",
        sp: r.sp || p[2],
        fur: r.sp ? FUR[r.sp] : p[3],
        shirt: p[4],
        acc: p[5],
        pr: p[6],
        desk: [0, 0],
        remote: r.id,
      };
      const it = mkDesk(a),
        s = (AC[a.n] && freeSpot(it, AC[a.n].room)) || freeSpot(it);
      if (!s) return;
      seat(a, it, s);
      remote.set(r.id, a);
    }
    show(a, r);
    wfHook(r);
    // a session you opened yourself is waiting for a permission: it can only be answered in its own window
    if (r.id[0] == "s" && r.state == "meet" && /permission/i.test(r.text))
      ask({ key: r.id, title: "🔔 session " + a.n + " รอคุณอยู่", text: r.text + "\n\nไปตอบในหน้าต่างของ session นั้น", buttons: [] });
    else unask(r.id);
  };
  const stop = () => {
    es.close();
    es = null;
    window.bridgeLive = false;
    remote.forEach(dropAgent);
    remote.clear();
    AGENTS.forEach(release);
    dropSess();
    cc.textContent = "🔌 เชื่อม Claude Code";
    box.hidden = true;
  };
  cc.onclick = () => {
    if (es) return stop();
    es = new EventSource("/events?token=" + T);
    box.hidden = false;
    es.onopen = () => {
      cc.textContent = "🟢 เชื่อมแล้ว (กดเพื่อตัด)";
      window.bridgeLive = true;
      showPanel();
    };
    es.onerror = () => {
      cc.textContent = "⚠️ ขาดการเชื่อมต่อ (กำลังต่อใหม่)";
      window.bridgeLive = false;
      showPanel();
    };
    es.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t == "snap") {
        [...remote.keys()].forEach((id) => {
          if (!m.agents.some((x) => x.id == id)) drop(id);
        });
        AGENTS.forEach(release);
        m.agents.forEach(apply);
      } else if (m.t == "upd") apply(m.agent);
      else if (m.t == "gone") drop(m.id);
    };
  };
  const go = () => {
    const t = bar("task").value.trim();
    if (t) post({ task: t, sp: bar("sp").value }, bar("go"), () => (bar("task").value = ""));
  };
  // every .claude/agents and .claude/skills entry of the chosen workspace gets its own desk (not saved; replaced on switch)
  const logs = {},
    importWs = () => {
      const ws = bar("ws").value;
      if (sa && sa.ws != ws) dropSess();
      fetch("/import?ws=" + encodeURIComponent(ws), { headers: { "X-Token": T } })
        .then((r) => r.json())
        .then((list) => {
          if (ws != bar("ws").value) return;
          AGENTS.filter((a) => a.imp && !a.job).forEach((a) => {
            if (a == picked) pick(null);
            dropAgent(a);
          });
          let full = 0;
          const known = (x) => (saved["imp/" + ws + "/" + x.kind + "/" + x.name] ? 0 : 1);
          [...list].sort((a, b) => known(a) - known(b)).forEach((x) => {
            if (AGENTS.some((a) => a.imp && a.imp.ws == ws && a.imp.kind == x.kind && a.imp.name == x.name)) return;
            let h = 0;
            for (const ch of x.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
            const p = POOL[h % POOL.length];
            let n = x.name,
              k = 1;
            while (AGENTS.some((o) => o.n == n)) n = x.name + "#" + ++k;
            const a = {
                n,
                role: x.kind == "agent" ? "Agent" : "Skill",
                sp: p[2],
                fur: p[3],
                shirt: p[4],
                acc: p[5],
                pr: p[6],
                desk: [0, 0],
                imp: { ...x, ws },
                log: (logs[ws + "/" + x.kind + "/" + x.name] ||= []),
              },
              it = mkDesk(a),
              spot = (AC[a.n] && freeSpot(it, AC[a.n].room)) || freeSpot(it);
            if (!spot) {
              full++;
              return;
            }
            seat(a, it, spot);
            a.el.title = x.desc;
          });
          bar("wsn").textContent = list.length ? "(" + (list.length - full) + "/" + list.length + ")" : "(ไม่มี agent)";
          if (full) bar("wsn").textContent += " ที่เต็ม กดเพิ่มห้อง";
          drawList();
        });
    };
  const loadOut = () =>
    fetch("/outdir", { headers: { "X-Token": T } })
      .then((r) => r.json())
      .then((o) => {
        bar("outbox").hidden = false;
        bar("out").textContent = "📂 " + (o.dir || "ยังไม่ได้เลือก (จะถามตอน agent สร้างไฟล์ครั้งแรก)");
      });
  loadOut();
  bar("out").onclick = () => {
    const b = bar("out");
    b.disabled = true;
    b.textContent = "เลือกในหน้าต่างที่เด้งขึ้น…";
    fetch("/outdir", { method: "POST", headers: { "X-Token": T } }).finally(() => {
      b.disabled = false;
      loadOut();
    });
  };
  window.onNote = loadOut;
  const loadWs = (want) =>
    fetch("/workspaces", { headers: { "X-Token": T } })
      .then((r) => r.json())
      .then((w) => {
        const sel = bar("ws");
        sel.replaceChildren(...w.list.map((n) => new Option(n, n)));
        const saved = want || localStorage.getItem("ws");
        sel.value = w.list.includes(saved) ? saved : w.current;
        localStorage.setItem("ws", sel.value);
        showWs();
        bar("wsbox").hidden = bar("setb").hidden = false;
        bar("wsb").textContent = "📂 " + sel.value;
        showPanel();
        importWs();
        // newly picked, or never decided: ask what agents may do here
        if (want || !PERM[sel.value]) askPerm(sel.value, "", "workspace " + sel.value);
      });
  loadWs();
  // ---- workflow: steps run one after another; each gets the previous result, optionally after the user approves ----
  // shortcut: the running workflow lives in this page, so a reload cancels it; move it into bridge.js if it must survive that
  let WF = {},
    run = null;
  try {
    WF = JSON.parse(localStorage.getItem("wf")) || {};
  } catch (e) {}
  const usable = () => AGENTS.filter((a) => !(a.remote && a.remote.startsWith("s:")));
  const steps = () => (WF[bar("ws").value] ||= []);
  const saveWf = () => localStorage.setItem("wf", JSON.stringify(WF));
  const el = (tag, props, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...kids);
    return e;
  };
  const drawSteps = () => {
    const list = steps();
    bar("wfm").textContent = "";
    bar("wfl").replaceChildren(
      ...list.map((st, i) => {
        const names = usable().map((a) => a.n);
        if (!st.agent) st.agent = names[0] || "";
        const sel = el(
          "select",
          {
            ariaLabel: "agent",
            onchange: () => {
              st.agent = sel.value;
              saveWf();
            },
          },
          ...names.map((n) => new Option(n, n)),
        );
        if (st.agent && !names.includes(st.agent)) sel.append(new Option(st.agent + " (ไม่พบ)", st.agent));
        sel.value = st.agent;
        const task = el("textarea", {
          rows: 2,
          value: st.task || "",
          placeholder: i ? "ให้ทำอะไรต่อกับผลของขั้นก่อนหน้า" : "ให้ทำอะไร",
          oninput: () => {
            st.task = task.value;
            saveWf();
          },
        });
        const ok = el("input", {
          type: "checkbox",
          checked: st.ok !== false,
          onchange: () => {
            st.ok = ok.checked;
            saveWf();
          },
        });
        return el(
          "div",
          { className: "step" },
          el(
            "div",
            {},
            el("b", { textContent: i + 1 + "." }),
            sel,
            el("button", {
              type: "button",
              textContent: "✖",
              title: "ลบขั้นตอน",
              onclick: () => {
                list.splice(i, 1);
                saveWf();
                drawSteps();
              },
            }),
          ),
          task,
          el("label", {}, ok, " ให้ฉันตรวจว่าผ่านมั้ยก่อนไปต่อ"),
        );
      }),
    );
  };
  const render = () => {
    bar("wfbar").hidden = !run;
    if (!run) return unask("wf");
    const p = run.phase,
      st = run.steps[run.i],
      last = run.i == run.steps.length - 1;
    bar("wfs").textContent =
      "🔗 ขั้น " +
      (run.i + 1) +
      "/" +
      run.steps.length +
      " · " +
      st.agent +
      " · " +
      { run: "กำลังทำ…", ask: "ผลงานนี้ผ่านมั้ย?", quest: "รอคุณตอบคำถาม", fail: "ไม่สำเร็จ " + (run.err || ""), done: "เสร็จครบทุกขั้นแล้ว 🎉" }[p];
    bar("wfs").title = bar("wfs").textContent;
    bar("wfy").hidden = p != "ask";
    bar("wfy").textContent = last ? "✅ ผ่าน จบงาน" : "✅ ผ่าน ไปต่อ";
    bar("wfr").textContent = p == "ask" ? "❌ ไม่ผ่าน ให้แก้" : "🔁 ทำใหม่";
    bar("wff").hidden = bar("wfr").hidden = p != "ask" && p != "fail";
    bar("wfx").textContent = p == "done" ? "ปิด" : "✖ ยกเลิก";
    popStep();
  };
  // the same decisions as the bar, as a popup; "later" just closes it and leaves the bar
  const popStep = () => {
    unask("wf");
    const p = run.phase,
      title = " · ขั้น " + (run.i + 1) + "/" + run.steps.length + " · " + run.steps[run.i].agent;
    const act = (fn) => (typed, b) => {
      if (bar("ws").value != run.ws) return (b.textContent = "⚠️ สลับกลับไป workspace " + run.ws + " ก่อน");
      fn(typed);
    };
    if (p == "ask")
      ask({
        key: "wf",
        title: "ผลงานนี้ผ่านมั้ย?" + title,
        text: run.out,
        input: "ไม่ผ่านเพราะอะไร (ไม่บังคับ)",
        buttons: [
          { label: bar("wfy").textContent, run: act(() => bar("wfy").onclick()) },
          { label: "❌ ไม่ผ่าน ให้แก้", run: act((t) => ((bar("wff").value = t), bar("wfr").onclick())) },
        ],
      });
    else if (p == "fail")
      ask({
        key: "wf",
        title: "⚠️ ทำไม่สำเร็จ" + title,
        text: run.err,
        buttons: [
          { label: "🔁 ทำใหม่", run: act(() => bar("wfr").onclick()) },
          { label: "✖ ยกเลิก workflow", run: () => bar("wfx").onclick() },
        ],
      });
    else if (p == "quest") {
      const q = parseAsk(run.out),
        answer = act((t) => t && sendStep("คำตอบของฉัน: " + t, "💬 " + t));
      ask({
        key: "wf",
        title: "❓ ต้องการให้คุณตัดสินใจ" + title,
        text: q.q,
        input: "หรือพิมพ์คำตอบเอง",
        buttons: [...q.choices.map((c) => ({ label: c, run: (_, b) => answer(c, b) })), { label: "ส่งคำตอบ ▶", run: answer }],
      });
    }
  };
  const fail = (why) => {
    run.phase = "fail";
    run.err = why;
    render();
  };
  const sendStep = (text, label) => {
    const st = run.steps[run.i],
      a = usable().find((o) => o.n == st.agent),
      mine = run;
    if (bar("ws").value != run.ws) return fail("สลับกลับไป workspace " + run.ws + " ก่อน");
    if (!a) return fail("ไม่พบ agent");
    run.id = a.remote || "a:" + a.n;
    run.phase = "run";
    run.started = false;
    render();
    pick(a);
    fetch("/spawn", {
      method: "POST",
      headers: { "X-Token": T, "Content-Type": "application/json" },
      body: JSON.stringify({
        task: text,
        target: run.id,
        role: a.imp ? "" : a.role,
        use: a.imp && { kind: a.imp.kind, name: a.imp.name },
        ws: run.ws,
        perm: permOf(run.ws, run.id),
      }),
    })
      .then(async (r) => {
        if (!r.ok) throw (await r.text()) || r.status;
        say(a, 1, label);
      })
      .catch((e) => {
        if (run == mine) fail(String(e).slice(0, 60));
      });
  };
  const startStep = () => {
    const st = run.steps[run.i];
    run.prompt = st.task + (run.i ? "\n\n--- ผลงานจาก " + run.steps[run.i - 1].agent + " ---\n" + run.out : "");
    sendStep(run.prompt, "🔗 " + st.task);
  };
  const next = () => {
    if (run.i == run.steps.length - 1) {
      run.phase = "done";
      return render();
    }
    run.i++;
    startStep();
  };
  // called for every job update; "started" skips the finished state a reconnect may replay from before this step
  const wfHook = (r) => {
    if (!run || r.id != run.id || run.phase == "done") return;
    if (!r.done) {
      run.started = true;
      if (run.phase != "run") {
        run.phase = "run";
        render();
      }
      return;
    }
    if (!run.started) return;
    run.started = false;
    if (!String(r.text).startsWith("✅")) return fail(String(r.text || ""));
    run.out = r.result || "";
    const a = usable().find((o) => o.n == run.steps[run.i].agent);
    if (a) pick(a);
    if (parseAsk(run.out)) {
      run.phase = "quest"; // never hand a question on to the next agent
      render();
    } else if (run.steps[run.i].ok !== false) {
      run.phase = "ask";
      render();
    } else next();
  };
  bar("wfo").hidden = false;
  bar("wfo").onclick = () => {
    if (!steps().length) steps().push({}, {});
    drawSteps();
    bar("flow").showModal();
  };
  bar("wfa").onclick = () => {
    steps().push({});
    drawSteps();
  };
  bar("wfgo").onclick = () => {
    const list = steps(),
      names = usable().map((a) => a.n);
    const why =
      run && run.phase != "done"
        ? "มี workflow ค้างอยู่ กดยกเลิกก่อน"
        : !window.bridgeLive
          ? "กด เชื่อม Claude Code ก่อน"
          : !list.length
            ? "ยังไม่มีขั้นตอน"
            : list.some((s) => !names.includes(s.agent) || !String(s.task || "").trim())
              ? "ทุกขั้นต้องมี agent และคำสั่ง"
              : "";
    if (why) {
      bar("wfm").textContent = "⚠️ " + why;
      return;
    }
    run = { steps: list.map((s) => ({ ...s })), i: 0, ws: bar("ws").value, out: "" };
    bar("flow").close();
    startStep();
  };
  bar("wfy").onclick = () => {
    if (bar("ws").value != run.ws) {
      bar("wfs").textContent = "⚠️ สลับกลับไป workspace " + run.ws + " ก่อน";
      return;
    }
    bar("wff").value = "";
    const a = usable().find((o) => o.n == run.steps[run.i].agent);
    if (a) say(a, 1, "✅ ผ่าน");
    next();
  };
  bar("wfr").onclick = () => {
    const f = bar("wff").value.trim();
    bar("wff").value = "";
    const verdict = run.phase == "ask" ? "❌ ไม่ผ่าน" : "🔁 ทำใหม่";
    sendStep(
      f ? "แก้ผลงานล่าสุดตามนี้: " + f + (run.phase == "fail" ? "\n\n(คำสั่งเดิม)\n" + run.prompt : "") : run.prompt,
      verdict + (f ? ": " + f : ""),
    );
  };
  bar("wfx").onclick = () => {
    run = null;
    render();
  };
  // ---- sessions: pick one from this workspace; it gets a desk, the chat shows what it did, and a message continues it ----
  let sa = null; // the session on screen, one at a time
  const dropSess = () => {
    if (!sa) return;
    const a = sa;
    sa = null;
    if (picked == a) pick(null);
    dropAgent(a);
    drawList();
  };
  const getJson = (u) =>
    fetch(u, { headers: { "X-Token": T } }).then((r) => {
      if (!r.ok) throw r.status;
      return r.json();
    });
  const peek = () => {
    const a = sa;
    if (!a) return;
    getJson("/session?ws=" + encodeURIComponent(a.ws) + "&id=" + a.sid)
      .then((o) => {
        if (a != sa) return;
        const sig = JSON.stringify(o) + a.err;
        if (sig == a.sig) return;
        a.sig = sig;
        a.busy = o.busy && !a.job;
        a.log.splice(0, a.log.length, ...o.msgs, ...(a.err ? [{ me: 0, t: a.err }] : []));
        shown = "";
        if (!a.job) {
          const st = o.busy ? "work" : "idle";
          if (a.s != st) set(a, st);
          a.el.querySelector(".bubble").textContent = o.busy ? "กำลังทำงาน" : "ว่าง";
        }
        if (picked == a) showPanel();
      })
      .catch(() => {});
  };
  setInterval(peek, 3000);
  const openSess = (x) => {
    dropSess();
    let h = 0;
    for (const ch of x.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const p = POOL[h % POOL.length];
    let n = "💬" + x.title.slice(0, 14),
      k = 1;
    while (AGENTS.some((o) => o.n == n)) n = "💬" + x.title.slice(0, 12) + "#" + ++k;
    const a = {
        n,
        role: "Session",
        sp: p[2],
        fur: p[3],
        shirt: p[4],
        acc: p[5],
        pr: p[6],
        desk: [0, 0],
        remote: "r:" + x.id,
        sid: x.id,
        ws: bar("ws").value,
        log: [],
      },
      it = mkDesk(a),
      spot = freeSpot(it);
    if (!spot) {
      bar("sesl").textContent = "⚠️ ไม่มีที่ว่างสำหรับโต๊ะ กดเพิ่มห้องก่อน";
      return;
    }
    seat(a, it, spot);
    a.el.title = x.title;
    sa = a;
    bar("sess").close();
    drawList();
    pick(a);
    peek();
    askPerm(a.ws, a.remote, "session " + x.title);
  };
  bar("sesb").hidden = false;
  bar("sesb").onclick = () => {
    const l = bar("sesl");
    l.textContent = "กำลังโหลด…";
    bar("sess").showModal();
    getJson("/sessions?ws=" + encodeURIComponent(bar("ws").value))
      .then((list) => {
        l.textContent = list.length ? "" : "ยังไม่มี session ของ workspace นี้";
        l.append(
          ...list.map((x) => {
            const b = document.createElement("button"),
              t = document.createElement("small");
            b.type = "button";
            t.textContent = new Date(x.time).toLocaleString("th-TH");
            b.append(x.title, t);
            b.onclick = () => openSess(x);
            return b;
          }),
        );
      })
      .catch((e) => (l.textContent = "⚠️ โหลดไม่ได้ (" + e + ") ลองรีสตาร์ต node bridge.js"));
  };
  // the folder dialog is opened by bridge.js on this machine, so the page never sends a path
  bar("wsb").onclick = () => {
    const b = bar("wsb");
    b.disabled = true;
    b.textContent = "เลือกในหน้าต่างที่เด้งขึ้น…";
    fetch("/browse", { method: "POST", headers: { "X-Token": T } })
      .then(async (r) => {
        if (r.status == 200) return (await r.json()).name;
        if (r.status != 204) throw await r.text();
      })
      .then((n) => loadWs(n))
      .catch((e) => {
        bar("wsn").textContent = "⚠️ " + String(e).slice(0, 40);
        loadWs();
      })
      .finally(() => (b.disabled = false));
  };
  // .md reader for the chosen workspace
  const q = () => "token=" + T + "&ws=" + encodeURIComponent(bar("ws").value),
    closeDoc = () => (bar("doc").hidden = true);
  let docWs; // workspace of what the reader is showing; an agent's files may belong to another one than selected
  const openDoc = (p) => {
    const url = "/file?token=" + T + "&ws=" + encodeURIComponent(docWs) + "&p=" + encodeURIComponent(p),
      body = bar("docbody");
    const shown = /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(p)
      ? Promise.resolve(body.replaceChildren(Object.assign(new Image(), { src: url, alt: p })))
      : fetch(url).then(async (r) => {
          const t = await r.text();
          if (!r.ok) throw t;
          if (/\.md$/i.test(p)) {
            window.docWs = docWs;
            body.innerHTML = md(t, p.split(/[\\/]/).slice(0, -1).join("/"));
            window.docWs = "";
          } else body.replaceChildren(Object.assign(document.createElement("pre"), { textContent: t }));
        });
    return shown
      .catch((e) => (body.textContent = "⚠️ เปิดไม่ได้: " + e))
      .then(() => {
        body.scrollTop = 0;
        [...bar("docs").children].forEach((b) => b.classList.toggle("on", b.title == p));
      });
  };
  const btn = (text, fn, title = "") => {
    const b = document.createElement("button");
    b.textContent = text;
    b.title = title;
    b.onclick = fn;
    return b;
  };
  bar("docb").hidden = false;
  const openList = (list, first) => {
    bar("doc").hidden = false;
    bar("docs").replaceChildren(btn("✕ ปิด (Esc)", closeDoc), ...list.map((p) => btn(p, () => openDoc(p), p)));
    if (first) openDoc(first);
    else bar("docbody").textContent = "ไม่พบไฟล์ .md ใน workspace นี้";
  };
  window.openFiles = (files, ws, first) => {
    docWs = ws;
    openList(files, first);
  };
  bar("docb").onclick = () => {
    const ws = bar("ws").value;
    fetch("/docs?" + q())
      .then((r) => r.json())
      .then((list) => window.openFiles(list, ws, list[0]));
  };
  addEventListener("click", (e) => {
    const a = e.target.closest("a[data-md]");
    if (!a) return;
    e.preventDefault();
    bar("doc").hidden = false;
    openDoc(a.dataset.md);
  });
  addEventListener("keydown", (e) => {
    if (e.key == "Escape") closeDoc();
  });
  bar("permb").onclick = () => askPerm(bar("ws").value, "", "workspace " + bar("ws").value);
  bar("setb").onclick = () => bar("setting").showModal();
  bar("go").onclick = go;
  bar("task").onkeydown = (e) => {
    if (e.key == "Enter") go();
  };
  cc.click();
}
setTimeout(tick, 300);
setInterval(tick, 9000);
