// Furniture/room are projected onto a lattice of 7.5 world units = exactly (6px,3px) on screen, so every
// iso edge is a clean 2:1 pixel staircase. PA is the smooth version used for walking agents.
const OX0 = 1200,
  OY0 = 231,
  Q = 7.5,
  P = (x, y, z = 0) => {
    const a = Math.round(x / Q),
      b = Math.round(y / Q);
    return [OX0 + (a - b) * 6, OY0 + (a + b) * 3 - Math.round(z / 3) * 3];
  };
const PA = (x, y) => [OX0 + (x - y) * 0.8, OY0 + (x + y) * 0.4];
const pts = (a) => a.map((p) => p.join(",")).join(" ");
const poly = (a, f, x = "") => `<polygon points="${pts(a)}" fill="${f}" ${x}/>`;
const SK = `stroke="${OL}" stroke-width="3" stroke-linejoin="round"`;
const box = (x, y, w, d, h, t, l, r, z = 0) =>
  poly([P(x, y + d, z), P(x + w, y + d, z), P(x + w, y + d, h), P(x, y + d, h)], l, SK) +
  poly([P(x + w, y, z), P(x + w, y + d, z), P(x + w, y + d, h), P(x + w, y, h)], r, SK) +
  poly([P(x, y, h), P(x + w, y, h), P(x + w, y + d, h), P(x, y + d, h)], t, SK) +
  `<polyline points="${pts([P(x, y + d, h), P(x + w, y + d, h), P(x + w, y, h)])}" fill="none" stroke="#ffffff66" stroke-width="3"/>` +
  (h - z >= 12
    ? `<polyline points="${pts([P(x, y + d, z + 3), P(x + w, y + d, z + 3)])}" stroke="#00000055" stroke-width="3"/><polyline points="${pts([P(x + w, y, z + 3), P(x + w, y + d, z + 3)])}" stroke="#00000066" stroke-width="3"/>`
    : "") +
  (h - z >= 24 && Math.max(w, d) >= 40
    ? `<polyline points="${pts([P(x, y + d, (z + h) / 2), P(x + w, y + d, (z + h) / 2)])}" stroke="#0000002e" stroke-width="3"/><polyline points="${pts([P(x + w, y, (z + h) / 2), P(x + w, y + d, (z + h) / 2)])}" stroke="#00000038" stroke-width="3"/>`
    : "");
// tiny pixel icons (1 char = 3px), anchored bottom-centre at screen point p
const PALI = {
  r: "#c0504d",
  b: "#4a7fc0",
  y: "#e8c46a",
  d: "#333",
  c: "#7fd3ff",
  w: "#fff",
  k: "#555",
  g: "#5cc48a",
  G: "#3a9a5c",
  s: "#6b4a2f",
  h: "#8a5a3a",
  l: "#9aa5b8",
};
const ICON = {
  books: ["rrbb", "rrbb", "yyyy"],
  laptop: ["ddddd", "dcccd", "ddddd"],
  memo: ["wwwww", "wkkkw", "wwwww", "wkkkw"],
  lens: [".ccc.", "c...c", "c...c", ".ccc.", "....h"],
  folder: ["yyy..", "yyyyy", "yyyyy", "yyyyy"],
  holo: ["....c....", "...ccc...", "..ccwcc..", ".ccccccc."],
  cup: ["wwwww.", "wwwwww", "wwwww.", ".www.."],
  plant: ["..g..G..g..", ".ggg.GgggG.", "ggggggGgggg", ".GggggggGg.", "..ggG.ggg..", "....GsG...", ".....s....."],
};
const pix = (p, name) => {
  const rows = ICON[name];
  let o = "";
  rows.forEach((r, j) =>
    [...r].forEach((ch, i) => {
      if (ch != ".")
        o += `<rect x="${Math.round(p[0] + (i - r.length / 2) * 3)}" y="${Math.round(p[1] + (j - rows.length) * 3)}" width="3" height="3" fill="${PALI[ch]}"/>`;
    }),
  );
  return o;
};
const txt = (p, s, sz = 24, x = "") =>
  `<text x="${p[0]}" y="${p[1]}" font-size="${sz}" text-anchor="middle" ${x}>${s}</text>`;
const off = document.getElementById("office");
let sink = null;
const collect = (f) => {
  sink = [];
  f();
  const r = sink;
  sink = null;
  return r;
};
// every furniture/room layer is rasterised at 1/3 size (crisp, no anti-alias) and shown 3x with pixelated scaling
const RW = 2400,
  RH = 1350;
// Own 1-pixel rasteriser (no anti-alias, exact stairs): fills = scanline at pixel centres, strokes = Bresenham, clip masks, alpha.
// Draws the SVG snippets onto a RW/3 x RH/3 canvas, shown 3x with pixelated scaling, so room pixels match the sprite pixels.
const hexRGBA = (c) => {
  if (!c || c == "none") return null;
  let h = c.replace("#", "");
  if (h.length == 3) h = [...h].map((x) => x + x).join("");
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, h.length >= 8 ? parseInt(h.slice(6, 8), 16) : 255];
};
let OX = 0,
  OY = 0; // draw offset, used by the tiny wall-cell canvases
const ptsOf = (el) =>
  el
    .getAttribute("points")
    .trim()
    .split(/\s+/)
    .map((q) => q.split(",").map((v, k) => (+v - (k ? OY : OX)) / 3));
function scanFill(pp, W, H, put) {
  let y0 = 1e9,
    y1 = -1e9;
  for (const p of pp) {
    y0 = Math.min(y0, p[1]);
    y1 = Math.max(y1, p[1]);
  }
  for (let y = Math.max(0, Math.ceil(y0 - 0.5)); y <= Math.min(H - 1, Math.floor(y1 - 0.5)); y++) {
    const yc = y + 0.5,
      xs = [];
    for (let i = 0; i < pp.length; i++) {
      const a = pp[i],
        b = pp[(i + 1) % pp.length];
      if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc))
        xs.push(a[0] + ((yc - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
    }
    xs.sort((m, n) => m - n);
    for (let k = 0; k + 1 < xs.length; k += 2)
      for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x < Math.min(W, Math.ceil(xs[k + 1] - 0.5)); x++) put(x, y);
  }
}
function bres(a, b, put, dash) {
  let x0 = Math.round(a[0]),
    y0 = Math.round(a[1]);
  const x1 = Math.round(b[0]),
    y1 = Math.round(b[1]),
    dx = Math.abs(x1 - x0),
    dy = -Math.abs(y1 - y0),
    sx = x0 < x1 ? 1 : -1,
    sy = y0 < y1 ? 1 : -1;
  let err = dx + dy,
    n = 0;
  for (;;) {
    if (!dash || n % (dash[0] + dash[1]) < dash[0]) put(x0, y0);
    n++;
    if (x0 == x1 && y0 == y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}
const rasterize = (e, inner) => {
  const W = e.width,
    H = e.height,
    doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${inner}</svg>`, "image/svg+xml");
  if (doc.querySelector("parsererror")) {
    console.error("bad svg layer");
    return;
  }
  const buf = new Uint8ClampedArray(W * H * 4),
    clips = {};
  doc.querySelectorAll("clipPath").forEach((cp) => {
    const m = new Uint8Array(W * H);
    cp.querySelectorAll("polygon").forEach((p) =>
      scanFill(ptsOf(p), W, H, (x, y) => {
        m[y * W + x] = 1;
      }),
    );
    clips[cp.getAttribute("id")] = m;
  });
  const draw = (el, mask) => {
    const tag = el.tagName;
    if (tag == "g") {
      const cp = el.getAttribute("clip-path"),
        m = cp ? clips[cp.match(/#([\w-]+)/)[1]] : mask;
      [...el.children].forEach((c) => draw(c, m));
      return;
    }
    if (tag != "polygon" && tag != "polyline" && tag != "rect") return;
    const fa = el.getAttribute("fill"),
      fill = hexRGBA(tag == "polyline" ? fa : fa == null ? "#000" : fa),
      stroke = hexRGBA(el.getAttribute("stroke")),
      sw = Math.max(1, Math.round((+el.getAttribute("stroke-width") || 1) / 3)),
      da = el.getAttribute("stroke-dasharray"),
      dash = da && da.split(/[\s,]+/).map((v) => Math.max(1, Math.round(v / 3)));
    const put = (c) => (x, y) => {
      if (x < 0 || y < 0 || x >= W || y >= H || (mask && !mask[y * W + x])) return;
      const i = (y * W + x) * 4,
        a = c[3] / 255,
        d = buf[i + 3] / 255,
        o = a + d * (1 - a);
      if (!o) return;
      for (let k = 0; k < 3; k++) buf[i + k] = (c[k] * a + buf[i + k] * d * (1 - a)) / o;
      buf[i + 3] = o * 255;
    };
    if (tag == "rect") {
      const x = Math.round((+el.getAttribute("x") - OX) / 3),
        y = Math.round((+el.getAttribute("y") - OY) / 3),
        w = Math.max(1, Math.round(+el.getAttribute("width") / 3)),
        h = Math.max(1, Math.round(+el.getAttribute("height") / 3));
      if (fill) {
        const f = put(fill);
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) f(x + i, y + j);
      }
      return;
    }
    const pp = ptsOf(el);
    if (fill && pp.length > 2) scanFill(pp, W, H, put(fill));
    if (stroke) {
      const s = put(stroke),
        f = (x, y) => {
          for (let j = 0; j < sw; j++) for (let i = 0; i < sw; i++) s(x + i, y + j);
        },
        n = tag == "polygon" ? pp.length : pp.length - 1;
      for (let i = 0; i < n; i++) bres(pp[i], pp[(i + 1) % pp.length], f, dash);
    }
  };
  [...doc.documentElement.children].forEach((c) => draw(c, null));
  e.getContext("2d").putImageData(new ImageData(buf, W, H), 0, 0);
};
const paint = (e, inner) => {
  if (e.tagName == "svg") {
    e.innerHTML = inner;
    return;
  }
  rasterize(e, inner);
};
const layer = (z, inner, raw) => {
  if (sink) {
    sink.push([z, inner]);
    return;
  }
  const e = raw ? document.createElementNS("http://www.w3.org/2000/svg", "svg") : document.createElement("canvas");
  if (raw) {
    e.setAttribute("width", RW);
    e.setAttribute("height", RH);
  } else {
    e.width = RW / 3;
    e.height = RH / 3;
  }
  e.style.zIndex = Math.round(z);
  off.append(e);
  paint(e, inner);
  return e;
};
// ---- the station is built from 105-unit floor tiles; walls appear on exposed back edges, hull on exposed front edges ----
const TS = 105,
  HULL = 36;
const DEFAULT_TILES = () => {
  const s = new Set();
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) s.add(i + "," + j);
  return s;
};
let TILES = DEFAULT_TILES();
try {
  const t = JSON.parse(localStorage.getItem("tiles") || "null");
  if (Array.isArray(t) && t.length) TILES = new Set(t);
} catch (e) {}
let ROOMS = [];
try {
  ROOMS = JSON.parse(localStorage.getItem("rooms") || "[]");
} catch (e) {} // [i,j] anchors of 4x4 rooms
const rid = (i, j) => ROOMS.findIndex(([a, b]) => i >= a && i < a + 4 && j >= b && j < b + 4) + 1,
  RP = [
    ["#2f4a55", "#27404a"],
    ["#4a3f55", "#3d3348"],
    ["#55503a", "#473f2c"],
    ["#553a3f", "#47303a"],
  ];
const has = (i, j) => TILES.has(i + "," + j),
  onFloor = (x, y) => has(Math.floor(x / TS), Math.floor(y / TS));
const W0 = (x0, x1, z0, z1, f, e = "", y = 0) => poly([P(x0, y, z0), P(x1, y, z0), P(x1, y, z1), P(x0, y, z1)], f, e); // rect on a back wall (plane y)
const W1 = (y0, y1, z0, z1, f, e = "", x = 0) => poly([P(x, y0, z0), P(x, y1, z0), P(x, y1, z1), P(x, y0, z1)], f, e); // rect on a left wall (plane x)
const PL = (x0, y0, x1, y1, f, e = "") => poly([P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)], f, e);
const tileList = () =>
  [...TILES].map((k) => k.split(",").map(Number)).sort((p, q) => p[0] + p[1] - q[0] - q[1] || p[0] - q[0]);
const backPoly = (i, j) => [
  P(i * TS, j * TS, 0),
  P((i + 1) * TS, j * TS, 0),
  P((i + 1) * TS, j * TS, 140),
  P(i * TS, j * TS, 140),
];
const leftPoly = (i, j) => [
  P(i * TS, j * TS, 0),
  P(i * TS, (j + 1) * TS, 0),
  P(i * TS, (j + 1) * TS, 140),
  P(i * TS, j * TS, 140),
];
const clipDef = (id, polys) =>
  `<clipPath id="${id}">${polys.map((a) => `<polygon points="${pts(a)}"/>`).join("")}</clipPath>`;
// decor on the original wall lines (y=0 / x=0) is clipped to the wall segments that still exist there
const wallClip = (p) =>
  clipDef(
    p == "b" ? "cb" : "cl",
    tileList()
      .filter(([i, j]) => (p == "b" ? j == 0 && !has(i, -1) : i == 0 && !has(-1, j)))
      .map(([i, j]) => (p == "b" ? backPoly(i, j) : leftPoly(i, j))),
  );
const segBack = (i, j) => {
  const x0 = i * TS,
    x1 = x0 + TS,
    y = j * TS;
  let o =
    W0(x0, x1, 0, 140, "#4d5b7c", "", y) +
    `<polyline points="${pts([P(x0, y, 10), P(x0, y, 140)])}" stroke="#34405f" stroke-width="3"/>` +
    W0(x0, x1, 118, 140, "#62729a", "", y) +
    W0(x0, x1, 12, 36, "#364260", "", y) +
    W0(x0, x1, 36, 39, "#2a344f", "", y) +
    W0(x0 + 7.5, x0 + 15, 126, 129, "#9aabd2", "", y) +
    W0(x1 - 15, x1 - 7.5, 126, 129, "#9aabd2", "", y) +
    W0(x0 + 7.5, x0 + 15, 18, 21, "#8494bd", "", y) +
    W0(x0, x1, 108, 113, "#2d3855", "", y) +
    W0(x1 - 4, x1, 106, 115, "#8a97b5", "", y);
  for (let k = 0; k < 14; k++)
    o += W0(x0 + k * Q, x0 + (k + 1) * Q, 0, 9, (i * 14 + k) % 2 ? "#e8c46a" : "#2b2233", "", y);
  return (
    o +
    `<polyline points="${pts([P(x0, y, 138), P(x1, y, 138)])}" stroke="#5be0ff" stroke-width="3"/>` +
    box(x0, y, TS, 8, 150, "#9aa8c8", "#5f6b8d", "#48537a", 140)
  );
};
const segLeft = (i, j) => {
  const y0 = j * TS,
    y1 = y0 + TS,
    x = i * TS;
  let o =
    W1(y0, y1, 0, 140, "#3b4869", "", x) +
    `<polyline points="${pts([P(x, y0, 10), P(x, y0, 140)])}" stroke="#2c3652" stroke-width="3"/>` +
    W1(y0, y1, 118, 140, "#536287", "", x) +
    W1(y0, y1, 12, 36, "#2b3652", "", x) +
    W1(y0, y1, 36, 39, "#212a42", "", x) +
    W1(y0 + 7.5, y0 + 15, 126, 129, "#8393bb", "", x) +
    W1(y1 - 15, y1 - 7.5, 126, 129, "#8393bb", "", x) +
    W1(y0 + 7.5, y0 + 15, 18, 21, "#7384ad", "", x) +
    W1(y0, y1, 108, 113, "#232d48", "", x) +
    W1(y1 - 4, y1, 106, 115, "#7384ad", "", x);
  for (let k = 0; k < 14; k++)
    o += W1(y0 + k * Q, y0 + (k + 1) * Q, 0, 9, (j * 14 + k) % 2 ? "#e8c46a" : "#2b2233", "", x);
  return (
    o +
    `<polyline points="${pts([P(x, y0, 138), P(x, y1, 138)])}" stroke="#5be0ff" stroke-width="3"/>` +
    box(x, y0, 8, TS, 150, "#9aa8c8", "#5f6b8d", "#48537a", 140)
  );
};
const roomSVG = () => {
  const tl = tileList();
  let o = `<defs>${clipDef(
    "fl",
    tl.map(([i, j]) => [
      P(i * TS, j * TS),
      P((i + 1) * TS, j * TS),
      P((i + 1) * TS, (j + 1) * TS),
      P(i * TS, (j + 1) * TS),
    ]),
  )}${wallClip("b")}${wallClip("l")}</defs>`;
  for (const [i, j] of tl) {
    // hull under exposed front edges
    if (!has(i, j + 1)) {
      const x0 = i * TS,
        y = (j + 1) * TS;
      o +=
        poly([P(x0, y, 0), P(x0 + TS, y, 0), P(x0 + TS, y, -HULL), P(x0, y, -HULL)], "#5a6688") +
        `<polyline points="${pts([P(x0, y, -18), P(x0 + TS, y, -18)])}" stroke="#2f3955" stroke-width="3"/><polyline points="${pts([P(x0, y, -HULL), P(x0 + TS, y, -HULL)])}" stroke="${OL}" stroke-width="3"/>`;
      for (let k = 0; k < 14; k++) {
        const a = x0 + k * Q,
          b = a + Q,
          n = i * 14 + k;
        o +=
          poly([P(a, y, -9), P(b, y, -9), P(b, y, 0), P(a, y, 0)], n % 2 ? "#e8c46a" : "#2b2233") +
          (n % 14 == 3 ? poly([P(a, y, -30), P(b, y, -30), P(b, y, -24), P(a, y, -24)], "#5be0ff") : "");
      }
    }
    if (!has(i + 1, j)) {
      const x = (i + 1) * TS,
        y0 = j * TS;
      o +=
        poly([P(x, y0, 0), P(x, y0 + TS, 0), P(x, y0 + TS, -HULL), P(x, y0, -HULL)], "#3f4a6c") +
        `<polyline points="${pts([P(x, y0, -18), P(x, y0 + TS, -18)])}" stroke="#2f3955" stroke-width="3"/><polyline points="${pts([P(x, y0, -HULL), P(x, y0 + TS, -HULL)])}" stroke="${OL}" stroke-width="3"/>`;
      for (let k = 0; k < 14; k++) {
        const a = y0 + k * Q,
          b = a + Q,
          n = j * 14 + k;
        o +=
          poly([P(x, a, -9), P(x, b, -9), P(x, b, 0), P(x, a, 0)], n % 2 ? "#e8c46a" : "#2b2233") +
          (n % 14 == 3 ? poly([P(x, a, -30), P(x, b, -30), P(x, b, -24), P(x, a, -24)], "#5be0ff") : "");
      }
    }
  }
  for (const [i, j] of tl) {
    const x0 = i * TS,
      y0 = j * TS,
      x1 = x0 + TS,
      y1 = y0 + TS; // checkered plates with bevel, rivet and wear
    o +=
      PL(
        x0,
        y0,
        x1,
        y1,
        (rid(i, j) ? RP[(rid(i, j) - 1) % 4] : ["#323c52", "#283146"])[(((i + j) % 2) + 2) % 2 ? 0 : 1],
      ) +
      `<polyline points="${pts([P(x0, y1), P(x0, y0), P(x1, y0)])}" fill="none" stroke="#5f6f99" stroke-width="3"/><polyline points="${pts([P(x0, y1), P(x1, y1), P(x1, y0)])}" fill="none" stroke="#1b2233" stroke-width="3"/>`;
    const [rx, ry] = P(x0, y0);
    o += `<rect x="${rx - 3}" y="${ry + 3}" width="6" height="3" fill="#8294c4"/>`;
    for (let n = 0; n < 3; n++) {
      const h = ((i + 9) * 31 + (j + 9) * 17 + n * 7) & 255,
        sx = x0 + (h % 13) * Q,
        sy = y0 + ((h >> 3) % 13) * Q;
      o += PL(sx, sy, sx + Q, sy + Q, ["#3b4766", "#202839", "#465585"][(h + n) % 3]);
    }
    if ((i * 7 + j * 3 + 20) % 5 == 0) {
      const vx = x0 + 3 * Q,
        vy = y0 + 3 * Q;
      o += PL(vx, vy, vx + 6 * Q, vy + 4 * Q, "#161b29", "stroke='#5f6f99' stroke-width='3'"); // floor vent grate
      for (let k = 1; k < 4; k++)
        o += `<polyline points="${pts([P(vx, vy + k * Q), P(vx + 6 * Q, vy + k * Q)])}" stroke="#3b4766" stroke-width="3"/>`;
    }
    if ((i + j) % 3 == 0) {
      const gx = x0 + TS / 2,
        gy = y0 + TS - 3 * Q;
      o += PL(gx, gy, gx + 2 * Q, gy + Q, "#ffd166") + PL(gx + 4 * Q, gy, gx + 6 * Q, gy + Q, "#5be0ff");
    }
  } // guide lights
  o +=
    `<g clip-path="url(#fl)">` +
    PL(450, 520, 780, 770, "#27677a", "stroke='#5be0ff' stroke-width='3'") +
    PL(462, 532, 768, 758, "none", "stroke='#5be0ff' stroke-width='3' stroke-dasharray='12 9'") + // lounge pad
    PL(450, 30, 780, 260, "#4c3678", "stroke='#c792ff' stroke-width='3'") +
    PL(462, 42, 768, 248, "none", "stroke='#c792ff' stroke-width='3' stroke-dasharray='12 9'") +
    `</g>`; // briefing pad
  for (const [i, j] of tl) {
    if (!has(i, j - 1)) o += segBack(i, j);
    if (!has(i - 1, j)) o += segLeft(i, j);
  }
  // decor on the original walls (clipped to wall segments that exist)
  o +=
    `<g clip-path="url(#cl)">` +
    W1(0, 840, 17, 20, "#1f2740") +
    W1(0, 840, 20, 26, "#6f7fa8") +
    W1(0, 840, 26, 28, "#9fb0d8") +
    [...Array(9).keys()].map((k) => W1(k * 105 + 48, k * 105 + 57, 14, 30, "#4a557a")).join("") + // pipe run
    W1(432, 486, 78, 110, "#cdd7ea", "stroke='#2b2233' stroke-width='3'") +
    W1(438, 480, 84, 104, "#0b0e1a") +
    `<polyline points="${pts([P(0, 459, 94), P(0, 459, 102)])}" stroke="#ffd166" stroke-width="3"/><polyline points="${pts([P(0, 459, 94), P(0, 471, 94)])}" stroke="#5be0ff" stroke-width="3"/>` + // wall clock
    W1(652, 684, 70, 102, "#e8c46a", "stroke='#2b2233' stroke-width='3'") +
    W1(666, 670, 80, 92, OL) +
    W1(666, 670, 74, 77, OL) + // warning sign
    W1(28, 46, 20, 60, "#c0504d", "stroke='#2b2233' stroke-width='3'") +
    W1(33, 41, 60, 68, "#555") + // extinguisher
    W1(210, 420, 48, 112, "#0b0e1a", "stroke='#5be0ff' stroke-width='3'") +
    [
      [230, 60],
      [265, 85],
      [300, 72],
      [335, 98],
      [370, 80],
    ]
      .map(([y, h]) => W1(y, y + 18, 52, 52 + h * 0.55, "#5be0ff"))
      .join("") +
    W1(80, 160, 40, 100, "#232a3d", "stroke='#8a97b5' stroke-width='3'") +
    [50, 60, 70, 80, 90].map((z) => W1(86, 154, z, z + 3, "#161b29")).join("") +
    W1(500, 640, 48, 112, "#0b0e1a", "stroke='#7cfc9a' stroke-width='3'") +
    [
      [515, 40],
      [545, 70],
      [575, 55],
      [605, 85],
    ]
      .map(([y, h]) => W1(y, y + 18, 52, 52 + h * 0.6, "#7cfc9a"))
      .join("") +
    W1(690, 765, 12, 100, "#6b7893", "stroke='#2b2233' stroke-width='3'") +
    W1(705, 750, 30, 82, "#4a557a", "stroke='#e8c46a' stroke-width='3'") +
    W1(722, 733, 52, 60, "#e8c46a") +
    `</g>`; // diagnostics, vent, airlock hatch
  o += `<g clip-path="url(#cb)">` + W0(480, 840, 10, 140, "#2b3350");
  for (let i = 0; i < 24; i++) {
    const x = 487.5 + ((i * 7) % 20) * 15,
      z = 15 + ((i * 5) % 7) * 15;
    o += W0(x, x + Q, z, z + 6, ["#ff5f6d", "#5be0ff", "#7cfc9a", "#ffd166"][i % 4]);
  }
  o +=
    W0(500, 590, 50, 112, "#0b0e1a", "stroke='#5be0ff' stroke-width='3'") +
    `<polyline points="${pts([P(506, 0, 60), P(525, 0, 80), P(545, 0, 66), P(565, 0, 100), P(584, 0, 88)])}" stroke="#5be0ff" stroke-width="3" fill="none"/>` +
    W0(630, 720, 50, 112, "#0b0e1a", "stroke='#ffd166' stroke-width='3'") +
    [
      [640, 30],
      [660, 52],
      [680, 40],
      [700, 58],
    ]
      .map(([x, h]) => W0(x, x + 12, 54, 54 + h, "#ffd166"))
      .join("") +
    W0(0, 480, 17, 20, "#1f2740") +
    W0(0, 480, 20, 26, "#6f7fa8") +
    W0(0, 480, 26, 28, "#9fb0d8") +
    [...Array(5).keys()].map((k) => W0(k * 105 + 48, k * 105 + 57, 14, 30, "#4a557a")).join("") + // pipe run
    W0(392, 438, 56, 112, "#0b0e1a", "stroke='#ffd166' stroke-width='3'") +
    [
      [398, 34],
      [398, 26],
      [398, 34],
      [398, 20],
    ]
      .map(([x, w], k) => W0(x, x + w, 100 - k * 10, 104 - k * 10, ["#7cfc9a", "#5be0ff", "#ffd166", "#7cfc9a"][k]))
      .join("") + // mission board
    W0(14, 46, 66, 98, "#e8c46a", "stroke='#2b2233' stroke-width='3'") +
    W0(28, 32, 76, 88, OL) +
    W0(28, 32, 70, 73, OL) + // warning sign
    W0(450, 464, 22, 56, "#c0504d", "stroke='#2b2233' stroke-width='3'") +
    W0(454, 460, 56, 64, "#555") +
    `</g>`; // control panels
  const c = tl.find(([i, j]) => !has(i - 1, j) && !has(i, j - 1)); // antenna on the first corner that has both walls
  if (c) {
    const mx0 = c[0] * TS,
      my0 = c[1] * TS,
      [mx, my] = P(mx0 + 6, my0 + 6, 205);
    o +=
      box(mx0 + 2, my0 + 2, 8, 8, 200, "#cdd7ea", "#8a97b5", "#6b7893", 150) +
      `<polygon points="${[
        [-24, 0],
        [-12, -9],
        [12, -9],
        [24, 0],
        [12, 9],
        [-12, 9],
      ]
        .map(([dx, dy]) => mx + dx + "," + (my + dy))
        .join(
          " ",
        )}" fill="#dfe7f5" stroke="${OL}" stroke-width="3"/><rect x="${mx - 3}" y="${my - 3}" width="6" height="6" fill="#ff5f6d"/><rect x="${mx - 3}" y="${my - 18}" width="6" height="9" fill="${OL}"/>`;
  }
  return o;
};
// solar wings folded out behind the two back walls (f maps (along-wall, distance-behind-wall) to world x,y); only while nothing is built behind them
const wing = (f, ph) => {
  const WB = (u, v, w, d, h, z) => {
    const [a1, b1] = f(u, v),
      [a2, b2] = f(u + w, v + d);
    return box(
      Math.min(a1, a2),
      Math.min(b1, b2),
      Math.abs(a2 - a1),
      Math.abs(b2 - b1),
      h,
      "#cdd7ea",
      "#8a97b5",
      "#6b7893",
      z,
    );
  };
  let o = "";
  for (const u0 of [290, 390])
    for (let j = 5; j >= 0; j--)
      for (let i = 0; i < 4; i++) {
        const u = u0 + i * 20,
          v = 78 + j * 25,
          [a1, b1] = f(u, v),
          [a2, b2] = f(u + 20, v + 25),
          hl = (((i + j + (u0 > 290 ? 4 : 0) - ph) % 16) + 16) % 16; // hl: distance behind the moving glint
        o += poly(
          [P(a1, b1, 146), P(a2, b1, 146), P(a2, b2, 146), P(a1, b2, 146)],
          hl == 0 ? "#d4ecff" : hl == 1 ? "#8cc4ff" : (i + j) % 2 ? "#2f68c0" : "#3b7be0",
          `stroke="#142a55" stroke-width="3"`,
        );
      }
  return o + WB(290, 66, 180, 8, 150, 140) + WB(376, 0, 8, 66, 150, 140);
};
const wingSVG = (t) => {
  const ph = Math.floor(t / 150) % 16;
  return (
    ([2, 3, 4].every((i) => has(i, 0) && !has(i, -1) && !has(i, -2)) ? wing((u, v) => [u, -v], ph) : "") +
    ([2, 3, 4].every((j) => has(0, j) && !has(-1, j) && !has(-2, j)) ? wing((u, v) => [-v, u], ph) : "")
  );
};
const roomEl = layer(0, roomSVG());
// walls between regions (core / rooms): low glass walls, one 6-cell door per boundary; every cell is its own tiny canvas so it depth-sorts with agents and furniture
const IH = 60,
  wallSegs = () => {
    const S = [];
    for (const [i, j] of tileList()) {
      const r = rid(i, j);
      if (has(i, j - 1) && rid(i, j - 1) != r) {
        const R = ROOMS[(r || rid(i, j - 1)) - 1];
        S.push({ k: "b", pl: j * TS, a0: i * TS, door: i - R[0] == 1 });
      }
      if (has(i - 1, j) && rid(i - 1, j) != r) {
        const R = ROOMS[(r || rid(i - 1, j)) - 1];
        S.push({ k: "l", pl: i * TS, a0: j * TS, door: j - R[1] == 1 });
      }
    }
    return S;
  };
let wallEls = [];
const buildWalls = () => {
  wallEls.forEach((e) => e.remove());
  wallEls = [];
  for (const s of wallSegs())
    for (let n = 0; n < 14; n++) {
      if (s.door && n >= 4 && n < 10) continue;
      const a = s.a0 + n * Q,
        b = s.k == "b",
        jamb = s.door && (n == 3 || n == 10),
        H = jamb ? 66 : IH,
        alt = (s.a0 / Q + n) % 2,
        R = (z0, z1, f) => (b ? W0(a, a + Q, z0, z1, f, "", s.pl) : W1(a, a + Q, z0, z1, f, "", s.pl)),
        p0 = b ? P(a, s.pl, 0) : P(s.pl, a, 0),
        p1 = b ? P(a + Q, s.pl, 0) : P(s.pl, a + Q, 0),
        top = b ? [P(a, s.pl, H), P(a + Q, s.pl, H)] : [P(s.pl, a, H), P(s.pl, a + Q, H)],
        body = jamb
          ? R(0, 66, "#e8c46a") + R(0, 6, alt ? "#2b2233" : "#e8c46a")
          : R(0, 16, b ? "#4d5b7c" : "#3b4869") +
            R(0, 5, alt ? "#e8c46a" : "#2b2233") +
            R(16, 56, "#7fd3ff30") +
            ((s.a0 / Q + n) % 7 == 0 ? R(16, 56, "#cfe9ff66") : "") +
            R(56, IH, "#9aa8c8"),
        e = document.createElement("canvas"),
        cx = Math.min(p0[0], p1[0]),
        cy = Math.min(p0[1], p1[1]) - H - 3;
      e.width = 4;
      e.height = Math.ceil((H + 12) / 3);
      e.style.cssText = `left:${cx}px;top:${cy}px;width:12px;height:${e.height * 3}px;z-index:${Math.round(b ? a + Q / 2 + s.pl : s.pl + a + Q / 2)}`;
      off.append(e);
      OX = cx;
      OY = cy;
      rasterize(e, body + `<polyline points="${pts(top)}" stroke="${OL}" stroke-width="3" fill="none"/>`);
      OX = OY = 0;
      wallEls.push(e);
    }
};
let roomLbls = [];
const buildRooms = () => {
  buildWalls();
  roomLbls.forEach((e) => e.remove());
  roomLbls = ROOMS.map(([i, j], k) => {
    const d = document.createElement("div"),
      [sx, sy] = P(i * TS + 2 * TS, j * TS + 2 * TS);
    d.className = "zone";
    d.textContent = "ROOM " + (k + 1);
    d.style.cssText = `left:${sx}px;top:${sy - 8}px`;
    off.append(d);
    return d;
  });
};
buildRooms();
const winSVG = (t) => {
  let o = W0(60, 380, 40, 125, "#0b0e1a", "stroke='#8a97b5' stroke-width='6'");
  const tw = Math.floor(t / 450),
    ph = Math.floor(t / 600),
    cl = Math.floor(t / 140);
  for (let i = 0; i < 30; i++) {
    const x = 67.5 + ((i * 7) % 20) * 15,
      z = 48 + ((i * 11) % 5) * 15;
    o += W0(x, x + Q, z, z + 3, ["#fff", "#fff", "#ffd166", "#4a5878", "#fff"][(i + tw * (i % 3)) % 5]);
  } // twinkling stars
  for (let zc = 52; zc < 112; zc += 6) {
    const dz = zc + 3 - 82,
      hw = Math.sqrt(Math.max(0, 900 - dz * dz)) * 1.2;
    o += W0(
      250 - hw,
      250 + hw,
      zc,
      zc + 6,
      (zc / 6 + ph) % 5 == 0 ? "#8cc4ff" : dz < -8 ? "#5fa8f0" : dz < 14 ? "#3a7bd5" : "#26529a",
    );
  } // planet bands roll
  for (const [k, zc] of [
    [0, 70],
    [1, 82],
    [2, 94],
  ]) {
    const cx = 225 + ((cl + k * 23) % 40);
    o += W0(cx, cx + 15, zc, zc + 3, "#eaf4ff");
  } // clouds drift
  o += W0(120, 134, 96, 108, "#c9ced6") + W0(126, 134, 98, 104, "#aab2c0");
  const sx = 60 + ((t / 70) % 520);
  if (sx > 70 && sx < 350)
    o +=
      W0(sx, sx + 10, 100, 106, "#cdd7ea") +
      W0(sx - 9, sx, 102, 105, "#4a7fc0") +
      W0(sx + 10, sx + 19, 102, 105, "#4a7fc0"); // satellite passes by
  const p = (t % 9000) / 700;
  if (p < 1) {
    const x = 330 - p * 220,
      z = 118 - p * 55;
    o += W0(x, x + 14, z, z + 3, "#fff") + W0(x + 14, x + 26, z + 3, z + 6, "#9fb8ff");
  } // shooting star
  return (
    `<defs>${wallClip("b")}</defs><g clip-path="url(#cb)">` +
    o +
    [167, 273]
      .map((x) => `<polyline points="${pts([P(x, 0, 40), P(x, 0, 125)])}" stroke="#8a97b5" stroke-width="3"/>`)
      .join("") +
    "</g>"
  );
};
// outer space behind the station: twinkling stars, drifting clouds on the planet, moon, comets
const ball = (cx, cy, R, lit, mid, dark) => {
  let o = "";
  for (let dy = -R; dy < R; dy += 3) {
    const hw = Math.sqrt(R * R - (dy + 1.5) ** 2),
      x0 = Math.round((cx - hw) / 3) * 3,
      w = Math.round((2 * hw) / 3) * 3;
    o += `<rect x="${x0}" y="${cy + dy}" width="${w}" height="3" fill="${mid}"/><rect x="${x0}" y="${cy + dy}" width="${Math.round((w * 0.35) / 3) * 3}" height="3" fill="${lit}"/><rect x="${x0 + Math.round((w * 0.72) / 3) * 3}" y="${cy + dy}" width="${w - Math.round((w * 0.72) / 3) * 3}" height="3" fill="${dark}"/>`;
  }
  return o;
};
const spaceSVG = (t) => {
  let sp = "";
  const tw = Math.floor(t / 500);
  for (let n = 0; n < 300; n++) {
    const x = ((n * 97 + n * n * 7) % 800) * 3,
      y = ((n * 61 + n * n * 3) % 450) * 3,
      c = ["#fff", "#cfe3ff", "#ffe9a8", "#8fb4ff"][n % 4];
    sp += `<rect x="${x}" y="${y}" width="${n % 7 ? 3 : 6}" height="3" fill="${(n + tw * (n % 3 == 0 ? 1 : 0)) % 6 == 0 ? "#3a4568" : c}"/>`;
  }
  const b = Math.round((12 * Math.sin(t / 2500)) / 3) * 3;
  sp +=
    ball(1908, 930, 93, "#5aa0ff", "#2a63c4", "#173c80") +
    [
      [1858, 885, 45, 12],
      [1908, 915, 36, 18],
      [1953, 948, 27, 12],
      [1866, 945, 24, 9],
    ]
      .map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#3a9a5c"/>`)
      .join("") +
    [
      [1878, 870, 42, 6],
      [1928, 900, 33, 6],
      [1888, 972, 45, 6],
    ]
      .map(([x, y, w, h]) => `<rect x="${x + b}" y="${y}" width="${w}" height="${h}" fill="#e8f2ff"/>`)
      .join("") +
    ball(498, 90, 27, "#d8dde6", "#aab2c0", "#6f7686");
  const p = (t % 12000) / 1500;
  if (p < 1) {
    const x = Math.round((1998 - p * 1500) / 3) * 3,
      y = Math.round((50 + p * 230) / 3) * 3;
    sp += [0, 1, 2, 3, 4]
      .map(
        (k) =>
          `<rect x="${x + k * 9}" y="${y - k * 3}" width="${12 - k * 2}" height="3" fill="${k ? "#9fb8ff" : "#fff"}"/>`,
      )
      .join("");
  } // comet
  return sp;
};
const wingsEl = layer(-1, wingSVG(0)),
  winEl = layer(1, winSVG(0)),
  spaceEl = layer(-5, spaceSVG(0));
setInterval(() => {
  const t = performance.now();
  paint(wingsEl, wingSVG(t));
  paint(winEl, winSVG(t));
  paint(spaceEl, spaceSVG(t));
}, 200);
[
  ["LOUNGE", 615, 757],
  ["BRIEFING", 615, 252],
].forEach(([t, x, y]) => {
  const d = document.createElement("div"),
    [sx, sy] = P(x, y);
  d.className = "zone";
  d.textContent = t;
  d.style.cssText = `left:${sx}px;top:${sy - 8}px`;
  off.append(d);
});
const pot = (x, y) =>
  box(x, y, 16, 16, 14, "#5a4030", "#6b7893", "#5a6680") +
  box(x - 1, y - 1, 18, 18, 4, "#a8b4cf", "#6b7893", "#5a6680", 10) +
  pix(P(x + 8, y + 8, 14), "plant");
const AGENTS = [
  {
    n: "Mochi",
    role: "Researcher",
    sp: "cat",
    fur: "#f2b27a",
    shirt: "#7fa8d6",
    acc: "glasses",
    desk: [50, 80],
    pr: "books",
  },
  {
    n: "Bruno",
    role: "Coder",
    sp: "dog",
    fur: "#c99a6b",
    shirt: "#8d8fb3",
    acc: "headset",
    desk: [240, 80],
    pr: "laptop",
  },
  {
    n: "Pip",
    role: "Writer",
    sp: "rabbit",
    fur: "#f3ece4",
    shirt: "#e8a0bf",
    acc: "beret",
    desk: [50, 280],
    pr: "memo",
  },
  {
    n: "Fox",
    role: "Planner",
    sp: "fox",
    fur: "#e8793a",
    shirt: "#f2cc8f",
    acc: "bow",
    desk: [240, 280],
    pr: "folder",
  },
  {
    n: "Koko",
    role: "Reviewer",
    sp: "panda",
    fur: "#fafafa",
    shirt: "#6a994e",
    acc: "tie",
    desk: [145, 480],
    pr: "lens",
  },
];
const STATES = {
  idle: { t: "ว่าง 💤", c: "#b8b8c4", at: () => [560 + Math.random() * 190, 695 + Math.random() * 50] },
  work: { t: "กำลังทำงาน ⌨️", c: "#5cc48a", at: (a) => lmap(a.desk[0], a.desk[1], a.rot || 0)(55, 76) },
  meet: { t: "ประชุม 💬", c: "#8f7cf0", at: () => [500 + Math.random() * 250, 175 + Math.random() * 50] },
};
// extra agents added with the button: count persists in localStorage "extra"; each gets a desk (position saved in layout2 by name)
const POOL = [
  ["Luna", "Designer", "cat", "#8d99ae", "#e07a5f", "beret", "memo"],
  ["Max", "Tester", "dog", "#e0b98a", "#3d8bbd", "glasses", "lens"],
  ["Nova", "Analyst", "fox", "#d9622b", "#7a5cc0", "glasses", "folder"],
  ["Mimi", "Support", "rabbit", "#e8dede", "#4aa3a2", "headset", "laptop"],
  ["Zig", "DevOps", "panda", "#f4f4f4", "#d1495b", "headset", "laptop"],
  ["Rex", "Editor", "dog", "#7b5e45", "#e9c46a", "tie", "books"],
  ["Tofu", "Manager", "cat", "#f0d9b5", "#264653", "tie", "folder"],
];
const FUR = { cat: "#f2b27a", dog: "#c99a6b", rabbit: "#f3ece4", panda: "#fafafa", fox: "#e8793a" };
let XS = [];
try {
  XS = JSON.parse(localStorage.getItem("extrasp") || "[]");
} catch (e) {} // chosen animal per added agent ("" = pool default)
let AC = {};
try {
  AC = JSON.parse(localStorage.getItem("agentcfg") || "{}");
} catch (e) {} // Setting Agent: {name:{sp,shirt,room}}
const MAXX = 9,
  mkExtra = (i, c) => {
    const p = POOL[i % POOL.length];
    const o = {
      n: p[0] + (i >= POOL.length ? Math.floor(i / POOL.length) + 1 : ""),
      role: p[1],
      sp: p[2],
      fur: p[3],
      shirt: p[4],
      acc: p[5],
      pr: p[6],
      desk: [0, 0],
    };
    if (c) {
      o.sp = c;
      o.fur = FUR[c];
    }
    return o;
  };
let nExtra = Math.min(MAXX, +localStorage.getItem("extra") || 0);
for (let i = 0; i < nExtra; i++) AGENTS.push(mkExtra(i, XS[i]));
// served by bridge.js: only the agents imported from the workspace (plus real sessions/jobs), no built-in demo cast
if (window.BRIDGE_TOKEN) {
  AGENTS.length = 0;
  nExtra = 0;
  document.getElementById("ad").hidden = true;
}
let ready = false; // set once ITEMS exist (pathfinding needs obstacles)
