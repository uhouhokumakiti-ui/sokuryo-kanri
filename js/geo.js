/* 地質調査用測量管理アプリ — 座標・杭打ち・トラバース・GPS
   app.js より先に読み込む（ここでは関数と定数を定義するだけ。起動は app.js の最後）。
   座標は X が北、Y が東。方向角は X（北）から右回り。水平角は後視を 0° にした右回り。 */
"use strict";

/* ---------- 角度 ---------- */
const norm360 = a => ((a % 360) + 360) % 360;
const rad = d => d * Math.PI / 180;
const dirAng = (a, b) => norm360(Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI);
const dist2 = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
function dms(deg) {
  if (deg == null || !Number.isFinite(deg)) return "—";
  let t = Math.round(norm360(deg) * 3600); if (t >= 1296000) t -= 1296000;
  const d = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
  return d + "°" + String(m).padStart(2, "0") + "′" + String(s).padStart(2, "0") + "″";
}
/* 「320.1540」→ 320°15′40″（5桁目以降は秒の小数：320.15405 = 40.5″） */
function parseAng(str) {
  const t = String(str ?? "").trim();
  if (!t) return { v: null };
  if (!/^\d{1,3}(\.\d*)?$/.test(t)) return { v: null, err: "数字と小数点で入力（例 320.1540）" };
  const [d, fr = ""] = t.split(".");
  const p = fr + "0000";
  const m = +p.slice(0, 2), s = Number(p.slice(2, 4) + "." + (p.slice(4) || "0"));
  if (m >= 60 || s >= 60) return { v: null, err: "分・秒は60未満で入力" };
  const v = +d + m / 60 + s / 3600;
  if (v >= 360) return { v: null, err: "360°未満で入力" };
  return { v };
}

/* ---------- ずれの5段階 ---------- */
const RANKS = [[0.010, "良好"], [0.020, "許容"], [0.100, "精度注意"], [1.000, "要確認"], [Infinity, "危険"]];
function rankOf(r) { const i = RANKS.findIndex(x => r <= x[0] + 1e-9); return { i: i + 1, t: RANKS[i][1] }; }
function rk(r, big) { if (r == null || !Number.isFinite(r)) return ""; const k = rankOf(r); return '<span class="rk rk-' + k.i + (big ? " rk--big" : "") + '">' + k.t + '</span>'; }
function rankScale() {
  return '<div class="rkscale">' + RANKS.map((r, i) => '<div><span class="rk rk-' + (i + 1) + '">' + r[1] + '</span>' + (i < 4 ? "〜" + (r[0] < 1 ? r[0] * 1000 + "mm" : "1m") : "1m超") + '</div>').join("") + '</div>';
}

/* ---------- データの形 ---------- */
const SYSN = { local: "ローカル", std: "正規" };
function newTrav() { return { date: today(), observer: "", mode: "list", sys: "local", ih: "", bs: "", local: { ih: "T0", x: "100.000", y: "100.000", bs: "方向点", az: "0.0000" }, rows: [] }; }
function newStake() { return { date: today(), observer: "", sys: "local", cur: 0, setups: [{ id: uid(), ih: "", bs: "", obs: [] }], done: {} }; }
function newGps() { return { date: today(), observer: "", scale: false, pairs: [] }; }
function newPoint(o) { return Object.assign({ id: uid(), n: "", k: "tgt", lx: "", ly: "", x: "", y: "", h: "", src: "手入力" }, o || {}); }
function normTrav(t) {
  t = t && typeof t === "object" ? t : {}; const d = newTrav(), l = t.local || {};
  return {
    date: str(t.date, d.date), observer: str(t.observer), mode: t.mode === "local" ? "local" : "list", sys: t.sys === "std" ? "std" : "local",
    ih: str(t.ih), bs: str(t.bs),
    local: { ih: str(l.ih, d.local.ih), x: str(l.x, d.local.x), y: str(l.y, d.local.y), bs: str(l.bs, d.local.bs), az: str(l.az, d.local.az) },
    rows: Array.isArray(t.rows) ? t.rows.filter(r => r && typeof r === "object").map(r => ({ id: str(r.id) || uid(), type: r.type === "move" ? "move" : "rad", name: str(r.name), ang: str(r.ang), dist: str(r.dist) })) : []
  };
}
function normStake(k) {
  k = k && typeof k === "object" ? k : {}; const d = newStake();
  let setups = Array.isArray(k.setups) ? k.setups.filter(s => s && typeof s === "object").map(s => ({
    id: str(s.id) || uid(), ih: str(s.ih), bs: str(s.bs),
    obs: Array.isArray(s.obs) ? s.obs.filter(o => o && typeof o === "object").map(o => ({ id: str(o.id) || uid(), name: str(o.name), ang: str(o.ang), dist: str(o.dist) })) : []
  })) : [];
  if (!setups.length) setups = d.setups;
  const cur = Math.min(Math.max(0, +k.cur || 0), setups.length - 1);
  const done = {}; if (k.done && typeof k.done === "object") Object.keys(k.done).forEach(n => { if (k.done[n]) done[n] = true; });
  return { date: str(k.date, d.date), observer: str(k.observer), sys: k.sys === "std" ? "std" : "local", cur, setups, done };
}
function normGps(g) {
  g = g && typeof g === "object" ? g : {}; const d = newGps();
  return { date: str(g.date, d.date), observer: str(g.observer), scale: !!g.scale, pairs: Array.isArray(g.pairs) ? g.pairs.filter(x => typeof x === "string") : [] };
}
function normPoints(a) {
  return Array.isArray(a) ? a.filter(p => p && typeof p === "object").map(p => ({
    id: str(p.id) || uid(), n: str(p.n), k: p.k === "ref" ? "ref" : "tgt",
    lx: str(p.lx), ly: str(p.ly), x: str(p.x), y: str(p.y), h: str(p.h), src: str(p.src, "手入力")
  })) : [];
}
function normConv(c) {
  if (!c || typeof c !== "object") return null;
  const ok = [c.th, c.s, c.dcx, c.dcy, c.gcx, c.gcy].every(v => typeof v === "number" && Number.isFinite(v));
  return ok ? { th: c.th, s: c.s, dcx: c.dcx, dcy: c.dcy, gcx: c.gcx, gcy: c.gcy, n: +c.n || 0, at: +c.at || Date.now(), scale: !!c.scale } : null;
}

/* ---------- 座標の取り出しと変換 ---------- */
function numPt(p) { return { id: p.id, n: p.n.trim(), k: p.k, src: p.src, lx: num(p.lx), ly: num(p.ly), x: num(p.x), y: num(p.y), h: num(p.h), stored: true, conv: false }; }
function co(p, sys) {
  if (!p) return null;
  const x = sys === "local" ? p.lx : p.x, y = sys === "local" ? p.ly : p.y;
  return (x != null && y != null) ? { x, y } : null;
}
/* ヘルマート変換（回転＋平行移動。縮尺は任意）。最小二乗で合わせる */
function fit(pr, scaleOn) {
  const n = pr.length;
  const dc = { x: pr.reduce((s, p) => s + p.d.x, 0) / n, y: pr.reduce((s, p) => s + p.d.y, 0) / n };
  const gc = { x: pr.reduce((s, p) => s + p.g.x, 0) / n, y: pr.reduce((s, p) => s + p.g.y, 0) / n };
  let a = 0, b = 0, sd = 0;
  pr.forEach(p => { const dx = p.d.x - dc.x, dy = p.d.y - dc.y, gx = p.g.x - gc.x, gy = p.g.y - gc.y; a += dx * gx + dy * gy; b += dx * gy - dy * gx; sd += dx * dx + dy * dy; });
  const th = Math.atan2(b, a), sFit = sd > 0 ? Math.hypot(a, b) / sd : 1, s = scaleOn ? sFit : 1;
  const prm = sc => ({ th: th * 180 / Math.PI, s: sc, dcx: dc.x, dcy: dc.y, gcx: gc.x, gcy: gc.y });
  const T = convT(prm(s)), T1 = convT(prm(1)), Tf = convT(prm(sFit));
  return Object.assign(prm(s), { sFit, T,
    r: pr.map(p => dist2(p.g, T(p.d))), r1: pr.map(p => dist2(p.g, T1(p.d))), rf: pr.map(p => dist2(p.g, Tf(p.d))) });
}
function convT(c) {
  const t = rad(c.th), cs = Math.cos(t), sn = Math.sin(t);
  return p => ({ x: r3(c.gcx + c.s * ((p.x - c.dcx) * cs - (p.y - c.dcy) * sn)), y: r3(c.gcy + c.s * ((p.x - c.dcx) * sn + (p.y - c.dcy) * cs)) });
}
function applyConv(site, pts) {
  if (!site.conv) return pts;
  const T = convT(site.conv);
  pts.forEach(p => { if (p.lx != null && p.ly != null && (p.x == null || p.y == null)) { const t = T({ x: p.lx, y: p.ly }); p.x = t.x; p.y = t.y; p.conv = true; } });
  return pts;
}
function setConv(site, pr) {
  const F = fit(pr, site.gps.scale);
  site.conv = { th: F.th, s: F.s, dcx: F.dcx, dcy: F.dcy, gcx: F.gcx, gcy: F.gcy, n: pr.length, at: Date.now(), scale: site.gps.scale };
}
function storedPts(site) { return applyConv(site, site.points.map(numPt)); }

/* ---------- トラバースの計算 ---------- */
function travStart(site) {
  const T = site.trav;
  if (T.mode === "local") {
    const L = T.local, x = num(L.x), y = num(L.y), az = parseAng(L.az).v;
    if (x == null || y == null || az == null) return null;
    return { ih: { n: L.ih.trim() || "T0", x, y }, back: az, backName: L.bs.trim() || "方向点", sys: "local", bsPt: null };
  }
  const pts = storedPts(site), a = pts.find(p => p.n === T.ih), b = pts.find(p => p.n === T.bs);
  const A = co(a, T.sys), B = co(b, T.sys);
  if (!A || !B || T.ih === T.bs || (A.x === B.x && A.y === B.y)) return null;
  return { ih: { n: a.n, x: A.x, y: A.y }, back: dirAng(A, B), backName: b.n, sys: T.sys, bsPt: { n: b.n, x: B.x, y: B.y } };
}
function travCalc(site) {
  const st = travStart(site), out = [];
  let cur = st ? { ...st.ih } : null, back = st ? st.back : null, backName = st ? st.backName : "—";
  site.trav.rows.forEach(r => {
    const a = parseAng(r.ang), D = num(r.dist);
    const res = { at: cur ? cur.n : null, back: cur ? backName : null, err: a.err, ang: a.v, d: D, alpha: null, x: null, y: null, from: null };
    if (cur && back != null && a.v != null && D != null) {
      res.alpha = norm360(back + a.v);
      res.x = r3(cur.x + D * Math.cos(rad(res.alpha)));
      res.y = r3(cur.y + D * Math.sin(rad(res.alpha)));
      res.from = { x: cur.x, y: cur.y };
    }
    out.push(res);
    if (r.type === "move") {
      if (res.x != null) { backName = cur.n; back = norm360(res.alpha + 180); cur = { n: r.name.trim() || "—", x: res.x, y: res.y }; }
      else { cur = null; back = null; }
    }
  });
  return { rows: out, cur, backName, sys: st ? st.sys : (site.trav.mode === "local" ? "local" : site.trav.sys), start: st };
}
/* 現場の点（登録した点＋トラバースで求めた点） */
function corePts(site) {
  const pts = site.points.map(numPt), t = travCalc(site);
  site.trav.rows.forEach((r, i) => {
    const o = t.rows[i]; if (o.x == null) return;
    const q = { id: null, n: r.name.trim() || "—", k: r.type === "move" ? "trv" : "obs", src: "トラバース", lx: null, ly: null, x: null, y: null, h: null, stored: false, conv: false };
    if (t.sys === "local") { q.lx = o.x; q.ly = o.y; } else { q.x = o.x; q.y = o.y; }
    pts.push(q);
  });
  return applyConv(site, pts);
}

/* ---------- 杭打ちの計算 ---------- */
function stakeCalc(site, core) {
  const K = site.stake, sys = K.sys;
  const pool = core.map(p => ({ n: p.n, c: co(p, sys) })).filter(q => q.c);
  const find = n => { for (let i = pool.length - 1; i >= 0; i--) if (pool[i].n === n) return pool[i].c; return null; };
  const temps = [], setups = [];
  K.setups.forEach(s => {
    const ih = find(s.ih), bs = find(s.bs);
    const ok = !!(ih && bs && s.ih !== s.bs && (ih.x !== bs.x || ih.y !== bs.y)), back = ok ? dirAng(ih, bs) : null;
    const obs = s.obs.map(o => {
      const a = parseAng(o.ang), D = num(o.dist); let x = null, y = null, al = null;
      if (ok && a.v != null && D != null) { al = norm360(back + a.v); x = r3(ih.x + D * Math.cos(rad(al))); y = r3(ih.y + D * Math.sin(rad(al))); }
      return { a: a.v, err: a.err, d: D, x, y, al };
    });
    obs.forEach((o, j) => {
      if (o.x == null) return;
      const nm = s.obs[j].name.trim() || "仮杭";
      const q = { id: null, n: nm, k: "tmp", src: "杭打ち 仮杭", lx: null, ly: null, x: null, y: null, h: null, stored: false, conv: false };
      if (sys === "local") { q.lx = o.x; q.ly = o.y; } else { q.x = o.x; q.y = o.y; }
      temps.push(q); pool.push({ n: nm, c: { x: o.x, y: o.y } });
    });
    setups.push({ ih, bs, ok, back, obs });
  });
  return { setups, temps, pool };
}
function allPts(site) { const core = corePts(site); return core.concat(applyConv(site, stakeCalc(site, core).temps)); }

/* ---------- GPS の計算 ---------- */
function gpsCalc(site) {
  const pr = site.gps.pairs.map(id => site.points.find(p => p.id === id)).filter(Boolean)
    .map(p => ({ id: p.id, n: p.n.trim(), d: { x: num(p.lx), y: num(p.ly) }, g: { x: num(p.x), y: num(p.y) } }));
  const ok = pr.filter(p => p.d.x != null && p.d.y != null && p.g.x != null && p.g.y != null);
  if (ok.length < 2) return { pr, ok, F: null };
  const F = fit(ok, site.gps.scale);
  const tg = corePts(site).filter(p => p.k === "tgt" && p.lx != null && p.ly != null)
    .map(p => Object.assign({ n: p.n, d: { x: p.lx, y: p.ly }, h: p.h }, F.T({ x: p.lx, y: p.ly })));
  return { pr, ok, F, tg, Ld: dist2(ok[0].d, ok[1].d), Lg: dist2(ok[0].g, ok[1].g) };
}
function bothPairs(site) {
  return site.points.map(numPt).filter(p => p.lx != null && p.ly != null && p.x != null && p.y != null).map(p => ({ n: p.n, d: { x: p.lx, y: p.ly }, g: { x: p.x, y: p.y } }));
}

/* ---------- 配置図（平面。X が北＝上、Y が東＝右） ---------- */
function planSVG(pts, lines, W, H, k, label) {
  const ok = pts.filter(p => p.x != null && p.y != null);
  if (ok.length < 2) return null;
  const pad = 32 * k;
  const minE = Math.min(...ok.map(p => p.y)), maxE = Math.max(...ok.map(p => p.y));
  const minN = Math.min(...ok.map(p => p.x)), maxN = Math.max(...ok.map(p => p.x));
  const sc = Math.min((W - 2 * pad) / ((maxE - minE) || 1), (H - 2 * pad) / ((maxN - minN) || 1));
  const ox = (W - (maxE - minE) * sc) / 2, oy = (H - (maxN - minN) * sc) / 2;
  const sx = e => ox + (e - minE) * sc, sy = n => H - oy - (n - minN) * sc;
  const span = (W - 2 * pad) / sc, steps = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
  const bar = steps.find(s => s >= span / 5) || steps[steps.length - 1];
  const f = v => (v * k).toFixed(1);
  let g = '<svg xmlns="http://www.w3.org/2000/svg" class="fig" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" font-family="' + SANS_SVG + '" role="img" aria-label="' + esc(label || "配置図") + '">';
  g += '<rect width="' + W + '" height="' + H + '" fill="#ffffff"/>';
  for (let e = Math.floor(minE / bar) * bar - bar; e <= maxE + 2 * bar; e += bar) { const x = sx(e); if (x > 1 && x < W - 1) g += '<line x1="' + x + '" y1="0" x2="' + x + '" y2="' + H + '" stroke="#E4EBE6" stroke-width="' + k + '"/>'; }
  for (let n = Math.floor(minN / bar) * bar - bar; n <= maxN + 2 * bar; n += bar) { const y = sy(n); if (y > 1 && y < H - 1) g += '<line x1="0" y1="' + y + '" x2="' + W + '" y2="' + y + '" stroke="#E4EBE6" stroke-width="' + k + '"/>'; }
  lines.forEach(l => {
    if (!l.a || !l.b || l.a.x == null || l.b.x == null) return;
    g += '<line x1="' + sx(l.a.y) + '" y1="' + sy(l.a.x) + '" x2="' + sx(l.b.y) + '" y2="' + sy(l.b.x) + '" stroke="' + l.c + '" stroke-width="' + ((l.w || 1.4) * k) + '"' + (l.dash ? ' stroke-dasharray="' + l.dash.split(" ").map(v => v * k).join(" ") + '"' : '') + '/>';
  });
  ok.forEach(p => {
    const x = sx(p.y), y = sy(p.x), r = 4.2 * k;
    if (p.shape === "tri") g += '<path d="M' + x + ' ' + (y - 7 * k) + 'L' + (x + 6 * k) + ' ' + (y + 4 * k) + 'L' + (x - 6 * k) + ' ' + (y + 4 * k) + 'Z" fill="' + p.c + '" stroke="#ffffff" stroke-width="' + k + '"/>';
    else if (p.shape === "sq") g += '<rect x="' + (x - r) + '" y="' + (y - r) + '" width="' + 2 * r + '" height="' + 2 * r + '" fill="' + (p.hollow ? "#ffffff" : p.c) + '" stroke="' + p.c + '" stroke-width="' + (1.6 * k) + '"/>';
    else if (p.shape === "dia") g += '<path d="M' + x + ' ' + (y - 5.5 * k) + 'L' + (x + 5.5 * k) + ' ' + y + 'L' + x + ' ' + (y + 5.5 * k) + 'L' + (x - 5.5 * k) + ' ' + y + 'Z" fill="' + p.c + '" stroke="#ffffff" stroke-width="' + k + '"/>';
    else g += '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + (p.hollow ? "#ffffff" : p.c) + '" stroke="' + p.c + '" stroke-width="' + (1.6 * k) + '"/>';
    const end = x > W - 70 * k, dx = (end ? -7 : 7) * k;
    g += '<text x="' + (x + dx) + '" y="' + (y - 6 * k) + '" text-anchor="' + (end ? "end" : "start") + '" font-size="' + f(10.5) + '" font-weight="700" fill="#10201A" stroke="#ffffff" stroke-width="' + (3 * k) + '" paint-order="stroke">' + esc(p.n) + '</text>';
  });
  g += '<g transform="translate(' + (W - 18 * k) + ',' + (22 * k) + ')"><path d="M0 ' + (-12 * k) + 'L' + (5 * k) + ' ' + (4 * k) + 'L0 ' + k + 'L' + (-5 * k) + ' ' + (4 * k) + 'Z" fill="#1D4636"/><text x="0" y="' + (16 * k) + '" text-anchor="middle" font-size="' + f(10) + '" font-weight="700" fill="#1D4636">N</text></g>';
  const bl = bar * sc;
  g += '<g transform="translate(' + (10 * k) + ',' + (H - 12 * k) + ')"><rect x="0" y="' + (-3 * k) + '" width="' + bl + '" height="' + (4 * k) + '" fill="#1D4636"/><text x="' + (bl + 5 * k) + '" y="' + k + '" font-size="' + f(10) + '" fill="#55665E" font-family="' + MONO_SVG + '">' + bar + ' m</text></g>';
  return g + '</svg>';
}
function figOrEmpty(svg, msg) { return svg || '<p class="note">' + (msg || "座標が2点以上そろうと図が出ます。") + '</p>'; }

/* ---------- 入力部品 ---------- */
function getPath(obj, path) { return path.split(".").reduce((o, k) => o == null ? o : o[k], obj); }
function obsCard(key, o) {
  return '<section class="card"><div class="card__hd"><b>観測情報</b><span>PDFの見出しに載ります</span></div><div class="fields">' +
    '<div class="f"><label class="f__lab" for="' + key + 'Date">観測日</label><input class="f__in" type="date" id="' + key + 'Date" data-sp="' + key + '.date" value="' + esc(o.date) + '"></div>' +
    '<div class="f f--wide"><label class="f__lab" for="' + key + 'Obs">観測者</label><input class="f__in" id="' + key + 'Obs" data-sp="' + key + '.observer" placeholder="氏名" autocomplete="name" value="' + esc(o.observer) + '"></div></div></section>';
}
function spNum(label, id, path, val, cls, ph) {
  return '<div class="f' + (cls ? " " + cls : "") + '"><label class="f__lab" for="' + id + '">' + label + '</label><input class="f__in num" id="' + id + '" data-sp="' + path + '" inputmode="decimal" autocomplete="off" enterkeyhint="next" placeholder="' + (ph || "0.000") + '" value="' + esc(val) + '"></div>';
}
function coordIn(label, id, attrs, val, cls) {
  return '<div class="f' + (cls ? " " + cls : "") + '"><label class="f__lab" for="' + id + '">' + label + '</label><div class="f__pm"><input class="f__in num" id="' + id + '" ' + attrs + ' inputmode="decimal" autocomplete="off" enterkeyhint="next" placeholder="0.000" value="' + esc(val) + '"><button class="pm" data-neg="' + id + '" aria-label="プラスとマイナスを切り替える">±</button></div></div>';
}
function angIn(label, id, path, val) {
  return '<div class="f"><label class="f__lab" for="' + id + '">' + label + '</label><input class="f__in num" id="' + id + '" data-sp="' + path + '" inputmode="decimal" autocomplete="off" enterkeyhint="next" placeholder="000.0000" value="' + esc(val) + '"><span class="f__hint" data-hint="' + path + '"></span></div>';
}
function refreshHints(site) {
  document.querySelectorAll("[data-hint]").forEach(e => {
    const a = parseAng(getPath(site, e.dataset.hint));
    e.textContent = a.err ? a.err : (a.v != null ? "= " + dms(a.v) : "");
    e.classList.toggle("is-err", !!a.err);
  });
}
function sysSeg(attr, cur) {
  return '<div class="seg seg--full seg--in" role="group" aria-label="計算に使う座標">' + ["local", "std"].map(k => '<button ' + attr + '="' + k + '" aria-pressed="' + (cur === k) + '">' + SYSN[k] + 'の座標で計算</button>').join("") + '</div>';
}
function setOut(sel, v) { const e = document.querySelector(sel); if (e) e.textContent = v; }

/* ---------- 画面：トラバース ---------- */
function vTrav(site) {
  const T = site.trav;
  if (S.travView === "fig") return vTravFig(site);
  const local = T.mode === "local";
  let h = obsCard("trav", T);
  h += '<section class="card"><div class="card__hd"><b>出発</b><span>' + (local ? "既知点がない現場用" : "座標リストの点から選ぶ") + '</span></div>' +
    '<div class="seg seg--full seg--in"><button data-tmode="list" aria-pressed="' + !local + '">座標リストの点から</button><button data-tmode="local" aria-pressed="' + local + '">仮の座標で組む</button></div>';
  if (local) {
    h += '<div class="fields"><div class="f"><label class="f__lab" for="tlIh">器械点の名前</label><input class="f__in" id="tlIh" data-sp="trav.local.ih" value="' + esc(T.local.ih) + '"></div>' +
      coordIn("X", "tlX", 'data-sp="trav.local.x"', T.local.x) + coordIn("Y", "tlY", 'data-sp="trav.local.y"', T.local.y) + '</div>' +
      '<div class="fields"><div class="f"><label class="f__lab" for="tlBs">後視点の名前</label><input class="f__in" id="tlBs" data-sp="trav.local.bs" value="' + esc(T.local.bs) + '"></div>' +
      angIn("後視の方向角（度.分秒）", "tlAz", "trav.local.az", T.local.az) + '</div>' +
      '<p class="note">求めた点はローカルの座標として座標リストに入ります。あとで基準点の正規座標がわかったら、座標タブでまとめて変換できます。</p>';
  } else {
    const cands = storedPts(site).filter(p => co(p, T.sys)).sort((a, b) => (a.k === "ref" ? 0 : 1) - (b.k === "ref" ? 0 : 1));
    if (cands.length && !cands.some(p => p.n === T.ih)) T.ih = cands[0].n;
    if (cands.length > 1 && (!cands.some(p => p.n === T.bs) || T.bs === T.ih)) T.bs = (cands.find(p => p.n !== T.ih) || {}).n || "";
    const opt = sel => cands.map(p => '<option' + (p.n === sel ? " selected" : "") + '>' + esc(p.n) + '</option>').join("");
    h += sysSeg("data-tsys", T.sys);
    if (cands.length < 2) h += '<p class="note" style="color:var(--red)">' + SYSN[T.sys] + 'の座標を持つ点が座標リストに2点以上ありません。座標タブで基準点を登録するか、「仮の座標で組む」を選んでください。</p>';
    else h += '<div class="fields"><div class="f"><label class="f__lab" for="tIh">器械点</label><select class="f__in" id="tIh" data-ssel="trav.ih">' + opt(T.ih) + '</select></div>' +
      '<div class="f"><label class="f__lab" for="tBs">後視点</label><select class="f__in" id="tBs" data-ssel="trav.bs">' + opt(T.bs) + '</select></div></div>';
  }
  h += '<p class="note">角度は後視を 0° にした右回りの水平角。「304.0150」で 304°01′50″。</p></section>';
  if (!T.rows.length) h += '<p class="note" style="margin:6px 4px 10px">下のボタンで観測の行を足していきます。「放射」は器械点はそのまま、「移器」はその点が次の器械点になります。</p>';
  T.rows.forEach((r, i) => {
    const mv = r.type === "move", p = "trav.rows." + i;
    h += '<div class="row ' + (mv ? "is-red" : "is-grn") + '" data-rowbox="' + r.id + '"><div class="row__hd"><input class="row__nm" id="tn' + i + '" aria-label="点名" data-sp="' + p + '.name" value="' + esc(r.name) + '">' +
      '<div class="seg"><button data-tt="' + i + '" data-v="rad" aria-pressed="' + !mv + '">放射</button><button class="is-red" data-tt="' + i + '" data-v="move" aria-pressed="' + mv + '">移器</button></div>' +
      '<button class="rowbtn rowbtn--del" data-tdel="' + i + '" aria-label="この行を消す">✕</button></div>' +
      '<div class="row__sub"><span>器械点 <b data-tout="at' + i + '">—</b></span><span>後視 <b data-tout="bk' + i + '">—</b></span></div>' +
      '<div class="fields">' + angIn("水平角（度.分秒）", "ta" + i, p + ".ang", r.ang) + spNum("水平距離 (m)", "td" + i, p + ".dist", r.dist) + '</div>' +
      '<div class="row__out"><span class="lab">X</span><span class="val sm" data-tout="x' + i + '">—</span><span class="lab">Y</span><span class="val sm" data-tout="y' + i + '">—</span></div>' +
      '<div class="row__foot">方向角 <span class="num" data-tout="al' + i + '">—</span></div></div>';
    if (mv) h += '<div class="band band--red"><span class="band__lab">ここで移器</span><span class="band__txt" data-tout="mv' + i + '">—</span></div>';
  });
  h += '<p class="note">求めた点は自動で座標リストに入り、杭打ちの器械点・後視点として選べます。閉合差の計算・補正はしません（開放トラバース）。</p>' +
    '<div class="adddock"><button class="btn btn--pri" data-tadd="rad">＋ 放射</button><button class="btn btn--red" data-tadd="move">＋ 移器</button></div>';
  return h;
}
function travPlan(site, t, W, H, k) {
  const pts = [], lines = [];
  if (t.start) {
    pts.push({ n: t.start.ih.n, x: t.start.ih.x, y: t.start.ih.y, c: "#1D4636", shape: "sq" });
    if (t.start.bsPt) { pts.push({ n: t.start.bsPt.n, x: t.start.bsPt.x, y: t.start.bsPt.y, c: "#1D4636", shape: "sq" }); lines.push({ a: t.start.ih, b: t.start.bsPt, c: "#9CBBAC", w: 1.2, dash: "4 3" }); }
  }
  site.trav.rows.forEach((r, i) => {
    const o = t.rows[i]; if (o.x == null) return;
    if (r.type === "move") { pts.push({ n: r.name, x: o.x, y: o.y, c: "#B3271E", shape: "tri" }); lines.push({ a: o.from, b: o, c: "#B3271E", w: 2 }); }
    else { pts.push({ n: r.name, x: o.x, y: o.y, c: "#2F6B52" }); lines.push({ a: o.from, b: o, c: "#2F6B52", w: 1, dash: "3 3" }); }
  });
  return planSVG(pts, lines, W, H, k, "トラバースの配置図");
}
function vTravFig(site) {
  const t = travCalc(site), T = site.trav;
  const rows = T.rows.map((r, i) => { const o = t.rows[i]; return '<tr><td class="nm">' + esc(r.name) + '</td><td>' + (r.type === "move" ? '<span class="badge b-tgt">移器点</span>' : '<span class="badge b-trv">放射点</span>') + '</td><td class="n">' + f3(o.x) + '</td><td class="n">' + f3(o.y) + '</td></tr>'; }).join("");
  return '<section class="card"><div class="card__hd"><b>配置図</b><span>' + (T.mode === "local" ? "仮の座標" : SYSN[T.sys] + "の座標") + '</span></div><div class="figwrap">' + figOrEmpty(travPlan(site, t, 360, 320, 1), "出発の点と、座標が出た点がそろうと図が出ます。") + '</div>' +
    '<div class="legend"><span><i style="background:#1D4636;border-radius:0"></i>出発の点</span><span><i style="background:#B3271E"></i>移器点</span><span><i style="background:#2F6B52"></i>放射点</span></div></section>' +
    '<section class="card"><div class="card__hd"><b>求めた座標</b></div>' + (rows ? '<div class="figwrap"><table class="tbl"><thead><tr><th>点名</th><th>種別</th><th class="n">X</th><th class="n">Y</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<p class="note">まだ観測がありません。</p>') + '</section>';
}
function refreshTrav(site) {
  if (S.travView !== "obs") return;
  const t = travCalc(site);
  refreshHints(site);
  site.trav.rows.forEach((r, i) => {
    const o = t.rows[i];
    setOut('[data-tout="at' + i + '"]', o.at || "—"); setOut('[data-tout="bk' + i + '"]', o.back || "—");
    setOut('[data-tout="x' + i + '"]', f3(o.x)); setOut('[data-tout="y' + i + '"]', f3(o.y)); setOut('[data-tout="al' + i + '"]', dms(o.alpha));
    setOut('[data-tout="mv' + i + '"]', o.x != null ? "次の器械点 " + (r.name.trim() || "—") + "　後視 " + o.at : "角度と距離を入れてください");
  });
  setOut("#cIP", t.cur ? t.cur.n : "—"); setOut("#cBP", t.cur ? t.backName : "—");
}

/* ---------- 画面：杭打ち ---------- */
/* 器械点・後視点が未設定（または座標のない点）のときは、座標リストの先頭の2点を入れておく */
function stakeDefaults(site) {
  const K = site.stake, cur = K.setups[K.cur], sc = stakeCalc(site, corePts(site));
  const names = []; sc.pool.forEach(q => { if (!names.includes(q.n)) names.push(q.n); });
  const pref = site.points.filter(p => p.k === "ref").map(p => p.n.trim()).filter(n => names.includes(n));
  const order = pref.concat(names.filter(n => !pref.includes(n)));
  if (order.length && !names.includes(cur.ih)) cur.ih = order[0];
  if (order.length > 1 && (!names.includes(cur.bs) || cur.bs === cur.ih)) cur.bs = order.find(n => n !== cur.ih) || "";
  return names;
}
function vStake(site) {
  const names = stakeDefaults(site);
  const K = site.stake, core = corePts(site), sc = stakeCalc(site, core), cur = K.setups[K.cur], cs = sc.setups[K.cur];
  if (S.stakeView === "setup") {
    const opt = sel => names.map(n => '<option' + (n === sel ? " selected" : "") + '>' + esc(n) + '</option>').join("");
    let h = obsCard("stake", K);
    h += '<section class="card"><div class="card__hd"><b>いまの据え付け</b><span class="sp curtag">据え付け ' + (K.cur + 1) + '</span></div>' + sysSeg("data-ssys", K.sys);
    if (names.length < 2) h += '<p class="note" style="color:var(--red)">' + SYSN[K.sys] + 'の座標を持つ点が2点以上ありません。座標タブで点を登録してください。</p>';
    else h += '<div class="fields"><div class="f"><label class="f__lab" for="sIh">器械点</label><select class="f__in" id="sIh" data-ssel="stake.setups.' + K.cur + '.ih">' + opt(cur.ih) + '</select></div>' +
      '<div class="f"><label class="f__lab" for="sBs">後視点（0°セット）</label><select class="f__in" id="sBs" data-ssel="stake.setups.' + K.cur + '.bs">' + opt(cur.bs) + '</select></div></div>' +
      (cs.ok ? '' : '<p class="note" style="color:var(--red)">器械点と後視点は、別の位置の点を選んでください。</p>');
    h += '</section><section class="card"><div class="card__hd"><b>仮杭の観測</b><span>この据え付けから</span></div>';
    if (!cur.obs.length) h += '<p class="note" style="margin-top:0">見通しが悪くて目標点に届かないときは、仮杭を打って角度と距離を観測し、そこへ盛り替えます。</p>';
    cur.obs.forEach((o, j) => {
      const p = "stake.setups." + K.cur + ".obs." + j;
      h += '<div class="row is-tmp"><div class="row__hd"><input class="row__nm" id="so' + j + '" aria-label="仮杭の名前" data-sp="' + p + '.name" value="' + esc(o.name) + '"><button class="rowbtn rowbtn--del" data-sodel="' + j + '" aria-label="この仮杭を消す">✕</button></div>' +
        '<div class="fields">' + angIn("水平角（度.分秒）", "sa" + j, p + ".ang", o.ang) + spNum("水平距離 (m)", "sd" + j, p + ".dist", o.dist) + '</div>' +
        '<div class="row__out"><span class="lab">X</span><span class="val sm" data-sout="x' + j + '">—</span><span class="lab">Y</span><span class="val sm" data-sout="y' + j + '">—</span>' +
        '<button class="btn btn--red btn--sm ml" data-mk="' + j + '">ここへ盛り替え</button></div></div>';
    });
    h += '<div class="btnrow"><button class="btn" data-soadd="1">＋ 仮杭を追加</button></div>' +
      '<p class="note">「ここへ盛り替え」を押すと、その仮杭が次の器械点、いまの器械点が後視になり、杭打ちの画面に戻ります。</p></section>';
    h += '<section class="card"><div class="card__hd"><b>据え付けの履歴</b></div><ul class="hist">' +
      K.setups.map((s, i) => '<li class="' + (i === K.cur ? "is-cur" : "") + '"><span class="no">' + (i + 1) + '</span><span class="txt">器械点 <b>' + esc(s.ih || "—") + '</b>　後視 ' + esc(s.bs || "—") + '<small>仮杭 ' + (s.obs.map(o => esc(o.name)).join("・") || "なし") + '</small></span>' +
        (i === K.cur ? '<span class="curtag">いま</span>' : '<button class="btn btn--sm" data-sg="' + i + '">ここに戻る</button>') + '</li>').join("") + '</ul>' +
      (K.setups.length > 1 && K.cur === K.setups.length - 1 ? '<div class="btnrow" style="margin-top:8px"><button class="btn btn--sm btn--dan" data-sundo="1">最後の盛り替えを取り消す</button></div>' : '') + '</section>';
    return h;
  }
  return '<section class="card"><div class="card__hd"><b>目標点</b><span>後視 0° から右回り</span><span class="sp" id="doneCnt"></span></div><div id="stakeTbl"></div>' +
    '<div class="figwrap" id="stakeFig" style="margin-top:10px;border-top:1px solid var(--grid);padding-top:8px"></div>' +
    '<div class="legend"><span><i style="background:#B3271E"></i>器械点</span><span><i style="background:#1D4636;border-radius:0"></i>後視点</span><span><i style="background:#A86B00"></i>仮杭</span><span><i style="background:#fff;border:1.6px solid #10201A"></i>未打設</span><span><i style="background:#10201A"></i>打設済</span></div></section>' +
    '<p class="note">見通しが悪いときは「据え付け」で仮杭を観測して盛り替えます。目標点は座標タブで「目標点」として登録した点です。</p>';
}
function stakeTargets(site, core) { return core.filter(p => p.k === "tgt" && co(p, site.stake.sys)).map(p => ({ n: p.n, ...co(p, site.stake.sys), conv: p.conv })); }
function refreshStake(site) {
  const K = site.stake, core = corePts(site), sc = stakeCalc(site, core), cs = sc.setups[K.cur], cur = K.setups[K.cur];
  if (S.stakeView === "setup") {
    refreshHints(site);
    cur.obs.forEach((o, j) => { const r = cs.obs[j]; setOut('[data-sout="x' + j + '"]', f3(r.x)); setOut('[data-sout="y' + j + '"]', f3(r.y)); });
    return;
  }
  const tg = stakeTargets(site, core), { ih, bs, ok, back } = cs;
  const rows = tg.map(p => {
    const ang = ok ? norm360(dirAng(ih, p) - back) : null, d = ih ? dist2(ih, p) : null, dn = !!K.done[p.n];
    return '<tr class="' + (dn ? "is-done" : "") + '"><td class="nm">' + esc(p.n) + '</td><td class="n ang">' + dms(ang) + '</td><td class="n">' + f3(d) + '</td><td><button class="chk2" data-done="' + esc(p.n) + '" aria-pressed="' + dn + '">' + (dn ? "済" : "未") + '</button></td></tr>';
  }).join("");
  $("#stakeTbl").innerHTML = (ok ? "" : '<p class="note" style="color:var(--red);margin-top:0">「据え付け」で器械点と後視点を選んでください。</p>') +
    (tg.length ? '<div class="figwrap"><table class="tbl"><thead><tr><th>点名</th><th class="n">水平角</th><th class="n">距離 (m)</th><th>打設</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      : '<p class="note" style="margin-top:0">' + SYSN[K.sys] + 'の座標を持つ目標点がありません。座標タブで目標点を登録してください。</p>');
  $("#doneCnt").textContent = tg.filter(p => K.done[p.n]).length + " / " + tg.length + " 済";
  $("#stakeFig").innerHTML = figOrEmpty(stakePlan(site, core, sc, 360, 290, 1));
}
function stakePlan(site, core, sc, W, H, k) {
  const K = site.stake, cs = sc.setups[K.cur], cur = K.setups[K.cur], fp = [], ln = [];
  const chain = sc.setups.slice(0, K.cur + 1).map(s => s.ih).filter(Boolean);
  for (let i = 1; i < chain.length; i++) ln.push({ a: chain[i - 1], b: chain[i], c: "#A86B00", w: 2 });
  sc.temps.forEach(t => { const c = co(t, K.sys); if (c && t.n !== cur.ih && t.n !== cur.bs) fp.push({ n: t.n, x: c.x, y: c.y, c: "#A86B00", shape: "dia" }); });
  if (cs.ok) ln.push({ a: cs.ih, b: cs.bs, c: "#1D4636", w: 1.6 });
  stakeTargets(site, core).forEach(p => { fp.push({ n: p.n, x: p.x, y: p.y, c: "#10201A", hollow: !K.done[p.n] }); if (cs.ih) ln.push({ a: cs.ih, b: p, c: "#B3271E", w: 1, dash: "4 3" }); });
  if (cs.bs) fp.push({ n: cur.bs, x: cs.bs.x, y: cs.bs.y, c: "#1D4636", shape: "sq" });
  if (cs.ih) fp.push({ n: cur.ih, x: cs.ih.x, y: cs.ih.y, c: "#B3271E", shape: "tri" });
  return planSVG(fp, ln, W, H, k, "杭打ちの配置図");
}

/* ---------- 画面：GPS ---------- */
function vGps(site) {
  const G = site.gps, cands = site.points.filter(p => p.k === "ref" && num(p.lx) != null && num(p.ly) != null);
  G.pairs = G.pairs.filter(id => site.points.some(p => p.id === id));
  let h = obsCard("gps", G);
  h += '<section class="card"><div class="card__hd"><b>合わせる基準点</b><span>座標リストから選ぶ・基本 2 点</span></div>';
  if (!cands.length) h += '<p class="note" style="margin-top:0;color:var(--red)">ローカル座標を持つ基準点がありません。座標タブで、図面の座標（ローカル）を入れた基準点を登録してください。</p>';
  G.pairs.forEach((id, i) => {
    const p = site.points.find(q => q.id === id);
    h += '<div class="row"><div class="row__hd"><select class="row__nm" id="gp' + i + '" aria-label="基準点" data-gpair="' + i + '">' +
      cands.map(q => '<option value="' + q.id + '"' + (q.id === id ? " selected" : "") + '>' + esc(q.n) + '</option>').join("") + '</select>' +
      '<button class="rowbtn rowbtn--del" data-gdel="' + i + '" aria-label="この基準点を外す">✕</button></div>' +
      '<div class="fields"><div class="f"><span class="f__lab">ローカル X（自動）</span><div class="ro">' + f3(num(p.lx)) + '</div></div><div class="f"><span class="f__lab">ローカル Y（自動）</span><div class="ro">' + f3(num(p.ly)) + '</div></div></div>' +
      '<div class="fields">' + coordIn("GPS X（正規）", "gx" + i, 'data-pid="' + p.id + '" data-pk="x"', p.x, "f--bs") + coordIn("GPS Y（正規）", "gy" + i, 'data-pid="' + p.id + '" data-pk="y"', p.y, "f--bs") + '</div>' +
      '<div class="row__out"><span class="lab">ずれ（縮尺 1）</span><span class="val sm" data-gr="' + p.id + '">—</span><span class="ml" data-grk="' + p.id + '"></span></div></div>';
  });
  h += '<div class="btnrow"><button class="btn" data-gadd="1"' + (cands.length > G.pairs.length ? "" : " disabled") + '>＋ 基準点を追加</button></div>' +
    '<p class="note">打ち込んだGPSの座標は、その点の「正規」の座標として座標リストに書き戻します。</p></section>' +
    '<section class="card"><div class="card__hd"><b>ずれの判定</b><span>縮尺 1 のままのずれで判定</span></div><div id="gpsJudge"></div>' + rankScale() +
    '<label class="switch" style="margin-top:8px"><input type="checkbox" id="gScale"' + (G.scale ? " checked" : "") + '>縮尺も現地に合わせて補正する</label>' +
    '<p class="note" style="margin-top:0">ふだんはオフ（縮尺 1 のまま、ずれ量だけ表示）。どうしても合わないときだけオンにします。</p></section>' +
    '<section class="card"><div class="card__hd"><b>目標点の正規座標</b><span>ローカルから変換</span></div><div id="gpsTbl"></div>' +
    '<div class="btnrow" style="margin-top:10px"><button class="btn btn--pri" data-gwrite="1">座標リストに書き込む</button><button class="btn" data-export="gsima">SIMA で共有</button></div>' +
    '<p class="note">書き込むと、杭打ちで「正規の座標で計算」に切り替えてそのまま使えます。SIMAは共有画面の「ファイルに保存」でスマホに置き、GPSのアプリで読み込みます。</p></section>' +
    '<section class="card"><div class="card__hd"><b>位置の確認</b><span>正規の座標で表示</span></div><div class="figwrap" id="gpsFig"></div></section>';
  return h;
}
function gpsJudgeHTML(g, scale) {
  const F = g.F, worst = Math.max(...F.r1), wi = F.r1.indexOf(worst);
  let h = '<div class="verdict">' + rk(worst, true) + '<p>縮尺 1 のままで、いちばん大きいずれは <b class="num">' + worst.toFixed(3) + ' m</b>（' + esc(g.ok[wi].n) + '）</p></div>';
  h += '<dl class="kv"><dt>回転角</dt><dd>' + dms(F.th) + '</dd>';
  if (g.ok.length === 2) { const diff = g.Lg - g.Ld; h += '<dt>2点間の距離（ローカル／GPS）</dt><dd>' + f3(g.Ld) + ' ／ ' + f3(g.Lg) + '</dd><dt>距離の差</dt><dd>' + (diff >= 0 ? "+" : "") + diff.toFixed(3) + ' m</dd>'; }
  h += '<dt>縮尺係数（合わせた場合）</dt><dd>' + F.sFit.toFixed(6) + '</dd><dt>いま使っている縮尺</dt><dd>' + (scale ? F.s.toFixed(6) + "（補正中）" : "1（固定）") + '</dd></dl>';
  if (g.ok.length >= 3) {
    const wf = Math.max(...F.rf);
    h += '<div class="figwrap" style="margin-top:10px"><table class="tbl"><thead><tr><th>基準点</th><th class="n">縮尺 1</th><th></th><th class="n">縮尺補正後</th><th></th></tr></thead><tbody>' +
      g.ok.map((p, k) => '<tr><td class="nm">' + esc(p.n) + '</td><td class="n">' + F.r1[k].toFixed(3) + '</td><td>' + rk(F.r1[k]) + '</td><td class="n">' + F.rf[k].toFixed(3) + '</td><td>' + rk(F.rf[k]) + '</td></tr>').join("") + '</tbody></table></div>';
    let t, c;
    if (worst <= 0.020) { t = "縮尺補正は不要です"; c = "縮尺 1 のままで許容内（20mm以内）に収まっています。"; }
    else if (wf <= 0.020) { t = "縮尺補正で合わせられそうです"; c = "縮尺を合わせると、すべての点が許容内（20mm以内）に収まります。"; }
    else { t = "縮尺補正でも合いません"; c = "縮尺を合わせても「" + rankOf(wf).t + "」が残ります。点の取り違えや、GPS・図面の座標の打ち間違いを確認してください。"; }
    h += '<div class="judge"><b>' + t + '　' + rk(wf) + '</b>' + c + '</div>';
  } else h += '<div class="judge"><b>縮尺補正で合うかの判定</b>基準点が3点以上あると、縮尺補正で合わせられるかも判定します。</div>';
  return h;
}
function refreshGps(site) {
  const g = gpsCalc(site);
  site.gps.pairs.forEach(id => { const a = document.querySelector('[data-gr="' + id + '"]'), b = document.querySelector('[data-grk="' + id + '"]'); if (a) a.textContent = "—"; if (b) b.innerHTML = ""; });
  if (!g.F) {
    $("#gpsJudge").innerHTML = '<p class="note" style="margin-top:0">ローカルとGPSの座標がそろった基準点が2点以上になると判定します。</p>';
    $("#gpsTbl").innerHTML = ""; $("#gpsFig").innerHTML = ""; return;
  }
  g.ok.forEach((p, k) => { const a = document.querySelector('[data-gr="' + p.id + '"]'), b = document.querySelector('[data-grk="' + p.id + '"]'); if (a) a.textContent = g.F.r1[k].toFixed(3) + " m"; if (b) b.innerHTML = rk(g.F.r1[k]); });
  $("#gpsJudge").innerHTML = gpsJudgeHTML(g, site.gps.scale);
  $("#gpsTbl").innerHTML = g.tg.length ? '<div class="figwrap"><table class="tbl"><thead><tr><th>点名</th><th class="n">ローカル X / Y</th><th class="n">正規 X</th><th class="n">正規 Y</th></tr></thead><tbody>' +
    g.tg.map(t => '<tr><td class="nm">' + esc(t.n) + '</td><td class="n c2" style="color:var(--muted)">' + t.d.x.toFixed(3) + '<br>' + t.d.y.toFixed(3) + '</td><td class="n">' + f3(t.x) + '</td><td class="n">' + f3(t.y) + '</td></tr>').join("") + '</tbody></table></div>'
    : '<p class="note" style="margin-top:0">ローカル座標を持つ目標点がありません。座標タブで目標点を登録してください。</p>';
  $("#gpsFig").innerHTML = figOrEmpty(gpsPlan(g, 360, 240, 1));
}
function gpsPlan(g, W, H, k) {
  const fp = g.ok.map(p => ({ n: p.n, x: p.g.x, y: p.g.y, c: "#1D4636", shape: "sq" })).concat(g.tg.map(t => ({ n: t.n, x: t.x, y: t.y, c: "#B3271E" })));
  return planSVG(fp, [], W, H, k, "正規座標での配置図");
}

/* ---------- 画面：座標 ---------- */
const KB = { ref: '<span class="badge b-ref">基準点</span>', tgt: '<span class="badge b-tgt">目標点</span>', trv: '<span class="badge b-trv">移器点</span>', obs: '<span class="badge b-trv">放射点</span>', tmp: '<span class="badge b-tmp">仮杭</span>' };
function vPts(site) {
  const F = [["all", "すべて"], ["ref", "基準点"], ["tgt", "目標点"], ["trv", "トラバース"], ["tmp", "仮杭"]];
  const all = allPts(site);
  const pts = all.filter(p => S.ptFilter === "all" || p.k === S.ptFilter || (S.ptFilter === "trv" && p.k === "obs"));
  const xy = (x, y, cls) => x == null ? '<span class="none">—</span>' : '<span class="' + (cls || "") + '">' + x.toFixed(3) + '<br>' + y.toFixed(3) + '</span>';
  let h = '<div class="chips">' + F.map(f => '<button class="chip" data-pf="' + f[0] + '" aria-pressed="' + (S.ptFilter === f[0]) + '">' + f[1] + '</button>').join("") + '</div>';
  h += '<section class="card" style="padding-inline:8px">' + (pts.length ? '<div class="figwrap"><table class="tbl tbl--tap"><thead><tr><th>点名</th><th>種別</th><th class="n">ローカル X / Y</th><th class="n">正規 X / Y</th></tr></thead><tbody>' +
    pts.map(p => '<tr' + (p.stored ? ' data-pedit="' + p.id + '" tabindex="0"' : ' data-pinfo="' + esc(p.src) + '"') + '><td class="nm">' + esc(p.n) + '<div class="srcl">' + esc(p.src) + (p.conv ? "・変換" : "") + '</div></td><td>' + KB[p.k] + '</td><td class="n c2">' + xy(p.lx, p.ly) + '</td><td class="n c2">' + xy(p.x, p.y, p.conv ? "cv" : "") + '</td></tr>').join("") +
    '</tbody></table></div><div class="legend" style="padding-inline:4px"><span>行を押すと直せます。<span class="cvtxt">青い数字</span>はローカルから変換した正規座標</span></div>'
    : '<div class="empty"><b>点がありません</b>下のボタンで点を追加するか、Excelから貼り付けます。</div>') + '</section>';
  h += '<div class="btnrow" style="margin-bottom:12px"><button class="btn btn--pri" data-padd="1">＋ 点を追加</button><button class="btn" data-ppaste="1">Excelから貼り付け</button><button class="btn" data-pimport="1">CSV・SIMAを読み込む</button></div>';
  const common = bothPairs(site), lonly = all.filter(p => p.lx != null && p.ly != null && (p.x == null || p.y == null || p.conv)).length;
  h += '<section class="card"><div class="card__hd"><b>ローカル → 正規 まとめて変換</b></div>';
  if (common.length >= 2) {
    const Fit = fit(common, site.gps.scale), w = Math.max(...Fit.r);
    h += '<div class="verdict">' + rk(w, true) + '<p>両方の座標がある点 <b>' + common.length + ' 点</b>で合わせると、最大のずれ <b class="num">' + w.toFixed(3) + ' m</b></p></div>';
  }
  if (site.conv) h += '<p class="note" style="margin-top:0">' + fmtStamp(site.conv.at) + ' に ' + site.conv.n + ' 点で合わせて変換しています（' + (site.conv.scale ? "縮尺補正あり" : "縮尺 1") + '）。正規座標が空の点に、変換した値が入っています（青い数字）。</p>' +
    '<div class="btnrow">' + (common.length >= 2 ? '<button class="btn" data-xf="1">いまの基準点で変換し直す</button>' : '') + '<button class="btn btn--dan" data-unxf="1">変換を取り消す</button></div>';
  else if (common.length >= 2) h += '<div class="btnrow"><button class="btn btn--pri" data-xf="1">正規座標が空の ' + lonly + ' 点を変換する</button></div>';
  else h += '<p class="note" style="margin-top:0">ローカルと正規の両方の座標がある基準点が2点以上あると変換できます（GPSタブで入れた座標も使えます）。</p>';
  h += '<p class="note">仮の座標で組んだトラバースや図面の座標も、あとから基準点に正規座標を入れれば一度に変換できます。縮尺補正のオン・オフはGPSタブと共通です。</p></section>';
  h += '<p class="note">X は北、Y は東。この一覧は現場の中で共通で、トラバース・杭打ち・GPSのどれからも同じ点を使います。トラバースの点・仮杭は、それぞれの画面で直してください。</p>';
  return h;
}
function ptSheet(sh) {
  const d = sh.draft, isNew = !sh.id;
  return '<h2>' + (isNew ? "点を追加" : "点を直す") + '</h2>' +
    '<div class="fields" style="margin-top:8px"><div class="f f--wide"><label class="f__lab" for="pdN">点名</label><input class="f__in" id="pdN" data-draft="n" value="' + esc(d.n) + '" placeholder="例：A-1"></div></div>' +
    '<div class="seg seg--full" style="margin:10px 0"><button data-pkind="ref" aria-pressed="' + (d.k === "ref") + '">基準点</button><button data-pkind="tgt" aria-pressed="' + (d.k === "tgt") + '">目標点</button></div>' +
    '<h3>ローカル（図面・現地で組んだ座標）</h3><div class="fields">' + coordIn("X", "pdLx", 'data-draft="lx"', d.lx) + coordIn("Y", "pdLy", 'data-draft="ly"', d.ly) + '</div>' +
    '<h3>正規（平面直角座標・GPS）</h3><div class="fields">' + coordIn("X", "pdX", 'data-draft="x"', d.x) + coordIn("Y", "pdY", 'data-draft="y"', d.y) + '</div>' +
    '<h3>標高（なくてもよい）</h3><div class="fields">' + coordIn("H", "pdH", 'data-draft="h"', d.h) + '</div>' +
    '<p class="note">ローカルか正規の、どちらか一方だけでもかまいません。</p>' +
    '<div class="btnrow" style="margin-top:12px"><button class="btn btn--pri" data-psave="1">保存する</button>' + (isNew ? '' : '<button class="btn btn--dan" data-pdel="1">削除する</button>') + '<button class="btn" data-act="closesheet">閉じる</button></div>';
}
function pasteSheet(sh) {
  const rows = parseRows(sh.text);
  return '<h2>' + (sh.src === "貼り付け" ? "Excelから貼り付け" : "ファイルから読み込み") + '</h2>' +
    '<p class="note" style="margin-top:2px">列の順番は「点名・X・Y・（標高）」。Excelの表をコピーして、下の欄に貼り付けます。1行目の見出しや番号の列は自動で飛ばします。</p>' +
    '<textarea class="f__in pasteta" id="pasteTa" data-pastetext="1" placeholder="A-1	34.054	28.327">' + esc(sh.text) + '</textarea>' +
    '<h3>入れる先の座標</h3><div class="seg seg--full"><button data-psys="local" aria-pressed="' + (sh.sys === "local") + '">ローカル（図面）</button><button data-psys="std" aria-pressed="' + (sh.sys === "std") + '">正規（平面直角）</button></div>' +
    '<h3>新しく作る点の種別</h3><div class="seg seg--full"><button data-pskind="tgt" aria-pressed="' + (sh.k === "tgt") + '">目標点</button><button data-pskind="ref" aria-pressed="' + (sh.k === "ref") + '">基準点</button></div>' +
    '<p class="note" id="pastePrev">' + pastePreview(rows) + '</p>' +
    '<div class="btnrow" style="margin-top:12px"><button class="btn btn--pri" data-pastedo="1">取り込む</button><button class="btn" data-act="closesheet">閉じる</button></div>';
}
function pastePreview(rows) {
  if (!rows.length) return "読み取れる行がまだありません。";
  return rows.length + " 点を読み取りました（" + rows.slice(0, 3).map(r => esc(r.n)).join("、") + (rows.length > 3 ? " ほか" : "") + "）。同じ名前の点がすでにあれば、座標を上書きします。";
}
function parseRows(text) {
  const out = [];
  String(text || "").split(/\r?\n/).forEach(line => {
    let c = line.split(/\t|,/).map(s => s.trim().replace(/^"(.*)"$/, "$1").trim());
    while (c.length && c[c.length - 1] === "") c.pop();
    if (c.length >= 4 && num(c[0]) != null && num(c[1]) == null && num(c[2]) != null && num(c[3]) != null) c = c.slice(1);   // 番号の列を飛ばす
    if (c.length < 3 || !c[0] || num(c[1]) == null || num(c[2]) == null) return;
    out.push({ n: c[0], x: c[1], y: c[2], h: c[3] && num(c[3]) != null ? c[3] : "" });
  });
  return out;
}
function doPaste(site, sh) {
  const rows = parseRows(sh.text);
  if (!rows.length) { toast("読み取れる行がありません"); return false; }
  let add = 0, upd = 0;
  rows.forEach(r => {
    let p = site.points.find(q => q.n.trim() === r.n);
    if (p) upd++; else { p = newPoint({ n: r.n, k: sh.k, src: sh.src }); site.points.push(p); add++; }
    if (sh.sys === "local") { p.lx = r.x; p.ly = r.y; } else { p.x = r.x; p.y = r.y; }
    if (r.h) p.h = r.h;
  });
  toast("取り込みました（新規 " + add + " 点・上書き " + upd + " 点）");
  return true;
}
async function importPointsFile(file) {
  const buf = await file.arrayBuffer();
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch (e) { text = new TextDecoder("shift_jis").decode(buf); }
  text = text.replace(/^\uFEFF/, "");
  if (/^\s*\{/.test(text)) { let d = null; try { d = JSON.parse(text); } catch (e) {} if (d && d.app === "sokuryo-kanri" && d.kind === "points") { importPack(d); return; } toast("このファイルは読み込めません"); return; }
  let rows = [], src = "CSV";
  if (/^\s*A01,/m.test(text)) {
    src = "SIMA";
    text.split(/\r?\n/).forEach(l => { const c = l.split(","); if (c[0].trim() === "A01" && num(c[3]) != null && num(c[4]) != null) rows.push([c[2].trim(), c[3].trim(), c[4].trim(), (c[5] || "").trim()].join("\t")); });
    text = rows.join("\n");
  }
  S.sheet = { kind: "paste", text, sys: src === "SIMA" ? "std" : "local", k: "tgt", src };
  render(true);
}

/* ---------- SIMA（座標データ。Shift_JIS で書き出す） ---------- */
let SJIS_MAP = null;
function sjisMap() {
  if (SJIS_MAP) return SJIS_MAP;
  SJIS_MAP = new Map();
  const dec = new TextDecoder("shift_jis"), b = new Uint8Array(2);
  const lead = []; for (let i = 0x81; i <= 0x9F; i++) lead.push(i); for (let i = 0xE0; i <= 0xFC; i++) lead.push(i);
  for (const l of lead) for (let t = 0x40; t <= 0xFC; t++) {
    if (t === 0x7F) continue;
    b[0] = l; b[1] = t;
    const ch = dec.decode(b);
    if (ch.length === 1 && ch !== "\uFFFD" && !SJIS_MAP.has(ch)) SJIS_MAP.set(ch, (l << 8) | t);
  }
  return SJIS_MAP;
}
function toSJIS(s) {
  const m = sjisMap(), out = [];
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c >= 0xFF61 && c <= 0xFF9F) out.push(c - 0xFF61 + 0xA1);
    else { const v = m.get(ch); if (v != null) out.push(v >> 8, v & 255); else out.push(0x3F); }
  }
  return new Uint8Array(out);
}
function simaBlob(title, list) {
  const clean = v => String(v).replace(/[,\r\n]/g, " ").trim();
  const lines = ["G00,01," + clean(title) + ",", "Z00,座標ﾃﾞｰﾀ,,", "A00,"];
  list.forEach((p, i) => lines.push("A01," + (i + 1) + "," + clean(p.n) + "," + p.x.toFixed(3) + "," + p.y.toFixed(3) + "," + (p.h != null ? p.h.toFixed(3) : "") + ","));
  lines.push("A99,");
  return new Blob([toSJIS(lines.join("\r\n") + "\r\n")], { type: "application/octet-stream" });
}

/* ---------- 汎用：CSV・PDF ---------- */
function csvBlob(head, rows) {
  const q = v => { const s = String(v ?? ""); return /^-?\d+(\.\d+)?$/.test(s) ? s : '"' + s.replace(/"/g, '""') + '"'; };
  return new Blob(["﻿" + [head.map(q).join(",")].concat(rows.map(r => r.map(q).join(","))).join("\r\n")], { type: "text/csv;charset=utf-8" });
}
/* 表のページ＋図のページ。rows: {kind:"g", text} または {kind:"r", 列キー: 文字, tint, red} */
async function reportPdf(s, meta, title, cols, rows, opt) {
  opt = opt || {};
  const W = 1240, H = 1754, M = 76, TOP = M + 128, TH = 48, RH = 40, FOOT = 90;
  cols = cols.map(c => Object.assign({ w: 1 }, c));
  const tw = cols.reduce((a, c) => a + c.w, 0);
  let x = M; cols.forEach(c => { c.x = x; c.px = (W - 2 * M) * c.w / tw; x += c.px; });
  const per = Math.floor((H - M - FOOT - TOP - TH) / RH), chunks = [];
  for (let i = 0; i < rows.length; i += per) chunks.push(rows.slice(i, i + per));
  if (!chunks.length) chunks.push([]);
  const figs = (opt.figs || []).filter(f => f && f.svg);
  const total = chunks.length + figs.length, pages = [];
  for (let p = 0; p < chunks.length; p++) {
    const { cv, ctx } = newPage();
    pdfHead(ctx, s, meta, title, M, W);
    let y = TOP;
    ctx.fillStyle = "#E8EDEA"; ctx.fillRect(M, y, W - 2 * M, TH);
    ctx.fillStyle = "#000"; ctx.font = "700 18px " + SANS; ctx.textAlign = "center";
    cols.forEach(c => ctx.fillText(fitText(ctx, c.t, c.px - 8), c.x + c.px / 2, y + TH / 2));
    const y0 = y; y += TH;
    ctx.strokeStyle = "#000"; ctx.lineWidth = 1;
    chunks[p].forEach(r => {
      if (r.kind === "g") {
        ctx.fillStyle = "#DCE5E0"; ctx.fillRect(M, y, W - 2 * M, RH);
        ctx.fillStyle = "#000"; ctx.font = "700 19px " + SANS; ctx.textAlign = "left";
        ctx.fillText(fitText(ctx, r.text, W - 2 * M - 24), M + 12, y + RH / 2);
      } else {
        if (r.tint) { ctx.fillStyle = r.tint; ctx.fillRect(M, y, W - 2 * M, RH); }
        cols.forEach(c => {
          const v = r[c.k] ?? "";
          ctx.fillStyle = r.red && c.k === cols[0].k ? "#B3271E" : "#000";
          if (c.al === "l") { ctx.font = (c === cols[0] ? "700 " : "400 ") + "20px " + SANS; ctx.textAlign = "left"; ctx.fillText(fitText(ctx, v, c.px - 16), c.x + 8, y + RH / 2); }
          else { ctx.font = "500 20px " + MONO; ctx.textAlign = "right"; ctx.fillText(fitText(ctx, v, c.px - 16), c.x + c.px - 8, y + RH / 2); }
        });
        cols.slice(1).forEach(c => { ctx.beginPath(); ctx.moveTo(c.x, y); ctx.lineTo(c.x, y + RH); ctx.stroke(); });
      }
      ctx.beginPath(); ctx.moveTo(M, y + RH); ctx.lineTo(W - M, y + RH); ctx.stroke();
      y += RH;
    });
    ctx.lineWidth = 1.6; ctx.strokeRect(M, y0, W - 2 * M, y - y0);
    ctx.lineWidth = 1; ctx.beginPath(); cols.slice(1).forEach(c => { ctx.moveTo(c.x, y0); ctx.lineTo(c.x, y0 + TH); }); ctx.moveTo(M, y0 + TH); ctx.lineTo(W - M, y0 + TH); ctx.stroke();
    pdfFoot(ctx, opt.note || "", p + 1, total, M, W, H);
    pages.push(await toJpeg(cv));
  }
  for (let i = 0; i < figs.length; i++) {
    const f = figs[i], { cv, ctx } = newPage();
    pdfHead(ctx, s, meta, f.title, M, W);
    const fw = W - 2 * M, fh = f.h || 1100;
    try { const img = await svgImage(f.svg); ctx.drawImage(img, M, TOP, fw, fh); }
    catch (e) { ctx.font = "400 22px " + SANS; ctx.fillStyle = "#B3271E"; ctx.textAlign = "left"; ctx.fillText("この端末では図を描けませんでした。", M, TOP + 40); }
    ctx.strokeStyle = "#000"; ctx.lineWidth = 1.2; ctx.strokeRect(M, TOP, fw, fh);
    if (f.legend) { ctx.font = "400 18px " + SANS; ctx.fillStyle = "#333"; ctx.textAlign = "left"; ctx.fillText(f.legend, M, TOP + fh + 30); }
    pdfFoot(ctx, f.note || "", chunks.length + i + 1, total, M, W, H);
    pages.push(await toJpeg(cv));
  }
  return makePdf(pages);
}
const FIG_W = 1088;

/* ---------- 出力：トラバース ---------- */
function travTable(site) {
  const t = travCalc(site), rows = [];
  let lastAt = null;
  site.trav.rows.forEach((r, i) => {
    const o = t.rows[i];
    if (o.at !== lastAt) { rows.push({ kind: "g", text: "器械点 " + (o.at || "—") + "　　後視 " + (o.back || "—") }); lastAt = o.at; }
    rows.push({ kind: "r", n: r.name, type: r.type === "move" ? "移器" : "放射", ang: o.ang != null ? dms(o.ang) : r.ang, d: o.d != null ? o.d.toFixed(3) : r.dist, al: dms(o.alpha), x: o.x != null ? o.x.toFixed(3) : "", y: o.y != null ? o.y.toFixed(3) : "", tint: r.type === "move" ? "#F6EDEC" : null, red: r.type === "move" });
  });
  return { t, rows };
}
async function travPdf(site) {
  const T = site.trav, { t, rows } = travTable(site);
  const startTxt = T.mode === "local" ? "出発：仮の座標（" + T.local.ih + " X=" + T.local.x + " Y=" + T.local.y + "、後視 " + T.local.bs + " の方向角 " + dms(parseAng(T.local.az).v) + "）" : "出発：座標リストの点（" + SYSN[T.sys] + "の座標）";
  const cols = [{ k: "n", t: "視準点", w: 1.4, al: "l" }, { k: "type", t: "種別", w: 0.8, al: "l" }, { k: "ang", t: "水平角", w: 1.3 }, { k: "d", t: "水平距離", w: 1.1 }, { k: "al", t: "方向角", w: 1.3 }, { k: "x", t: "X", w: 1.3 }, { k: "y", t: "Y", w: 1.3 }];
  const svg = travPlan(site, t, FIG_W, 1100, 2.6);
  return reportPdf(site, T, "トラバース観測簿", cols, [{ kind: "g", text: startTxt }].concat(rows), {
    note: "開放トラバース（閉合差の計算・補正なし）。水平角は後視を 0° にした右回り。X は北、Y は東。",
    figs: [{ title: "トラバース 配置図", svg, legend: "■ 出発の点　▲ 移器点　● 放射点　（X が北＝上）" }]
  });
}
function travCsv(site) {
  const { t } = travTable(site);
  return csvBlob(["器械点", "後視点", "視準点", "種別", "水平角", "水平角(度)", "水平距離", "方向角", "X", "Y", "座標"],
    site.trav.rows.map((r, i) => { const o = t.rows[i]; return [o.at || "", o.back || "", r.name, r.type === "move" ? "移器" : "放射", o.ang != null ? dms(o.ang) : r.ang, o.ang != null ? o.ang.toFixed(6) : "", o.d != null ? o.d.toFixed(3) : r.dist, o.alpha != null ? dms(o.alpha) : "", o.x != null ? o.x.toFixed(3) : "", o.y != null ? o.y.toFixed(3) : "", t.sys === "std" ? "正規" : "ローカル"]; }));
}

/* ---------- 出力：杭打ち ---------- */
function stakeTable(site) {
  const K = site.stake, core = corePts(site), sc = stakeCalc(site, core), cs = sc.setups[K.cur], cur = K.setups[K.cur], rows = [];
  rows.push({ kind: "g", text: "据え付け " + (K.cur + 1) + "（最新）　器械点 " + (cur.ih || "—") + "　後視 " + (cur.bs || "—") + "　" + SYSN[K.sys] + "の座標" });
  stakeTargets(site, core).forEach(p => {
    const ang = cs.ok ? norm360(dirAng(cs.ih, p) - cs.back) : null, d = cs.ih ? dist2(cs.ih, p) : null;
    rows.push({ kind: "r", n: p.n, type: "目標点", x: p.x.toFixed(3), y: p.y.toFixed(3), ang: dms(ang), d: f3(d), done: K.done[p.n] ? "済" : "" });
  });
  K.setups.forEach((s, i) => {
    if (!s.obs.length) return;
    rows.push({ kind: "g", text: "仮杭（据え付け " + (i + 1) + "：器械点 " + (s.ih || "—") + "　後視 " + (s.bs || "—") + "）" });
    s.obs.forEach((o, j) => { const r = sc.setups[i].obs[j]; rows.push({ kind: "r", n: o.name, type: "仮杭", x: f3(r.x), y: f3(r.y), ang: r.a != null ? dms(r.a) : o.ang, d: r.d != null ? r.d.toFixed(3) : o.dist, done: K.setups[i + 1] && K.setups[i + 1].ih === o.name ? "盛替" : "", tint: "#FBF3E4" }); });
  });
  return { core, sc, rows };
}
async function stakePdf(site) {
  const { core, sc, rows } = stakeTable(site);
  const cols = [{ k: "n", t: "点名", w: 1.4, al: "l" }, { k: "type", t: "種別", w: 0.8, al: "l" }, { k: "x", t: "X", w: 1.3 }, { k: "y", t: "Y", w: 1.3 }, { k: "ang", t: "水平角", w: 1.3 }, { k: "d", t: "距離", w: 1.1 }, { k: "done", t: "打設", w: 0.7, al: "l" }];
  return reportPdf(site, site.stake, "杭打ち一覧（逆トラバース）", cols, rows, {
    note: "水平角は後視を 0° にした右回り。仮杭の水平角・距離は観測値。X は北、Y は東。",
    figs: [{ title: "杭打ち 配置図", svg: stakePlan(site, core, sc, FIG_W, 1100, 2.6), legend: "▲ 器械点　■ 後視点　◆ 仮杭　○ 未打設　● 打設済　（X が北＝上）" }]
  });
}
function stakeCsv(site) {
  const { rows } = stakeTable(site);
  let grp = "";
  const out = [];
  rows.forEach(r => { if (r.kind === "g") grp = r.text; else out.push([grp, r.n, r.type, r.x, r.y, r.ang, r.d, r.done]); });
  return csvBlob(["区分", "点名", "種別", "X", "Y", "水平角", "距離", "打設"], out);
}

/* ---------- 出力：GPS ---------- */
async function gpsPdf(site) {
  const g = gpsCalc(site);
  if (!g.F) throw new Error("基準点が2点以上そろっていません");
  const F = g.F, rows = [];
  rows.push({ kind: "g", text: "回転角 " + dms(F.th) + "　縮尺係数（合わせた場合）" + F.sFit.toFixed(6) + "　使った縮尺 " + (site.gps.scale ? F.s.toFixed(6) : "1（固定）") });
  rows.push({ kind: "g", text: "基準点（ずれは縮尺 1 のまま。判定：良好〜10mm／許容〜20mm／精度注意〜100mm／要確認〜1m／危険）" });
  g.ok.forEach((p, k) => rows.push({ kind: "r", n: p.n, lx: p.d.x.toFixed(3), ly: p.d.y.toFixed(3), x: p.g.x.toFixed(3), y: p.g.y.toFixed(3), r: F.r1[k].toFixed(3), j: rankOf(F.r1[k]).t + (g.ok.length >= 3 ? "→" + rankOf(F.rf[k]).t : "") }));
  rows.push({ kind: "g", text: "目標点（ローカル → 正規）" });
  g.tg.forEach(t => rows.push({ kind: "r", n: t.n, lx: t.d.x.toFixed(3), ly: t.d.y.toFixed(3), x: t.x.toFixed(3), y: t.y.toFixed(3), r: "", j: "" }));
  const cols = [{ k: "n", t: "点名", w: 1.3, al: "l" }, { k: "lx", t: "ローカル X", w: 1.2 }, { k: "ly", t: "ローカル Y", w: 1.2 }, { k: "x", t: "正規 X", w: 1.3 }, { k: "y", t: "正規 Y", w: 1.3 }, { k: "r", t: "ずれ", w: 0.9 }, { k: "j", t: g.ok.length >= 3 ? "判定→補正後" : "判定", w: 1.6, al: "l" }];
  return reportPdf(site, site.gps, "GPS 座標変換記録", cols, rows, {
    note: "ヘルマート変換（回転・平行移動" + (site.gps.scale ? "・縮尺" : "") + "）。基準点の正規座標はGPSの観測値。",
    figs: [{ title: "GPS 変換後の配置図", svg: gpsPlan(g, FIG_W, 1100, 2.6), legend: "■ 基準点（GPS）　● 目標点（変換後）　（X が北＝上）" }]
  });
}
function gpsCsv(site) {
  const g = gpsCalc(site);
  if (!g.F) throw new Error("基準点が2点以上そろっていません");
  const rows = g.ok.map((p, k) => ["基準点", p.n, p.d.x.toFixed(3), p.d.y.toFixed(3), p.g.x.toFixed(3), p.g.y.toFixed(3), g.F.r1[k].toFixed(3), rankOf(g.F.r1[k]).t])
    .concat(g.tg.map(t => ["目標点", t.n, t.d.x.toFixed(3), t.d.y.toFixed(3), t.x.toFixed(3), t.y.toFixed(3), "", ""]));
  return csvBlob(["区分", "点名", "ローカルX", "ローカルY", "正規X", "正規Y", "ずれ", "判定"], rows);
}
function gpsSima(site) {
  const g = gpsCalc(site);
  if (!g.F) throw new Error("基準点が2点以上そろっていません");
  const list = g.ok.map(p => ({ n: p.n, x: p.g.x, y: p.g.y, h: null })).concat(g.tg.map(t => ({ n: t.n, x: t.x, y: t.y, h: t.h })));
  return simaBlob(site.name, list);
}

/* ---------- 出力：座標 ---------- */
function ptsSima(site, sys) {
  const list = allPts(site).map(p => { const c = co(p, sys); return c ? { n: p.n, x: c.x, y: c.y, h: p.h } : null; }).filter(Boolean);
  if (!list.length) throw new Error(SYSN[sys] + "の座標を持つ点がありません");
  return simaBlob(site.name, list);
}
function ptsCsv(site) {
  const kn = { ref: "基準点", tgt: "目標点", trv: "移器点", obs: "放射点", tmp: "仮杭" };
  return csvBlob(["点名", "種別", "ローカルX", "ローカルY", "正規X", "正規Y", "標高", "入れ方"],
    allPts(site).map(p => [p.n, kn[p.k], p.lx != null ? p.lx.toFixed(3) : "", p.ly != null ? p.ly.toFixed(3) : "", p.x != null ? p.x.toFixed(3) : "", p.y != null ? p.y.toFixed(3) : "", p.h != null ? p.h.toFixed(3) : "", p.src + (p.conv ? "・変換" : "")]));
}

/* ---------- app.js から呼ぶ入口 ---------- */
function geoCtx(site) {
  if (S.tab === "trav") {
    const t = travCalc(site);
    return '<span class="ctx__lab">器械点</span><span class="ctx__chip" id="cIP">' + esc(t.cur ? t.cur.n : "—") + '</span><span class="ctx__lab">後視</span><span class="ctx__chip ctx__chip--g" id="cBP">' + esc(t.cur ? t.backName : "—") + '</span><span class="ctx__chip ctx__chip--o">' + (site.trav.mode === "local" ? "仮の座標" : SYSN[site.trav.sys]) + '</span>';
  }
  if (S.tab === "stake") {
    const K = site.stake, s = K.setups[K.cur];
    return '<span class="ctx__lab">据え付け</span><span class="ctx__chip ctx__chip--o">' + (K.cur + 1) + '</span><span class="ctx__lab">器械点</span><span class="ctx__chip">' + esc(s.ih || "—") + '</span><span class="ctx__lab">後視 0°</span><span class="ctx__chip ctx__chip--g">' + esc(s.bs || "—") + '</span>';
  }
  if (S.tab === "gps") return '<span class="ctx__lab">ローカル → 正規</span><span class="ctx__txt">' + (site.gps.scale ? "縮尺補正あり" : "縮尺 1 固定") + '</span>';
  if (S.tab === "pts") return '<span class="ctx__lab">現場の点</span><span class="ctx__val">' + allPts(site).length + '</span><span class="ctx__unit">点</span>';
  return "";
}
function geoRender(site, sc) {
  if (S.tab === "trav") { sc.innerHTML = vTrav(site); refreshTrav(site); }
  else if (S.tab === "stake") { sc.innerHTML = vStake(site); refreshStake(site); }
  else if (S.tab === "gps") { sc.innerHTML = vGps(site); refreshGps(site); }
  else if (S.tab === "pts") sc.innerHTML = vPts(site);
}
function geoRefresh(site) {
  if (S.tab === "trav") refreshTrav(site);
  else if (S.tab === "stake") refreshStake(site);
  else if (S.tab === "gps") refreshGps(site);
}
function geoOutItems() {
  if (S.tab === "trav") return [["tpdf", "観測記録 PDF", "トラバース観測簿と配置図", "PDF"], ["tcsv", "処理用 CSV", "求めた座標と観測値", "CSV"]];
  if (S.tab === "stake") return [["spdf", "観測記録 PDF", "杭打ち一覧と配置図", "PDF"], ["scsv", "処理用 CSV", "目標点の角度・距離と仮杭", "CSV"]];
  if (S.tab === "gps") return [["gsima", "GPS用 SIMA", "基準点と目標点の正規座標", "SIM"], ["gpdf", "観測記録 PDF", "変換の記録と配置図", "PDF"], ["gcsv", "処理用 CSV", "ローカルと正規の座標", "CSV"]];
  if (S.tab === "pts") return [["psima_std", "座標 SIMA（正規）", "正規座標を持つ点", "SIM"], ["psima_local", "座標 SIMA（ローカル）", "ローカル座標を持つ点", "SIM"], ["pcsv", "座標一覧 CSV", "すべての点", "CSV"]];
  return [];
}
async function geoExport(kind, site) {
  const base = safeName(site.name), d = ymd();
  const make = {
    tpdf: async () => [await travPdf(site), base + "_トラバース観測簿_" + d + ".pdf"],
    tcsv: async () => [travCsv(site), base + "_トラバース_" + d + ".csv"],
    spdf: async () => [await stakePdf(site), base + "_杭打ち一覧_" + d + ".pdf"],
    scsv: async () => [stakeCsv(site), base + "_杭打ち_" + d + ".csv"],
    gsima: async () => [gpsSima(site), base + "_GPS用_" + d + ".sim"],
    gpdf: async () => [await gpsPdf(site), base + "_GPS変換記録_" + d + ".pdf"],
    gcsv: async () => [gpsCsv(site), base + "_GPS変換_" + d + ".csv"],
    psima_std: async () => [ptsSima(site, "std"), base + "_座標_正規_" + d + ".sim"],
    psima_local: async () => [ptsSima(site, "local"), base + "_座標_ローカル_" + d + ".sim"],
    pcsv: async () => [ptsCsv(site), base + "_座標一覧_" + d + ".csv"]
  }[kind];
  if (!make) return false;
  const isPdf = /pdf$/.test(kind);
  if (isPdf) busy(true, "PDFを作成中…");
  let r; try { r = await make(); } finally { if (isPdf) busy(false); }
  await shareFile(r[0], r[1]);
  return true;
}

/* クリック（処理したら true を返す） */
function geoClick(d, site) {
  const T = site.trav, K = site.stake, G = site.gps;
  /* トラバース */
  if (d.tmode) { T.mode = d.tmode; touch(site); render(true); return true; }
  if (d.tsys) { T.sys = d.tsys; touch(site); render(true); return true; }
  if (d.tt) { const r = T.rows[+d.tt]; if (r && r.type !== d.v) { r.type = d.v; touch(site); render(true); } return true; }
  if (d.tadd) {
    const n = T.rows.filter(r => r.type === d.tadd).length + 1;
    const r = { id: uid(), type: d.tadd, name: (d.tadd === "move" ? "T" : "r") + n, ang: "", dist: "" };
    T.rows.push(r); touch(site); render(true); focusRow(r.id); return true;
  }
  if (d.tdel) {
    const i = +d.tdel, r = T.rows[i]; if (!r) return true;
    dialog({ title: "この行を消しますか？", body: esc(r.name || "（点名なし）") + (r.type === "move" ? "（移器）。この先の点の座標も変わります。" : "（放射）"), buttons: [{ label: "消す", value: "del", kind: "dan" }, { label: "やめる", value: null }] })
      .then(x => { if (x.btn === "del") { T.rows.splice(i, 1); touch(site); render(true); } });
    return true;
  }
  /* 杭打ち */
  if (d.ssys) { K.sys = d.ssys; touch(site); render(true); return true; }
  if (d.soadd) { const total = K.setups.reduce((a, s) => a + s.obs.length, 0); K.setups[K.cur].obs.push({ id: uid(), name: "K-" + (total + 1), ang: "", dist: "" }); touch(site); render(true); return true; }
  if (d.sodel) { K.setups[K.cur].obs.splice(+d.sodel, 1); touch(site); render(true); return true; }
  if (d.mk != null) {
    const sc = stakeCalc(site, corePts(site)), o = sc.setups[K.cur].obs[+d.mk], s = K.setups[K.cur], nm = s.obs[+d.mk].name.trim();
    if (!o || o.x == null) { toast("仮杭の角度と距離を入れてください"); return true; }
    if (!nm) { toast("仮杭の名前を入れてください"); return true; }
    K.setups.push({ id: uid(), ih: nm, bs: s.ih, obs: [] }); K.cur = K.setups.length - 1; S.stakeView = "list";
    touch(site); render(); toast(nm + " に盛り替えました（後視 " + s.ih + "）"); return true;
  }
  if (d.sg) { K.cur = +d.sg; touch(site); render(true); toast("据え付け " + (K.cur + 1) + " に戻りました"); return true; }
  if (d.sundo) {
    dialog({ title: "最後の盛り替えを取り消しますか？", body: "据え付け " + K.setups.length + " を消して、1つ前の据え付けに戻ります。", buttons: [{ label: "取り消す", value: "ok", kind: "dan" }, { label: "やめる", value: null }] })
      .then(x => { if (x.btn === "ok") { K.setups.pop(); K.cur = K.setups.length - 1; touch(site); render(true); } });
    return true;
  }
  if (d.done) { K.done[d.done] = !K.done[d.done]; if (!K.done[d.done]) delete K.done[d.done]; touch(site); refreshStake(site); return true; }
  /* GPS */
  if (d.gadd) { const c = site.points.find(p => p.k === "ref" && num(p.lx) != null && num(p.ly) != null && !G.pairs.includes(p.id)); if (c) { G.pairs.push(c.id); touch(site); render(true); } else toast("追加できる基準点がありません"); return true; }
  if (d.gdel) { G.pairs.splice(+d.gdel, 1); touch(site); render(true); return true; }
  if (d.gwrite) {
    const g = gpsCalc(site); if (!g.F) { toast("基準点が2点以上そろっていません"); return true; }
    setConv(site, g.ok); touch(site); render(true);
    toast("正規座標が空の点に、変換した値を入れました"); return true;
  }
  /* 座標 */
  if (d.pf) { S.ptFilter = d.pf; render(true); return true; }
  if (d.padd) { S.sheet = { kind: "pt", id: null, draft: newPoint({ k: "tgt" }) }; render(true); return true; }
  if (d.ppaste) { S.sheet = { kind: "paste", text: "", sys: "local", k: "tgt", src: "貼り付け" }; render(true); return true; }
  if (d.pimport) { $("#fileIn2").click(); return true; }
  if (d.pkind && S.sheet) { S.sheet.draft.k = d.pkind; render(true); return true; }
  if (d.psys && S.sheet) { S.sheet.sys = d.psys; render(true); return true; }
  if (d.pskind && S.sheet) { S.sheet.k = d.pskind; render(true); return true; }
  if (d.pastedo && S.sheet) { if (doPaste(site, S.sheet)) { S.sheet = null; touch(site); render(true); } return true; }
  if (d.psave && S.sheet) {
    const dr = S.sheet.draft; dr.n = dr.n.trim();
    if (!dr.n) { toast("点名を入れてください"); return true; }
    if (site.points.some(p => p.n.trim() === dr.n && p.id !== dr.id)) { toast("同じ名前の点がもうあります"); return true; }
    for (const k of ["lx", "ly", "x", "y", "h"]) if (dr[k].trim() && num(dr[k]) == null) { toast("数字でない座標があります"); return true; }
    const i = site.points.findIndex(p => p.id === dr.id);
    if (i >= 0) site.points[i] = dr; else site.points.push(dr);
    S.sheet = null; touch(site); render(true); toast("保存しました"); return true;
  }
  if (d.pdel && S.sheet) {
    const dr = S.sheet.draft;
    dialog({ title: "この点を削除しますか？", body: esc(dr.n), buttons: [{ label: "削除する", value: "del", kind: "dan" }, { label: "やめる", value: null }] })
      .then(x => { if (x.btn === "del") { site.points = site.points.filter(p => p.id !== dr.id); site.gps.pairs = site.gps.pairs.filter(id => id !== dr.id); S.sheet = null; touch(site); render(true); } });
    return true;
  }
  if (d.xf) { const pr = bothPairs(site); if (pr.length < 2) { toast("基準点が2点以上必要です"); return true; } setConv(site, pr); touch(site); render(true); toast("正規座標が空の点に、変換した値を入れました"); return true; }
  if (d.unxf) { site.conv = null; touch(site); render(true); toast("変換を取り消しました"); return true; }
  return false;
}
/* 表の行を押したとき */
function geoRowClick(tr, site) {
  if (tr.dataset.pedit) { const p = site.points.find(q => q.id === tr.dataset.pedit); if (p) { S.sheet = { kind: "pt", id: p.id, draft: { ...p } }; render(true); } return true; }
  if (tr.dataset.pinfo) { toast(tr.dataset.pinfo === "トラバース" ? "トラバースで求めた点です。トラバースの画面で直してください" : "杭打ちの仮杭です。杭打ちの「据え付け」で直してください"); return true; }
  return false;
}
