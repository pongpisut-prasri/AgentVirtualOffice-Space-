// ---- decision popup: anything that waits for the person shows up in the middle of the screen, one at a time ----
const asks = [];
// agents are told (ASK_RULE in bridge.js) to end a reply with a ```ask block when they need a decision
const parseAsk = (text) => {
  const m = /```ask[ \t]*\r?\n([\s\S]*?)```/.exec(text || "");
  if (!m) return null;
  const lines = m[1].split("\n").map((l) => l.trim()).filter(Boolean),
    isChoice = (l) => /^[-*] /.test(l);
  return { q: lines.filter((l) => !isChoice(l)).join("\n"), choices: lines.filter(isChoice).slice(0, 6).map((l) => l.slice(2)) };
};
const drawAsk = () => {
  const d = bar("ask"),
    o = asks[0];
  if (!o) return d.close();
  bar("askt").textContent = o.title;
  bar("askm").innerHTML = md(o.text || ""); // md() escapes: agent text is untrusted
  const input = bar("aski");
  input.value = "";
  input.hidden = !o.input;
  input.placeholder = o.input || "";
  bar("askb").replaceChildren(
    ...o.buttons.map(({ label, run }) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.onclick = () => run(input.value.trim(), b);
      return b;
    }),
  );
  if (!d.open) d.showModal();
};
// o: { key, title, text, input?: placeholder, buttons: [{ label, run(typed, button) }] }; a newer one replaces the same key
const unask = (key) => {
  const i = asks.findIndex((x) => x.key == key);
  if (i < 0) return;
  asks.splice(i, 1);
  if (!i) drawAsk();
};
const ask = (o) => {
  unask(o.key);
  asks.push(o);
  if (asks[0] == o || !bar("ask").open) drawAsk();
};
bar("askx").onclick = () => unask(asks[0]?.key);
bar("ask").addEventListener("cancel", (e) => {
  e.preventDefault();
  unask(asks[0]?.key);
});
