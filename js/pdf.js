/* 地質調査用測量管理アプリ — 文字埋め込み型の PDF を作る
   ・文字は PDF のテキストとして書く（選択・検索できる）。日本語は PDF 標準の日本語フォント
     （HeiseiKakuGo-W5／Adobe-Japan1）を名前で指定し、フォント本体は埋め込まない。
     表示側（Acrobat、スマホやPCの標準ビューア）が自分の日本語ゴシック体で表示する。
   ・線・表・図はベクターで描く。図は画面と同じ SVG を PDF の線と文字に変換する。
   ・座標は左上が原点、単位はポイント（A4 = 595.28 × 841.89）。 */
"use strict";

const PDF_W = 595.28, PDF_H = 841.89, PDF_M = 36;
/* 文字幅：半角英数字は 0.5、それ以外（全角）は 1.0（フォントの /W 指定と一致させている） */
function pdfCharW(ch) { const c = ch.codePointAt(0); return (c >= 0x20 && c <= 0x7E) ? 0.5 : 1; }
function pdfMeasure(str, size) { let w = 0; for (const ch of String(str ?? "")) w += pdfCharW(ch); return w * size; }
function pdfWrap(str, size, maxW) {
  const lines = []; let cur = "", w = 0;
  for (const ch of String(str ?? "")) {
    const cw = pdfCharW(ch) * size;
    if (w + cw > maxW && cur) { lines.push(cur); cur = ""; w = 0; }
    cur += ch; w += cw;
  }
  if (cur || !lines.length) lines.push(cur);
  return lines;
}
function pdfHex(str) {
  let h = "";
  for (const ch of String(str ?? "")) { let c = ch.codePointAt(0); if (c > 0xFFFF || c < 0x20) c = 0x3F; h += c.toString(16).padStart(4, "0"); }
  return "<" + h.toUpperCase() + ">";
}
function pdfRGB(c) {
  if (!c || c === "none" || c === "transparent") return null;
  let m = /^#([0-9a-f]{3})$/i.exec(c);
  if (m) c = "#" + m[1].split("").map(x => x + x).join("");
  m = /^#([0-9a-f]{6})$/i.exec(c);
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}
const pf = v => (Math.round(v * 100) / 100).toString();

class PdfPage {
  constructor(doc) { this.doc = doc; this.ops = []; }
  _y(y) { return PDF_H - y; }
  _col(c, stroke) { const r = pdfRGB(c); if (r) this.ops.push(r.map(pf).join(" ") + (stroke ? " RG" : " rg")); return !!r; }
  rect(x, y, w, h, o = {}) {
    const f = this._col(o.fill, false), s = this._col(o.stroke, true);
    if (s) this.ops.push(pf(o.lw || 0.6) + " w");
    if (!f && !s) return;
    this.ops.push(pf(x) + " " + pf(this._y(y + h)) + " " + pf(w) + " " + pf(h) + " re " + (f && s ? "B" : f ? "f" : "S"));
  }
  line(x1, y1, x2, y2, o = {}) {
    if (!this._col(o.stroke || "#000", true)) return;
    this.ops.push(pf(o.lw || 0.6) + " w", (o.dash ? "[" + o.dash.map(pf).join(" ") + "] 0 d" : "[] 0 d"));
    this.ops.push(pf(x1) + " " + pf(this._y(y1)) + " m " + pf(x2) + " " + pf(this._y(y2)) + " l S");
    if (o.dash) this.ops.push("[] 0 d");
  }
  poly(pts, o = {}) {   /* pts: [[x,y],...]（左上原点）。close で閉じる */
    if (pts.length < 2) return;
    const f = o.close && this._col(o.fill, false), s = this._col(o.stroke, true);
    if (s) this.ops.push(pf(o.lw || 0.6) + " w", "1 j", (o.dash ? "[" + o.dash.map(pf).join(" ") + "] 0 d" : "[] 0 d"));
    if (!f && !s) return;
    let p = pf(pts[0][0]) + " " + pf(this._y(pts[0][1])) + " m";
    for (let i = 1; i < pts.length; i++) p += " " + pf(pts[i][0]) + " " + pf(this._y(pts[i][1])) + " l";
    if (o.close) p += " h";
    this.ops.push(p + " " + (f && s ? "B" : f ? "f" : "S"));
    if (o.dash) this.ops.push("[] 0 d");
  }
  circle(cx, cy, r, o = {}) {
    const f = this._col(o.fill, false), s = this._col(o.stroke, true);
    if (s) this.ops.push(pf(o.lw || 0.6) + " w", "[] 0 d");
    if (!f && !s) return;
    const k = 0.5523 * r, y = this._y(cy);
    this.ops.push(pf(cx + r) + " " + pf(y) + " m " +
      pf(cx + r) + " " + pf(y + k) + " " + pf(cx + k) + " " + pf(y + r) + " " + pf(cx) + " " + pf(y + r) + " c " +
      pf(cx - k) + " " + pf(y + r) + " " + pf(cx - r) + " " + pf(y + k) + " " + pf(cx - r) + " " + pf(y) + " c " +
      pf(cx - r) + " " + pf(y - k) + " " + pf(cx - k) + " " + pf(y - r) + " " + pf(cx) + " " + pf(y - r) + " c " +
      pf(cx + k) + " " + pf(y - r) + " " + pf(cx + r) + " " + pf(y - k) + " " + pf(cx + r) + " " + pf(y) + " c h " + (f && s ? "B" : f ? "f" : "S"));
  }
  /* 文字。y は文字の下端（ベースライン）。align: left / center / right。rot: 反時計回りの角度（度） */
  text(str, x, y, o = {}) {
    str = String(str ?? ""); if (!str) return;
    const size = o.size || 10, w = pdfMeasure(str, size);
    const a = rad2(o.rot || 0), cs = Math.cos(a), sn = Math.sin(a);
    const off = o.align === "center" ? w / 2 : o.align === "right" ? w : 0;
    const px = x - off * cs, py = this._y(y) - off * sn;
    const tm = pf(cs) + " " + pf(sn) + " " + pf(-sn) + " " + pf(cs) + " " + pf(px) + " " + pf(py) + " Tm";
    if (o.halo) {   /* 文字のまわりを白で縁取り（図の上の数字を読みやすく） */
      this._col(o.halo, true);
      this.ops.push("BT /F1 " + pf(size) + " Tf " + tm + " 1 Tr " + pf(o.haloW || size * 0.3) + " w 1 j " + pdfHex(str) + " Tj ET");
    }
    this._col(o.color || "#000", false);
    if (o.bold) { this._col(o.color || "#000", true); this.ops.push("BT /F1 " + pf(size) + " Tf " + tm + " 2 Tr " + pf(size * 0.022) + " w " + pdfHex(str) + " Tj ET"); }
    else this.ops.push("BT /F1 " + pf(size) + " Tf " + tm + " 0 Tr " + pdfHex(str) + " Tj ET");
  }
  /* 枠の中に収める：はみ出すときは文字を小さくし、それでも入らなければ末尾を「…」に */
  textFit(str, x, y, maxW, o = {}) {
    str = String(str ?? ""); let size = o.size || 10; const min = o.min || size * 0.65;
    while (pdfMeasure(str, size) > maxW && size > min) size -= 0.25;
    if (pdfMeasure(str, size) > maxW) { while (str.length > 1 && pdfMeasure(str + "…", size) > maxW) str = str.slice(0, -1); str += "…"; }
    this.text(str, x, y, Object.assign({}, o, { size }));
  }
  /* 画面と同じ SVG を、この位置・大きさにベクターで描く */
  svg(svgStr, x, y, w, h) {
    const doc = new DOMParser().parseFromString(svgStr, "image/svg+xml"), root = doc.documentElement;
    const vb = (root.getAttribute("viewBox") || ("0 0 " + root.getAttribute("width") + " " + root.getAttribute("height"))).split(/[\s,]+/).map(Number);
    const sc = Math.min(w / vb[2], h / vb[3]), ox = x + (w - vb[2] * sc) / 2 - vb[0] * sc, oy = y + (h - vb[3] * sc) / 2 - vb[1] * sc;
    const P = (a, b) => [ox + a * sc, oy + b * sc];
    const num = (el, n, d = 0) => { const v = parseFloat(el.getAttribute(n)); return Number.isFinite(v) ? v : d; };
    const attr = (el, n, inh) => el.getAttribute(n) ?? inh[n];
    const walk = (el, tx, ty, inh) => {
      for (const c of el.children) {
        const tag = c.tagName.toLowerCase();
        const st = { fill: attr(c, "fill", inh), stroke: attr(c, "stroke", inh), "stroke-width": attr(c, "stroke-width", inh), "font-size": attr(c, "font-size", inh), "font-weight": attr(c, "font-weight", inh), "text-anchor": attr(c, "text-anchor", inh), "stroke-dasharray": c.getAttribute("stroke-dasharray") };
        const lw = (parseFloat(st["stroke-width"]) || 1) * sc;
        const dash = st["stroke-dasharray"] ? st["stroke-dasharray"].split(/[\s,]+/).map(v => parseFloat(v) * sc) : null;
        const tf = c.getAttribute("transform") || "";
        const tr = /translate\(\s*([-\d.e]+)[\s,]+([-\d.e]+)\s*\)/.exec(tf), ro = /rotate\(\s*([-\d.e]+)/.exec(tf);
        const dx = tx + (tr ? +tr[1] : 0), dy = ty + (tr ? +tr[2] : 0);
        if (tag === "g") { walk(c, dx, dy, st); continue; }
        if (tag === "rect") {
          const [px, py] = P(dx + num(c, "x"), dy + num(c, "y"));
          this.rect(px, py, num(c, "width") * sc, num(c, "height") * sc, { fill: st.fill === undefined ? "#000" : st.fill, stroke: st.stroke, lw });
        } else if (tag === "line") {
          const [a1, b1] = P(dx + num(c, "x1"), dy + num(c, "y1")), [a2, b2] = P(dx + num(c, "x2"), dy + num(c, "y2"));
          this.line(a1, b1, a2, b2, { stroke: st.stroke || "#000", lw, dash });
        } else if (tag === "polyline" || tag === "polygon") {
          const nums = (c.getAttribute("points") || "").trim().split(/[\s,]+/).map(Number), pts = [];
          for (let i = 0; i + 1 < nums.length; i += 2) pts.push(P(dx + nums[i], dy + nums[i + 1]));
          this.poly(pts, { close: tag === "polygon", fill: tag === "polygon" ? (st.fill === undefined ? "#000" : st.fill) : null, stroke: st.stroke, lw, dash });
        } else if (tag === "path") {
          const tk = (c.getAttribute("d") || "").match(/[MLZmlz]|-?\d*\.?\d+(?:e-?\d+)?/g) || [];
          let pts = [], close = false, cmd = "M";
          for (let i = 0; i < tk.length; i++) {
            const t = tk[i];
            if (/^[MLZmlz]$/.test(t)) { cmd = t.toUpperCase(); if (cmd === "Z") close = true; continue; }
            pts.push(P(dx + +t, dy + +tk[i + 1])); i++;
          }
          this.poly(pts, { close, fill: st.fill === undefined ? "#000" : st.fill, stroke: st.stroke, lw });
        } else if (tag === "circle") {
          const [px, py] = P(dx + num(c, "cx"), dy + num(c, "cy"));
          this.circle(px, py, num(c, "r") * sc, { fill: st.fill === undefined ? "#000" : st.fill, stroke: st.stroke, lw });
        } else if (tag === "text") {
          const size = (parseFloat(st["font-size"]) || 10) * sc, bold = /^(bold|[6-9]00)$/.test(st["font-weight"] || "");
          const al = st["text-anchor"] === "middle" ? "center" : st["text-anchor"] === "end" ? "right" : "left";
          const [px, py] = P(dx + num(c, "x"), dy + num(c, "y"));
          const halo = c.getAttribute("paint-order") === "stroke" && st.stroke && st.stroke !== "none" ? st.stroke : null;
          this.text(c.textContent, px, py, { size, bold, align: al, color: st.fill || "#000", rot: ro ? -parseFloat(ro[1]) : 0, halo, haloW: halo ? (parseFloat(st["stroke-width"]) || 3) * sc : 0 });
        }
      }
    };
    walk(root, 0, 0, {});
  }
}
function rad2(d) { return d * Math.PI / 180; }

class PdfDoc {
  constructor(title) { this.title = title || ""; this.pages = []; }
  page() { const p = new PdfPage(this); this.pages.push(p); return p; }
  blob() {
    const enc = new TextEncoder(), chunks = [], offs = [];
    let len = 0;
    const push = s => { const b = enc.encode(s); chunks.push(b); len += b.length; };
    const obj = (id, body) => { offs[id] = len; push(id + " 0 obj\n" + body + "\nendobj\n"); };
    push("%PDF-1.4\n%\u00E2\u00E3\u00CF\u00D3\n");
    const n = this.pages.length, first = 7;
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, "<< /Type /Pages /Kids [" + this.pages.map((_, i) => (first + i * 2) + " 0 R").join(" ") + "] /Count " + n + " >>");
    obj(3, "<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiKakuGo-W5 /Encoding /UniJIS-UCS2-H /DescendantFonts [4 0 R] >>");
    obj(4, "<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiKakuGo-W5 /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor 5 0 R /DW 1000 /W [1 95 500 231 325 500] >>");
    obj(5, "<< /Type /FontDescriptor /FontName /HeiseiKakuGo-W5 /Flags 4 /FontBBox [-92 -250 1010 922] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 737 /StemV 114 >>");
    obj(6, "<< /Title " + pdfHex("\uFEFF" + this.title) + " /Producer " + pdfHex("\uFEFF" + APP.name + " " + APP.ver) + " /CreationDate (D:" + new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14) + ") >>");
    this.pages.forEach((p, i) => {
      const pid = first + i * 2, cid = pid + 1, content = p.ops.join("\n");
      obj(pid, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + PDF_W + " " + PDF_H + "] /Resources << /Font << /F1 3 0 R >> >> /Contents " + cid + " 0 R >>");
      obj(cid, "<< /Length " + enc.encode(content).length + " >>\nstream\n" + content + "\nendstream");
    });
    const total = first + n * 2, xref = len;
    let x = "xref\n0 " + total + "\n0000000000 65535 f \n";
    for (let i = 1; i < total; i++) x += String(offs[i]).padStart(10, "0") + " 00000 n \n";
    push(x + "trailer\n<< /Size " + total + " /Root 1 0 R /Info 6 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
    return new Blob(chunks, { type: "application/pdf" });
  }
}

/* ---------- 帳票の共通部品 ---------- */
/* 見出し：タイトル → 下線 → その下に現場名（省略せず折り返す）・観測日・観測者などをまとめる。戻り値は表を始める y */
function pdfHeader(pg, title, sub, metaLines) {
  const M = PDF_M, W = PDF_W - 2 * M;
  pg.text(title, M, M + 17, { size: 17, bold: true });
  if (sub) pg.text(sub, M + pdfMeasure(title, 17) + 10, M + 17, { size: 12, bold: true, color: "#1D4636" });
  pg.rect(M, M + 24, W, 1.4, { fill: "#000" });
  let y = M + 40;
  const labW = 46;
  metaLines.forEach(([lab, val]) => {
    pg.text(lab, M, y, { size: 9.5, color: "#444" });
    pdfWrap(val || "—", 10.5, W - labW).forEach((ln, i) => { pg.text(ln, M + labW, y + i * 14, { size: 10.5, bold: i === 0 && lab === "現場名" }); if (i) y += 14; });
    y += 15;
  });
  return y + 4;
}
function pdfFooters(doc, notes) {
  const M = PDF_M, n = doc.pages.length, stamp = fmtStamp(Date.now());
  doc.pages.forEach((pg, i) => {
    const note = Array.isArray(notes) ? notes[i] : notes;
    if (note) pdfWrap(note, 8, PDF_W - 2 * M).slice(0, 2).forEach((ln, j, arr) => pg.text(ln, M, PDF_H - M - 14 - (arr.length - 1 - j) * 11, { size: 8, color: "#333" }));
    pg.text("作成 " + stamp + "　" + APP.name, M, PDF_H - M, { size: 8, color: "#555" });
    pg.text((i + 1) + " / " + n, PDF_W - M, PDF_H - M, { size: 8.5, align: "right" });
  });
}
/* 表。cols: [{ k, t, w, al }]、rows: { kind:"g", text } または { kind:"r", 列キー: 文字, tint, red }
   ページに入りきらない分は次のページへ。各ページの見出しは makeHead(pg) で描く（戻り値は表の上端） */
function pdfTablePages(doc, makeHead, cols, rows, notes, note) {
  const M = PDF_M, W = PDF_W - 2 * M, TH = 20, RH = 17, FOOT = 40;
  cols = cols.map(c => Object.assign({ w: 1 }, c));
  const tw = cols.reduce((a, c) => a + c.w, 0);
  let cx = M; cols.forEach(c => { c.x = cx; c.px = W * c.w / tw; cx += c.px; });
  let i = 0;
  do {
    const pg = doc.page(); notes.push(note);
    let y = makeHead(pg);
    const y0 = y;
    pg.rect(M, y, W, TH, { fill: "#E8EDEA" });
    cols.forEach(c => pg.textFit(c.t, c.x + c.px / 2, y + TH / 2 + 3, c.px - 4, { size: 8, bold: true, align: "center" }));
    y += TH;
    const maxY = PDF_H - M - FOOT;
    while (i < rows.length && y + RH <= maxY) {
      const r = rows[i++];
      if (r.kind === "g") {
        pg.rect(M, y, W, RH, { fill: "#DCE5E0" });
        pg.textFit(r.text, M + 5, y + RH / 2 + 3.4, W - 10, { size: 8.8, bold: true });
      } else {
        if (r.tint) pg.rect(M, y, W, RH, { fill: r.tint });
        cols.forEach((c, j) => {
          const v = r[c.k] ?? "", col = r.red && j === 0 ? "#B3271E" : "#000";
          if (c.al === "l") pg.textFit(v, c.x + 4, y + RH / 2 + 3.4, c.px - 8, { size: 9.5, bold: j === 0, color: col });
          else pg.textFit(v, c.x + c.px - 4, y + RH / 2 + 3.4, c.px - 8, { size: 9.5, align: "right", color: col });
        });
        cols.slice(1).forEach(c => pg.line(c.x, y, c.x, y + RH, { lw: 0.4 }));
      }
      pg.line(M, y + RH, M + W, y + RH, { lw: 0.4 });
      y += RH;
    }
    pg.rect(M, y0, W, y - y0, { stroke: "#000", lw: 0.9 });
    cols.slice(1).forEach(c => pg.line(c.x, y0, c.x, y0 + TH, { lw: 0.4 }));
    pg.line(M, y0 + TH, M + W, y0 + TH, { lw: 0.6 });
  } while (i < rows.length);
}
/* 図のページ：見出し＋SVG の図（ベクター）＋凡例。図の下に続けて何か書くときは after(pg, y) */
function pdfFigurePage(doc, makeHead, svg, figH, legend, notes, note, after) {
  const M = PDF_M, W = PDF_W - 2 * M;
  const pg = doc.page(); notes.push(note);
  const y = makeHead(pg), h = figH || Math.min(W * 1.0, PDF_H - M - 60 - y);
  if (svg) { pg.svg(svg, M, y, W, h); pg.rect(M, y, W, h, { stroke: "#000", lw: 0.7 }); }
  else pg.text("座標がそろっていないため、図を描けませんでした。", M, y + 20, { size: 10, color: "#B3271E" });
  let yy = y + h + 14;
  if (legend) { pg.text(legend, M, yy, { size: 8.5, color: "#333" }); yy += 14; }
  if (after) after(pg, yy + 6);
}
/* 出力ファイル名：「種類_現場名_日付」 */
function outName(kind, s, ext) { return kind + "_" + safeName(s.name) + "_" + ymd() + "." + ext; }
