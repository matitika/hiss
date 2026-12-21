{
// Bullpen-like pastels
// Colour palettes (10 each, enough for a 10x10 board). "Bullpen" is sampled from the real game.
const PALETTES = {
  bullpen: { name: "Bullpen", c: ["#c0eafc","#f6d2d8","#fceac6","#e4defc","#fceaf6","#f6c6c0","#ccead2","#eaf6d8","#bac0f6","#c8dcf8"] },
  cozy:    { name: "Cozy",    c: ["#f2cdb6","#f4e0b4","#dde4bf","#c9dec9","#e6d4c5","#eccaca","#d8cde5","#c9d7e2","#ecd8ab","#d6c7b8"] },
  dusk:    { name: "Dusk",    c: ["#a9c1e0","#bdaedd","#dfb0c0","#e0c9a9","#acd8c3","#abcfdf","#cad8aa","#ddb6aa","#b7aee0","#aad8d3"] },
  sunset:  { name: "Sunset",  c: ["#f6a98f","#f8c37a","#f2a0b6","#d59fc7","#b49cd8","#f3d27e","#e5937c","#c5aedf","#f0bca0","#e8a7a0"] },
  forest:  { name: "Forest",  c: ["#b3cc98","#97bb9a","#cdd59a","#a5c6b4","#d3c399","#bfae93","#8db4a4","#dbe0b0","#b2c39c","#d8c6a6"] },
  rainbow: { name: "Rainbow", c: ["#ffadad","#ffd6a5","#fdf3a6","#caffbf","#9bf6ff","#a0c4ff","#bdb2ff","#ffc6ff","#ffb3d1","#b5f5c8"] },
  stone:   { name: "Stone",   c: ["#e4e1da","#d3cfc7","#c5c2bc","#ece7dc","#cfd4d8","#dcd2c9","#c1c7cb","#e7e2d6","#cec9bf","#d9dcd6"] },
};
let settings = Object.assign({ palette: "bullpen", theme: "auto", dim: false }, (() => { try { return JSON.parse(localStorage.getItem("hiss:settings")) || {}; } catch (e) { return {}; } })());
if (!PALETTES[settings.palette]) settings.palette = "bullpen";
let COLORS = PALETTES[settings.palette].c;
const $ = id => document.getElementById(id);
const board = $("board");
const EMPTY = 0, XMARK = 1, CAT = 2, ROCK = 3;

let DATA = null;          // levels.json
let lv = null;            // current level {N, K, reg[], rocks}
let state = { tier: 0, idx: 0, cells: [], hist: [], start: 0, elapsed: 0, won: false, sound: true, hints: 0 };
let lastBad = new Set();
let pickTier = 0;

/* ---------- saved progress (this browser only) ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem("hiss:" + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("hiss:" + k, JSON.stringify(v)); } catch (e) {} }
};
let progress = store.get("progress", {});   // { "easy-3": bestMs }
const key = (t, i) => `${DATA.tiers[t].id}-${i}`;

/* ---------- loading ---------- */
async function boot(saved) {
  try {
    const res = await fetch("levels.json");
    DATA = await res.json();
  } catch (e) {
    // = "Couldn't load the levels.";
    return;
  }
  setupDrag();
  const last = store.get("last", { tier: 0, idx: 0 });
  if (saved && Array.isArray(saved.cells) && saved.tier !== undefined) {
    loadLevel(saved.tier, saved.idx, saved);
  } else {
    loadLevel(last.tier, last.idx);
  }
  setInterval(tick, 250);
}

function loadLevel(t, i, saved) {
  t = Math.max(0, Math.min(DATA.tiers.length - 1, t));
  const T = DATA.tiers[t];
  i = Math.max(0, Math.min(T.levels.length - 1, i));
  const L = T.levels[i];
  const letters = {};
  const reg = [...L.r].map(ch => (ch in letters) ? letters[ch] : (letters[ch] = Object.keys(letters).length));
  lv = { N: T.size, K: T.k, reg, rocks: new Set(L.rocks), sol: L.s, P: window.Grader ? Object.assign(Grader.makePuzzle(T.size, T.k, L.r, L.rocks), { skip: new Set([4, 8]) }) : null };
  state.tier = t; state.idx = i;
  if (saved && saved.cells.length === lv.N * lv.N) {
    state.cells = saved.cells; state.hist = saved.hist || []; state.elapsed = saved.elapsed || 0;
    state.won = !!saved.won; state.hints = saved.hints || 0; state.start = saved.start && !state.won ? Date.now() - state.elapsed : (saved.start ? 1 : 0);
    if (typeof saved.sound === "boolean") state.sound = saved.sound;
  } else {
    state.cells = [...Array(lv.N * lv.N)].map((_, k) => lv.rocks.has(k) ? ROCK : EMPTY);
    state.hist = []; state.start = 0; state.elapsed = 0; state.won = false; state.hints = 0;
  }
  clearHint();
  lastBad = new Set();
  store.set("last", { tier: t, idx: i });
  $("win").classList.remove("on");
  build(); render(false); tick(); sndIcon(); fitScreen();
  try { document.fonts.ready.then(() => fitScreen()); } catch (e) {}
}

/* ---------- board ---------- */
// a stronger shade of a yard colour, for the cat's ears/nose (k) and inner ears/cheeks (k2)
function catTint(hex) {
  let [r, g, b] = [1, 3, 5].map(o => parseInt(hex.slice(o, o + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let h = 0, s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const sat = Math.min(70, Math.max(42, s * 100 * 0.75));
  return { k: `hsl(${h.toFixed(0)} ${sat.toFixed(0)}% 76%)`, k2: `hsl(${h.toFixed(0)} ${sat.toFixed(0)}% 86%)`,
           d: `hsl(${h.toFixed(0)} ${Math.min(h < 70 || h > 330 ? 72 : 48, s * 100 * 0.8).toFixed(0)}% ${h < 70 || h > 330 ? 60 : 63}%)` };
}
function yardColors(N, reg) {
  const R = Math.max(...reg) + 1, adj = [...Array(R)].map(() => new Set());
  for (let i = 0; i < N * N; i++) {
    const r = Math.floor(i / N), c = i % N;
    for (const j of [c < N - 1 ? i + 1 : -1, r < N - 1 ? i + N : -1, c < N - 1 && r < N - 1 ? i + N + 1 : -1, c > 0 && r < N - 1 ? i + N - 1 : -1])
      if (j >= 0 && reg[j] !== reg[i]) { adj[reg[i]].add(reg[j]); adj[reg[j]].add(reg[i]); }
  }
  // stable per-level shuffle so boards don't all start with the same colour
  const order = [...COLORS.keys()], seed = reg.reduce((a, g, i) => (a * 31 + g * (i + 7)) >>> 0, 7);
  let s = seed; for (let k = order.length - 1; k > 0; k--) { s = (s * 1664525 + 1013904223) >>> 0; const j = s % (k + 1); [order[k], order[j]] = [order[j], order[k]]; }
  // every yard gets its own colour, like Bullpen; with more yards than colours, reuse only between yards that don't touch
  const col = Array(R).fill(-1), taken = new Set();
  const byDeg = [...Array(R).keys()].sort((a, b) => adj[b].size - adj[a].size);
  for (const g of byDeg) {
    const near = new Set([...adj[g]].map(h => col[h]));
    const free = order.filter(k => !taken.has(k));
    const pool = free.length ? free : order.filter(k => !near.has(k));
    // pick the free colour that looks least like its neighbours
    const rgb = k => [1, 3, 5].map(o => parseInt(COLORS[k].slice(o, o + 2), 16));
    const dist = (a, b) => { const x = rgb(a), y = rgb(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
    let best = pool[0] ?? order[g % order.length], bd = -1;
    for (const k of pool) { const d = Math.min(999, ...[...near].filter(h => h >= 0).map(h => dist(k, h))); if (d > bd + 0.01) { bd = d; best = k; } }
    col[g] = best;
    taken.add(col[g]);
  }
  return col.map(k => COLORS[k]);
}
// Outline of a set of squares as a rounded path (in square units). inSet(i) says which squares belong.
function outlinePath(N, inSet, rad, skipOuter) {
  let d = "";
  {
    const edges = new Map();              // "x,y" -> list of [x2,y2] (clockwise edges)
    const add = (x1, y1, x2, y2) => { const k = x1 + "," + y1; (edges.get(k) || edges.set(k, []).get(k)).push([x2, y2]); };
    for (let i = 0; i < N * N; i++) {
      if (!inSet(i)) continue;
      const r = Math.floor(i / N), c = i % N, same = j => j >= 0 && inSet(j);
      if (!same(r > 0 ? i - N : -1)) add(c, r, c + 1, r);
      if (!same(c < N - 1 ? i + 1 : -1)) add(c + 1, r, c + 1, r + 1);
      if (!same(r < N - 1 ? i + N : -1)) add(c + 1, r + 1, c, r + 1);
      if (!same(c > 0 ? i - 1 : -1)) add(c, r + 1, c, r);
    }
    while (edges.size) {
      // follow one loop
      let [k0] = edges.keys(), [x, y] = k0.split(",").map(Number);
      const pts = [[x, y]]; let px = null, py = null;
      for (let guard = 0; guard < 4 * N * N; guard++) {
        const k = x + "," + y, outs = edges.get(k);
        if (!outs || !outs.length) break;
        let pick = 0;
        if (outs.length > 1 && px !== null) {   // pinch point: take the right turn so loops stay simple
          const dx = x - px, dy = y - py;
          pick = outs.findIndex(([a, b]) => (a - x) === -dy && (b - y) === dx); if (pick < 0) pick = 0;
        }
        const [nx, ny] = outs.splice(pick, 1)[0];
        if (!outs.length) edges.delete(k);
        px = x; py = y; x = nx; y = ny;
        if (x === pts[0][0] && y === pts[0][1]) break;
        pts.push([x, y]);
      }
      // keep only corners
      const poly = pts.filter((p, i) => {
        const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length];
        return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
      });
      if (poly.length < 3) continue;
      // rounded path
      const n = poly.length, cut = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      const seg = (i) => { const p = poly[i], q = poly[(i + 1) % n]; return Math.hypot(q[0] - p[0], q[1] - p[1]); };
      let path = "";
      const onFrame = (p, q) => (p[0] === q[0] && (p[0] === 0 || p[0] === N)) || (p[1] === q[1] && (p[1] === 0 || p[1] === N));
      const A = [], B = [];
      for (let i = 0; i < n; i++) {
        const prev = poly[(i - 1 + n) % n], p = poly[i], next = poly[(i + 1) % n];
        // board corners stay square: the rounded frame covers them
        const atCorner = (p[0] === 0 || p[0] === N) && (p[1] === 0 || p[1] === N);
        const rr = atCorner ? 0.0001 : rad;
        const r1 = Math.min(rr, seg((i - 1 + n) % n) / 2), r2 = Math.min(rr, seg(i) / 2);
        A.push(cut(p, prev, r1 / seg((i - 1 + n) % n))); B.push(cut(p, next, r2 / seg(i)));
      }
      const f = q => q[0].toFixed(3) + " " + q[1].toFixed(3);
      if (!skipOuter) {
        for (let i = 0; i < n; i++) path += (i ? "L" : "M") + f(A[i]) + "Q" + poly[i][0] + " " + poly[i][1] + " " + f(B[i]);
        d += path + "Z";
      } else {
        // the frame already draws the outside edge: only draw corners/segments that touch the inside
        for (let i = 0; i < n; i++) {
          const inPrev = !onFrame(poly[(i - 1 + n) % n], poly[i]), inNext = !onFrame(poly[i], poly[(i + 1) % n]);
          if (!inPrev && !inNext) continue;
          const p = poly[i][0] + " " + poly[i][1];
          if (inPrev && inNext) path += "M" + f(A[i]) + "Q" + p + " " + f(B[i]) + "L" + f(A[(i + 1) % n]);
          else if (inNext) path += "M" + p + "L" + f(A[(i + 1) % n]);   // leaves the frame: start straight from it
          else path += "M" + f(A[i]) + "L" + p;                          // reaches the frame: run straight into it
        }
        d += path;
      }
    }
  }
  return d;
}
function drawLines(N, reg) {
  // Trace each yard's outline and round every corner, like Bullpen's soft pen borders.
  const R = Math.max(...reg) + 1;
  let d = "";
  for (let g = 0; g < R; g++) d += outlinePath(N, i => reg[i] === g, 0.12, true);
  const svg = $("lines");
  svg.setAttribute("viewBox", `0 0 ${N} ${N}`);
  svg.setAttribute("preserveAspectRatio", "none");
  // same on-screen thickness on every grid size
  svg.innerHTML = `<path d="${d}" fill="none" style="stroke:var(--line)" stroke-width="${(0.0052 * N).toFixed(4)}" stroke-linejoin="round" stroke-linecap="round"/>`;
}

function fitScreen() {
  const wrap = document.querySelector(".wrap");
  wrap.style.maxWidth = "";
  const extra = document.documentElement.scrollHeight - innerHeight;
  if (extra > 0) {
    const bw = $("board").parentElement.offsetWidth, frac = bw / (wrap.clientWidth - 36);
    const target = Math.max(220, bw - extra - 2);
    wrap.style.maxWidth = Math.round(target / frac + 36) + "px";
  }
}
addEventListener("resize", () => { if (lv) fitScreen(); });

function build() {
  const { N, reg } = lv;
  const cols = yardColors(N, reg);
  lv.cols = cols;
  board.style.gridTemplateColumns = `repeat(${N},minmax(0,1fr))`;
  board.parentElement.style.width = `${Math.min(100, 40 + 6 * N)}%`;
  let h = "";
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const i = r * N + c, g = reg[i], cls = ["c"];
    if (r === 0 || reg[i - N] !== g) cls.push("bt");
    if (c === 0 || reg[i - 1] !== g) cls.push("bl");
    if (c === N - 1 || reg[i + 1] !== g) cls.push("br");
    if (r === N - 1 || reg[i + N] !== g) cls.push("bb");
    if (lv.rocks.has(i)) cls.push("rock");
    if (r === 0 && c === 0) cls.push("ctl"); if (r === 0 && c === N - 1) cls.push("ctr");
    if (r === N - 1 && c === 0) cls.push("cbl"); if (r === N - 1 && c === N - 1) cls.push("cbr");
    h += `<button class="${cls.join(" ")}" data-i="${i}" style="--c:${cols[g]}" role="gridcell"></button>`;
  }
  board.innerHTML = h;
  rage.clear();
  drawLines(N, reg);
  const T = DATA.tiers[state.tier];
  document.body.dataset.tier = T.id;
  $("bignum").textContent = state.idx + 1;
  $("title").textContent = `${T.name} · ${state.idx + 1} of ${T.levels.length}`;
  $("prev").disabled = state.idx === 0 && state.tier === 0;
  const best = progress[key(state.tier, state.idx)];
  $("best").textContent = best ? `Best: ${fmt(best)}` : "";
}

/* ---------- tap + slide ----------
   Tap: cycle empty -> dot -> cat -> empty.
   Slide starting on an empty square: every empty square you pass gets an X (cats and X's are left alone).
   Slide starting on an X or a cat: every X or cat you pass is cleared. Rocks never change. */
let drag = null;
function cellAt(x, y) {
  const el = document.elementFromPoint(x, y);
  const b = el && el.closest && el.closest(".c");
  return b && board.contains(b) ? +b.dataset.i : -1;
}
function paint(i) {
  const v = state.cells[i];
  if (v === ROCK) return false;
  if (drag.mode === "add" && v === EMPTY) { state.cells[i] = XMARK; return true; }
  if (drag.mode === "erase" && (v === XMARK || v === CAT)) { state.cells[i] = EMPTY; return true; }
  return false;
}
let pressed = -1;
function press(i) {
  if (pressed === i) return;
  if (pressed >= 0) board.children[pressed]?.classList.remove("press");
  pressed = i;
  if (i >= 0) board.children[i]?.classList.add("press");
}
function setupDrag() {
  board.addEventListener("pointerdown", e => {
    if (state.won || (e.pointerType === "mouse" && e.button !== 0)) return;
    const i = cellAt(e.clientX, e.clientY);
    if (i < 0 || state.cells[i] === ROCK) return;
    e.preventDefault();
    try { board.setPointerCapture(e.pointerId); } catch (_) {}
    press(i);
    drag = { id: e.pointerId, start: i, last: i, moved: false, mode: state.cells[i] === EMPTY ? "add" : "erase", before: state.cells.slice() };
  });
  board.addEventListener("pointermove", e => {
    if (!drag || e.pointerId !== drag.id) return;
    const i = cellAt(e.clientX, e.clientY);
    if (i < 0 || i === drag.last) return;
    if (state.cells[i] !== ROCK) press(i);
    if (!drag.moved) { drag.moved = true; if (paint(drag.start)) drag.mode === "add" ? popDot() : removeSnd(); }
    drag.last = i;
    if (paint(i)) { try { navigator.vibrate && navigator.vibrate(4); } catch (_) {} drag.mode === "add" ? popDot() : removeSnd(); }
    if (!state.start) state.start = Date.now();
    render(false);
  });
  const end = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    press(-1);
    if (e.type === "pointercancel") { if (d.moved) { state.cells = d.before; render(false); } return; }
    if (!d.moved) { tap(d.start); return; }
    state.hist.push(d.before);
    if (state.hist.length > 200) state.hist.shift();
    render(false);
  };
  board.addEventListener("pointerup", end);
  board.addEventListener("pointercancel", end);
  // keyboard users: Enter/Space on a square still cycles it
  board.addEventListener("click", e => {
    if (e.detail !== 0) return;
    const b = e.target.closest(".c"); if (!b || state.won) return;
    tap(+b.dataset.i);
  });
}

function tap(i) {
  if (state.cells[i] === ROCK) return;
  if (!state.start) state.start = Date.now();
  state.hist.push(state.cells.slice());
  if (state.hist.length > 200) state.hist.shift();
  state.cells[i] = (state.cells[i] + 1) % 3;
  const v = state.cells[i];
  if (v === XMARK) popDot(); else if (v === CAT) placeCat(); else removeSnd();
  render(true, i);
}

function conflicts() {
  const { N, K, reg } = lv;
  const cats = [];
  state.cells.forEach((v, i) => { if (v === CAT) cats.push(i); });
  const bad = new Set();
  const groups = {};
  for (const i of cats) {
    const r = Math.floor(i / N), c = i % N;
    for (const k of ["r" + r, "c" + c, "g" + reg[i]]) (groups[k] = groups[k] || []).push(i);
    for (const j of cats) {
      if (j <= i) continue;
      const r2 = Math.floor(j / N), c2 = j % N;
      if (Math.abs(r - r2) <= 1 && Math.abs(c - c2) <= 1) { bad.add(i); bad.add(j); }
    }
  }
  for (const k in groups) if (groups[k].length > K) groups[k].forEach(i => bad.add(i));
  return { bad, count: cats.length };
}

function render(fromTap, changed) {
  if (fromTap || (drag && drag.moved)) clearHint();
  const { N, K } = lv;
  const { bad, count } = conflicts();
  const btns = board.children;
  for (let i = 0; i < N * N; i++) {
    const v = state.cells[i], b = btns[i], r = Math.floor(i / N) + 1, c = i % N + 1;
    const isBad = bad.has(i);
    b.classList.toggle("bad", isBad);
    b.classList.remove("pop");
    b.classList.toggle("used", v !== EMPTY);
    if (b.dataset.v === String(v)) { b.setAttribute("aria-label", `Row ${r}, column ${c}, ${v === ROCK ? "rock" : v === CAT ? (isBad ? "cat, in conflict" : "cat") : v === XMARK ? "dot" : "empty"}`); continue; }
    b.dataset.v = String(v);
    b.innerHTML = v === ROCK ? (() => { const t = catTint(lv.cols[lv.reg[i]]); return `<svg class="rk" viewBox="0 0 100 100" style="--k:${t.k};--k2:${t.k2}"><use href="#rock"/></svg>`; })()
      : v === XMARK ? `<span class="dot" style="--d:${catTint(lv.cols[lv.reg[i]]).d}"></span>`
      : v === CAT ? (() => { const t = catTint(lv.cols[lv.reg[i]]); return `<svg class="cat" viewBox="0 0 100 100" style="--k:${t.k};--k2:${t.k2}"><use href="#calm"/></svg>`; })() : "";
    b.setAttribute("aria-label", `Row ${r}, column ${c}, ${v === ROCK ? "rock" : v === CAT ? (isBad ? "cat, in conflict" : "cat") : v === XMARK ? "dot" : "empty"}`);
  }
  if (fromTap && state.cells[changed] === CAT) { void btns[changed].offsetWidth; btns[changed].classList.add("pop"); }
  const total = N * K;
  const left = Math.max(0, total - count);
  $("count").innerHTML = "<i></i>".repeat(left);
  $("count").setAttribute("aria-label", `${left} cat${left === 1 ? "" : "s"} left to place`);
  $("remainLabel").textContent = left ? "Remaining cats" : (bad.size ? "Some cats are clashing" : "Remaining cats");
  const fresh = [...bad].some(i => !lastBad.has(i));
  if (fromTap && fresh) hiss();
  lastBad = bad;
  trackRage(bad);
  clashLoop(bad.size > 0 && !state.won);
  if (count === total && bad.size === 0 && !state.won) win();
  snap();
}

function fmt(ms) { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }
function tick() {
  if (state.start && !state.won) state.elapsed = Date.now() - state.start;
  $("time").textContent = fmt(state.elapsed);
}

function drawMini() {
  const { N, reg, cols } = lv, svg = $("wboard"), pad = 0.18;
  svg.setAttribute("viewBox", `${-pad} ${-pad} ${N + 2 * pad} ${N + 2 * pad}`);
  let s = `<rect x="${-pad}" y="${-pad}" width="${N + 2 * pad}" height="${N + 2 * pad}" rx="${0.55 + pad}" style="fill:var(--line)"/>`;
  s += `<clipPath id="mclip"><rect x="0" y="0" width="${N}" height="${N}" rx="0.45"/></clipPath><g clip-path="url(#mclip)">`;
  for (let i = 0; i < N * N; i++) s += `<rect x="${i % N}" y="${Math.floor(i / N)}" width="1.02" height="1.02" fill="${cols[reg[i]]}"/>`;
  const R = Math.max(...reg) + 1; let d = "";
  for (let g = 0; g < R; g++) d += outlinePath(N, i => reg[i] === g, 0.12, true);
  s += `<path d="${d}" fill="none" style="stroke:var(--line)" stroke-width="${(0.09 * N / 10 * 1.4).toFixed(3)}" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  state.cells.forEach((v, i) => { if (v === CAT) { const t = catTint(cols[reg[i]]); s += `<use href="#calm" x="${i % N + 0.06}" y="${Math.floor(i / N) + 0.06}" width="0.88" height="0.88" style="--k:${t.k};--k2:${t.k2}"/>`; } });
  svg.innerHTML = s;
}
function win() {
  state.won = true; tick();
  clashLoop(false);
  const k = key(state.tier, state.idx), prev = progress[k];
  const isBest = !prev || state.elapsed < prev;
  if (isBest) { progress[k] = state.elapsed; store.set("progress", progress); }
  $("wtime").textContent = fmt(state.elapsed);
  try { drawMini(); } catch (e) {}
  $("wbest").textContent = (state.hints ? `${state.hints} hint${state.hints > 1 ? "s" : ""} used. ` : "") + (prev ? (isBest ? "New best time!" : `Best: ${fmt(prev)}`) : "");
  const T = DATA.tiers[state.tier];
  const last = state.idx === T.levels.length - 1;
  $("again").textContent = last ? (state.tier < DATA.tiers.length - 1 ? `Start ${DATA.tiers[state.tier + 1].name}` : "Back to levels") : "Next level";
  $("win").classList.add("on");
  chime();
  $("again").focus();
}

function step(d) {
  let t = state.tier, i = state.idx + d;
  if (i < 0) { if (t === 0) return; t--; i = DATA.tiers[t].levels.length - 1; }
  if (i >= DATA.tiers[t].levels.length) { if (t === DATA.tiers.length - 1) { openPick(); return; } t++; i = 0; }
  loadLevel(t, i);
}

/* ---------- angry shake (JS so it works in every browser, incl. iOS Safari) ----------
   Starts as a small tremble and builds over ~1.6 s into a hard, swelling, twisting jitter. */
const rage = new Map();   // cell index -> time the clash started
let rageRAF = 0, rageLastJit = 0;
const calmMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
function trackRage(bad) {
  const now = performance.now();
  for (const i of [...rage.keys()]) if (!bad.has(i)) { rage.delete(i); const el = board.children[i]?.querySelector(".cat"); if (el) el.style.transform = ""; }
  for (const i of bad) if (!rage.has(i)) rage.set(i, now);
  if (rage.size && !rageRAF) rageRAF = requestAnimationFrame(rageFrame);
}
function rageFrame(now) {
  rageRAF = 0;
  if (!rage.size) return;
  if (now - rageLastJit > 45) {           // new random offset ~26 times a second = jittery, not smooth
    rageLastJit = now;
    for (const [i, since] of rage) {
      const el = board.children[i]?.querySelector(".cat"); if (!el) continue;
      const p = Math.min(1, (now - since) / 1600);
      const amp = (0.12 + 0.88 * Math.pow(p, 2.2)) * (calmMotion ? 0.3 : 1);
      const r = () => Math.random() * 2 - 1;
      el.style.transform = `translate(${(r() * 0.8 * amp).toFixed(2)}px,${(r() * 0.6 * amp).toFixed(2)}px) rotate(${(r() * 2.5 * amp).toFixed(1)}deg) scale(${(1 + amp * (0.015 + Math.random() * 0.015)).toFixed(3)})`;
    }
  }
  rageRAF = requestAnimationFrame(rageFrame);
}

/* ---------- clash loop: repeats while any cats clash, fades in and out ---------- */
let clashSrc = null, clashGain = null, clashOn = false;
function clashLoop(on) {
  if (!state.sound) on = false;
  if (on === clashOn) return;
  const a = on ? ctx() : ac;
  if (!a) return;
  const t = a.currentTime;
  if (on) {
    const buf = SFX.clash.buf;
    if (!buf) { decodePop(); return; }        // not ready yet: the next change will try again
    clashOn = true;
    if (!clashSrc) {
      clashSrc = a.createBufferSource(); clashSrc.buffer = buf; clashSrc.loop = true;
      clashGain = a.createGain(); clashGain.gain.value = 0;
      clashSrc.connect(clashGain).connect(a.destination); clashSrc.start();
    }
    clashGain.gain.cancelScheduledValues(t);
    clashGain.gain.setValueAtTime(clashGain.gain.value, t);
    clashGain.gain.linearRampToValueAtTime(0.8, t + 0.35);
  } else {
    clashOn = false;
    if (!clashSrc) return;
    const src = clashSrc, g = clashGain;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(0, t + 0.45);
    setTimeout(() => { if (!clashOn && clashSrc === src) { try { src.stop(); } catch (e) {} clashSrc = null; clashGain = null; } }, 520);
  }
}

/* ---------- hints ---------- */
let curHint = null;
function clearHint() {
  curHint = null;
  $("hint").hidden = true;
  $("hintlay").innerHTML = "";
  board.classList.remove("hinting");
  for (const b of board.children) b.classList.remove("hz");
}
function drawHint(h) {
  const { N } = lv, svg = $("hintlay");
  svg.setAttribute("viewBox", `0 0 ${N} ${N}`);
  svg.setAttribute("preserveAspectRatio", "none");
  let out = "";
  // dashed zone around the squares the hint is talking about
  const zone = new Set(h.fix ? h.fix.clear : (h.focus || []));
  if (zone.size) out += `<path class="zone${h.fix ? " bad" : ""}" vector-effect="non-scaling-stroke" d="${outlinePath(N, i => zone.has(i), 0.2)}"/>`;
  // faint ghosts where the move goes (same on-screen size as real cats/dots)
  if (!h.fix) {
    const unit = N / (40 + 6 * N);                    // board-width percent -> square units
    const cs = 9.2 * unit, ds = 1.4 * unit;
    for (const i of h.xs || []) {
      const x = i % N + 0.5, y = Math.floor(i / N) + 0.5;
      out += `<circle class="ghost" cx="${x}" cy="${y}" r="${(ds / 2).toFixed(3)}" fill="${catTint(lv.cols[lv.reg[i]]).d}" style="stroke:var(--line)" stroke-width="1.1" vector-effect="non-scaling-stroke"/>`;
    }
    for (const i of h.stars || []) {
      const x = i % N + 0.5 - cs / 2, y = Math.floor(i / N) + 0.5 - cs / 2, t = catTint(lv.cols[lv.reg[i]]);
      out += `<use class="ghost" href="#calm" x="${x.toFixed(3)}" y="${y.toFixed(3)}" width="${cs.toFixed(3)}" height="${cs.toFixed(3)}" style="--k:${t.k};--k2:${t.k2}"/>`;
    }
  }
  svg.innerHTML = out;
  board.classList.add("hinting");
  const keep = new Set([...zone, ...(h.xs || []), ...(h.stars || [])]);
  keep.forEach(i => board.children[i]?.classList.add("hz"));
}
function showHint() {
  if (state.won || !lv.P) return;
  clearHint();
  const h = Grader.hint(lv.P, state.cells, lv.sol);
  if (!h) { $("hmsg").textContent = "Everything that can be worked out is already on the board."; $("hdo").hidden = true; $("hint").hidden = false; return; }
  curHint = h;
  state.hints++; snap();
  drawHint(h);
  $("hmsg").textContent = h.msg;
  $("hdo").hidden = false;
  $("hdo").textContent = h.fix ? "Clear it" : (h.stars && h.stars.length ? "Place the cat" : "Add the dots");
  $("hint").hidden = false;
}
function doHint() {
  const h = curHint; if (!h) return;
  state.hist.push(state.cells.slice());
  if (h.fix) h.fix.clear.forEach(i => state.cells[i] = EMPTY);
  else {
    (h.xs || []).forEach(i => { if (state.cells[i] === EMPTY) state.cells[i] = XMARK; });
    (h.stars || []).forEach(i => state.cells[i] = CAT);
    // a placed cat rules out its row, column, yard and neighbours
    (h.stars || []).forEach(i => {
      const { N, reg } = lv, r = Math.floor(i / N), c = i % N;
      for (let j = 0; j < N * N; j++) {
        if (state.cells[j] !== EMPTY) continue;
        const rr = Math.floor(j / N), cc = j % N;
        const sameLine = rr === r || cc === c || reg[j] === reg[i];
        const near = Math.abs(rr - r) <= 1 && Math.abs(cc - c) <= 1;
        if ((lv.K === 1 && sameLine) || near) state.cells[j] = XMARK;
      }
    });
  }
  if (!state.start) state.start = Date.now();
  clearHint();
  render(false);
}
$("hintb").addEventListener("click", showHint);
$("hdo").addEventListener("click", doHint);
$("hclose").addEventListener("click", clearHint);

/* ---------- level picker ---------- */
function openPick() { $("win").classList.remove("on"); pickTier = state.tier; drawPick(); $("pick").classList.add("on"); $("close").focus(); }
function closePick() { $("pick").classList.remove("on"); }
function drawPick() {
  $("tabs").innerHTML = DATA.tiers.map((T, t) => {
    const done = T.levels.filter((_, i) => progress[key(t, i)]).length;
    return `<button class="tab" role="tab" aria-selected="${t === pickTier}" data-t="${t}">${T.name} <small>${done}/${T.levels.length}</small></button>`;
  }).join("");
  const T = DATA.tiers[pickTier];
  $("grid").innerHTML = T.levels.map((_, i) => {
    const done = progress[key(pickTier, i)], cur = pickTier === state.tier && i === state.idx;
    return `<button class="lv${done ? " done" : ""}${cur ? " cur" : ""}" data-i="${i}" aria-label="Level ${i + 1}${done ? ", solved in " + fmt(done) : ""}">${i + 1}</button>`;
  }).join("");
}
$("tabs").addEventListener("click", e => { const b = e.target.closest(".tab"); if (b) { pickTier = +b.dataset.t; drawPick(); } });
$("grid").addEventListener("click", e => { const b = e.target.closest(".lv"); if (b) { closePick(); loadLevel(pickTier, +b.dataset.i); } });
$("menu").addEventListener("click", openPick);
$("close").addEventListener("click", closePick);
$("cont").addEventListener("click", () => {
  closePick();
  for (let t = 0; t < DATA.tiers.length; t++) for (let i = 0; i < DATA.tiers[t].levels.length; i++)
    if (!progress[key(t, i)]) { loadLevel(t, i); return; }
});
addEventListener("keydown", e => { if (e.key === "Escape") closePick(); });

/* ---------- sound ---------- */
let ac;
function ctx() { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === "suspended") ac.resume(); decodePop(); return ac; } catch (e) { return null; } }
// Recorded sounds, fetched early and decoded once audio is unlocked by a tap:
//  pop.wav  - wine-cork pop by Universfield (Pixabay licence)
//  clash.wav - looping clash sound (from the player's own recording)
const SFX = { pop: { url: "pop.wav" }, clash: { url: "clash.wav" } };
for (const k in SFX) fetch(SFX[k].url).then(r => r.ok ? r.arrayBuffer() : null).then(b => { SFX[k].bytes = b; if (ac) decodePop(); }).catch(() => {});
function decodePop() {
  if (!ac) return;
  for (const k in SFX) {
    const s = SFX[k];
    if (s.buf || s.decoding || !s.bytes) continue;
    s.decoding = true;
    const done = buf => { s.buf = buf; if (k === "clash" && lastBad.size && !state.won) clashLoop(true); }, fail = () => { s.decoding = false; };
    try { const p = ac.decodeAudioData(s.bytes.slice(0), done, fail); if (p && p.then) p.then(done, fail); } catch (e) { fail(); }
  }
}
function playPop(rate, vol, lowpass, which = "pop") {
  const buf = SFX[which].buf;
  if (!buf) return false;
  const a = ac, src = a.createBufferSource(), g = a.createGain();
  src.buffer = buf; src.playbackRate.value = rate; g.gain.value = vol;
  let node = src;
  if (lowpass) { const f = a.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = lowpass; node.connect(f); node = f; }
  node.connect(g).connect(a.destination); src.start();
  return true;
}
function hiss() {
  try { navigator.vibrate && navigator.vibrate([30, 40, 30]); } catch (e) {}
  if (!state.sound) return;
  const a = ctx(); if (!a) return;
  return;   // sound for clashes is the fading loop below
  // fallback until the recording has loaded: soft, breathy "hff"
  const len = Math.floor(a.sampleRate * 0.32), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource(); src.buffer = buf;
  const bp = a.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 2600; bp.Q.value = 0.7;
  const lp = a.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 4200;
  const g = a.createGain(), t = a.currentTime;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.09, t + 0.06);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
  src.connect(bp).connect(lp).connect(g).connect(a.destination);
  src.start(t);
}
// Toy-like pops: a crisp click (filtered noise) + a body that snaps down in pitch.
function pop(a, f, vol, body, t = a.currentTime) {
  // click
  const n = Math.floor(a.sampleRate * 0.012), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
  const src = a.createBufferSource(); src.buffer = buf;
  const bp = a.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = f * 3.2; bp.Q.value = 1.2;
  const cg = a.createGain(); cg.gain.value = vol * 0.9;
  src.connect(bp).connect(cg).connect(a.destination); src.start(t);
  // body
  const o = a.createOscillator(), g = a.createGain();
  o.type = "triangle";
  o.frequency.setValueAtTime(f * 2.4, t);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.018);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.001, t + body);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + body + 0.02);
}
// pitch climbs with each quick dot and resets after a short pause
let popStep = 0, popLast = 0;
function popDot() {
  if (!state.sound) return;
  const a = ctx(); if (!a) return;
  const now = performance.now();
  popStep = now - popLast > 550 ? 0 : Math.min(popStep + 1, 18);
  popLast = now;
  if (playPop(Math.pow(2, popStep / 12), 0.9)) return;
  pop(a, 600 * Math.pow(2, popStep / 12), 0.28, 0.05);
}
function placeCat() {
  // fuller, deeper double pop
  if (!state.sound) return;
  const a = ctx(); if (!a) return;
  if (playPop(0.72, 1)) return;
  pop(a, 330, 0.34, 0.09);
  pop(a, 495, 0.22, 0.07, a.currentTime + 0.055);
}
function removeSnd() {
  // soft, muted low pop
  if (!state.sound) return;
  const a = ctx(); if (!a) return;
  if (playPop(0.55, 0.55, 1400)) return;
  const t = a.currentTime, o = a.createOscillator(), g = a.createGain(), lp = a.createBiquadFilter();
  lp.type = "lowpass"; lp.frequency.value = 900;
  o.type = "triangle";
  o.frequency.setValueAtTime(380, t);
  o.frequency.exponentialRampToValueAtTime(190, t + 0.04);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.2, t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
  o.connect(lp).connect(g).connect(a.destination); o.start(t); o.stop(t + 0.09);
}
function chime() {
  if (!state.sound) return;
  const a = ctx(); if (!a) return;
  [659, 784, 988, 1319].forEach((f, k) => {
    const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + k * 0.11;
    o.type = "triangle"; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.45);
  });
}
function sndIcon() {
  const b = $("snd");
  b.innerHTML = `<svg><use href="#${state.sound ? "son" : "soff"}"/></svg>`;
  b.setAttribute("aria-label", state.sound ? "Sound on" : "Sound off");
}

/* ---------- settings: palette, theme, darken used squares ---------- */
function saveSettings() { try { localStorage.setItem("hiss:settings", JSON.stringify(settings)); } catch (e) {} }
function applySettings(rebuild) {
  const root = document.documentElement;
  if (settings.theme === "auto") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", settings.theme);
  board.classList.toggle("dimused", !!settings.dim);
  COLORS = PALETTES[settings.palette].c;
  document.body.dataset.skin = settings.palette;
  if (rebuild && lv) { build(); render(false); }
  // reflect in the sheet
  for (const b of $("themeSeg").children) b.setAttribute("aria-pressed", b.dataset.v === settings.theme);
  for (const b of $("pals").children) b.setAttribute("aria-pressed", b.dataset.p === settings.palette);
  $("dimTog").setAttribute("aria-pressed", !!settings.dim);
}
$("pals").innerHTML = Object.entries(PALETTES).map(([k, p]) =>
  `<button class="pal" data-p="${k}" data-skin="${k}" style="background:var(--bg);color:var(--text)"><b style="color:var(--ink)">${p.name}</b><span class="sw" style="padding:3px;border-radius:9px;background:var(--line)">${p.c.map(c => `<i style="background:${c}"></i>`).join("")}</span></button>`).join("");
$("pals").addEventListener("click", e => { const b = e.target.closest(".pal"); if (!b) return; settings.palette = b.dataset.p; saveSettings(); applySettings(true); });
$("themeSeg").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; settings.theme = b.dataset.v; saveSettings(); applySettings(false); });
$("dimTog").addEventListener("click", () => { settings.dim = !settings.dim; saveSettings(); applySettings(false); });
$("help").addEventListener("click", () => { $("howto").classList.add("on"); $("hclose2").focus(); });
$("hclose2").addEventListener("click", () => $("howto").classList.remove("on"));
$("howto").addEventListener("click", e => { if (e.target === $("howto")) $("howto").classList.remove("on"); });
addEventListener("keydown", e => { if (e.key === "Escape") $("howto").classList.remove("on"); });
$("gear").addEventListener("click", () => { applySettings(false); $("settings").classList.add("on"); $("sclose").focus(); });
$("sclose").addEventListener("click", () => $("settings").classList.remove("on"));
$("settings").addEventListener("click", e => { if (e.target === $("settings")) $("settings").classList.remove("on"); });
addEventListener("keydown", e => { if (e.key === "Escape") $("settings").classList.remove("on"); });
applySettings(false);

/* ---------- controls ---------- */
$("snd").addEventListener("click", () => { state.sound = !state.sound; sndIcon(); if (state.sound) ctx(); clashLoop(state.sound && lastBad.size > 0 && !state.won); snap(); });
$("undo").addEventListener("click", () => { clearHint(); if (state.won || !state.hist.length) return; state.cells = state.hist.pop(); render(false); });
$("reset").addEventListener("click", () => loadLevel(state.tier, state.idx));
$("replay").addEventListener("click", () => loadLevel(state.tier, state.idx));
$("again").addEventListener("click", () => step(1));
$("prev").addEventListener("click", () => step(-1));
$("next").addEventListener("click", () => step(1));

function snap() {
  try {
    window.claude?.hot?.snapshot(() => ({ tier: state.tier, idx: state.idx, cells: state.cells, hist: state.hist.slice(-50), elapsed: state.elapsed, start: state.start ? 1 : 0, won: state.won, sound: state.sound, hints: state.hints }));
  } catch (e) {}
}

window.claude?.hot?.ready ? window.claude.hot.ready(boot) : boot(window.claude?.hot?.data ?? {});

// installable app: offline support where the browser allows it (not inside Claude's preview)
try { if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) navigator.serviceWorker.register("sw.js").catch(() => {}); } catch (e) {}
}
