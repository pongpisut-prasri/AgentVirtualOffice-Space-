// shortcut: status is simulated by a random timer; replace tick() with real agent events (websocket/fetch) when wired up
// shortcut: straight-line walking, no path-finding around desks; add waypoints if furniture blocks the way
// 16x24 pixel-art sprites (3px per pixel), drawn from rects with a dark outline; legs/arms have idle + 2 walk frames
const OL = "#2b2233";
const dk = (h, k) =>
  "#" +
  [1, 3, 5]
    .map((i) =>
      Math.round(parseInt(h.substr(i, 2), 16) * k)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
const PX = (l) =>
  l
    .map(([x, y, w, h, c, o]) =>
      o ? `<rect x="${x - 1}" y="${y - 1}" width="${w + 2}" height="${h + 2}" fill="${OL}"/>` : "",
    )
    .join("") + l.map(([x, y, w, h, c]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`).join("");
function sprite(a, back) {
  const f = a.fur,
    fs = dk(f, 0.82),
    suit = a.suit,
    c = suit ? "#e8eef7" : a.shirt,
    cs = dk(c, 0.8),
    sp = a.sp,
    RED = "#c0504d",
    PANTS = suit ? "#cdd7ea" : "#4a4e69",
    SHOE = suit ? "#6b7893" : OL,
    HAND = suit ? "#9aa5b8" : f,
    mz = { cat: "#fde6cf", dog: "#f1dcc0", rabbit: "#fff0f0", panda: "#fff", fox: "#fff" }[sp],
    earC = sp == "dog" ? dk(f, 0.6) : sp == "panda" ? "#333" : f,
    L = [],
    A = (x, y, w, h, col, o = 1) => L.push([x, y, w, h, col, o]);
  A(11, 18, 4, 3, { cat: f, dog: f, fox: "#e8793a", rabbit: "#fff", panda: "#fff" }[sp]); // tail, behind the body
  if (suit) A(2, 2, 12, 12, "#8fb8d8", 0); // inside of the helmet, behind ears and head
  ({
    cat: [
      [3, 3, 3, 3],
      [3, 2, 2, 1],
      [10, 3, 3, 3],
      [11, 2, 2, 1],
    ],
    fox: [
      [3, 3, 3, 3],
      [3, 2, 2, 1],
      [10, 3, 3, 3],
      [11, 2, 2, 1],
    ],
    dog: [
      [0, 6, 2, 6],
      [14, 6, 2, 6],
    ],
    rabbit: [
      [4, 0, 2, 6],
      [10, 0, 2, 6],
    ],
    panda: [
      [2, 3, 3, 3],
      [11, 3, 3, 3],
    ],
  })[sp].forEach((r) => A(...r, earC));
  A(3, 5, 10, 10, f);
  A(2, 6, 12, 8, f);
  A(3, 13, 10, 1, fs, 0);
  A(12, 7, 1, 6, fs, 0); // head
  if (back) A(4, 7, 8, 5, fs, 0);
  else {
    if (sp == "cat" || sp == "fox") {
      A(4, 4, 1, 2, sp == "cat" ? "#f4a6a6" : "#fff", 0);
      A(11, 4, 1, 2, sp == "cat" ? "#f4a6a6" : "#fff", 0);
    }
    if (sp == "rabbit") {
      A(5, 1, 1, 4, "#f4a6a6", 0);
      A(10, 1, 1, 4, "#f4a6a6", 0);
    }
    if (sp == "panda") {
      A(4, 8, 3, 4, "#333", 0);
      A(9, 8, 3, 4, "#333", 0);
      A(5, 9, 1, 1, "#fff", 0);
      A(10, 9, 1, 1, "#fff", 0);
    } else {
      A(5, 9, 2, 2, OL, 0);
      A(9, 9, 2, 2, OL, 0);
      A(5, 9, 1, 1, "#fff", 0);
      A(9, 9, 1, 1, "#fff", 0);
    }
    A(5, 11, 6, 3, mz, 0);
    A(7, 11, 2, 1, OL, 0);
    A(4, 11, 1, 1, "#f4a6a6", 0);
    A(11, 11, 1, 1, "#f4a6a6", 0);
    if (a.acc == "glasses") {
      A(4, 8, 4, 1, "#4a3328", 0);
      A(4, 11, 4, 1, "#4a3328", 0);
      A(4, 9, 1, 2, "#4a3328", 0);
      A(7, 9, 1, 2, "#4a3328", 0);
      A(8, 8, 4, 1, "#4a3328", 0);
      A(8, 11, 4, 1, "#4a3328", 0);
      A(8, 9, 1, 2, "#4a3328", 0);
      A(11, 9, 1, 2, "#4a3328", 0);
    }
  }
  if (a.acc == "headset") {
    A(3, 4, 10, 1, "#333", 0);
    A(1, 8, 2, 4, "#333");
    A(13, 8, 2, 4, "#333");
  }
  if (a.acc == "beret") {
    A(5, 4, 6, 2, RED, 0);
    A(6, 3, 4, 1, RED, 0);
    A(8, 2, 1, 1, RED, 0);
  }
  if (suit) {
    // helmet: glass bubble with a rim
    A(3, 3, 10, 11, "#9fdcff38", 0);
    A(4, 1, 8, 1, "#e8eef7");
    A(2, 2, 2, 1, "#e8eef7");
    A(12, 2, 2, 1, "#e8eef7");
    A(1, 3, 1, 11, "#e8eef7");
    A(14, 3, 1, 11, "#e8eef7");
    A(2, 14, 12, 1, "#9aa5b8");
    A(3, 4, 1, 3, "#ffffffcc", 0);
    A(4, 3, 2, 1, "#ffffffcc", 0);
  }
  A(4, 15, 8, 5, c);
  A(4, 19, 8, 1, cs, 0); // shirt
  if (suit) {
    A(4, 19, 8, 1, a.shirt, 0); // belt in the chosen colour
    if (back) {
      A(5, 15, 6, 4, "#9aa5b8");
      A(6, 16, 4, 1, a.shirt, 0);
    } else {
      A(6, 16, 4, 2, "#2b3650", 0);
      A(7, 16, 1, 1, "#ff5f6d", 0);
      A(8, 17, 1, 1, "#7cfc9a", 0);
    }
  } else if (!back) {
    A(6, 15, 4, 1, "#fff", 0);
    if (a.acc == "tie") A(7, 16, 2, 3, RED, 0);
    if (a.acc == "bow") {
      A(5, 15, 2, 2, RED, 0);
      A(9, 15, 2, 2, RED, 0);
      A(7, 15, 2, 2, dk(RED, 0.7), 0);
    }
  }
  const arms = (d1, d2) => [
      [2, 15 + d1, 2, 4, c, 1],
      [2, 19 + d1, 2, 1, HAND, 0],
      [12, 15 + d2, 2, 4, c, 1],
      [12, 19 + d2, 2, 1, HAND, 0],
    ],
    legs = (lx, ly, lh, rx, ry, rh) => [
      [lx, 20, 2, lh, PANTS, 1],
      [lx - 1, ly, 3, 1, SHOE, 0],
      [rx, 20, 2, rh, PANTS, 1],
      [rx - 1, ry, 3, 1, SHOE, 0],
    ],
    G = (cls, l) => `<g class="${cls}">${PX(l)}</g>`;
  return (
    `<svg viewBox="-1 -1 18 26" width="54" height="78" shape-rendering="crispEdges" style="overflow:visible">${PX(L)}` +
    G("gI", [...arms(0, 0), ...legs(5, 23, 3, 9, 23, 3)]) +
    G("gA", [...arms(-1, 1), ...legs(4, 23, 3, 10, 22, 2)]) +
    G("gB", [...arms(1, -1), ...legs(5, 22, 2, 10, 23, 3)]) +
    `</svg>`
  );
}
const svg = (a) => sprite(a, false),
  svgBack = (a) => sprite(a, true);
