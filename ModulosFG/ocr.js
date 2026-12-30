/* ocr.js — lee páginas escaneadas dentro del navegador (Tesseract, Apache 2.0). Nada sale del equipo.
   El motor y los idiomas viajan en base64 dentro de ocr-motor.js, ocr-spa.js y ocr-eng.js, y se cargan recién cuando hacen falta. */
(() => {
const O = window.OCR = {}; let url = null, pool = [], langs = '', wait = [];
const script = f => new Promise((ok, no) => { const t = document.getElementById(f), s = document.createElement('script'); if (t) { s.textContent = t.textContent; document.head.append(s); return ok(); } s.src = f + '.js'; s.onload = ok; s.onerror = () => no(new Error('No se pudo cargar el lector de escaneos. Fijate la conexión y probá de nuevo.')); document.head.append(s); });
const load = async k => { window.OCRD ||= {}; if (!OCRD[k]) await script('ocr-' + k); return OCRD[k]; };
O.start = async (lg, n) => {
  if (pool.length && langs === lg) return; await O.stop(); await load('motor'); const L = lg.split('+'); for (const l of L) await load(l);
  /* el motor pide el idioma por la red: se le contesta desde memoria */
  const un = `const B=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));`, data = L.map(l => `${JSON.stringify(l)}:${JSON.stringify(OCRD[l])}`).join(',');
  url = URL.createObjectURL(new Blob([un, `const D={${data}};self.fetch=async u=>{const k=Object.keys(D).find(k=>String(u).includes('/'+k+'.'));if(!k)throw new Error('sin red');return new Response(B(D[k]))};\n`, OCRD.motor.core, '\n;self.TesseractCore=self.TesseractCore||TesseractCore;\n', OCRD.motor.worker], { type: 'text/javascript' }));
  langs = lg; const mk = async () => { let bad; const err = new Promise((_, no) => bad = no), w = await Promise.race([Tesseract.createWorker(L, 1, { workerPath: url, workerBlobURL: false, corePath: 'x.js', langPath: 'http://x', cacheMethod: 'none', gzip: true, errorHandler: e => bad(new Error('El lector de escaneos falló: ' + (e?.message || e))) }), err, new Promise((_, no) => setTimeout(() => no(new Error('El lector de escaneos no arrancó en este navegador')), 60000))]); await w.setParameters({ tessedit_pageseg_mode: '3', thresholding_method: '2' }); return w; };
  pool = [await mk()]; for (let i = 1; i < n; i++) pool.push(await mk().catch(() => null)); pool = pool.filter(Boolean); wait = [...pool];
};
O.size = () => pool.length;
O.stop = async () => { const p = pool; pool = []; wait = []; await Promise.all(p.map(w => w.terminate().catch(() => { }))); if (url) URL.revokeObjectURL(url); url = null; };
const Q = []; const take = () => wait.length ? Promise.resolve(wait.pop()) : new Promise(r => Q.push(r)), give = w => { const r = Q.shift(); r ? r(w) : wait.push(w); };
/* canvas -> líneas con el mismo formato que las del texto del PDF (y crece hacia arriba) */
O.page = async (canvas, scale, height) => { const mk = O.marks(canvas), w = await take(); try { const r = await w.recognize(canvas, {}, { blocks: true, text: false }); return O.build(r.data.blocks || [], canvas, scale, height, mk); } finally { give(w); } };
/* mira la imagen: grosor de letra de cada palabra (negrita), marcas de título (barra, línea o cuadrado negro) y dibujos */
/* cuadrados y barras negras macizas que adornan los títulos: se anotan y se borran, para que no se lean como letras */
O.marks = c => {
  const W = c.width, H = c.height, x = c.getContext('2d'), I = x.getImageData(0, 0, W, H), d = I.data, S = 11, w = W / S | 0, h = H / S | 0, full = new Uint8Array(w * h), out = [], dark = (a, b) => d[(b * W + a) * 4 + 1] < 95;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let ok = 1; for (let b = 1; ok && b < S; b += 3) for (let a = 1; a < S; a += 3) if (!dark(i * S + a, j * S + b)) { ok = 0; break; } full[j * w + i] = ok; }
  const seen = new Uint8Array(w * h); for (let s = 0; s < full.length; s++) { if (!full[s] || seen[s]) continue; const st = [s]; seen[s] = 1; let x0 = w, x1 = 0, y0 = h, y1 = 0; while (st.length) { const p = st.pop(), a = p % w, b = p / w | 0; x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); for (const q of [a && p - 1, a < w - 1 && p + 1, p - w, p + w]) if (q > 0 && full[q] && !seen[q]) { seen[q] = 1; st.push(q); } }
    let X0 = x0 * S, X1 = (x1 + 1) * S, Y0 = y0 * S, Y1 = (y1 + 1) * S; const my = Y0 + Y1 >> 1, mx = X0 + X1 >> 1; while (X0 > 0 && dark(X0 - 1, my) && dark(X0 - 1, my + 3)) X0--; while (X1 < W && dark(X1, my) && dark(X1, my + 3)) X1++; while (Y0 > 0 && dark(mx, Y0 - 1) && dark(mx + 4, Y0 - 1)) Y0--; while (Y1 < H && dark(mx, Y1) && dark(mx + 4, Y1)) Y1++;
    const bw = X1 - X0, bh = Y1 - Y0; if (bh < 14 || bh > 60 || bw < 14 || (bw > 60 && bw < 150) || X0 < W * .015) continue; let n = 0, t = 0; for (let b = Y0; b < Y1; b += 2) for (let a = X0; a < X1; a += 2) { t++; if (dark(a, b)) n++; } if (n < t * .93) continue;
    /* alrededor tiene que haber papel: si no, es parte de un dibujo o de una letra grande */
    let p = 0, q = 0; for (let a = X0 - 6; a < X1 + 6; a += 2) for (const b of [Y0 - 7, Y1 + 7]) if (a > 0 && a < W && b > 0 && b < H) { q++; if (!dark(a, b)) p++; } for (let b = Y0 + 4; b < Y1 - 2; b += 2) for (const a of [X0 - 7, X1 + 7]) if (a > 0 && a < W) { q++; if (!dark(a, b)) p++; } if (p < q * .85) continue;
    out.push({ x0: X0, x1: X1, y0: Y0, y1: Y1 }); }
  for (const m of out) { x.fillStyle = '#fff'; x.fillRect(m.x0 - 3, m.y0 - 3, m.x1 - m.x0 + 6, m.y1 - m.y0 + 6); } return out;
};
const look = (c, marks) => {
  const W = c.width, H = c.height, d = c.getContext('2d').getImageData(0, 0, W, H).data, g = new Uint8Array(W * H); for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = d[j + 1];
  const cl = (v, m) => Math.max(0, Math.min(m, Math.round(v)));
  const thick = b => { const x0 = cl(b.x0, W), x1 = cl(b.x1, W), y0 = cl(b.y0, H), y1 = cl(b.y1, H), h = new Uint32Array(256); let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { h[g[y * W + x]]++; n++; } if (n < 30) return 0;
    const pc = q => { let a = 0; for (let v = 0; v < 256; v++) if ((a += h[v]) >= n * q) return v; return 255; }, lo = pc(.04), hi = pc(.8), t = lo + (hi - lo) * .5; if (hi - lo < 50) return 0; let A = 0, R = 0;
    for (let y = y0; y < y1; y++) for (let x = x0, r = 0; x <= x1; x++) { if (x < x1 && g[y * W + x] < t) r++; else if (r) { if (r < (y1 - y0) * .6) { A += r; R++; } r = 0; } } return R > 8 ? A / R : 0; };
  /* 2: barra gruesa arriba. 1: cuadrado a la izquierda o línea fina arriba */
  const mark = (b, h) => { for (const q of marks) { const bar = q.x1 - q.x0 > h * 3; if (bar ? q.y1 < b.y0 + h * .3 && b.y0 - q.y1 < h * 1.3 && q.x0 < b.x0 + h * 2 && q.x1 > b.x0 + h : q.x1 < b.x0 + h * .4 && b.x0 - q.x1 < h * 1.2 && q.y0 < b.y1 && q.y1 > b.y0) return bar ? 2 : 1; }
    const x0 = cl(b.x0 - h * 1.5, W), x1 = cl(b.x0 + h * 9, W), y0 = cl(b.y0 - h * 1.5, H), y1 = cl(b.y0 + h * .1, H); for (let y = y0; y < y1; y++) for (let x = x0, r = 0; x < x1; x++) if (g[y * W + x] < 120) { if (++r > h * 5) return 1; } else r = 0; return 0; };
  /* dibujos: manchas de tinta que no son renglones de texto */
  const frames = [], figs = (lines, bh) => { const q = Math.max(4, Math.round(bh / 3)), w = Math.ceil(W / q), h = Math.ceil(H / q), ink = new Uint8Array(w * h), txt = new Uint8Array(w * h); for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (g[y * W + x] < 110) ink[(y / q | 0) * w + (x / q | 0)] = 1;
    for (const b of lines) for (let y = Math.max(0, (b.y0 - 3) / q | 0); y <= Math.min(h - 1, (b.y1 + 3) / q | 0); y++) for (let x = Math.max(0, (b.x0 - 3) / q | 0); x <= Math.min(w - 1, (b.x1 + 3) / q | 0); x++) { txt[y * w + x] = 1; ink[y * w + x] = 0; }
    const seen = new Uint8Array(w * h), out = [], st = []; for (let i = 0; i < ink.length; i++) { if (!ink[i] || seen[i]) continue; let x0 = w, x1 = 0, y0 = h, y1 = 0, n = 0; st.push(i); seen[i] = 1; while (st.length) { const p = st.pop(), px = p % w, py = p / w | 0; n++; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const a = px + dx, b = py + dy; if (a < 0 || b < 0 || a >= w || b >= h) continue; const k = b * w + a; if (ink[k] && !seen[k]) { seen[k] = 1; st.push(k); } } }
      out.push({ x0, x1: x1 + 1, y0, y1: y1 + 1, n }); }
    const area = b => (b.x1 - b.x0) * (b.y1 - b.y0);
    /* recuadros con borde y texto adentro: tinta en los cuatro lados */
    frames.push(...out.filter(b => area(b) > w * h * .06 && b.x1 - b.x0 < w * .93).filter(b => { const side = (n, f) => { let k = 0; for (let i = 0; i < n; i++) if (f(i)) k++; return k > n * .8; }, on = (x, y) => { for (let d = 0; d < 3; d++) if (ink[(y + d) * w + x] || ink[(y - d) * w + x] || ink[y * w + x + d] || ink[y * w + x - d]) return 1; return 0; }; const X = b.x1 - b.x0, Y = b.y1 - b.y0;
      if (!(side(X, i => on(b.x0 + i, b.y0)) && side(X, i => on(b.x0 + i, b.y1 - 1)) && side(Y, i => on(b.x0, b.y0 + i)) && side(Y, i => on(b.x1 - 1, b.y0 + i)))) return false; let t = 0; for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) t += txt[y * w + x]; return t > area(b) * .2; }).map(b => ({ x0: b.x0 * q, y0: b.y0 * q, x1: b.x1 * q, y1: b.y1 * q })));
    let big = out.filter(b => area(b) > w * h * .02 && b.x1 - b.x0 > w * .1 && b.y1 - b.y0 > h * .06 && !(b.x1 - b.x0 > w * .9 && b.y1 - b.y0 < h * .2) && !(b.x0 < w * .03 && b.x1 < w * .12) && !(b.x1 > w * .97 && b.x0 > w * .88));
    big = big.filter(b => { let t = 0; for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) t += txt[y * w + x]; return t < area(b) * .3 && b.n > area(b) * .08; }).sort((a, b) => area(b) - area(a));
    return big.filter((b, i) => !big.slice(0, i).some(o => b.x0 >= o.x0 - 2 && b.x1 <= o.x1 + 2 && b.y0 >= o.y0 - 2 && b.y1 <= o.y1 + 2)).map(b => ({ x0: b.x0 * q, y0: b.y0 * q, x1: Math.min(W, b.x1 * q), y1: Math.min(H, b.y1 * q) })); };
  /* claridad del papel alrededor de las letras: distingue los recuadros grises */
  const paper = b => { const x0 = cl(b.x0, W), x1 = cl(b.x1, W), y0 = cl(b.y0, H), y1 = cl(b.y1, H); let s = 0, n = 0; for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { const v = g[y * W + x]; if (v > 130) { s += v; n++; } } return n ? s / n : 0; };
  return { thick, mark, figs, frames, paper, W, H };
};
O.build = (blocks, canvas, k, H, marks = []) => {
  const L = look(canvas, marks), all = blocks.flatMap(b => b.paragraphs.flatMap(p => p.lines)), hs = all.map(l => l.rowAttributes?.rowHeight || l.bbox.y1 - l.bbox.y0).sort((a, b) => a - b), bh = hs[hs.length >> 1] || 30;
  const good = all.filter(l => { const w = l.words.filter(w => w.text.trim()); return w.length && w.reduce((a, x) => a + x.confidence * x.text.length, 0) / w.reduce((a, x) => a + x.text.length, 0) > 72 && /\p{L}{3}/u.test(l.words.map(x => x.text).join(' ')); });
  const F = L.figs(good.flatMap(l => l.words.map(w => w.bbox)), bh), inF = b => { const x = (b.x0 + b.x1) / 2, y = (b.y0 + b.y1) / 2; return F.some(f => x > f.x0 && x < f.x1 && y > f.y0 && y < f.y1); };
  const nearF = b => F.some(f => b.x1 > f.x0 && b.x0 < f.x1 && b.y0 > f.y0 - bh && b.y0 < f.y1 + bh * 2.7);
  for (const l of all) { const out = []; let ws = l.words.filter(w => w.text.trim() && !inF(w.bbox)), prev = null; for (const w of ws) w.t = L.thick(w.bbox);
    for (let i = 0; i < ws.length; i++) { const w = ws[i]; if (!prev || w.bbox.x0 - prev.bbox.x1 > bh * 1.1) { const m = L.mark(w.bbox, bh); if (m && !nearF(w.bbox)) w.m = m; } out.push(w); prev = w; }
    l.words = out; if (out.length) l.pp = out.reduce((a, w) => a + L.paper(w.bbox), 0) / out.length; }
  { const v = all.filter(l => l.pp).map(l => l.pp).sort((a, b) => b - a), top = v[v.length * .15 | 0]; for (const l of all) if (l.pp && l.pp < top - 22) l.gr = 1; for (const l of all) if (L.frames.some(f => l.bbox.x0 > f.x0 && l.bbox.x1 < f.x1 && l.bbox.y0 > f.y0 && l.bbox.y1 < f.y1)) l.gr = 1; }
  const out = O.lines(blocks, k, H); out.fig = F.map(f => ({ box: [f.x0 / L.W, f.y0 / L.H, (f.x1 - f.x0) / L.W, (f.y1 - f.y0) / L.H].map(v => Math.round(v * 1000) / 1000), x: f.x0 / k, r: f.x1 / k, y1: H - f.y0 / k, y0: H - f.y1 / k })); return out;
};
O.lines = (blocks, k, H) => {
  const out = [], r1 = n => Math.round(n * 10) / 10;
  const lines = blocks.flatMap(b => b.paragraphs.flatMap(p => p.lines)).map(l => [l, l.words]);
  for (const [l, words] of lines) {
    let ws = words.filter(w => w.text.trim() && !(/^[—_~|=»«<>]+$/.test(w.text.trim()) && w.confidence < 75)); while (ws.length > 1 && !/[\p{L}\d]{2}|(\p{L}[.]){3}/u.test(ws[0].text) && (ws[0].confidence < 60 || !/[\p{L}\d([]/u.test(ws[0].text))) ws = ws.slice(1);
    while (ws.length > 1 && /^[^\p{L}\d.)\]!?»”"]+$/u.test(ws[ws.length - 1].text)) ws = ws.slice(0, -1);
    if (!ws.length) continue; const c = ws.reduce((a, w) => a + w.confidence * w.text.length, 0) / ws.reduce((a, w) => a + w.text.length, 0);
    let s = ws.map(w => w.text.trim().replace(/\s+/g, '')).join(' ').replace(/(^|[\s(+])\|(?=\s+\p{L})/gu, '$11').replace(/[‘’´`]/g, '’').replace(/^[.·](?=\p{Lu}\p{Ll})/u, '•').trim(); const let_ = (s.match(/[\p{L}\d]/gu) || []).length;
const sure = ws.filter(w => w.confidence > 80 && /\p{L}{3}/u.test(w.text)).length >= ws.length / 2; if ((!sure && c < (let_ > 9 && /^[^\p{L}]*\p{Lu}{2}/u.test(s) ? 30 : 45)) || !let_ || (!sure && c < 70 && let_ < 5) || (c < 70 && let_ < s.replace(/\s/g, '').length * .45) || let_ < s.replace(/\s/g, '').length * .3) continue;
    const x = ws[0].bbox.x0, r = ws[ws.length - 1].bbox.x1; out.push({ s, x: r1(x / k), r: r1(r / k), y: r1(H - l.bbox.y1 / k), h: r1((l.rowAttributes?.rowHeight || l.bbox.y1 - l.bbox.y0) / k), c: Math.round(c), ocr: 1, w: ws.map(w => [r1(w.bbox.x0 / k), r1(w.bbox.x1 / k), Math.round((w.t || 0) / k * 100), w.m || 0]), ...(l.gr ? { gr: 1 } : {}), runs: [{ s }] });
  }
  return out;
};
})();
