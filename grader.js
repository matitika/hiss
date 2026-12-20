// Human-style solver and difficulty grader for Star Battle / "one per pen" puzzles.
// Works in Node and the browser. K = animals per row/column/pen (1 or 2).
//
// Rule levels (easiest first) — mirrors how people actually solve:
//  1 single    : a row/column/pen has exactly as many open squares as animals still needed
//  2 pointing  : a pen's open squares all sit in one row/column -> rest of that line gets X
//  3 claiming  : a row/column's open squares all sit in one pen -> rest of that pen gets X
//  4 blocking  : putting an animal here would leave some row/column/pen with no room -> X
//  5 band of 2 : 2 adjacent rows/cols "owned" by 2 pens -> X the rest (and the dual)
//  6 band of 3
//  7 band of 4+
//  8 trial     : assume an animal here, propagate easy rules, hit a contradiction -> X

(function (root) {
  const NAMES = { 1: "single", 2: "pointing", 3: "claiming", 4: "blocking", 5: "band2", 6: "band3", 7: "band4+", 8: "trial" };
  const WEIGHT = { 1: 1, 2: 3, 3: 3, 4: 5, 5: 9, 6: 13, 7: 18, 8: 30 };

  const uname = u => u.t === "reg" ? "yard" : u.t === "row" ? "row" : "column";
  const numw = n => ["zero","one","two","three","four","five","six","seven","eight","nine","ten"][n] || String(n);
  const cap = w => w[0].toUpperCase() + w.slice(1);

  function makePuzzle(N, K, regionStr, rocks) {
    const reg = [];
    const letters = {};
    for (const ch of regionStr) { if (!(ch in letters)) letters[ch] = Object.keys(letters).length; reg.push(letters[ch]); }
    const R = Object.keys(letters).length;
    const units = [];
    for (let r = 0; r < N; r++) units.push({ t: "row", idx: r, cells: [...Array(N)].map((_, c) => r * N + c) });
    for (let c = 0; c < N; c++) units.push({ t: "col", idx: c, cells: [...Array(N)].map((_, r) => r * N + c) });
    const regs = [...Array(R)].map(() => []);
    reg.forEach((g, i) => regs[g].push(i));
    regs.forEach((cells, g) => units.push({ t: "reg", idx: g, cells }));
    const nb = [];
    for (let i = 0; i < N * N; i++) {
      const r = Math.floor(i / N), c = i % N, l = [];
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const rr = r + dr, cc = c + dc;
        if (rr >= 0 && rr < N && cc >= 0 && cc < N) l.push(rr * N + cc);
      }
      nb.push(l);
    }
    const unitsOf = [...Array(N * N)].map(() => []);
    units.forEach((u, ui) => u.cells.forEach(i => unitsOf[i].push(ui)));
    return { N, K, R, reg, units, nb, unitsOf, rocks: rocks || [] };
  }

  // state: Int8Array, 0 open, 1 X, 2 animal
  function initState(P) {
    const s = new Int8Array(P.N * P.N);
    P.rocks.forEach(i => (s[i] = 1));
    return s;
  }

  function placeStar(P, s, i) {
    s[i] = 2;
    for (const j of P.nb[i]) if (s[j] === 0) s[j] = 1;
    for (const ui of P.unitsOf[i]) {
      const u = P.units[ui];
      let st = 0;
      for (const j of u.cells) if (s[j] === 2) st++;
      if (st >= P.K) for (const j of u.cells) if (s[j] === 0) s[j] = 1;
    }
  }

  function unitInfo(P, s, u) {
    let st = 0, open = [];
    for (const j of u.cells) { if (s[j] === 2) st++; else if (s[j] === 0) open.push(j); }
    return { need: P.K - st, open };
  }

  function contradiction(P, s) {
    for (const u of P.units) {
      const { need, open } = unitInfo(P, s, u);
      if (need < 0 || open.length < need) return true;
      // K=2: two needed but all open cells mutually adjacent -> impossible
      if (need === 2 && open.length >= 2) {
        let ok = false;
        outer: for (let a = 0; a < open.length; a++) for (let b = a + 1; b < open.length; b++)
          if (!P.nb[open[a]].includes(open[b])) { ok = true; break outer; }
        if (!ok) return true;
      }
    }
    for (let i = 0; i < s.length; i++) if (s[i] === 2) for (const j of P.nb[i]) if (s[j] === 2) return true;
    return false;
  }

  function solved(P, s) {
    for (const u of P.units) if (unitInfo(P, s, u).need !== 0) return false;
    return !contradiction(P, s);
  }

  // ---- rules: each returns list of deductions {stars:[], xs:[]} ----
  function rSingle(P, s) {
    const out = [];
    for (const u of P.units) {
      const { need, open } = unitInfo(P, s, u);
      if (need > 0 && open.length === need) out.push({ stars: open, xs: [], focus: u.cells, unit: u,
        msg: P.K === 1 ? `This ${uname(u)} has only one open square left, so its cat has to go there.`
                       : `This ${uname(u)} has exactly ${need} open square${need > 1 ? "s" : ""} for the ${need} cat${need > 1 ? "s" : ""} it still needs.` });
    }
    return out;
  }

  function lineOf(P, i, t) { return t === "row" ? Math.floor(i / P.N) : i % P.N; }
  function lineUnit(P, t, k) { return P.units[t === "row" ? k : P.N + k]; }

  function rPointing(P, s) {
    const out = [];
    for (let g = 0; g < P.R; g++) {
      const u = P.units[2 * P.N + g];
      const { need, open } = unitInfo(P, s, u);
      if (need <= 0 || !open.length) continue;
      for (const t of ["row", "col"]) {
        const k = lineOf(P, open[0], t);
        if (!open.every(i => lineOf(P, i, t) === k)) continue;
        const L = lineUnit(P, t, k), li = unitInfo(P, s, L);
        if (li.need !== need) continue;
        const xs = li.open.filter(i => P.reg[i] !== g);
        if (xs.length) out.push({ stars: [], xs, focus: open,
          msg: `All of this yard's open squares sit in one ${t === "row" ? "row" : "column"}, so that ${t === "row" ? "row" : "column"}'s cat lives in this yard. Dot the rest of the ${t === "row" ? "row" : "column"}.` });
      }
    }
    return out;
  }

  function rClaiming(P, s) {
    const out = [];
    for (let ui = 0; ui < 2 * P.N; ui++) {
      const u = P.units[ui];
      const { need, open } = unitInfo(P, s, u);
      if (need <= 0 || !open.length) continue;
      const g = P.reg[open[0]];
      if (!open.every(i => P.reg[i] === g)) continue;
      const ri = unitInfo(P, s, P.units[2 * P.N + g]);
      if (ri.need !== need) continue;
      const set = new Set(u.cells);
      const xs = ri.open.filter(i => !set.has(i));
      if (xs.length) out.push({ stars: [], xs, focus: open,
        msg: `Every open square in this ${u.t === "row" ? "row" : "column"} belongs to one yard, so that yard's cat must be in this ${u.t === "row" ? "row" : "column"}. Dot the yard's other squares.` });
    }
    return out;
  }

  function rBlocking(P, s) {
    const out = [];
    for (let i = 0; i < s.length; i++) {
      if (s[i] !== 0) continue;
      const t = Int8Array.from(s);
      placeStar(P, t, i);
      if (!contradiction(P, t)) continue;
      // find the row/column/yard that would be left with no room
      let bad = null;
      for (const u of P.units) { const ui = unitInfo(P, t, u); if (ui.need > ui.open.length && !u.cells.includes(i)) { bad = u; break; } }
      if (!bad) for (const u of P.units) { const ui = unitInfo(P, t, u); if (ui.need < 0 || ui.need > ui.open.length) { bad = u; break; } }
      const lost = bad ? unitInfo(P, s, bad).open.filter(j => j !== i) : [];
      const touchesAll = lost.length && lost.every(j => P.nb[i].includes(j));
      const where = bad ? (bad.t === "reg" ? "yard" : uname(bad)) : "";
      out.push({ stars: [], xs: [i], focus: lost, target: i,
        msg: bad && touchesAll ? `A cat on this square would touch ${lost.length === 1 ? "the only open square" : "every open square"} left in that ${where} (highlighted). Cats can't touch, so that ${where} would have nowhere for its cat. This square gets a dot.`
           : bad ? `A cat on this square would rule out ${lost.length === 1 ? "the last open square" : "every open square"} of ${bad.t === "reg" ? "a yard" : "a " + uname(bad)} (highlighted), leaving it with nowhere for its cat. So this square gets a dot.`
                 : `A cat on this square would break the rules somewhere else, so it gets a dot.` });
    }
    return out;
  }

  function rBand(P, s, kMin, kMax) {
    const out = [];
    const N = P.N;
    for (const t of ["row", "col"]) {
      const lines = [];
      for (let l = 0; l < N; l++) { const li = unitInfo(P, s, lineUnit(P, t, l)); if (li.need > 0) lines.push({ l, li }); }
      const M = lines.length;
      for (let mask = 1; mask < (1 << M); mask++) {
        let k = 0; for (let b = mask; b; b &= b - 1) k++;
        if (k < kMin || k > kMax || k >= M) continue;
        let bandNeed = 0; const bandOpen = []; const inSet = new Set();
        for (let j = 0; j < M; j++) if (mask >> j & 1) { bandNeed += lines[j].li.need; bandOpen.push(...lines[j].li.open); inSet.add(lines[j].l); }
        const touching = new Set(bandOpen.map(i => P.reg[i]));
        if (touching.size !== k) continue;
        const T = [...touching];
        const sT = T.reduce((x, g) => x + unitInfo(P, s, P.units[2 * N + g]).need, 0);
        if (sT !== bandNeed) continue;
        const xs = [];
        for (const g of T) for (const i of unitInfo(P, s, P.units[2 * N + g]).open) if (!inSet.has(lineOf(P, i, t))) xs.push(i);
        if (!xs.length) continue;
        const ls = t === "row" ? "rows" : "columns";
        const adj = [...inSet].sort((a, b) => a - b).every((v, i, a) => i === 0 || v === a[i - 1] + 1);
        out.push({ stars: [], xs, k, focus: bandOpen, adjacent: adj,
          msg: `These ${numw(k)} ${ls} (highlighted) only have open squares from ${numw(k)} yards, and the ${ls} need ${numw(k)} cats between them. So those ${numw(k)} yards' cats must all be in these ${ls}: dot the rest of those yards.` });
      }
    }
    // prefer the easiest-to-see: adjacent lines, then fewer lines
    out.sort((a, b) => (b.adjacent - a.adjacent) || (a.k - b.k));
    return out;
  }

  function propagateEasy(P, s, maxLevel) {
    for (let guard = 0; guard < 500; guard++) {
      if (contradiction(P, s)) return false;
      if (solved(P, s)) return true;
      let d = null;
      for (let lv = 1; lv <= maxLevel && !d; lv++) d = rulesAt(P, s, lv, true)[0] || null;
      if (!d) return true;
      apply(P, s, d);
    }
    return true;
  }

  function rTrial(P, s) {
    for (let i = 0; i < s.length; i++) {
      if (s[i] !== 0) continue;
      const t = Int8Array.from(s);
      placeStar(P, t, i);
      const ok = propagateEasy(P, t, 4);
      if (!ok || contradiction(P, t)) return [{ stars: [], xs: [i], focus: [], target: i,
        msg: "Try imagining a cat on this square: following the simple rules from there quickly runs into a contradiction. So it gets a dot." }];
    }
    return [];
  }

  function rulesAt(P, s, lv, firstOnly) {
    if (P.skip && P.skip.has(lv)) return [];
    switch (lv) {
      case 1: return rSingle(P, s);
      case 2: return rPointing(P, s);
      case 3: return rClaiming(P, s);
      case 4: return rBlocking(P, s);
      case 5: return rBand(P, s, 2, 2).filter(d => d.k === 2);
      case 6: return rBand(P, s, 2, 3).filter(d => d.k === 3);
      case 7: return rBand(P, s, 2, P.N - 1).filter(d => d.k >= 4);
      case 8: return rTrial(P, s);
    }
    return [];
  }

  function apply(P, s, d) {
    for (const i of d.xs) if (s[i] === 0) s[i] = 1;
    for (const i of d.stars) if (s[i] === 0) placeStar(P, s, i);
  }

  // Grade: returns {solved, score, maxLevel, counts, steps}
  function grade(P) {
    const s = initState(P);
    const counts = {};
    let score = 0, maxLevel = 0, steps = 0;
    for (let guard = 0; guard < 400; guard++) {
      if (solved(P, s)) break;
      if (contradiction(P, s)) return { solved: false, broken: true };
      let found = null, lvFound = 0, options = 0;
      for (let lv = 1; lv <= 8; lv++) {
        const ds = rulesAt(P, s, lv);
        if (ds.length) { found = ds[0]; lvFound = lv; options = ds.length; break; }
      }
      if (!found) return { solved: false, score, maxLevel, counts, steps };
      apply(P, s, found);
      steps++;
      counts[NAMES[lvFound]] = (counts[NAMES[lvFound]] || 0) + 1;
      maxLevel = Math.max(maxLevel, lvFound);
      // fewer available moves of this kind = harder to spot
      score += WEIGHT[lvFound] * (1 + 1 / options);
    }
    return { solved: solved(P, s), score: Math.round(score), maxLevel, maxName: NAMES[maxLevel], counts, steps };
  }

  // Count solutions up to `limit` (backtracking by rows) — uniqueness check
  function countSolutions(P, limit = 2, sols) {
    const N = P.N, K = P.K;
    const s = initState(P);
    let found = 0;
    const regCount = new Int8Array(P.R), colCount = new Int8Array(N);
    function canPlace(i) {
      if (s[i] !== 0) return false;
      if (colCount[i % N] >= K || regCount[P.reg[i]] >= K) return false;
      for (const j of P.nb[i]) if (s[j] === 2) return false;
      return true;
    }
    function rowRec(r, c0, placed) {
      if (found >= limit) return;
      if (placed === K) {
        if (r === N - 1) {
          for (let g = 0; g < P.R; g++) if (regCount[g] !== K) return;
          found++; if (sols) { const a = []; for (let k = 0; k < s.length; k++) if (s[k] === 2) a.push(k); sols.push(a); } return;
        }
        // prune: every column must still be able to reach K
        for (let c = 0; c < N; c++) if (colCount[c] + (N - r - 1) * 1 < K) return;
        rowRec(r + 1, 0, 0); return;
      }
      for (let c = c0; c < N; c++) {
        const i = r * N + c;
        if (!canPlace(i)) continue;
        s[i] = 2; colCount[c]++; regCount[P.reg[i]]++;
        rowRec(r, c + 2, placed + 1);
        s[i] = 0; colCount[c]--; regCount[P.reg[i]]--;
        if (found >= limit) return;
      }
    }
    rowRec(0, 0, 0);
    return found;
  }

  // Next human-logic step from a player's board.
  // board: array of 0 empty, 1 X, 2 cat, 3 rock. sol: solution cell indices.
  function hint(P, board, sol) {
    const solSet = new Set(sol);
    const wrongCats = [], wrongX = [];
    board.forEach((v, i) => { if (v === 2 && !solSet.has(i)) wrongCats.push(i); if (v === 1 && solSet.has(i)) wrongX.push(i); });
    if (wrongCats.length) return { kind: "mistake", focus: wrongCats, target: wrongCats[0], fix: { clear: wrongCats },
      msg: wrongCats.length === 1 ? "This cat is in the wrong place. Take it off and try again." : "These cats are in the wrong places." };
    if (wrongX.length) return { kind: "mistake", focus: wrongX, target: wrongX[0], fix: { clear: wrongX },
      msg: "One of your dots is on a square that actually needs a cat. Clear it." };
    const s = initState(P);
    board.forEach((v, i) => { if (v === 1 || v === 3) s[i] = 1; });
    board.forEach((v, i) => { if (v === 2) placeStar(P, s, i); });
    // squares the player hasn't crossed off but are ruled out by their cats
    const implied = [];
    board.forEach((v, i) => { if (v === 0 && s[i] === 1) implied.push(i); });
    if (implied.length) {
      const cats = []; board.forEach((v, i) => { if (v === 2) cats.push(i); });
      return { kind: "cleanup", level: 0, focus: cats, xs: implied, stars: [],
        msg: "Your cats already rule out some squares: nothing can go next to a cat, or in the same row, column or yard. Dot those first." };
    }
    if (solved(P, s)) return null;
    for (let lv = 1; lv <= 8; lv++) {
      const ds = rulesAt(P, s, lv);
      // prefer a deduction that changes something the player can see
      const d = ds.find(d => d.stars.some(i => board[i] !== 2) || d.xs.some(i => board[i] === 0)) || null;
      if (d) return { kind: NAMES[lv], level: lv, msg: d.msg, focus: d.focus || [], target: d.target, stars: d.stars, xs: d.xs.filter(i => board[i] === 0) };
      if (ds.length) { apply(P, s, ds[0]); lv = 0; } // invisible progress: apply and look again
    }
    return null;
  }

  const api = { hint, makePuzzle, grade, countSolutions, initState, placeStar, NAMES, WEIGHT };
  if (typeof module !== "undefined") module.exports = api; else root.Grader = api;
})(this);
