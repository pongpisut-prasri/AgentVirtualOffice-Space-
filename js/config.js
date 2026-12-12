// ---- layout config: bridge.js keeps desks, rooms and agent looks in .office-layout.json and puts them back on load ----
if (window.BRIDGE_TOKEN) {
  const KEYS = ["layout2", "tiles", "rooms", "agentcfg", "extra", "extrasp"],
    snapshot = () =>
      JSON.stringify(Object.fromEntries(KEYS.map((k) => [k, localStorage.getItem(k)]).filter(([, v]) => v != null)));
  // with no file yet, the first push creates it from what this browser already has
  let last = window.LAYOUT_FROM_FILE ? snapshot() : "{}";
  const push = () => {
    const now = snapshot();
    if (now == last) return;
    last = now;
    fetch("/layout", { method: "POST", headers: { "X-Token": BRIDGE_TOKEN }, body: now, keepalive: true }).catch(
      () => (last = ""), // bridge is down: try again
    );
  };
  setInterval(push, 1000);
  addEventListener("pagehide", push);
  push();
}
