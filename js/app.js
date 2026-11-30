/* 地質調査用測量管理アプリ
   第1段階：現場管理の骨組み＋水準（器高式）
   保存先：このスマホのブラウザ（localStorage）。キー名は他アプリと重ならない "sokuryo-kanri:" で始める。 */
"use strict";

const APP = {
  name: "地質調査用測量管理アプリ",
  short: "測量管理",
  ver: "0.4.0",               // 更新したら sw.js の VERSION も同じ値に
  key: "sokuryo-kanri:v1",
  uiKey: "sokuryo-kanri:ui"
};
const SANS = 'system-ui,-apple-system,"Hiragino Kaku Gothic ProN","Hiragino Sans","Noto Sans JP","Yu Gothic UI",Meiryo,sans-serif';
const MONO = 'ui-monospace,"SF Mono",Menlo,Consolas,"Roboto Mono",monospace';
const SANS_SVG = SANS.replace(/"/g, "'");
const MONO_SVG = MONO.replace(/"/g, "'");

/* ---------- 小道具 ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const str = (v, d = "") => typeof v === "string" ? v : (typeof v === "number" && Number.isFinite(v) ? String(v) : d);
function num(v) {
  const t = String(v ?? "").trim().replace(/^\+/, "");
  if (!t || !/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
const r3 = v => Math.round(v * 1000) / 1000;
const f3 = v => (v == null || !Number.isFinite(v)) ? "—" : v.toFixed(3);
const fin = v => { const n = num(v); return n == null ? String(v ?? "").trim() : n.toFixed(3); };
const pad2 = n => String(n).padStart(2, "0");
function today() { const d = new Date(); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
function ymd() { return today().replace(/-/g, ""); }
function fmtDay(ts) { if (!ts) return ""; const d = new Date(ts); return (d.getMonth() + 1) + "月" + d.getDate() + "日"; }
function fmtStamp(ts) { const d = new Date(ts); return d.getFullYear() + "/" + pad2(d.getMonth() + 1) + "/" + pad2(d.getDate()) + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes()); }
function fmtJDate(s) { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ""); return m ? (+m[1]) + "年" + (+m[2]) + "月" + (+m[3]) + "日" : (s || ""); }
function daysAgo(ts) { if (!ts) return null; return Math.floor((Date.now() - ts) / 86400000); }
const safeName = s => String(s || "").replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, " ").trim().slice(0, 40) || "現場";

/* ---------- 保存 ---------- */
let DB;
function blankDB() { return { app: "sokuryo-kanri", schema: 1, sites: [], lastBackup: null }; }
function newLevel(n) {
  n = n || 1;
  return { id: uid(), name: "水準" + n, date: today(), observer: "", start: { name: "BM-" + n, gh: "", bs: "" }, rows: [], opts: { dist: false, note: true } };
}
function newSite(name) {
  const t = Date.now();
  return { id: uid(), name, created: t, updated: t, lastBackup: null, levels: [newLevel(1)], lv: 0, trav: newTrav(), stake: newStake(), gps: newGps(), points: [], conv: null };
}
function normLevel(L, i) {
  L = L && typeof L === "object" ? L : {};
  const d = newLevel((i || 0) + 1), s = L.start || {}, o = L.opts || {};
  const rows = Array.isArray(L.rows) ? L.rows.filter(r => r && typeof r === "object").map(r => ({
    id: str(r.id) || uid(), type: r.type === "TP" ? "TP" : "IS", name: str(r.name),
    is: str(r.is), fs: str(r.fs), bs: str(r.bs), sd: str(r.sd), d: str(r.d), note: str(r.note)
  })) : [];
  /* 0.1.0 の「追加距離（累加）」を「区間距離（前の点から）」に置き換える。既知点を 0 m とみなす */
  if (rows.some(r => r.d.trim()) && !rows.some(r => r.sd.trim())) {
    let prev = 0;
    rows.forEach(r => { const v = num(r.d); if (v != null) { r.sd = String(r3(v - prev)); prev = v; } });
  }
  rows.forEach(r => delete r.d);
  return {
    id: str(L.id) || uid(), name: str(L.name).trim() || d.name,
    date: str(L.date, d.date), observer: str(L.observer),
    start: { name: str(s.name, "BM-1"), gh: str(s.gh), bs: str(s.bs) },
    rows,
    opts: { dist: typeof o.dist === "boolean" ? o.dist : d.opts.dist, note: o.note !== false }
  };
}
function normSite(s) {
  s = s && typeof s === "object" ? s : {};
  return {
    id: str(s.id) || uid(), name: str(s.name).trim() || "無題の現場",
    created: +s.created || Date.now(), updated: +s.updated || Date.now(), lastBackup: +s.lastBackup || null,
    levels: Array.isArray(s.levels) && s.levels.length ? s.levels.map(normLevel) : [normLevel(s.level, 0)],
    lv: Math.max(0, +s.lv || 0),
    trav: normTrav(s.trav), stake: normStake(s.stake), gps: normGps(s.gps),
    points: normPoints(s.points), conv: normConv(s.conv)
  };
}
function load() {
  let d = null;
  try { const raw = localStorage.getItem(APP.key); if (raw) d = JSON.parse(raw); } catch (e) { d = null; }
  DB = blankDB();
  if (d && Array.isArray(d.sites)) { DB.sites = d.sites.map(normSite); DB.lastBackup = +d.lastBackup || null; }
}
let saveT = null;
function writeNow() {
  clearTimeout(saveT); saveT = null;
  try { localStorage.setItem(APP.key, JSON.stringify(DB)); }
  catch (e) { toast("保存できませんでした。空き容量やブラウザの設定を確認してください"); }
}
function save() { clearTimeout(saveT); saveT = setTimeout(writeNow, 300); }
function flush() { if (saveT) writeNow(); }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
window.addEventListener("pagehide", flush);
function touch(site) { site.updated = Date.now(); save(); }
function askPersist() {
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) {}
}

/* ---------- 画面の状態 ---------- */
const S = { view: "home", home: "list", siteId: null, tab: "level", levelView: "book", travView: "obs", stakeView: "list", ptFilter: "all", sheet: null };
function saveUI() {
  try { localStorage.setItem(APP.uiKey, JSON.stringify({ siteId: S.view === "site" ? S.siteId : null, tab: S.tab, levelView: S.levelView, travView: S.travView, stakeView: S.stakeView })); } catch (e) {}
}
function loadUI() {
  try { const u = JSON.parse(localStorage.getItem(APP.uiKey) || "null"); if (u) { ["tab", "levelView", "travView", "stakeView"].forEach(k => { if (typeof u[k] === "string") S[k] = u[k]; }); return u; } } catch (e) {}
  return null;
}
const site = () => DB.sites.find(s => s.id === S.siteId) || null;
/* いま開いている水準の路線（1つの現場に複数持てる） */
function curLevel(s) { if (s.lv >= s.levels.length) s.lv = s.levels.length - 1; return s.levels[s.lv]; }

/* ---------- 水準の計算（器高式） ---------- */
function levCalc(L) {
  const rows = [], bands = [];
  let ih = null, no = 1;
  const g0 = num(L.start.gh), b0 = num(L.start.bs);
  if (g0 != null && b0 != null) ih = r3(g0 + b0);
  bands.push({ no: 1, ih, pending: b0 == null });
  for (const r of L.rows) {
    if (r.type === "IS") {
      const v = num(r.is);
      rows.push({ gh: (ih != null && v != null) ? r3(ih - v) : null, ih: null });
    } else {
      const f = num(r.fs), b = num(r.bs);
      const gh = (ih != null && f != null) ? r3(ih - f) : null;
      ih = (gh != null && b != null) ? r3(gh + b) : null;
      no++;
      rows.push({ gh, ih });
      bands.push({ no, ih, pending: b == null });
    }
  }
  let cur = bands[0];
  for (const b of bands) if (b.ih != null) cur = b;
  return { rows, bands, cur, g0 };
}
/* 区間距離を足し上げた距離（既知点＝0 m）。どこかで区間距離が抜けると、その先は求めない */
function chainages(L) {
  let cum = 0, ok = true;
  return L.rows.map(r => { const sd = num(r.sd); if (sd == null) ok = false; else if (ok) cum = r3(cum + sd); return ok ? cum : null; });
}
/* 断面図に描く点：既知点＋地盤高の出た点。全点に区間距離があれば実距離、なければ観測順に等間隔 */
function profileData(L) {
  const c = levCalc(L), ch = chainages(L), pts = [];
  if (c.g0 != null) pts.push({ n: L.start.name || "既知点", gh: c.g0, kind: "bm", ch: 0 });
  L.rows.forEach((r, i) => { if (c.rows[i].gh != null) pts.push({ n: r.name || "—", gh: c.rows[i].gh, kind: r.type === "TP" ? "tp" : "is", ch: ch[i] }); });
  const dist = L.opts.dist && pts.length >= 2 && pts.every(p => p.ch != null);
  const partial = L.opts.dist && !dist && L.rows.some(r => r.sd.trim());
  pts.forEach((p, i) => p.x = dist ? p.ch : i);
  return { pts, dist, partial };
}
/* 野帳の表（画面のPDF・CSV共通） */
function bookRows(L, c) {
  const out = [], ch = chainages(L);
  out.push({ kind: "g", no: c.bands[0].no, ih: c.bands[0].ih });
  out.push({ kind: "r", name: L.start.name, d: "", ch: 0, bs: fin(L.start.bs), is: "", fs: "", ih: c.bands[0].ih, gh: c.g0, note: "既知点", tp: false, no: 1 });
  let bi = 0;
  L.rows.forEach((r, i) => {
    const g = c.rows[i].gh;
    if (r.type === "IS") {
      out.push({ kind: "r", name: r.name, d: r.sd.trim(), ch: ch[i], bs: "", is: fin(r.is), fs: "", ih: null, gh: g, note: r.note, tp: false, no: c.bands[bi].no });
    } else {
      bi++;
      const nb = c.bands[bi];
      out.push({ kind: "r", name: r.name, d: r.sd.trim(), ch: ch[i], bs: fin(r.bs), is: "", fs: fin(r.fs), ih: nb.ih, gh: g, note: r.note, tp: true, no: c.bands[bi - 1].no });
      if (i < L.rows.length - 1) out.push({ kind: "g", no: nb.no, ih: nb.ih });
    }
  });
  return out;
}

/* ---------- 縦断面図（SVG。画面とPDFで共通） ---------- */
/* 縦断面図（SVG。画面とPDFで共通）。secs: [{ name, pd }]
   路線ごとに横へ区切って並べる（線はそこで途切れる）。標高の目盛りは全路線で共通 */
function profileMulti(secs, W, H, k, fixedW) {
  secs = secs.filter(x => x.pd.pts.length);
  const multi = secs.length > 1, all = [].concat(...secs.map(x => x.pd.pts));
  const L = 48 * k, R = 16 * k, P = 20 * k, GAP = multi ? 34 * k : 0;
  const inner = W - L - R - 2 * P - GAP * (secs.length - 1);
  const wts = secs.map(x => Math.max(x.pd.pts.length - 1, 1)), wsum = wts.reduce((a, b) => a + b, 0);
  let cx = L + P;
  const lay = secs.map((x, i) => { const o = { x, x0: cx, w: inner * wts[i] / wsum }; cx += o.w + GAP; return o; });
  const items = [];
  lay.forEach(o => {
    const xs = o.x.pd.pts.map(p => p.x), mn = Math.min(...xs), span = Math.max(...xs) - mn;
    o.mn = mn; o.span = span;
    o.x.pd.pts.forEach(p => items.push({ p, X: span > 0 ? o.x0 + (p.x - mn) / span * o.w : o.x0 + o.w / 2, o }));
  });
  /* 同じ位置の点（距離 0 など）はまとめて名前を並べる */
  const groups = [];
  items.forEach(it => { const g0 = groups[groups.length - 1]; if (g0 && g0[0].o === it.o && Math.abs(g0[0].X - it.X) < 0.01) g0.push(it); else groups.push([it]); });
  const minGap = groups.reduce((m, g, i) => i && groups[i - 1][0].o === g[0].o ? Math.min(m, g[0].X - groups[i - 1][0].X) : m, Infinity);
  const rot = minGap < 36 * k, anyDist = secs.some(x => x.pd.dist);
  const T = (rot ? 54 : 34) * k + (multi ? 18 * k : 0), B = (rot ? (anyDist ? 86 : 64) : (anyDist ? 44 : 30)) * k;
  let hMin = Math.min(...all.map(p => p.gh)), hMax = Math.max(...all.map(p => p.gh));
  const rng = hMax - hMin;
  const step = rng > 20 ? 5 : rng > 8 ? 2 : rng > 4 ? 1 : rng > 1.5 ? 0.5 : 0.2;
  hMin = Math.floor(hMin / step) * step - step; hMax = Math.ceil(hMax / step) * step + step;
  const sy = h => T + (hMax - h) / (hMax - hMin) * (H - T - B);
  const fs = v => (v * k).toFixed(1);
  let g = '<svg xmlns="http://www.w3.org/2000/svg" class="fig" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '"' + (fixedW ? ' style="width:' + W + 'px;max-width:none"' : '') + ' font-family="' + SANS_SVG + '" role="img" aria-label="水準の縦断面図">';
  g += '<rect width="' + W + '" height="' + H + '" fill="#ffffff"/>';
  const dec = step < 1 ? 1 : 0;
  for (let h = hMin; h <= hMax + 1e-9; h += step) {
    const y = sy(h);
    g += '<line x1="' + L + '" y1="' + y + '" x2="' + (W - R) + '" y2="' + y + '" stroke="#E4EBE6" stroke-width="' + k + '"/>';
    g += '<text x="' + (L - 5 * k) + '" y="' + (y + 3.5 * k) + '" text-anchor="end" font-size="' + fs(9.5) + '" fill="#55665E" font-family="' + MONO_SVG + '">' + h.toFixed(dec) + '</text>';
  }
  g += '<line x1="' + L + '" y1="' + (H - B) + '" x2="' + (W - R) + '" y2="' + (H - B) + '" stroke="#55665E" stroke-width="' + k + '"/>';
  lay.forEach((o, i) => {
    const its = items.filter(it => it.o === o);
    if (its.length > 1) {
      const line = its.map(it => it.X + "," + sy(it.p.gh)).join(" ");
      g += '<polygon points="' + its[0].X + ',' + (H - B) + ' ' + line + ' ' + its[its.length - 1].X + ',' + (H - B) + '" fill="#E9F1EC"/>';
      g += '<polyline points="' + line + '" fill="none" stroke="#1D4636" stroke-width="' + (2 * k) + '"/>';
    }
    if (multi) {
      g += '<text x="' + (o.x0 + o.w / 2) + '" y="' + (30 * k) + '" text-anchor="middle" font-size="' + fs(10.5) + '" font-weight="700" fill="#1D4636">' + esc(o.x.name) + '</text>';
      if (i < lay.length - 1) { const dx = o.x0 + o.w + GAP / 2; g += '<line x1="' + dx + '" y1="' + (22 * k) + '" x2="' + dx + '" y2="' + (H - B) + '" stroke="#9CBBAC" stroke-width="' + k + '" stroke-dasharray="' + (4 * k) + ' ' + (3 * k) + '"/>'; }
    }
  });
  const colOf = p => p.kind === "tp" ? "#B3271E" : p.kind === "bm" ? "#10201A" : "#1D4636";
  groups.forEach((gr, gi) => {
    const x = gr[0].X, n = gr.length, dist = gr[0].o.x.pd.dist;
    const last = gi === groups.length - 1 || groups[gi + 1][0].o !== gr[0].o;
    const left = last && gr[0].o.x.pd.pts.length > 1;
    const names = gr.map(it => it.p.n).join("／"), sub = dist ? ' ' + gr[0].p.ch + 'm' : '';
    const ly = {};
    if (n > 1) {
      let lastY = -Infinity;
      gr.map((it, j) => ({ j, y: sy(it.p.gh) + 3.5 * k })).sort((a, b) => a.y - b.y).forEach(o => { const y = Math.max(o.y, lastY + 12 * k); ly[o.j] = y; lastY = y; });
    }
    gr.forEach((it, j) => {
      const p = it.p, y = sy(p.gh), col = colOf(p), val = p.gh.toFixed(3);
      g += '<line x1="' + x + '" y1="' + y + '" x2="' + x + '" y2="' + (H - B) + '" stroke="' + col + '" stroke-width="' + (0.8 * k) + '" stroke-dasharray="' + (2 * k) + ' ' + (2 * k) + '"/>';
      if (p.kind === "bm") g += '<rect x="' + (x - 4.2 * k) + '" y="' + (y - 4.2 * k) + '" width="' + (8.4 * k) + '" height="' + (8.4 * k) + '" fill="' + col + '"/>';
      else g += '<circle cx="' + x + '" cy="' + y + '" r="' + (3.6 * k) + '" fill="' + col + '"/>';
      if (rot) g += '<text transform="translate(' + (x + 3.5 * k + j * 11 * k) + ',' + (y - 8 * k) + ') rotate(-90)" font-size="' + fs(9.5) + '" font-weight="600" fill="' + col + '" font-family="' + MONO_SVG + '">' + val + '</text>';
      else if (n === 1) g += '<text x="' + x + '" y="' + (y - 9 * k) + '" text-anchor="middle" font-size="' + fs(10) + '" font-weight="600" fill="' + col + '" stroke="#ffffff" stroke-width="' + (3 * k) + '" paint-order="stroke" font-family="' + MONO_SVG + '">' + val + '</text>';
      else g += '<text x="' + (x + (left ? -8 : 8) * k) + '" y="' + ly[j] + '" text-anchor="' + (left ? "end" : "start") + '" font-size="' + fs(10) + '" font-weight="600" fill="' + col + '" stroke="#ffffff" stroke-width="' + (3 * k) + '" paint-order="stroke" font-family="' + MONO_SVG + '">' + val + '</text>';
    });
    if (rot) g += '<text transform="translate(' + (x + 3.5 * k) + ',' + (H - B + 6 * k) + ') rotate(-90)" text-anchor="end" font-size="' + fs(9.5) + '" font-weight="700" fill="#10201A">' + esc(names) + sub + '</text>';
    else {
      g += '<text x="' + x + '" y="' + (H - B + 13 * k) + '" text-anchor="middle" font-size="' + fs(10) + '" font-weight="700" fill="#10201A">' + esc(names) + '</text>';
      if (dist) g += '<text x="' + x + '" y="' + (H - B + 25 * k) + '" text-anchor="middle" font-size="' + fs(9) + '" fill="#55665E" font-family="' + MONO_SVG + '">' + gr[0].p.ch + 'm</text>';
    }
  });
  let head = "標高 (m)　";
  if (multi) head += "路線ごとに区切って表示（標高の目盛りは共通）";
  else if (secs[0].pd.dist) head += "縦の誇張 約×" + Math.max(1, Math.round(((H - T - B) / (hMax - hMin)) / (lay[0].w / (lay[0].span || 1))));
  else head += "点は観測順に等間隔（距離は反映していません）";
  g += '<text x="' + L + '" y="' + (14 * k) + '" font-size="' + fs(10) + '" fill="#55665E">' + head + '</text>';
  return g + '</svg>';
}
function profileSVG(pd, W, H, k) { return profileMulti([{ name: "", pd }], W, H, k); }
function profileSecs(s) { return s.levels.map(L => ({ name: L.name + "（" + (L.start.name || "既知点") + "）", L, pd: profileData(L) })).filter(x => x.pd.pts.length); }

/* ---------- 画面：ヘッダー・切り替え・タブ ---------- */
const TABS = [
  { k: "level", t: "水準", i: '<path d="M9 3h6v18H9z"/><path d="M9 7h3M9 11h3M9 15h3"/>' },
  { k: "trav", t: "トラバース", i: '<path d="M4 19l5-9 6 4 5-9"/><circle cx="4" cy="19" r="1.6"/><circle cx="9" cy="10" r="1.6"/><circle cx="15" cy="14" r="1.6"/><circle cx="20" cy="5" r="1.6"/>' },
  { k: "stake", t: "杭打ち", i: '<path d="M12 21V9"/><path d="M8 3h8l-4 6z"/><path d="M5 21h14"/>' },
  { k: "gps", t: "GPS", i: '<circle cx="12" cy="12" r="7"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="1.8"/>' },
  { k: "pts", t: "座標", i: '<path d="M5 6h14M5 12h14M5 18h14"/><circle cx="3" cy="6" r=".6"/><circle cx="3" cy="12" r=".6"/><circle cx="3" cy="18" r=".6"/>' }
];
const READY = { level: true, trav: true, stake: true, gps: true, pts: true };
const SUBS = {
  home: { key: "home", opts: [["list", "現場一覧"], ["intro", "使うにあたって"], ["guide", "詳しい使い方"]] },
  level: { key: "levelView", opts: [["book", "野帳"], ["prof", "断面図"]] },
  trav: { key: "travView", opts: [["obs", "観測"], ["fig", "配置図"]] },
  stake: { key: "stakeView", opts: [["setup", "据え付け"], ["list", "杭打ち"]] }
};
function subDef() { return S.view === "home" ? SUBS.home : (SUBS[S.tab] || null); }

function renderHeader() {
  const bar = $("#bar");
  if (S.view === "home") {
    const t = { list: "現場一覧", intro: "使うにあたって", guide: "詳しい使い方" }[S.home];
    bar.innerHTML = '<div class="bar__top"><div class="bar__title"><div class="bar__name">' + t + '</div><div class="bar__sub">' + APP.name + '</div></div>' +
      (S.home === "list" ? '<button class="iconbtn" data-act="newsite">＋ 新しい現場</button>' : '') + '</div>';
    return;
  }
  const s = site();
  let ctx = "";
  if (S.tab === "level") {
    const L = curLevel(s), c = levCalc(L);
    ctx = '<div class="ctx"><span class="ctx__chip ctx__chip--o">' + esc(L.name) + '</span><span class="ctx__lab">器械点</span><span class="ctx__chip" id="cNo">' + c.cur.no + '</span><span class="ctx__lab">器械高</span><span class="ctx__val" id="cIH">' + f3(c.cur.ih) + '</span><span class="ctx__unit">m</span></div>';
  } else ctx = '<div class="ctx">' + geoCtx(s) + '</div>';
  bar.innerHTML = '<div class="bar__top"><button class="iconbtn" data-act="home" aria-label="現場一覧へ戻る">‹ 現場</button><div class="bar__title"><div class="bar__name">' + esc(s.name) + '</div><div class="bar__sub">' + TABS.find(t => t.k === S.tab).t + '</div></div><button class="iconbtn" data-act="out">出力</button></div>' + ctx;
}
function renderSub() {
  const el = $("#sub"), d = subDef();
  el.hidden = !d; if (!d) return;
  el.innerHTML = '<div class="seg seg--full" role="group">' + d.opts.map(o => '<button data-sub="' + o[0] + '" aria-pressed="' + (S[d.key] === o[0]) + '">' + o[1] + '</button>').join("") + '</div>';
  /* 水準の野帳：路線のタブ */
  if (S.view === "site" && S.tab === "level" && S.levelView === "book") {
    const s = site(); curLevel(s);
    el.innerHTML += '<div class="routes" role="tablist" aria-label="水準の路線">' + s.levels.map((L, i) => '<button class="route" role="tab" data-route="' + i + '" aria-selected="' + (i === s.lv) + '">' + esc(L.name) + '</button>').join("") +
      '<button class="route route--add" data-routeadd="1" aria-label="路線を追加">＋ 路線</button><button class="route route--more" data-routemenu="1" aria-label="この路線の名前の変更・削除">⋯</button></div>';
  }
}
function renderTabs() {
  const n = $("#tabs"); n.hidden = S.view !== "site";
  n.innerHTML = TABS.map(t => '<button class="tab' + (READY[t.k] ? "" : " is-soon") + '" role="tab" data-tab="' + t.k + '" aria-selected="' + (S.tab === t.k) + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + t.i + '</svg>' + t.t + '</button>').join("");
}

/* ---------- 画面：現場一覧 ---------- */
function vHomeList() {
  const ago = daysAgo(DB.lastBackup);
  let h = '<div class="bk"><div><b>データはこのスマホの中だけに保存されています</b><small>' +
    (DB.lastBackup ? 'すべての現場の最後のバックアップ：' + fmtDay(DB.lastBackup) + '（' + (ago === 0 ? "今日" : ago + "日前") + '）' : 'まだバックアップしていません') +
    '</small></div><div class="btnrow"><button class="btn btn--sm btn--pri" data-act="backupall"' + (DB.sites.length ? "" : " disabled") + '>すべての現場をバックアップ</button><button class="btn btn--sm" data-act="restore">ファイルを読み込む</button></div></div>';
  if (!DB.sites.length) {
    h += '<section class="card"><div class="empty"><b>まだ現場がありません</b>右上の「＋ 新しい現場」か、下のボタンで作ります。<br>はじめての方は、上の「使うにあたって」を読んでください。</div><button class="btn btn--pri newsite" data-act="newsite">＋ 新しい現場をつくる</button></section>';
    return h;
  }
  const list = DB.sites.slice().sort((a, b) => b.updated - a.updated);
  h += list.map(s => {
    const n = s.levels.reduce((a, L) => a + L.rows.length, 0);
    const changed = !s.lastBackup || s.updated > s.lastBackup;
    const covered = DB.lastBackup && DB.lastBackup >= s.updated;
    return '<div class="site"><button class="site__main" data-open="' + s.id + '"><div class="site__nm">' + esc(s.name) + '</div>' +
      '<div class="site__meta">最終更新 ' + fmtStamp(s.updated) + '</div><div class="site__cnt">' +
      '<span>水準 ' + (s.levels.length > 1 ? s.levels.length + "路線 " : "") + (n ? n + " 行" : "未入力") + '</span>' + (s.trav.rows.length ? '<span>トラバース ' + s.trav.rows.length + ' 行</span>' : '') +
      (s.stake.setups.length > 1 || s.stake.setups[0].ih ? '<span>杭打ち 据え付け ' + s.stake.setups.length + '</span>' : '') + (s.points.length ? '<span>座標 ' + s.points.length + ' 点</span>' : '') + (changed && !covered ? '<span class="warn">バックアップ後に変更あり</span>' : '') +
      '</div></button><button class="site__more" data-sitemenu="' + s.id + '" aria-label="' + esc(s.name) + 'の操作">⋯</button></div>';
  }).join("");
  return h;
}

/* ---------- 画面：水準 ---------- */
function numIn(id, attrs, val, ph, extra) {
  return '<input class="f__in num" id="' + id + '" ' + attrs + ' inputmode="decimal" autocomplete="off" enterkeyhint="next" placeholder="' + (ph || "0.000") + '" value="' + esc(val) + '"' + (extra || "") + '>';
}
function fieldBox(label, id, attrs, val, cls, ph) {
  return '<div class="f' + (cls ? " " + cls : "") + '"><label class="f__lab" for="' + id + '">' + label + '</label>' + numIn(id, attrs, val, ph) + '</div>';
}
function vLevelBook(s) {
  const L = curLevel(s);
  let h = '<section class="card"><div class="card__hd"><b>観測情報</b><span>' + esc(L.name) + '・PDFの見出しに載ります</span></div><div class="fields">' +
    '<div class="f"><label class="f__lab" for="lvDate">観測日</label><input class="f__in" type="date" id="lvDate" data-f="date" value="' + esc(L.date) + '"></div>' +
    '<div class="f f--wide"><label class="f__lab" for="lvObs">観測者</label><input class="f__in" id="lvObs" data-f="observer" placeholder="氏名" autocomplete="name" value="' + esc(L.observer) + '"></div></div>' +
    '<div class="opts"><label class="chk"><input type="checkbox" data-opt="dist"' + (L.opts.dist ? " checked" : "") + '>区間距離を入れる</label><label class="chk"><input type="checkbox" data-opt="note"' + (L.opts.note ? " checked" : "") + '>備考を入れる</label></div></section>';
  /* 器械を据えるごとに1枚のカード：後視・盛替は左寄せの濃い色、中間視は右に字下げして薄い色 */
  const sets = [[]];
  L.rows.forEach(r => { sets[sets.length - 1].push(r); if (r.type === "TP") sets.push([]); });
  sets.forEach((rows, k) => {
    const back = k === 0 ? (L.start.name || "既知点") : (sets[k - 1][sets[k - 1].length - 1].name || "盛替点");
    h += '<section class="setup">' + band(k, back);
    if (k === 0) {
      h += '<div class="row row--bm"><div class="row__tag">既知点（後視）</div><div class="fields">' +
        '<div class="f f--wide"><label class="f__lab" for="lvSN">点名</label><input class="f__in" id="lvSN" data-f="start.name" placeholder="BM-1" value="' + esc(L.start.name) + '"></div>' +
        '<div class="f"><label class="f__lab" for="lvGH">既知標高 (m)</label><div class="f__pm">' + numIn("lvGH", 'data-f="start.gh"', L.start.gh) + '<button class="pm" data-neg="lvGH" aria-label="プラスとマイナスを切り替える">±</button></div></div>' +
        fieldBox("後視 B.S. (m)", "lvSB", 'data-f="start.bs"', L.start.bs, "f--bs") + '</div></div>';
    }
    rows.forEach(r => { h += rowHTML(L, r); });
    if (!rows.length) h += '<p class="setup__empty">' + (k === 0 ? "下のボタンで観測の行を足していきます。" : "この器械点からの観測を、下のボタンで足します。") + '</p>';
    h += '</section>';
  });
  h += '<div class="adddock"><button class="btn btn--pri" data-addrow="IS">＋ 中間視</button><button class="btn btn--red" data-addrow="TP">＋ 盛り替え</button></div>';
  return h;
}
function rowHTML(L, r) {
  const tp = r.type === "TP";
  let h = '<div class="row ' + (tp ? "row--tp is-red" : "row--is") + '" data-rowbox="' + r.id + '">' + (tp ? '<div class="row__tag">盛り替え（前視 → この器械、後視 → 次の器械）</div>' : '') + '<div class="row__hd">' +
    '<input class="row__nm" id="nm_' + r.id + '" data-row="' + r.id + '" data-k="name" aria-label="点名" placeholder="' + (tp ? "盛替点名" : "点名") + '" value="' + esc(r.name) + '">' +
    '<div class="seg"><button data-type="' + r.id + '" data-v="IS" aria-pressed="' + !tp + '">中間視</button><button class="is-red" data-type="' + r.id + '" data-v="TP" aria-pressed="' + tp + '">盛替</button></div>' +
    '<button class="rowbtn" data-ins="' + r.id + '" aria-label="この下に中間視を足す">＋</button>' +
    '<button class="rowbtn rowbtn--del" data-delrow="' + r.id + '" aria-label="この行を消す">✕</button></div><div class="fields">';
  if (tp) h += fieldBox("前視 F.S. (m)", "fs_" + r.id, 'data-row="' + r.id + '" data-k="fs"', r.fs, "f--fs") + fieldBox("後視 B.S. (m)", "bs_" + r.id, 'data-row="' + r.id + '" data-k="bs"', r.bs, "f--bs");
  else h += fieldBox("中間視 I.S. (m)", "is_" + r.id, 'data-row="' + r.id + '" data-k="is"', r.is);
  if (L.opts.dist) h += fieldBox("区間距離 (m)", "sd_" + r.id, 'data-row="' + r.id + '" data-k="sd"', r.sd, "", "前の点から");
  if (L.opts.note) h += '<div class="f f--wide"><label class="f__lab" for="nt_' + r.id + '">備考</label><input class="f__in" id="nt_' + r.id + '" data-row="' + r.id + '" data-k="note" placeholder="—" value="' + esc(r.note) + '"></div>';
  return h + '</div><div class="row__out"><span class="lab">地盤高 G.H.</span><span class="val" data-gh="' + r.id + '">—</span><span class="lab">m</span></div></div>';
}
function band(i, back) {
  return '<div class="band" data-band="' + i + '"><span class="band__no">' + (i + 1) + '</span><span class="band__lab">器械高</span><span class="band__val">—</span><span class="band__lab">m</span><span class="band__bk" data-bandbk="' + i + '">後視 ' + esc(back || "") + '</span></div>';
}
function refreshLevel() {
  const s = site(); if (!s) return;
  const L = curLevel(s), c = levCalc(L);
  const backs = [L.start.name || "既知点"].concat(L.rows.filter(r => r.type === "TP").map(r => r.name || "盛替点"));
  backs.forEach((b, i) => { const e = document.querySelector('[data-bandbk="' + i + '"]'); if (e) e.textContent = "後視 " + b; });
  L.rows.forEach((r, i) => { const e = document.querySelector('[data-gh="' + r.id + '"]'); if (e) { e.textContent = f3(c.rows[i].gh); e.classList.toggle("is-null", c.rows[i].gh == null); } });
  c.bands.forEach((b, i) => { const e = document.querySelector('[data-band="' + i + '"]'); if (e) { e.querySelector(".band__val").textContent = f3(b.ih); e.classList.toggle("is-pending", b.ih == null); } });
  const n = $("#cNo"), ih = $("#cIH"); if (n) n.textContent = c.cur.no; if (ih) ih.textContent = f3(c.cur.ih);
}
function vLevelProf(s) {
  const secs = profileSecs(s), total = secs.reduce((a, x) => a + x.pd.pts.length, 0);
  if (!secs.length || (secs.length === 1 && secs[0].pd.pts.length < 2)) {
    return '<section class="card"><div class="empty"><b>断面図はまだ描けません</b>既知標高・後視と、地盤高が出た点が 1 点以上になると表示します。</div></section>';
  }
  const W = Math.max(360, total * 34 + (secs.length - 1) * 40);
  const notes = secs.map(x => {
    let t = x.pd.dist ? "区間距離を足し上げた距離（既知点が 0 m）" : "観測順に等間隔";
    if (x.pd.partial) t = "区間距離が抜けている点があるので等間隔";
    return (secs.length > 1 ? esc(x.L.name) + "：" : "") + t;
  });
  return '<section class="card"><div class="card__hd"><b>縦断面図</b><span>' + (secs.length > 1 ? secs.length + " 路線・" : "") + '各点の標高つき</span></div><div class="figwrap">' + profileMulti(secs, W, 260, 1, W > 360) + '</div>' +
    '<div class="legend"><span><i style="background:#10201A;border-radius:0"></i>既知点</span><span><i style="background:#1D4636"></i>中間視の点</span><span><i style="background:#B3271E"></i>盛り替え点</span></div>' +
    '<p class="note">横軸：' + notes.join("／") + '。' + (secs.length > 1 ? "路線ごとに区切って並べ、標高の目盛りはそろえています。" : "") + (W > 360 ? "図は横にスクロールできます。" : "") + '</p></section>' +
    '<section class="card"><div class="card__hd"><b>各点の標高</b></div><div class="figwrap"><table class="tbl"><thead><tr><th>測点</th><th class="n">距離 (m)</th><th class="n">地盤高 (m)</th></tr></thead><tbody>' +
    secs.map(x => (secs.length > 1 ? '<tr class="tbl__grp"><td colspan="3">' + esc(x.name) + '</td></tr>' : '') +
      x.pd.pts.map(p => '<tr' + (p.kind === "tp" ? ' class="is-tp"' : '') + '><td class="nm">' + esc(p.n) + (p.kind === "bm" ? '（既知点）' : '') + '</td><td class="n">' + (x.pd.dist ? p.ch : "—") + '</td><td class="n">' + p.gh.toFixed(3) + '</td></tr>').join("")).join("") +
    '</tbody></table></div></section><p class="note">観測記録PDFにもこの図が入ります。</p>';
}

/* ---------- 画面：使うにあたって ---------- */
function vIntro() {
  return '<section class="card warnc"><div class="card__hd"><b>データの保存について（必ずお読みください）</b></div><ul class="ilist">' +
    '<li>入力したデータは、<b>このスマホのブラウザの中</b>（サイトごとの保存領域）に保存されます。会社のサーバーやクラウドには送られません。</li>' +
    '<li>次のことをすると、<b>データが消えます</b>。<ul class="sub2"><li>ブラウザの設定で「閲覧履歴データ」「Cookieとサイトデータ」「キャッシュ」を消す</li><li>ブラウザのアプリを削除・初期化する</li><li>スマホの機種変更・初期化</li></ul></li>' +
    '<li>iPhoneは、ホーム画面に追加せずにSafariで開いているだけだと、しばらく使わないうちにデータが消えることがあります。<b>ホーム画面に追加して</b>使ってください。</li>' +
    '<li>別のスマホやパソコンとは、データは共有されません。</li>' +
    '<li>区切りのよいところで<b>バックアップを共有</b>し、チャットやメールで自分あてに送っておいてください。</li></ul>' +
    '<p class="note" id="persistNote"></p></section>' +
    '<section class="card"><div class="card__hd"><b>このアプリでできること</b></div><ul class="ilist">' +
    '<li>水準測量（器高式）の野帳と縦断面図 <span class="kbd">使えます</span></li>' +
    '<li>杭打ち（逆トラバース）の角度・距離と、仮杭への盛り替え <span class="kbd">使えます</span></li>' +
    '<li>開放トラバース（放射・移器）の座標計算と配置図 <span class="kbd">使えます</span></li>' +
    '<li>図面の座標をGPSの座標に合わせて変換し、SIMAで渡す <span class="kbd">使えます</span></li>' +
    '<li>現場ごとの座標リスト（ローカル座標と正規座標） <span class="kbd">使えます</span></li></ul>' +
    '<p class="note">データは現場名ごとにまとめて保存します。一度開けば、電波のない現場でも使えます。</p></section>' +
    '<section class="card"><div class="card__hd"><b>ホーム画面に追加する</b><span>最初に一度だけ</span></div><ul class="ilist">' +
    '<li><b>iPhone（Safari）</b>：画面下の共有ボタン → <span class="kbd">ホーム画面に追加</span></li>' +
    '<li><b>Android（Chrome）</b>：右上の︙メニュー → <span class="kbd">ホーム画面に追加</span> または <span class="kbd">アプリをインストール</span></li></ul>' +
    '<p class="note">追加したアイコン（名前は「' + APP.short + '」）から開くと、アプリのように全画面で使えます。</p></section>' +
    '<section class="card"><div class="card__hd"><b>バックアップと読み込み</b></div><ul class="ilist">' +
    '<li><b>バックアップ</b>：現場一覧の <span class="kbd">すべての現場をバックアップ</span>、または現場の中の <span class="kbd">出力</span> → <span class="kbd">現場のバックアップ</span>。共有画面が開くので、チャットやメールで自分あてに送るか、ファイルに保存します。</li>' +
    '<li><b>読み込み</b>：現場一覧の <span class="kbd">ファイルを読み込む</span> で、保存しておいたファイルを選びます。機種変更のときもこの方法で移します。</li></ul></section>' +
    '<section class="card"><div class="card__hd"><b>PCで座標を準備する</b></div><ul class="ilist">' +
    '<li>PCのブラウザで、アプリのアドレスの最後を <span class="kbd">pc.html</span> にしたページ（座標データ作成）を開きます。</li>' +
    '<li>現場名を入れ、決まった列の表に座標を入力・Excelから貼り付けます。エラー（点名の重複、数字でない値、XとYの片方だけ など）があると書き出せません。座標の取り違えの疑いや、前回からの変化も確認できます。</li>' +
    '<li>書き出したファイルをチャットやメールでスマホに送り、スマホで「ファイルに保存」してから、現場一覧の <span class="kbd">ファイルを読み込む</span> で選びます。</li>' +
    '<li>同じ名前の現場があればそこに入り（同じ点名は座標を上書き、ファイルにない点は残す）、なければ新しい現場を作ります。</li></ul></section>' +
    '<section class="card"><div class="card__hd"><b>計算の決まり</b></div><ul class="ilist">' +
    '<li>水準は器高式。器械高 ＝ 地盤高 ＋ 後視、地盤高 ＝ 器械高 － 前視（中間視）。</li>' +
    '<li>座標は <b>X が北、Y が東</b>（測量座標）。方向角は X（北）から右回り。水平角は後視を 0° にした右回りで、「度.分秒」で入れます（304.0150 → 304°01′50″）。</li>' +
    '<li>トラバースは開放トラバースです。閉合差の計算・補正はしません。</li>' +
    '<li>GPSの合わせ込みはヘルマート変換（回転・平行移動。必要なときだけ縮尺も）です。</li>' +
    '<li>計算結果は、観測した人が確認してから使ってください。</li></ul></section>' +
    '<div class="btnrow"><button class="btn btn--pri" data-sub="guide">詳しい使い方を見る</button></div>' +
    '<p class="ver">' + APP.name + '　バージョン ' + APP.ver + '</p>';
}
async function fillPersistNote() {
  const el = $("#persistNote"); if (!el) return;
  try {
    if (navigator.storage && navigator.storage.persisted) {
      const p = await navigator.storage.persisted();
      el.textContent = p ? "この端末では、データが自動で消されにくい設定になっています（それでもバックアップは必要です）。" : "この端末では、空き容量が少ないときなどにブラウザがデータを消すことがあります。";
    }
  } catch (e) {}
}

/* ---------- 画面：詳しい使い方（簡略図＋番号） ---------- */
const MB = {
  hd: o => '<div class="m-hd"><i></i><span>' + (o.t || "現場名") + '</span><i></i></div>',
  ctx: o => '<div class="m-ctx">' + o.t + '</div>',
  seg: o => '<div class="m-seg">' + o.opts.map((t, i) => '<span' + (i === o.on ? ' class="on"' : '') + '>' + t + '</span>').join("") + '</div>',
  card: o => '<div class="m-card"><b>' + o.t + '</b>' + (o.inputs ? '<span class="m-in">' + '<em></em>'.repeat(o.inputs) + '</span>' : '') + '<i></i>'.repeat(o.lines || 0) + '</div>',
  row: o => '<div class="m-row' + (o.c ? " " + o.c : "") + '"><b>' + o.t + '</b><span class="m-in"><em></em><em></em></span>' + (o.pill ? '<span class="m-pill">' + o.pill + '</span>' : '') + '</div>',
  band: o => '<div class="m-band' + (o.red ? " red" : "") + '">' + o.t + '</div>',
  chips: o => '<div class="m-chips">' + o.opts.map((t, i) => '<span' + (i === 0 ? ' class="on"' : '') + '>' + t + '</span>').join("") + '</div>',
  tbl: o => '<div class="m-card">' + (o.t ? '<b>' + o.t + '</b>' : '') + '<i></i>'.repeat(o.n || 4) + '</div>',
  rank: o => '<div class="m-card"><b>' + o.t + '</b><div class="m-rank"><span style="background:#DDF0E4"></span><span style="background:#EAF3DA"></span><span style="background:#FBEFCB"></span><span style="background:#FBDDC8"></span><span style="background:#B3271E"></span></div></div>',
  btns: o => '<div class="m-btns"><span class="' + (o.ca || "") + '">' + o.a + '</span><span class="' + (o.cb || "red") + '">' + o.b + '</span></div>',
  fig: o => '<div class="m-fig">' + o.svg + '</div>',
  list: o => '<div class="m-list">' + o.rows.map(r => '<div><span>' + r[0] + '</span><em>' + r[1] + '</em></div>').join("") + '</div>',
  site: o => '<div class="m-site"><b>' + o.t + '</b><i>⋯</i></div>',
  warn: o => '<div class="m-warn">' + o.t + '</div>',
  share: () => '<div class="m-share"><div class="f"><i></i><span>現場_水準野帳.pdf</span></div><div class="t"><span></span><span></span><span></span><span></span></div></div>',
  gap: () => '<div class="m-gap"></div>',
  tabs: o => '<div class="m-tabs">' + ["水準", "トラバ", "杭打ち", "GPS", "座標"].map((t, i) => '<span' + (i === o.on ? ' class="on"' : '') + '>' + t + '</span>').join("") + '</div>'
};
function mini(blocks) {
  return '<div class="mini" aria-hidden="true">' + blocks.map(b => {
    const [type, o = {}, mk, mkl] = b;
    return '<div class="m-b">' + MB[type](o) + (mk ? '<span class="mk">' + mk + '</span>' : '') + (mkl ? '<span class="mk mk--l">' + mkl + '</span>' : '') + '</div>';
  }).join("") + '</div>';
}
const SVG_TRAV = '<svg viewBox="0 0 100 46"><path d="M10 38L40 20L72 30L92 8" fill="none" stroke="#B3271E" stroke-width="2"/><path d="M40 20L48 6M72 30L82 42" stroke="#2F6B52" stroke-width="1" stroke-dasharray="2 2"/><rect x="7" y="35" width="6" height="6" fill="#1D4636"/><circle cx="48" cy="6" r="2.5" fill="#2F6B52"/><circle cx="82" cy="42" r="2.5" fill="#2F6B52"/></svg>';
const SVG_STAKE = '<svg viewBox="0 0 100 46"><path d="M20 40L60 8M20 40L80 14M20 40L60 30M20 40L84 34" stroke="#B3271E" stroke-width="1" stroke-dasharray="2 2"/><path d="M20 40L6 26" stroke="#1D4636" stroke-width="1.6"/><circle cx="60" cy="8" r="3" fill="#fff" stroke="#10201A"/><circle cx="80" cy="14" r="3" fill="#10201A"/><circle cx="60" cy="30" r="3" fill="#fff" stroke="#10201A"/><circle cx="84" cy="34" r="3" fill="#fff" stroke="#10201A"/><path d="M20 35L24 42L16 42Z" fill="#B3271E"/><rect x="3" y="23" width="6" height="6" fill="#1D4636"/></svg>';
const SVG_PROF = '<svg viewBox="0 0 100 40"><path d="M4 12L30 18L44 24L58 28L76 20L96 32V38H4Z" fill="#E9F1EC"/><path d="M4 12L30 18L44 24L58 28L76 20L96 32" fill="none" stroke="#1D4636" stroke-width="1.6"/><g fill="#1D4636"><circle cx="4" cy="12" r="2"/><circle cx="30" cy="18" r="2"/><circle cx="58" cy="28" r="2"/><circle cx="76" cy="20" r="2"/><circle cx="96" cy="32" r="2"/></g><circle cx="44" cy="24" r="2" fill="#B3271E"/></svg>';
function gsec(id, title, lead, parts, tip) {
  return '<section class="card" id="g-' + id + '"><div class="card__hd"><b>' + title + '</b></div><p class="glead">' + lead + '</p>' +
    parts.map(p => '<div class="gwrap">' + (p.cap ? '<div class="gcap">' + p.cap + '</div>' : '') + mini(p.mini) + '<ol class="gl">' + p.items.map(x => '<li>' + x + '</li>').join("") + '</ol></div>').join("") +
    (tip ? '<div class="gtip">' + tip + '</div>' : '') + '</section>';
}
function vGuide() {
  const idx = [["sites", "現場の管理"], ["common", "画面のつくり"], ["level", "水準"], ["pts", "座標"], ["stake", "杭打ち"], ["trav", "トラバース"], ["gps", "GPS"], ["out", "出力と共有"]];
  return '<div class="chips">' + idx.map(x => '<button class="chip" data-goto="g-' + x[0] + '">' + x[1] + '</button>').join("") + '</div>' +
    gsec("sites", "現場の管理", "データは現場名ごとにまとめて保存します。", [{
      mini: [["hd", { t: "現場一覧" }, 1], ["seg", { opts: ["一覧", "使う前に", "使い方"], on: 0 }], ["warn", { t: "データはこのスマホの中だけに…" }, 2], ["site", { t: "A地区造成" }, 3], ["site", { t: "B橋梁下部" }], ["gap"]],
      items: ["<b>＋ 新しい現場</b>：現場名を入れて作る", "<b>バックアップ</b>：すべての現場をまとめて共有。読み込みもここから", "現場名を押すと開く。右の <b>⋯</b> で名前の変更・複製・バックアップ・削除"]
    }], "<b>ヒント</b>　「バックアップ後に変更あり」と出ている現場は、まだバックアップに入っていない変更があります。")+
    gsec("common", "画面のつくり", "どの機能も同じつくりです。", [{
      mini: [["hd", {}, 2, 1], ["ctx", { t: "器械点 1　器械高 11.425 m" }, 3], ["seg", { opts: ["野帳", "断面図"], on: 0 }, 4], ["card", { t: "入力", inputs: 3 }], ["row", { t: "No.1" }], ["row", { t: "No.2" }], ["tabs", { on: 0 }, 5]],
      items: ["<b>‹ 現場</b>：現場一覧に戻る", "<b>出力</b>：PDF・CSV・バックアップを選ぶと、すぐ共有画面が開く", "<b>帯</b>：いまの器械点・器械高など、作業中に見たい値", "<b>切り替え</b>：画面の上に固定。下までスクロールしてもすぐ切り替えられる", "<b>タブ</b>：水準・トラバース・杭打ち・GPS・座標を切り替える"]
    }]) +
    gsec("level", "水準", "器高式の野帳です。地盤高と器械高は自動で計算します。", [{
      mini: [["hd"], ["ctx", { t: "水準1　器械点 2　器械高 10.000 m" }], ["seg", { opts: ["野帳", "断面図"], on: 0 }, 1], ["chips", { opts: ["水準1", "水準2", "＋ 路線"] }, 2], ["card", { t: "観測情報", inputs: 2 }, 3], ["band", { t: "器械点1　器械高 11.425" }], ["row", { t: "BM-1 既知点", c: "red" }, 4], ["row", { t: "No.1 中間視", c: "is" }, 5], ["row", { t: "TP-1 盛替", c: "red" }, 6], ["btns", { a: "＋中間視", b: "＋盛り替え" }, 7], ["tabs", { on: 0 }]],
      items: ["<b>野帳／断面図</b>を切り替える", "<b>路線</b>：同じ現場で別のベンチマークから始めるときは <b>＋ 路線</b>。タブで切り替える。<b>⋯</b> で名前の変更・削除", "<b>観測情報</b>：路線ごとの観測日と観測者。PDFの見出しに載る。区間距離・備考の入力欄はここでオン・オフ", "<b>器械を据えるごとに1枚のカード</b>。最初のカードに既知点（点名・既知標高・後視）。標高がマイナスのときは <b>±</b>", "<b>中間視</b>は右に字下げした薄い行。中間視を入れると地盤高が出る", "<b>盛替</b>は左寄せの濃い行。前視と後視を入れると、次の器械点のカードができる", "下のボタンで行を足す。点名は前の行から自動で続き番号が入る（書き換えられる）。行の右の <b>＋</b> でその下に差し込み"]
    }, {
      cap: "断面図", mini: [["hd"], ["ctx", { t: "器械点 2　器械高 10.000 m" }], ["seg", { opts: ["野帳", "断面図"], on: 1 }], ["fig", { svg: SVG_PROF }, 1], ["list", { rows: [["No.0", "9.793"], ["No.1", "9.507"], ["TP-1", "9.185"]] }, 2], ["tabs", { on: 0 }]],
      items: ["既知点から観測順に点を結び、各点の標高を表示する。路線が複数あるときは、路線ごとに横へ区切って並べる（標高の目盛りは共通なので、路線どうしの高さを比べられる）。黒い四角が既知点、赤い点は盛り替え点", "各点の標高の一覧（路線ごと）"]
    }], "<b>ヒント</b>　数字の欄で改行（次へ）を押すと、次の入力欄に移ります。距離を入れなくても断面図は等間隔で描けます。すべての点に区間距離（前の点からの距離）を入れると、実際の距離で描きます。") +
    gsec("pts", "座標", "現場の点の一覧です。杭打ち・トラバース・GPSのどれからも同じ点を使います。", [{
      mini: [["hd"], ["ctx", { t: "現場の点 12 点" }], ["chips", { opts: ["すべて", "基準点", "目標点", "仮杭"] }, 1], ["tbl", { t: "ローカル／正規", n: 5 }, 2], ["btns", { a: "＋点を追加", b: "貼り付け", cb: "wh" }, 3], ["card", { t: "まとめて変換", lines: 1 }, 4], ["tabs", { on: 4 }]],
      items: ["種類で<b>絞り込む</b>", "1つの点に<b>ローカル座標</b>（図面・現地で組んだ座標）と<b>正規座標</b>（平面直角・GPS）を並べて持つ。行を押すと直せる。青い数字はローカルから変換した値", "<b>点を追加</b>・<b>Excelから貼り付け</b>（点名・X・Y・標高の順）・<b>CSV・SIMAを読み込む</b>。同じ名前の点は座標を上書き。PCの「座標データ作成」で作ったファイルは、現場一覧の <b>ファイルを読み込む</b> から", "両方の座標がある基準点が2点以上あれば、ローカルだけの点を<b>まとめて正規に変換</b>"]
    }], "<b>ヒント</b>　杭打ちで使う点は「目標点」、器械点や後視点にする点は「基準点」にします。座標がマイナスのときは <b>±</b> を押します。") +
    gsec("stake", "杭打ち（逆トラ）", "「杭打ち」で目標点の角度と距離を見て、見通しが悪いときは「据え付け」で仮杭に盛り替えます。", [{
      cap: "杭打ちの画面", mini: [["hd"], ["ctx", { t: "据え付け 2　器械点 K-1　後視 マンホール大" }, 1], ["seg", { opts: ["据え付け", "杭打ち"], on: 1 }, 2], ["list", { rows: [["A-1", "53°06′55″"], ["A-4", "44°10′45″"], ["G-1", "19°08′21″"]] }, 3], ["fig", { svg: SVG_STAKE }, 4], ["tabs", { on: 2 }]],
      items: ["<b>帯</b>：いまの器械点と後視点（0°をセットする点）", "<b>据え付け／杭打ち</b>を切り替える", "<b>目標点</b>ごとに水平角（後視 0° から右回り）と距離。打ったら「未」を押して「済」にする", "<b>配置図</b>：器械点から目標点への方向。打った点は黒く塗られる"]
    }, {
      cap: "据え付けの画面", mini: [["hd"], ["ctx", { t: "据え付け 1　器械点 マンホール大" }], ["seg", { opts: ["据え付け", "杭打ち"], on: 0 }], ["card", { t: "いまの据え付け", inputs: 2 }, 1], ["row", { t: "K-1 仮杭", c: "tmp", pill: "ここへ盛り替え" }, 2], ["card", { t: "据え付けの履歴", lines: 2 }, 3], ["tabs", { on: 2 }]],
      items: ["<b>計算に使う座標</b>（ローカル／正規）と<b>器械点・後視点</b>を選ぶ。トラバースで出した点も選べる", "<b>仮杭</b>を角度と距離で観測し、<b>ここへ盛り替え</b>を押すと、仮杭が次の器械点、いまの器械点が後視になって杭打ちの画面に戻る", "<b>履歴</b>から前の据え付けに戻れる。最後の盛り替えは取り消せる"]
    }]) +
    gsec("trav", "トラバース", "開放トラバースです。行ごとに「放射」か「移器」を選んで進めます。閉合差の計算・補正はしません。", [{
      mini: [["hd"], ["ctx", { t: "器械点 T1　後視 マンホール大" }], ["seg", { opts: ["観測", "配置図"], on: 0 }, 1], ["card", { t: "出発", inputs: 2 }, 2], ["row", { t: "r1 放射", c: "grn" }, 3], ["row", { t: "T1 移器", c: "red" }, 4], ["band", { t: "ここで移器", red: true }], ["btns", { a: "＋放射", b: "＋移器" }, 5], ["tabs", { on: 1 }]],
      items: ["<b>観測／配置図</b>を切り替える。配置図で位置関係と求めた座標を確認", "<b>出発</b>：座標リストの点から選ぶか、<b>仮の座標で組む</b>（既知点がない現場。器械点の X・Y と後視の方向角を自分で決める）", "<b>放射</b>：いまの器械点から点の座標を出す。器械点はそのまま", "<b>移器</b>：その点が次の器械点になり、後視はいまの器械点になる", "下のボタンで行を足す"]
    }, {
      cap: "配置図", mini: [["hd"], ["ctx", { t: "器械点 T2　後視 T1" }], ["seg", { opts: ["観測", "配置図"], on: 1 }], ["fig", { svg: SVG_TRAV }, 1], ["tbl", { t: "求めた座標", n: 3 }, 2], ["tabs", { on: 1 }]],
      items: ["赤い線が移器のつながり、点線が放射", "求めた点は自動で座標リストに入り、杭打ちの器械点・後視点にも使える"]
    }], "<b>角度の入れ方</b>　後視を 0° にした右回りの水平角を「度.分秒」で1つの欄に。304.0150 → 304°01′50″（すぐ下に度分秒で表示）。仮の座標で組んだ点も、あとで基準点の正規座標がわかれば、座標タブでまとめて変換できます。") +
    gsec("gps", "GPS（座標の合わせ込み）", "図面のローカル座標を、現地でGPSで取った座標に合わせて変換します。", [{
      mini: [["hd"], ["ctx", { t: "ローカル → 正規　縮尺1固定" }], ["card", { t: "基準点 マンホール大", inputs: 2 }, 1], ["card", { t: "基準点 マンホール小", inputs: 2 }, 2], ["rank", { t: "ずれの判定" }, 3], ["card", { t: "目標点の正規座標", lines: 2 }, 4], ["btns", { a: "書き込む", b: "SIMAで共有", cb: "wh" }, 5], ["tabs", { on: 3 }]],
      items: ["<b>基準点</b>を座標リストから選ぶ。ローカル座標は自動で入る", "GPSで取った座標を打ち込む。その点の<b>正規座標</b>として座標リストに書き戻す", "<b>ずれ</b>を5段階で判定。3点以上あれば、縮尺補正で合わせられるかも判定する", "目標点をローカルから正規に変換した結果", "<b>座標リストに書き込む</b>と杭打ちでそのまま使える。<b>SIMAで共有</b>してGPSのアプリに渡す"]
    }], '<b>ずれの5段階</b>' + rankScale() + '<div style="margin-top:6px">基本は縮尺 1 のまま。どうしても合わないときだけ「縮尺も現地に合わせて補正する」をオンにします。</div>') +
    gsec("out", "出力と共有", "出力は、スマホの共有画面からそのまま送ります。", [{
      mini: [["hd", {}, 1], ["gap"], ["list", { rows: [["観測記録", "PDF"], ["処理用", "CSV"], ["座標", "SIM"], ["バックアップ", "JSON"]] }, 2], ["gap"], ["share", {}, 3], ["gap"]],
      items: ["右上の<b>出力</b>を押す。出せるものは画面（水準・トラバースなど）ごとに変わる", "<b>PDF</b>は観測記録（表と図）、<b>CSV</b>はデータ処理用、<b>SIMA</b>は座標（GPS・座標の画面）、<b>バックアップ</b>は現場の全データ", "すぐに<b>共有画面</b>が開く。チャット・メール・ファイルに保存など、送り先を選ぶ"]
    }], "<b>ファイル名</b>　「現場名_種類_日付」で自動で付きます（例：A地区造成_杭打ち一覧_" + ymd() + ".pdf）。共有画面が使えないブラウザでは、ファイルとして保存します。");
}

/* ---------- 画面：出力シート・現場メニュー ---------- */
function sheetHTML() {
  const sh = S.sheet;
  if (sh.kind === "out") {
    const s = site(), items = [];
    if (S.tab === "level") {
      items.push(["pdf", "観測記録 PDF", "水準野帳と縦断面図", "PDF"]);
      items.push(["csv", "処理用 CSV", "表計算で扱いやすい野帳の表", "CSV"]);
    }
    else geoOutItems().forEach(x => items.push(x));
    items.push(["json", "現場のバックアップ", "この現場のすべてのデータ", "JSON"]);
    return '<h2>出力</h2><div class="note" style="margin:0 0 4px">' + esc(s.name) + '／' + TABS.find(t => t.k === S.tab).t + '</div>' +
      '<h3>選ぶとすぐ共有画面が開きます</h3>' + items.map(it => '<button class="outitem" data-export="' + it[0] + '"><span><b>' + it[1] + '</b><small>' + it[2] + '</small></span><span class="ext">' + it[3] + '</span></button>').join("") +
      '<div class="btnrow" style="margin-top:10px"><button class="btn" data-act="closesheet">閉じる</button></div>';
  }
  if (sh.kind === "route") {
    const s = site(), L = curLevel(s);
    return '<h2>' + esc(L.name) + '</h2><div class="note" style="margin:0 0 8px">既知点 ' + esc(L.start.name || "—") + '・観測 ' + L.rows.length + ' 行</div>' +
      '<button class="outitem" data-rmenu="rename"><span><b>名前を変える</b><small>例：水準1 → 北側BM から</small></span></button>' +
      (s.levels.length > 1 ? '<button class="outitem is-dan" data-rmenu="delete"><span><b>この路線を削除する</b><small>元に戻せません</small></span></button>' : '') +
      '<div class="btnrow" style="margin-top:10px"><button class="btn" data-act="closesheet">閉じる</button></div>';
  }
  if (sh.kind === "pt") return ptSheet(sh);
  if (sh.kind === "paste") return pasteSheet(sh);
  if (sh.kind === "site") {
    const s = DB.sites.find(x => x.id === sh.id); if (!s) return "";
    return '<h2>' + esc(s.name) + '</h2><div class="note" style="margin:0 0 8px">作成 ' + fmtStamp(s.created) + '　最終更新 ' + fmtStamp(s.updated) + (s.lastBackup ? '　バックアップ ' + fmtStamp(s.lastBackup) : '') + '</div>' +
      '<button class="outitem" data-smenu="open"><span><b>開く</b></span></button>' +
      '<button class="outitem" data-smenu="rename"><span><b>名前を変える</b></span></button>' +
      '<button class="outitem" data-smenu="copy"><span><b>複製する</b><small>同じ内容の現場をもう一つ作る</small></span></button>' +
      '<button class="outitem" data-smenu="backup"><span><b>バックアップを共有</b><small>この現場だけ</small></span><span class="ext">JSON</span></button>' +
      '<button class="outitem is-dan" data-smenu="delete"><span><b>削除する</b><small>元に戻せません</small></span></button>' +
      '<div class="btnrow" style="margin-top:10px"><button class="btn" data-act="closesheet">閉じる</button></div>';
  }
  return "";
}

/* ---------- 描画 ---------- */
function render(keepScroll) {
  const sc = $("#scroll"), top = sc.scrollTop;
  if (S.view === "site" && !site()) S.view = "home";
  renderHeader(); renderSub(); renderTabs();
  if (S.view === "home") {
    sc.innerHTML = S.home === "intro" ? vIntro() : S.home === "guide" ? vGuide() : vHomeList();
    if (S.home === "intro") fillPersistNote();
  } else {
    const s = site();
    if (S.tab === "level") { sc.innerHTML = S.levelView === "prof" ? vLevelProf(s) : vLevelBook(s); if (S.levelView === "book") { refreshLevel(); markBad(); } }
    else { geoRender(s, sc); markBad(); }
  }
  sc.scrollTop = keepScroll ? top : 0;
  $("#sheet").hidden = $("#scrim").hidden = !S.sheet;
  $("#sheet").innerHTML = S.sheet ? sheetHTML() : "";
  saveUI();
}
function markBad() { document.querySelectorAll(".f__in.num").forEach(validate); }
function validate(el) { if (el.classList.contains("num")) el.classList.toggle("is-bad", !!el.value.trim() && num(el.value) == null); }

/* ---------- トースト・ダイアログ ---------- */
function toast(m) {
  const t = $("#toast"); t.textContent = m; t.classList.add("is-on");
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("is-on"), 2400);
}
function dialog({ title, body = "", input = null, buttons }) {
  return new Promise(res => {
    const w = document.createElement("div");
    w.className = "dlg-wrap";
    w.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" aria-label="' + esc(title) + '"><h2>' + esc(title) + '</h2>' + (body ? '<p>' + body + '</p>' : '') +
      (input ? '<input class="f__in" id="dlgIn" maxlength="60" value="' + esc(input.value || "") + '" placeholder="' + esc(input.ph || "") + '">' : '') +
      '<div class="dlg__btns">' + buttons.map((b, i) => '<button class="btn ' + (b.kind === "pri" ? "btn--pri" : b.kind === "dan" ? "btn--red" : "") + '" data-i="' + i + '">' + esc(b.label) + '</button>').join("") + '</div></div>';
    document.body.appendChild(w);
    const inp = w.querySelector("#dlgIn");
    const close = v => { w.remove(); res({ btn: v, value: inp ? inp.value.trim() : null }); };
    w.addEventListener("click", e => {
      const b = e.target.closest("[data-i]");
      if (b) close(buttons[+b.dataset.i].value);
      else if (e.target === w) close(null);
    });
    if (inp) {
      setTimeout(() => { inp.focus(); inp.select(); }, 30);
      inp.addEventListener("keydown", e => { if (e.key === "Enter") { const p = buttons.find(b => b.kind === "pri"); close(p ? p.value : null); } });
    } else { const p = w.querySelector(".btn--pri,.btn--red"); if (p) p.focus(); }
  });
}
function busy(on, msg) {
  let b = $("#busy");
  if (on) { if (!b) { b = document.createElement("div"); b.id = "busy"; b.className = "busy"; document.body.appendChild(b); } b.textContent = msg || "作成中…"; }
  else if (b) b.remove();
}

/* ---------- 共有（共有画面が使えないときはファイル保存） ---------- */
async function shareFile(blob, name, onDone) {
  const file = new File([blob], name, { type: blob.type || "application/octet-stream" });
  let can = false;
  try { can = !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) { can = false; }
  if (can) {
    try { await navigator.share({ files: [file], title: name }); if (onDone) onDone(); return; }
    catch (e) {
      if (e && e.name === "AbortError") return;
      if (e && e.name === "NotAllowedError") {
        /* 作成に時間がかかると、スマホが「操作の直後ではない」と判断して共有を止めることがある。もう一度押してもらう */
        const r = await dialog({ title: "共有の準備ができました", body: esc(name), buttons: [{ label: "共有する", value: "go", kind: "pri" }, { label: "やめる", value: null }] });
        if (r.btn !== "go") return;
        try { await navigator.share({ files: [file], title: name }); if (onDone) onDone(); return; }
        catch (e2) { if (e2 && e2.name === "AbortError") return; }
      }
    }
  }
  download(file, name);
  if (onDone) onDone();
}
function download(blob, name) {
  const u = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = u; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(u); a.remove(); }, 1500);
  toast("ファイルとして保存しました");
}

/* ---------- CSV ---------- */
function levelCSV(s) {
  const q = v => '"' + String(v ?? "").replace(/"/g, '""') + '"';
  const dist = s.levels.some(L => L.opts.dist), note = s.levels.some(L => L.opts.note);
  const head = ["路線", "器械点", "測点"].concat(dist ? ["区間距離", "既知点からの距離"] : [], ["後視BS", "中間視IS", "前視FS", "器械高IH", "地盤高GH"], note ? ["備考"] : []);
  const lines = [head.map(q).join(",")];
  s.levels.forEach(L => {
    bookRows(L, levCalc(L)).filter(r => r.kind === "r").forEach(r => {
      lines.push([q(L.name), r.no, q(r.name)].concat(dist ? [q(r.d), r.ch == null ? "" : r.ch] : [], [q(r.bs), q(r.is), q(r.fs), r.ih == null ? "" : r.ih.toFixed(3), r.gh == null ? "" : r.gh.toFixed(3)], note ? [q(r.note)] : []).join(","));
    });
  });
  return new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
}

/* ---------- PDF（ページを画像にして自前でPDFに詰める。日本語フォントの埋め込み不要） ---------- */
function makePdf(pages) {
  const PW = 595.28, PH = 841.89;
  const enc = new TextEncoder(), chunks = [], offs = [];
  let len = 0;
  const push = x => { const b = typeof x === "string" ? enc.encode(x) : x; chunks.push(b); len += b.length; };
  const obj = (id, body) => { offs[id] = len; push(id + " 0 obj\n" + body + "\nendobj\n"); };
  push("%PDF-1.4\n"); push(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, "<< /Type /Pages /Kids [" + pages.map((_, i) => (3 + i * 3) + " 0 R").join(" ") + "] /Count " + pages.length + " >>");
  pages.forEach((p, i) => {
    const pid = 3 + i * 3, cid = pid + 1, iid = pid + 2;
    obj(pid, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + PW + " " + PH + "] /Resources << /XObject << /Im" + i + " " + iid + " 0 R >> >> /Contents " + cid + " 0 R >>");
    const cs = "q " + PW + " 0 0 " + PH + " 0 0 cm /Im" + i + " Do Q";
    obj(cid, "<< /Length " + cs.length + " >>\nstream\n" + cs + "\nendstream");
    offs[iid] = len;
    push(iid + " 0 obj\n<< /Type /XObject /Subtype /Image /Width " + p.w + " /Height " + p.h + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + p.jpeg.length + " >>\nstream\n");
    push(p.jpeg); push("\nendstream\nendobj\n");
  });
  const total = 3 + pages.length * 3, xref = len;
  let x = "xref\n0 " + total + "\n0000000000 65535 f \n";
  for (let i = 1; i < total; i++) x += String(offs[i]).padStart(10, "0") + " 00000 n \n";
  push(x + "trailer\n<< /Size " + total + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
  return new Blob(chunks, { type: "application/pdf" });
}
function newPage() {
  const cv = document.createElement("canvas"); cv.width = 1240; cv.height = 1754;
  const ctx = cv.getContext("2d"); ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.textBaseline = "middle";
  return { cv, ctx };
}
function toJpeg(cv) {
  return new Promise((res, rej) => cv.toBlob(b => {
    if (!b) { rej(new Error("画像にできませんでした")); return; }
    b.arrayBuffer().then(a => res({ jpeg: new Uint8Array(a), w: cv.width, h: cv.height }), rej);
  }, "image/jpeg", 0.9));
}
function svgImage(svg) {
  return new Promise((res, rej) => { const img = new Image(); img.onload = () => res(img); img.onerror = rej; img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); });
}
function fitText(ctx, t, w) {
  t = String(t ?? "");
  if (ctx.measureText(t).width <= w) return t;
  while (t.length > 1 && ctx.measureText(t + "…").width > w) t = t.slice(0, -1);
  return t + "…";
}
function pdfHead(ctx, s, L, title, M, W) {
  ctx.fillStyle = "#000"; ctx.textAlign = "left";
  ctx.font = "700 40px " + SANS; ctx.fillText(title, M, M + 26);
  ctx.font = "400 18px " + SANS; ctx.fillStyle = "#444"; ctx.fillText(APP.name, M, M + 70);
  ctx.textAlign = "right"; ctx.fillStyle = "#000"; ctx.font = "400 21px " + SANS;
  const rx = W - M;
  ctx.fillText(fitText(ctx, "現場名　" + s.name, 560), rx, M + 8);
  ctx.fillText("観測日　" + (fmtJDate(L.date) || "　　　　"), rx, M + 40);
  ctx.fillText(fitText(ctx, "観測者　" + (L.observer || "　　　　　"), 560), rx, M + 72);
  ctx.fillRect(M, M + 98, W - 2 * M, 3);
}
function pdfFoot(ctx, note, p, n, M, W, H) {
  ctx.font = "400 17px " + SANS; ctx.fillStyle = "#333"; ctx.textAlign = "left";
  if (note) ctx.fillText(note, M, H - M - 30);
  ctx.fillText("作成 " + fmtStamp(Date.now()), M, H - M);
  ctx.textAlign = "right"; ctx.fillText(p + " / " + n, W - M, H - M);
}
async function levelPdf(s) {
  const W = 1240, H = 1754, M = 76;
  const jobs = [];
  s.levels.forEach(L => { if (L.rows.length || num(L.start.gh) != null) jobs.push(L); });
  if (!jobs.length) jobs.push(curLevel(s));
  const TOP = M + 128, TH = 48, RH = 40, FOOT = 90, per = Math.floor((H - M - FOOT - TOP - TH) / RH);
  const tables = [];
  jobs.forEach(L => { const rows = bookRows(L, levCalc(L)); for (let i = 0; i < rows.length; i += per) tables.push({ L, rows: rows.slice(i, i + per) }); });
  const secs = profileSecs(s), pall = [].concat(...secs.map(x => x.pd.pts)), hasProf = pall.length >= 2;
  const total = tables.length + (hasProf ? 1 : 0), pages = [];
  for (let p = 0; p < tables.length; p++) pages.push(await levelTablePage(s, tables[p].L, tables[p].rows, p + 1, total));
  if (hasProf) pages.push(await levelProfPage(s, secs, total));
  return makePdf(pages);
}
async function levelTablePage(s, L, rows, pno, total) {
  const W = 1240, H = 1754, M = 76;
  const cols = [{ k: "name", t: "測点", w: 1.7, al: "l" }];
  if (L.opts.dist) cols.push({ k: "d", t: "区間距離", w: 1.1 });
  cols.push({ k: "bs", t: "後視 B.S." }, { k: "is", t: "中間視 I.S." }, { k: "fs", t: "前視 F.S." }, { k: "ih", t: "器械高 I.H." }, { k: "gh", t: "地盤高 G.H." });
  if (L.opts.note) cols.push({ k: "note", t: "備考", w: 1.9, al: "l" });
  cols.forEach(cl => cl.w = cl.w || 1.15);
  const tw = cols.reduce((a, cl) => a + cl.w, 0);
  let x = M; cols.forEach(cl => { cl.x = x; cl.px = (W - 2 * M) * cl.w / tw; x += cl.px; });
  const TOP = M + 128, TH = 48, RH = 40, FOOT = 90;
  const formula = "器械高 I.H. ＝ 地盤高 G.H. ＋ 後視 B.S.　／　地盤高 G.H. ＝ 器械高 I.H. － 前視・中間視　（単位：m）";
  {
    const { cv, ctx } = newPage();
    pdfHead(ctx, s, L, "水準測量野帳（器高式）" + (s.levels.length > 1 ? "　" + L.name : ""), M, W);
    let y = TOP;
    ctx.fillStyle = "#E8EDEA"; ctx.fillRect(M, y, W - 2 * M, TH);
    ctx.fillStyle = "#000"; ctx.font = "700 18px " + SANS; ctx.textAlign = "center";
    cols.forEach(cl => ctx.fillText(fitText(ctx, cl.t, cl.px - 8), cl.x + cl.px / 2, y + TH / 2));
    const y0 = y; y += TH;
    rows.forEach(r => {
      if (r.kind === "g") {
        ctx.fillStyle = "#DCE5E0"; ctx.fillRect(M, y, W - 2 * M, RH);
        ctx.fillStyle = "#000"; ctx.font = "700 19px " + SANS; ctx.textAlign = "left";
        ctx.fillText("器械点 " + r.no + "　　器械高 I.H. ＝ " + f3(r.ih) + " m", M + 12, y + RH / 2);
      } else {
        if (r.tp) { ctx.fillStyle = "#F6EDEC"; ctx.fillRect(M, y, W - 2 * M, RH); }
        ctx.fillStyle = "#000";
        cols.forEach(cl => {
          let v = r[cl.k];
          if (cl.k === "ih" || cl.k === "gh") v = v == null ? "" : v.toFixed(3);
          if (cl.al === "l") { ctx.font = (cl.k === "name" ? "700 " : "400 ") + "20px " + SANS; ctx.textAlign = "left"; ctx.fillText(fitText(ctx, v, cl.px - 16), cl.x + 8, y + RH / 2); }
          else { ctx.font = "500 20px " + MONO; ctx.textAlign = "right"; ctx.fillText(fitText(ctx, v, cl.px - 16), cl.x + cl.px - 8, y + RH / 2); }
        });
      }
      ctx.strokeStyle = "#000"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(M, y + RH); ctx.lineTo(W - M, y + RH); ctx.stroke();
      if (r.kind !== "g") { cols.slice(1).forEach(cl => { ctx.beginPath(); ctx.moveTo(cl.x, y); ctx.lineTo(cl.x, y + RH); ctx.stroke(); }); }
      y += RH;
    });
    ctx.lineWidth = 1.6; ctx.strokeRect(M, y0, W - 2 * M, y - y0);
    ctx.lineWidth = 1; ctx.beginPath(); cols.slice(1).forEach(cl => { ctx.moveTo(cl.x, y0); ctx.lineTo(cl.x, y0 + TH); }); ctx.moveTo(M, y0 + TH); ctx.lineTo(W - M, y0 + TH); ctx.stroke();
    pdfFoot(ctx, formula, pno, total, M, W, H);
    return toJpeg(cv);
  }
}
async function levelProfPage(s, secs, total) {
  const W = 1240, H = 1754, M = 76, TOP = M + 128, FOOT = 90;
  const L = secs.length === 1 ? secs[0].L : curLevel(s), multi = secs.length > 1;
  const pts = [].concat(...secs.map(x => (multi ? [{ head: x.L.name + "（" + (x.L.start.name || "既知点") + "）" }] : []).concat(x.pd.pts.map(p => Object.assign({ dist: x.pd.dist }, p)))));
  const anyDist = secs.some(x => x.pd.dist);
  {
    const { cv, ctx } = newPage();
    pdfHead(ctx, s, L, "水準測量 縦断面図", M, W);
    const fw = W - 2 * M, fh = 720;
    try { const img = await svgImage(profileMulti(secs, fw, fh, 2.4)); ctx.drawImage(img, M, TOP, fw, fh); }
    catch (e) { ctx.font = "400 22px " + SANS; ctx.fillStyle = "#B3271E"; ctx.textAlign = "left"; ctx.fillText("この端末では断面図を描けませんでした。", M, TOP + 40); }
    ctx.strokeStyle = "#000"; ctx.lineWidth = 1.2; ctx.strokeRect(M, TOP, fw, fh);
    let y = TOP + fh + 40;
    ctx.fillStyle = "#000"; ctx.textAlign = "left"; ctx.font = "700 22px " + SANS; ctx.fillText("各点の標高", M, y); y += 30;
    const colW = (W - 2 * M) / 3, maxRows = Math.floor((H - M - FOOT - y) / 34);
    ctx.font = "400 19px " + SANS;
    pts.slice(0, maxRows * 3).forEach((pt, i) => {
      const cx = M + Math.floor(i / maxRows) * colW, cy = y + (i % maxRows) * 34 + 17;
      if (pt.head) { ctx.fillStyle = "#1D4636"; ctx.textAlign = "left"; ctx.font = "700 19px " + SANS; ctx.fillText(fitText(ctx, pt.head, colW - 20), cx, cy); return; }
      const red = pt.kind === "tp", pd = { dist: pt.dist };
      ctx.fillStyle = red ? "#B3271E" : "#000"; ctx.textAlign = "left"; ctx.font = "700 19px " + SANS; ctx.fillText(fitText(ctx, pt.n + (pt.kind === "bm" ? "（既知点）" : ""), colW * (pd.dist ? 0.5 : 0.62)), cx, cy);
      if (pd.dist) { ctx.font = "500 18px " + MONO; ctx.fillStyle = "#555"; ctx.textAlign = "right"; ctx.fillText(pt.ch + "m", cx + colW * 0.66, cy); }
      ctx.fillStyle = red ? "#B3271E" : "#000"; ctx.textAlign = "right"; ctx.font = "600 19px " + MONO; ctx.fillText(pt.gh.toFixed(3), cx + colW - 20, cy);
    });
    if (pts.length > maxRows * 3) { ctx.fillStyle = "#555"; ctx.textAlign = "left"; ctx.font = "400 17px " + SANS; ctx.fillText("ほか " + (pts.length - maxRows * 3) + " 点（野帳の表を参照）", M, H - M - FOOT + 20); }
    pdfFoot(ctx, (multi ? "路線ごとに区切って表示（標高の目盛りは共通）。" : "") + (anyDist ? "横軸は区間距離を足し上げた距離（既知点が 0 m）、距離のない路線は等間隔。" : "点は観測順に等間隔（距離は反映していません）。") + "黒い四角は既知点、赤は盛り替え点。", total, total, M, W, H);
    return toJpeg(cv);
  }
}

/* ---------- バックアップと読み込み ---------- */
function siteBackup(s) { return new Blob([JSON.stringify({ app: "sokuryo-kanri", kind: "site", schema: 1, ver: APP.ver, exported: new Date().toISOString(), site: s }, null, 1)], { type: "application/json" }); }
function allBackup() { return new Blob([JSON.stringify({ app: "sokuryo-kanri", kind: "all", schema: 1, ver: APP.ver, exported: new Date().toISOString(), sites: DB.sites }, null, 1)], { type: "application/json" }); }
async function doExport(kind) {
  const s = site(); if (!s) return;
  S.sheet = null; render(true);
  const base = safeName(s.name);
  try {
    if (kind === "pdf") {
      busy(true, "PDFを作成中…");
      let blob; try { blob = await levelPdf(s); } finally { busy(false); }
      await shareFile(blob, base + "_水準野帳_" + ymd() + ".pdf");
    } else if (kind === "csv") {
      await shareFile(levelCSV(s), base + "_水準野帳_" + ymd() + ".csv");
    } else if (kind === "json") {
      await backupSite(s);
    } else await geoExport(kind, s);
  } catch (e) { busy(false); toast("出力できませんでした：" + (e && e.message ? e.message : "不明なエラー")); }
}
async function backupSite(s) {
  await shareFile(siteBackup(s), safeName(s.name) + "_バックアップ_" + ymd() + ".json", () => { s.lastBackup = Date.now(); save(); render(true); });
}
async function backupAll() {
  if (!DB.sites.length) return;
  await shareFile(allBackup(), "測量管理_全現場_バックアップ_" + ymd() + ".json", () => { const t = Date.now(); DB.lastBackup = t; DB.sites.forEach(s => s.lastBackup = t); save(); render(true); });
}
async function restoreFile(file) {
  let d;
  try { d = JSON.parse(await file.text()); } catch (e) { toast("このファイルは読み込めません（JSONではありません）"); return; }
  if (!d || d.app !== "sokuryo-kanri") { toast("このアプリのファイルではありません"); return; }
  if (d.kind === "points") { importPack(d); return; }
  const incoming = d.kind === "site" && d.site ? [normSite(d.site)] : (Array.isArray(d.sites) ? d.sites.map(normSite) : []);
  if (!incoming.length) { toast("読み込める現場がありません"); return; }
  const names = incoming.slice(0, 5).map(s => esc(s.name)).join("、") + (incoming.length > 5 ? " ほか" : "");
  const dup = incoming.filter(s => DB.sites.some(x => x.id === s.id));
  const buttons = [{ label: "読み込む", value: "add", kind: "pri" }, { label: "やめる", value: null }];
  if (dup.length) buttons.splice(1, 0, { label: "同じ現場を上書き", value: "over", kind: "" });
  const r = await dialog({
    title: incoming.length + " 件の現場を読み込みます", body: names + (dup.length ? "<br><br>このうち " + dup.length + " 件は、すでにある現場と同じです。「読み込む」は別の現場として追加、「同じ現場を上書き」は今の内容を置き換えます。" : ""),
    buttons
  });
  if (!r.btn) return;
  incoming.forEach(s => {
    const i = DB.sites.findIndex(x => x.id === s.id);
    if (i >= 0 && r.btn === "over") DB.sites[i] = s;
    else if (i >= 0) { s.id = uid(); s.name += "（読込）"; DB.sites.push(s); }
    else DB.sites.push(s);
  });
  writeNow(); askPersist(); S.home = "list"; render();
  toast(incoming.length + " 件の現場を読み込みました");
}

/* ---------- 現場の操作 ---------- */
async function createSite() {
  const r = await dialog({ title: "新しい現場", input: { value: "", ph: "現場名（例：A地区造成）" }, buttons: [{ label: "作る", value: "ok", kind: "pri" }, { label: "やめる", value: null }] });
  if (r.btn !== "ok") return;
  if (!r.value) { toast("現場名を入れてください"); return; }
  const s = newSite(r.value); DB.sites.push(s); writeNow(); askPersist();
  S.levelView = "book";
  openSite(s.id);
}
/* PCの「座標データ作成」で書き出したファイル：現場名が同じ現場に入れる。なければ新しく作る */
async function importPack(d) {
  const name = str(d.site).trim(), pts = normPoints(d.points).filter(p => p.n.trim());
  if (!name || !pts.length) { toast("座標ファイルの中身が空です"); return; }
  let s = DB.sites.find(x => x.name.trim() === name);
  const K = ["lx", "ly", "x", "y", "h"];
  let add = 0, same = 0, chg = 0;
  pts.forEach(p => {
    const e = s && s.points.find(q => q.n.trim() === p.n.trim());
    if (!e) add++;
    else { same++; if (e.k !== p.k || K.some(k => p[k].trim() && (num(e[k]) == null || Math.abs(num(e[k]) - num(p[k])) > 0.0005))) chg++; }
  });
  const made = Date.parse(d.made);
  const info = (Number.isFinite(made) ? "<br><small>作成 " + fmtStamp(made) + (d.author ? "（" + esc(d.author) + "）" : "") + "</small>" : "");
  const body = s ? "現場「" + esc(name) + "」に " + pts.length + " 点を取り込みます。<br>新しい点 " + add + "・同じ名前の点 " + same + "（うち座標や種別が変わる点 " + chg + "）。<br>この現場にあってファイルにない点は、そのまま残します。" + info
    : "新しい現場「" + esc(name) + "」を作って、" + pts.length + " 点を取り込みます。" + info;
  const r = await dialog({ title: "座標ファイルを読み込みます", body, buttons: [{ label: "取り込む", value: "ok", kind: "pri" }, { label: "やめる", value: null }] });
  if (r.btn !== "ok") return;
  if (!s) { s = newSite(name); DB.sites.push(s); }
  pts.forEach(p => {
    const e = s.points.find(q => q.n.trim() === p.n.trim());
    if (!e) s.points.push(newPoint({ n: p.n.trim(), k: p.k, lx: p.lx, ly: p.ly, x: p.x, y: p.y, h: p.h, src: "PCファイル" }));
    else { e.k = p.k; K.forEach(k => { if (p[k].trim()) e[k] = p[k]; }); e.src = "PCファイル"; }
  });
  touch(s); writeNow(); askPersist();
  openSite(s.id, "pts");
  toast(pts.length + " 点を取り込みました");
}
function openSite(id, tab) {
  S.view = "site"; S.siteId = id; S.sheet = null; S.tab = tab || "level";
  try { history.pushState({ v: "site" }, ""); } catch (e) {}
  render();
}
function showHome() { flush(); S.view = "home"; S.home = "list"; S.sheet = null; render(); }
function goHome() {
  if (history.state && history.state.v === "site") { try { history.back(); return; } catch (e) {} }
  showHome();
}
window.addEventListener("popstate", () => { if (S.view === "site") showHome(); else if (S.sheet) { S.sheet = null; render(true); } });
async function siteMenu(act, id) {
  const s = DB.sites.find(x => x.id === id); if (!s) return;
  S.sheet = null; render(true);
  if (act === "open") openSite(id);
  else if (act === "rename") {
    const r = await dialog({ title: "名前を変える", input: { value: s.name }, buttons: [{ label: "変える", value: "ok", kind: "pri" }, { label: "やめる", value: null }] });
    if (r.btn === "ok" && r.value) { s.name = r.value; touch(s); render(true); }
  } else if (act === "copy") {
    const c = normSite(JSON.parse(JSON.stringify(s))); c.id = uid(); c.name = s.name + " の複製"; c.created = c.updated = Date.now(); c.lastBackup = null;
    c.levels.forEach(L => { L.id = uid(); L.rows.forEach(rw => rw.id = uid()); });
    DB.sites.push(c); writeNow(); render(true); toast("複製しました");
  } else if (act === "backup") backupSite(s);
  else if (act === "delete") {
    const r = await dialog({ title: "現場を削除しますか？", body: "「" + esc(s.name) + "」のデータをすべて消します。元に戻せません。<br>必要なら先にバックアップしてください。", buttons: [{ label: "削除する", value: "del", kind: "dan" }, { label: "やめる", value: null }] });
    if (r.btn === "del") { DB.sites = DB.sites.filter(x => x.id !== id); writeNow(); render(true); toast("削除しました"); }
  }
}

/* ---------- 水準の操作 ---------- */
async function routeMenu(s, act) {
  const L = curLevel(s);
  S.sheet = null; render(true);
  if (act === "rename") {
    const r = await dialog({ title: "路線の名前を変える", input: { value: L.name }, buttons: [{ label: "変える", value: "ok", kind: "pri" }, { label: "やめる", value: null }] });
    if (r.btn === "ok" && r.value) { L.name = r.value; touch(s); render(true); }
  } else if (act === "delete" && s.levels.length > 1) {
    const r = await dialog({ title: "この路線を削除しますか？", body: "「" + esc(L.name) + "」（観測 " + L.rows.length + " 行）を消します。元に戻せません。", buttons: [{ label: "削除する", value: "del", kind: "dan" }, { label: "やめる", value: null }] });
    if (r.btn === "del") { s.levels.splice(s.lv, 1); s.lv = Math.max(0, s.lv - 1); touch(s); render(); toast("削除しました"); }
  }
}
function newRow(type, name) { return { id: uid(), type, name: name || "", is: "", fs: "", bs: "", sd: "", note: "" }; }
function nextName(L, type, before) {
  const rows = before == null ? L.rows : L.rows.slice(0, before);
  if (type === "TP") return "TP-" + (rows.filter(r => r.type === "TP").length + 1);
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].type === "TP") continue;
    const m = /^(.*?)(\d+)$/.exec(rows[i].name || "");
    if (m) return m[1] + (Number(m[2]) + 1);
    return "";
  }
  return "No.0";
}
function focusRow(id) {
  const box = document.querySelector('[data-rowbox="' + id + '"]'); if (!box) return;
  box.scrollIntoView({ block: "center" });
  const i = box.querySelector(".f__in.num"); if (i) i.focus({ preventScroll: true });
}
function setPath(obj, path, v) { const k = path.split("."); let o = obj; for (let i = 0; i < k.length - 1; i++) o = o[k[i]]; o[k[k.length - 1]] = v; }

/* ---------- イベント ---------- */
document.addEventListener("input", e => {
  const el = e.target, s = site();
  if (!s || S.view !== "site") return;
  const L = curLevel(s);
  if (el.dataset.draft && S.sheet && S.sheet.draft) { S.sheet.draft[el.dataset.draft] = el.value; validate(el); return; }
  if (el.dataset.pastetext && S.sheet) { S.sheet.text = el.value; const pv = $("#pastePrev"); if (pv) pv.innerHTML = pastePreview(parseRows(el.value)); return; }
  if (el.dataset.sp) { setPath(s, el.dataset.sp, el.value); validate(el); touch(s); geoRefresh(s); return; }
  if (el.dataset.pid) { const p = s.points.find(x => x.id === el.dataset.pid); if (p) { p[el.dataset.pk] = el.value; validate(el); touch(s); geoRefresh(s); } return; }
  if (el.dataset.row) { const r = L.rows.find(x => x.id === el.dataset.row); if (r) r[el.dataset.k] = el.value; }
  else if (el.dataset.f) setPath(L, el.dataset.f, el.value);
  else return;
  validate(el); touch(s); refreshLevel();
});
document.addEventListener("change", e => {
  const el = e.target, s = site();
  if (!s) return;
  if (el.dataset.opt) { curLevel(s).opts[el.dataset.opt] = el.checked; touch(s); render(true); }
  else if (el.dataset.ssel) { setPath(s, el.dataset.ssel, el.value); touch(s); render(true); }
  else if (el.dataset.gpair != null) { s.gps.pairs[+el.dataset.gpair] = el.value; s.gps.pairs = s.gps.pairs.filter((v, i, a) => a.indexOf(v) === i); touch(s); render(true); }
  else if (el.id === "gScale") { s.gps.scale = el.checked; touch(s); render(true); }
});
document.addEventListener("keydown", e => {
  const el = e.target;
  if (e.key !== "Enter" || !el.classList || !el.classList.contains("f__in") || el.closest(".dlg")) return;
  const all = Array.from(document.querySelectorAll("#scroll .f__in, #scroll .row__nm")).filter(x => x.offsetParent !== null);
  const i = all.indexOf(el);
  if (i >= 0 && all[i + 1]) { e.preventDefault(); all[i + 1].focus(); }
});
document.addEventListener("click", e => {
  const t = e.target.closest("button");
  if (!t) { const tr = e.target.closest("tr[data-pedit],tr[data-pinfo]"); if (tr && site()) geoRowClick(tr, site()); return; }
  if (t.closest(".dlg")) return;
  const d = t.dataset, s = site();
  if (d.tab) { S.tab = d.tab; render(); return; }
  if (d.sub) { S[subDef().key] = d.sub; render(); return; }
  if (d.goto) { const g = document.getElementById(d.goto); if (g) g.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); return; }
  if (d.open) { openSite(d.open); return; }
  if (d.sitemenu) { S.sheet = { kind: "site", id: d.sitemenu }; render(true); return; }
  if (d.smenu) { siteMenu(d.smenu, S.sheet && S.sheet.id); return; }
  if (d.export) { doExport(d.export); return; }
  if (d.neg) { const i = document.getElementById(d.neg); if (i) { const v = i.value.trim(); i.value = v.startsWith("-") ? v.slice(1) : "-" + v; i.dispatchEvent(new Event("input", { bubbles: true })); } return; }
  if (s && S.view === "site" && geoClick(d, s)) return;
  if (s && S.view === "site") {
    if (d.route != null) { s.lv = +d.route; save(); render(); return; }
    if (d.routeadd) {
      const cur = curLevel(s), L = newLevel(s.levels.length + 1);
      L.date = cur.date; L.observer = cur.observer; L.opts = { ...cur.opts };
      s.levels.push(L); s.lv = s.levels.length - 1; touch(s); render(); toast(L.name + " を追加しました。既知点から入力します"); return;
    }
    if (d.routemenu) { S.sheet = { kind: "route" }; render(true); return; }
    if (d.rmenu) { routeMenu(s, d.rmenu); return; }
    const L = curLevel(s);
    if (d.type) { const r = L.rows.find(x => x.id === d.type); if (r && r.type !== d.v) { r.type = d.v; if (d.v === "TP" && !/^TP/i.test(r.name)) { /* 点名はそのまま */ } touch(s); render(true); } return; }
    if (d.addrow) { const r = newRow(d.addrow, nextName(L, d.addrow)); L.rows.push(r); touch(s); render(true); focusRow(r.id); return; }
    if (d.ins) { const i = L.rows.findIndex(x => x.id === d.ins); const r = newRow("IS", nextName(L, "IS", i + 1)); L.rows.splice(i + 1, 0, r); touch(s); render(true); focusRow(r.id); return; }
    if (d.delrow) {
      const r = L.rows.find(x => x.id === d.delrow); if (!r) return;
      dialog({ title: "この行を消しますか？", body: esc(r.name || "（点名なし）") + (r.type === "TP" ? "（盛替）" : "（中間視）"), buttons: [{ label: "消す", value: "del", kind: "dan" }, { label: "やめる", value: null }] })
        .then(x => { if (x.btn === "del") { L.rows = L.rows.filter(y => y.id !== r.id); touch(s); render(true); } });
      return;
    }
  }
  switch (d.act) {
    case "newsite": createSite(); break;
    case "home": goHome(); break;
    case "out": S.sheet = { kind: "out" }; render(true); break;
    case "closesheet": S.sheet = null; render(true); break;
    case "backupall": backupAll(); break;
    case "restore": $("#fileIn").click(); break;
  }
});
$("#scrim").addEventListener("click", () => { S.sheet = null; render(true); });
$("#fileIn").addEventListener("change", e => { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) restoreFile(f); });
$("#fileIn2").addEventListener("change", e => { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) importPointsFile(f).catch(() => toast("このファイルは読み込めません")); });

/* ---------- オフライン対応（サービスワーカー）と更新のお知らせ ---------- */
function setupSW() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("sw.js").then(reg => {
    const ask = w => {
      dialog({ title: "新しい版があります", body: "更新すると最新の版になります。入力中のデータは消えません。", buttons: [{ label: "更新する", value: "go", kind: "pri" }, { label: "あとで", value: null }] })
        .then(r => { if (r.btn === "go") { flush(); w.postMessage("SKIP_WAITING"); } });
    };
    if (reg.waiting && navigator.serviceWorker.controller) ask(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const w = reg.installing; if (!w) return;
      w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) ask(w); });
    });
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (reloaded) return; reloaded = true; location.reload(); });
}

/* ---------- キーボードが出たとき：入力欄をキーボードのすぐ上に見せる ----------
   画面（.app）の高さを「キーボードを除いた見えている高さ」に合わせ、選んだ欄をその中に収める */
const VV = window.visualViewport;
let vvMax = VV ? VV.height : 0;
function fitViewport() {
  if (!VV) return;
  const app = $("#app");
  vvMax = Math.max(vvMax, VV.height);
  const kb = vvMax - VV.height > 140;
  document.body.classList.toggle("kb", kb);
  if (kb) { app.style.height = VV.height + "px"; app.style.top = VV.offsetTop + "px"; app.style.bottom = "auto"; }
  else { app.style.height = ""; app.style.top = ""; app.style.bottom = ""; }
  if (kb) keepFocusVisible();
}
function keepFocusVisible() {
  const el = document.activeElement;
  if (!el || !el.matches || !el.matches("input,select,textarea") || !el.closest("#scroll")) return;
  const sc = $("#scroll"), r = el.getBoundingClientRect(), b = sc.getBoundingClientRect();
  const box = el.closest(".f") || el, rb = box.getBoundingClientRect();
  if (r.bottom > b.bottom - 16 || rb.top < b.top + 8) sc.scrollTop += (rb.top - b.top) - Math.max(8, (b.height - (rb.bottom - rb.top)) * 0.35);
}
if (VV) { VV.addEventListener("resize", fitViewport); VV.addEventListener("scroll", fitViewport); }
window.addEventListener("orientationchange", () => { setTimeout(() => { vvMax = VV ? VV.height : 0; fitViewport(); }, 500); });
document.addEventListener("focusin", e => {
  if (!e.target.matches || !e.target.matches("input,select,textarea")) return;
  setTimeout(keepFocusVisible, 60); setTimeout(keepFocusVisible, 380);   // キーボードが出きるのを待ってもう一度
});

/* ---------- 起動 ---------- */
load();
const ui = loadUI();
if (ui && ui.siteId && DB.sites.some(s => s.id === ui.siteId)) {
  S.view = "site"; S.siteId = ui.siteId;
  try { history.replaceState({ v: "home" }, ""); history.pushState({ v: "site" }, ""); } catch (e) {}
}
render();
setupSW();
