/* auto.js — carga automática: recorre el texto de todo el PDF y arma las fichas del ruleset elegido */
(() => {
const A = window.AUTO = {}, plain = RS.plain, rx = RS.rx;
const SKIP = new Set(['encounter', 'image', 'charsheet', 'battle', 'battlerandom', 'note', 'notes', 'quest', 'location', 'tables', 'table', 'treasureparcels', 'treasureparcel', 'effects', 'modifiers', 'storytemplate', 'picture', 'partysheet']);

/* ---------- títulos ---------- */
/* 2: seguro un título. 1: puede ser. 0: texto común */
const camel = s => (/(^|\s)\p{Lu}{3,}(\s|$)/u.test(s) && (s.match(/\p{Lu}/gu) || []).length > (s.match(/\p{L}/gu) || []).length * .4) || /\p{Ll}\p{Lu}/u.test(s) || /(^|\s)\p{Lu}\p{Lu}\p{Ll}/u.test(s);
/* marca los títulos de un escaneo. Un renglón pegado a otro que no terminó la frase no es un título */
A.heads = (all, body) => { all.forEach((l, i) => { l.hd0 = A.head(l, body); const p = all[i - 1]; if (l.ocr && l.hd0 === 2 && l.h < body * 1.3 && p && !p.hd0 && p.y > l.y && p.y - l.y < Math.max(l.h, body) * 1.5 && Math.abs(p.x - l.x) < 40 && !/[.!?…:»”"\])\d]\s*$/.test(p.s)) l.hd0 = 1; if (l.ocr) { l.hd = l.hd0 === 2; delete l.lv; delete l.hc; } }); };
A.head = (l, body) => {
  const s = l.s.replace(/[\[(].*$/, '').trim(), L = s.match(/\p{L}/gu) || []; if (L.length < 3 || s.length > 75 || /[.,;]$/.test(l.s.trim()) || !/^[^\p{L}]{0,3}\p{Lu}/u.test(s)) return 0;
  const up = L.filter(c => /\p{Lu}/u.test(c)).length / L.length; if (/:$/.test(s) && up < .5) return 0; const w = s.split(/\s+/).filter(x => /\p{L}{4}/u.test(x));
  if (l.h >= body * (l.ocr ? 1.3 : 1.15) && w.length < 12) return 2; if (up > .75 && L.length > 3) return 2; if (l.ocr && camel(s) && w.length < 9) return 2;
  if (l.ocr && l.h >= body * 1.17 && s.length < 45 && w.every(x => /^[^\p{L}]?\p{Lu}/u.test(x))) return 2;
  if (!l.ocr && l.runs.every(r => r.b || !r.s.trim()) && s.length < 60) return 2;
  return w.length && w.length < 9 && w.every(x => /^[^\p{L}]?\p{Lu}/u.test(x)) ? 1 : 0;
};
/* nombre legible. Las versalitas de un escaneo salen "PerspPIiCaz": se unen letras repetidas y se compara con las palabras del propio libro */
const dist = (a, b, max) => { if (Math.abs(a.length - b.length) > max) return 9; let p = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; } return p[b.length]; };
A.vocab = lines => { const v = new Map(); for (const l of lines) if (!l.hd0) for (const w of l.s.toLowerCase().match(/\p{L}+/gu) || []) v.set(w, (v.get(w) || 0) + 1); const by = new Map(), sh = [...v].filter(([w, n]) => w.length < 4 && w.length > 1 && n > 8).sort((a, b) => b[1] - a[1]).map(x => x[0]); for (const [w, n] of v) if (w.length > 3 && n > 1) { const k = plain(w)[0]; (by.get(k) || by.set(k, []).get(k)).push([w, n, plain(w)]); } return { v, by, sh, ok: w => v.get(w) > 1 }; };
const word = (w, V, sure) => { const b = w.replace(/(\p{L})(\p{L})/gu, (m, a, c) => a !== c && a.toLowerCase() === c.toLowerCase() ? c : m).replace(/(\p{L})(\p{L})/gu, (m, a, c) => a !== c && plain(a) === plain(c) ? a : m).toLowerCase(); if (!V || b.length < 2 || V.v.has(b) && b.length > 3 || (sure && b.length > 3 && b === w.toLowerCase())) return b; { const c = b.replace(/([aiu])\1/g, '$1').replace(/([^\Wrlcn])\1/gu, (m, a) => V.v.has(b.replace(m, a)) ? a : m); if (c !== b) return c; } if (b.length < 4) return V.sh.includes(b) || b.length === 1 ? b : V.sh.find(x => x.length === b.length && dist(x, b, 1) === 1) || b; const p = plain(b), max = b.length > 7 ? 2 : 1; let best = null; for (const [x, n, q] of V.by.get(p[0]) || []) { const d = dist(p, q, max); if (d <= max && (!best || d < best[1] || (d === best[1] && n > best[2]))) best = [x, d, n]; } return best ? best[0] : b; };
A.name = (s, V, ocr, sure) => {
  s = s.replace(/\s+/g, ' ').replace(/^[^\p{L}\d¡¿"“«]+/u, '').replace(/[^\p{L}\d)!?"”»]+$/u, '').trim(); const L = s.match(/\p{L}/gu) || [], up = L.filter(c => /\p{Lu}/u.test(c)).length / (L.length || 1);
  if (!(up > .75 || (ocr && camel(s)))) return (ocr ? s.replace(/\p{L}+/gu, w => { const b = word(w, V, sure); return b === w.toLowerCase() ? w : /^\p{Lu}/u.test(w) ? b[0].toUpperCase() + b.slice(1) : b; }) : s).slice(0, 120);
  s = s.replace(/[\p{L}]+/gu, w => ocr ? word(w, V, sure) : w.toLowerCase()); return (s.replace(/(^|[(“"«]\s*)(\p{L})/gu, (m, a, c) => a + c.toUpperCase())).slice(0, 120);
};

/* ---------- etiquetas de cada tipo ---------- */
const COST = ['puntos', 'puntos de experiencia', 'coste', 'costo', 'cost', 'points', 'px', 'xp', 'precio'];
const labels = (id, node, t) => {
  const sp = A.special(id, node); if (sp?.labels) return { all: sp.labels.map(n => [n, n]), num: new Set(sp.num || []), bare: sp.bare, need: sp.need || 4 };
  const fs = t.fields.filter(f => /^(string|number)$/.test(f.t) && !f.c), all = fs.flatMap(f => RS.names(f).map(n => [n, f.k])), num = new Set(fs.filter(f => f.t === 'number').flatMap(RS.names)); return { all, num, need: fs.length <= 4 ? 2 : 3 };
};
const matcher = L => {
  const alt = [...new Set(L.all.map(a => rx(a[0])))].sort((a, b) => b.length - a.length).join('|'); if (!alt) return null; const key = new Map(L.all.map(a => [a[0], a[1]]).reverse());
  const re = new RegExp(`(^|[^a-z0-9])(${alt})\\s*(?:\\([^)]{0,30}\\)\\s*)?(?:/\\s*(${alt})\\s*)?[:：]`, 'g'), nu = [...L.num].map(rx).sort((a, b) => b.length - a.length).join('|'), rn = nu ? new RegExp(`(^|[^a-z0-9])(${nu})\\s*[.]?\\s*[-+−–]?\\d{1,4}(?![\\dgdk])`, 'g') : null;
  return p => { const ks = new Set(); let start = false; for (const m of p.matchAll(re)) { const at = m.index + m[1].length; if (at < 6 && !/[a-z]{4}/.test(p.slice(0, at))) start = true; for (const x of [m[2], m[3]]) if (x) ks.add(key.get(x)); }
    if (rn) { const b = [...p.matchAll(rn)]; if (b.length > 1 || (L.bare && b.length)) { for (const m of b) ks.add(key.get(m[2])); if (b[0].index < 6) start = true; } } return ks.size ? { ks, start } : null; };
};

/* un escaneo lee "ACUA: 2" o "Anilo/Maestríd:": se corrige la palabra si está a una letra de una etiqueta conocida */
const relabel = (all, ls, nums) => {
  const W = [...new Set(ls.filter(x => /^[a-z]{4,}$/.test(x)))], S = new Set(W), memo = new Map(), near = w => { if (!memo.has(w)) { const c = W.filter(x => dist(w, x, 1) <= 1); memo.set(w, c.length === 1 ? c[0] : null); } return memo.get(w); }, nearN = w => { const c = nums.filter(x => x.length > 3 && dist(w, x, 1) <= 1); return c.length === 1 ? c[0] : null; };
  for (const l of all) { const s = l.s.replace(/\p{L}{4,}(?=\s*[:/])|\p{L}{3}(?=\s*:\s*\d)|\p{Lu}[\p{L}]{3,}(?=\s+\d)/gu, (w, at) => { const p = plain(w); if (S.has(p) || (!/^\s*[:/]/.test(l.s.slice(at + w.length)) && w.replace(/[^\p{Lu}]/gu, '').length < w.length * .5) || (/^\s*[:/]/.test(l.s.slice(at + w.length)) && at > 24 && w !== w.toUpperCase())) return w; const n = /^\s*:\s*\d/.test(l.s.slice(at + w.length)) && nearN(p) || near(p); return n ? n.toUpperCase() : w; }); if (s !== l.s) { l.s = s; l.runs = [{ s }]; l.p = plain(s); } }
};

/* ---------- buscar fichas ----------
   pages: [{n, lines, height}]. Devuelve { recs:[{type,name,page,lines,vals,n,warn}], rest:[{n,lines}] } */
A.scan = (pages, ruleset, only) => {
  const all = pages.flatMap(p => p.lines.map(l => ({ ...l, pg: p.n }))), g = RS.get(ruleset), types = Object.entries(g.types).filter(([n]) => !SKIP.has(n) && (!only || only.has(n)));
  const body = FG.bodySize(all.length ? all : [{ s: 'x', h: 10 }]); const mk = A.marked = FG.dress([{ lines: all }]); const lv = all.map(l => [l.lv, l.hc]); A.heads(all, body); if (mk) all.forEach((l, i) => { if (!l.ocr) return; if (lv[i][0]) { l.lv = lv[i][0]; l.hc = lv[i][1]; if (l.lv < 3) l.hd0 = 2; } l.hd = !!l.lv; }); for (const l of all) l.p = plain(l.s);
  /* "(5 PUNTOS)" que quedó solo en el renglón de abajo */
  for (let i = 1; i < all.length; i++) if (/^\W{0,2}[\[(]?\s*[^\])]{0,14}[\])]?\s*\(\s*\d+\s*(puntos?|px|points?)\)?\W*$/.test(all[i].p) && all[i - 1].hd0 && all[i].s.length < 32 && !/\(\s*\d/.test(all[i - 1].p)) { const a = all[i - 1], b = all[i]; Object.assign(a, { s: a.s + ' ' + b.s, runs: [...a.runs, { s: ' ' }, ...b.runs], p: a.p + ' ' + b.p }); a.hd0 = 2; all.splice(i--, 1); }
  const lab0 = new RegExp('^\\W{0,3}(?:\\w{1,2}\\W+)?(?:' + [...new Set(types.flatMap(([n, t]) => labels(g.id, n, t).all.map(a => a[0])).filter(x => x.length > 2).map(rx))].sort((a, b) => b.length - a.length).join('|') + ')\\s*(?:/|[:.]|\\d|$)'), stat = /[a-z]{3,}\W{0,3}\d{1,3}\b[^a-z]{0,4}[a-z]{3,}\W{0,3}\d/;
  if (all.some(l => l.ocr)) relabel(all, types.flatMap(([n, t]) => labels(g.id, n, t).all.map(a => a[0])), [...new Set(types.flatMap(([n, t]) => [...labels(g.id, n, t).num]))]);
  for (const l of all) if (l.hd0 && lab0.test(l.p) && (l.p.length < 16 || /[/:]/.test(l.p.slice(0, 24))) || l.hd0 && stat.test(l.p)) { l.lb = 1; l.hd0 = 0; if (l.ocr) l.hd = false; }
  const V = all.some(l => l.ocr) ? A.vocab(all) : null, cl = [], cnt = {};
  for (const [node, t] of types) {
    const L = labels(g.id, node, t), hit = matcher(L); if (!hit) continue; let o = null; const close = () => { if (o && o.ks.size >= L.need) { cl.push(o); cnt[node] = (cnt[node] || 0) + 1; } o = null; };
    all.forEach((l, i) => { const h = hit(l.p); if (!h) return; if (!h.start) { if (o && i - o.b <= 3) { h.ks.forEach(k => o.ks.add(k)); o.b = i; } return; }
      if (o && (i - o.b > 12 || (h.ks.has(o.k0) && i > o.a) || (i - o.b > 2 && ([...h.ks].some(k => o.ks.has(k)) || all[i - 1].hd0 === 2)))) close();
      if (o) { h.ks.forEach(k => o.ks.add(k)); o.b = i; } else o = { node, a: i, b: i, ks: new Set(h.ks), k0: [...h.ks][0], nf: t.fields.length }; }); close();
  }
  cl.sort((x, y) => y.ks.size - x.ks.size || cnt[y.node] - cnt[x.node] || x.nf - y.nf); const ok = []; for (const c of cl) if (!ok.some(o => c.a <= o.b && o.a <= c.b)) ok.push(c);
  /* "NOMBRE [Mental] (3 PUNTOS)": ventajas, dotes y otras fichas cuyo único dato es el costo */
  const buy = types.map(([n, t]) => [n, t, t.fields.find(f => f.t === 'number' && RS.names(f).some(x => COST.includes(x)))]).filter(x => x[2] && !/^(item|npc|vehicle)$/.test(x[0]));
  if (buy.length) {
    const re = /^(.{3,60}?)\s*(?:[\[(]\s*([^\])\d]{3,24})[\])]{1,2})?\s*[\[(]\s*(?:cost[eo]?\s+)?(varia\w*|\d{1,3})\s*(puntos?|px|xp|pts?|points?)?[^\])]{0,18}[\])]?\W{0,3}$/, got = []; let sec = null;
    const lab = buy.map(([n, t]) => [n, plain(t.label).replace(/s$/, ''), plain(t.label)]);
    all.forEach((l, i) => { if (l.hd0) { const q = l.p.replace(/[^a-z ]/g, '').trim(), s = [...lab].sort((a, b) => b[1].length - a[1].length).find(x => q === x[2] || q === x[1] || q.endsWith(' ' + x[2]) || dist(q, x[2], 2) <= (x[2].length > 7 ? 1 : 0)); if (s) sec = s[0]; }
      const m = re.exec(l.p); if (m && (m[4] || m[2]) && (l.hd0 || m[2]) && !ok.some(o => i >= o.a && i <= o.b)) got.push({ node: sec || buy[0][0], a: i, b: i, cost: m[3], tag: m[2], self: l.s.replace(/\s*[\[(].*$/, '') || l.s, ks: new Set([1]) }); });
    if (got.length > 2) ok.push(...got);
  }
  ok.sort((x, y) => x.a - y.a); let end = -1; const used = new Set();
  for (const c of ok) {
    c.n0 = c.a; if (c.self) { c.name = c.self; end = c.b; continue; }
    let j = c.a - 1; while (j > end && ((all[j].s.match(/\p{L}/gu) || []).length < 3 || (all[j].lb && c.a - j < 3))) j--;
    if (j > end && all[j].hd0) c.n0 = j; else for (let k = j; k > end && k > c.a - 70; k--) if (all[k].hd0 === 2) { c.n0 = k; break; }
    if (c.n0 < c.a) { c.name = all[c.n0].s; const q = all[c.n0 - 1], w = all[c.n0]; if (c.n0 - 1 > end && q.hd0 === 2 && w.hd0 === 2 && q.pg === w.pg && Math.abs(q.h - w.h) < w.h * .15 && q.y > w.y && q.y - w.y < w.h * 1.7 && Math.abs(q.x - w.x) < w.h * 6) { c.name = q.s + ' ' + c.name; c.top = c.n0 - 1; } }
    end = c.b;
  }
  const recs = ok.map((c, i) => {
    const s = c.name ? c.n0 + (c.self ? 1 : 1) : c.a, next = ok[i + 1], lim = next ? (next.top ?? next.n0) : all.length; let e = lim, h = c.name && !c.self ? all[c.n0].h : 0;
    for (let k = c.b + 1; k < lim; k++) if (all[k].hd0 === 2 && k > c.b + 1 && (k - c.b > 150 || all[k].h > Math.max(h, body) * 1.3 || (h >= body * 1.1 && all[k].h >= h * .9) || (c.self && all[k].p.length > 3 && all[k].h > all[c.a].h * 1.25))) { e = k; break; } else if (all[k].hd0 === 2 && k + 1 < lim && all[k + 1].hd0 === 2 && k > c.b + 1) { e = k; break; }
    e = Math.min(e, c.b + 260); while (e > c.b + 1 && all[e - 1].hd0 === 2) e--;
    for (let k = c.top ?? c.n0; k < e; k++) used.add(k); const lines = all.slice(s, e), t = g.types[c.node], ocr = all[c.a].ocr; let name = c.name ? A.name(c.name.replace(/\s*[\[(]\s*(cost[eo]?\s+varia|varia\w*|\d).*$/i, ''), V, ocr, (all[c.n0].c || 0) >= 91) : ''; const warn = []; if (!name) { name = `Sin nombre, página ${all[c.a].pg}`; warn.push('no encontré el nombre'); }
    const r = { type: c.node, name, page: all[c.a].pg, lines, warn, cost: c.cost, sure: (all[c.a].hd0 && c.self ? all[c.a].c : all[c.n0].c) < 88 && V && V.v.size > 1500, tag: c.tag && all[c.a].s.replace(/^[^\[(]*[\[(]\s*/, '').replace(/[\])].*$/, ''), V, ocr }; r.vals = A.values(g.id, r, t); r.n = r.vals.length; return r;
  });
  /* dato que se perdió en el escaneo pero coincide en la ficha anterior y la siguiente (el anillo o el nivel de una sección) */
  for (const [node, t] of types) { const rs = recs.filter(r => r.type === node && !r.cost); if (rs.length < 5 || A.special(g.id, node)) continue;
    for (const f of t.fields.filter(f => f.o || f.t === 'number')) { const val = r => r.vals.find(v => v[0] === f.l)?.[1]; if (rs.filter(val).length < rs.length * .8) continue; rs.forEach((r, i) => { const a = rs[i - 1] && val(rs[i - 1]), b = rs[i + 1] && val(rs[i + 1]); if (!val(r) && a && a === b) { (r.add ||= []).push([f, f.o?.find(o => o[1] === a)?.[0] ?? a]); r.vals.push([f.l, a]); r.n++; r.warn.push(`deduje ${f.l}`); } }); } }
  /* repetidas: queda la que tiene más datos */
  const best = new Map(); for (const r of recs) { const k = r.type + plain(r.name), b = best.get(k); if (!b || r.n > b.n) best.set(k, r); } const out = recs.filter(r => best.get(r.type + plain(r.name)) === r);
  const med = {}; for (const r of out) (med[r.type] ||= []).push(r.n); for (const r of out) { const m = med[r.type].sort((a, b) => a - b), q = m[m.length >> 1]; if (r.n < q * .6) r.warn.push('le faltan datos'); if ((/\d/.test(r.name) || (r.ocr && V && (r.name.toLowerCase().match(/\p{L}{4,}/gu) || []).some(w => !V.v.has(w) && (r.sure || [...V.v.keys()].some(x => x[0] === w[0] && dist(x, w, 1) === 1))))) && !r.warn.length && !/^Sin nombre/.test(r.name)) r.warn.push('revisá el nombre'); }
  const rest = pages.map(p => ({ n: p.n, lines: [] })), ix = new Map(rest.map(r => [r.n, r])); all.forEach((l, i) => used.has(i) || ix.get(l.pg).lines.push(l)); return { recs: out, rest: rest.filter(r => r.lines.length), body, V };
};
/* datos reconocidos de una ficha, para mostrarlos antes de crearla: [[etiqueta, valor]] */
A.values = (id, r, t) => { const sp = A.special(id, r.type); if (sp) return sp.show(sp.read(r)); const o = r.cost ? buyVals(t, r) : []; return [...o, ...RS.fill(t.fields, r.lines).vals.filter(v => !r.cost || !o.some(x => x[2] === v[0]))].map(([f, v]) => Array.isArray(f) ? f : typeof f === 'string' ? [f, v] : [f.l, f.o?.find(o => o[0] === v)?.[1] ?? v]); };
const buyVals = (t, r) => { const c = t.fields.find(f => f.t === 'number' && RS.names(f).some(x => COST.includes(x))), g = t.fields.find(f => f.t === 'string' && f !== c && /^(tipo|type|subtipo|categoria|category|clase)$/.test(plain(f.l))); const o = [[c.l, String(parseInt(r.cost) || 0), c]]; if (g && r.tag) o.push([g.l, A.name(r.tag.toUpperCase() === r.tag || camel(r.tag) ? r.tag : r.tag, r.V, r.ocr), g]); return o; };
/* crea la ficha en el módulo */
A.make = (m, r, cat) => {
  const sp = A.special(m.info.ruleset, r.type); if (sp) return sp.make(m, r, cat, sp.read(r)); if (!r.cost) { const c = RS.create(m, r.type, cat, r.name, r.lines).rec; for (const [f, v] of r.add || []) RS.setAny(c, f, v); return c; }
  const t = RS.type(m.info.ruleset, r.type), c = RS.create(m, r.type, cat, r.name, []).rec, b = RS.bodyField(t.fields), bl = FG.blocks(r.lines, FG.bodySize(r.lines)); for (const [, v, f] of buyVals(t, r)) RS.setAny(c, f, v);
  if (bl.length) { if (b?.t === 'string') RS.set(c, b.k, 'string', bl.map(x => x.text).join('\\n')); else FG.setText(c, b?.k || 'text', FG.blocksXml(bl)); } return c;
};
/* lo que no es ficha, como historia: une párrafos cortados entre páginas y separa por título */
A.stories = (rest, body, V) => {
  const all = FG.join(rest.map(p => FG.blocks(p.lines, body).map(b => ({ ...b, page: p.n })))); if (A.marked) return FG.outline(all);
  const out = []; let c = null; /* un título sin texto debajo se junta con el siguiente una sola vez */
  for (const b of all) { if (b.t === 'h') { const nm = A.name(b.text, V, !!V); if (c && !c.body.length) { c.name = c.j || c.page !== b.page ? nm : c.name + ' - ' + nm; c.j = 1; c.page = b.page; } else out.push(c = { name: nm, body: [], page: b.page }); } else { if (!c) out.push(c = { name: 'Introducción', body: [], page: b.page }); c.body.push(b); } }
  return out.filter(e => e.body.reduce((a, b) => a + b.text.length, 0) > 60);
};

/* ---------- fichas con formato propio ---------- */
A.special = (id, node) => SP[String(id).toLowerCase()]?.[node];
const joined = r => r.lines.map(l => l.s).join('\n');
const SP = {
  callofcthulhu7e: { npc: {
    labels: Object.values(FG.AB).flat().map(plain), num: Object.values(FG.AB).flat().map(plain), bare: 1, need: 5,
    read: r => ({ ...FG.parseNpc(r.name + '\n' + joined(r)), name: r.name }), show: n => [...n.found.map(k => [k, n.ab[Object.keys(FG.AB).find(x => FG.AB[x][0] === k)]]), ...n.weapons.map(w => [w.name, `${w.attack}% ${w.damage}`])],
    make: (m, r, cat, n) => FG.addNpc(m, cat, { ...n, type: /serpiente|criatura|monstruo|mitos|bestia/i.test(r.name) ? 'Criatura' : 'Humano' }) } },
  l5a4: { npc: {
    labels: ['agua', 'aire', 'fuego', 'tierra', 'fuerza', 'percepcion', 'reflejos', 'consciencia', 'agilidad', 'inteligencia', 'resistencia', 'voluntad', 'iniciativa', 'ataque', 'dano', 'no de armadura', 'no de la armadura', 'reduccion', 'heridas', 'rango de mancha', 'capacidades especiales', 'habilidades', 'water', 'air', 'fire', 'earth', 'initiative', 'attack', 'damage', 'armor tn', 'reduction', 'wounds'], num: ['agua', 'aire', 'fuego', 'tierra', 'fuerza', 'percepcion', 'reflejos', 'consciencia', 'agilidad', 'inteligencia', 'resistencia', 'voluntad', 'air', 'earth', 'fire', 'water'], need: 5,
    read: r => {
      const at = r.lines.findIndex(l => (plain(l.s).match(/\b(agua|aire|fuego|tierra|water|air|fire|earth)\b\W{0,3}\d/g) || []).length > 1), pre = r.lines.slice(0, Math.max(0, at)), st = r.lines.slice(Math.max(0, at)), T = st.map(l => l.s).join(' ').normalize('NFC'), P = plain(T), n = (...ls) => { for (const l of ls) { const m = new RegExp(`(?:^|[^a-z])${l}\\W{0,3}(\\d{1,3})`).exec(P); if (m) return +m[1]; } return null; }, d = (...ls) => { for (const l of ls) { const m = new RegExp(`(?:^|[^a-z])${l}\\s*[:.]?\\s*(\\d{1,2})\\s*[gk9]\\s*(\\d{1,2})`).exec(P); if (m) return [+m[1], +m[2]]; } return null; };
      const R = { agua: n('agua', 'water'), aire: n('aire', 'air'), fuego: n('fuego', 'fire'), tierra: n('tierra', 'earth') }, C = {}; for (const [k, g, e] of [['fuerza', 'agua', 'strength'], ['percepcion', 'agua', 'perception'], ['reflejos', 'aire', 'reflexes'], ['consciencia', 'aire', 'awareness'], ['agilidad', 'fuego', 'agility'], ['inteligencia', 'fuego', 'intelligence'], ['resistencia', 'tierra', 'stamina'], ['voluntad', 'tierra', 'willpower']]) C[k] = n(k, e) ?? R[g] ?? 0;
      const hp = P.search(/(heridas|wounds)\s*:/), W = hp < 0 ? [] : [...P.slice(hp).matchAll(/(\d{1,3})\s*:\s*(?:\+\s*(\d{1,2})|(muert|dead|out|fuera))/g)], um = W.filter(x => x[2]).map(x => `${x[1]}+${x[2]}`), mx = W.find(x => x[3]), aw = [...T.matchAll(/(?:Ataque|Attack)[^:]{0,12}:\s*(\d{1,2})\s*[gk9]\s*(\d{1,2})\s*([^():;]{2,40}?)\s*\(\s*(Simple|Complej[ao]|Complex)[^)]*\)?/gi)], dm = [...P.matchAll(/(?:^|[^a-z])(?:dano|damage)\s*[^:]{0,12}:\s*(\d{1,2})\s*[gk9]\s*(\d{1,2})/g)];
      const ci = st.findIndex(l => /capacidades especiales|special abilities/.test(plain(l.s))), hi = st.findIndex(l => /^\W{0,4}(habilidades|skills)\s*(\/[^:]*)?:/.test(plain(l.s))), sk = []; if (hi >= 0) for (const m of st.slice(hi, hi + 4).map(l => l.s).join(' ').replace(/^[^:]*:/, '').replace(/Capacidades Especiales.*$/i, '').matchAll(/([\p{Lu}][\p{L}: ]{3,34}?)\s*(\([^)]*\))?\s+(\d{1,2})(?!\d|\s*[gk])/gu)) sk.push([m[1].trim(), +m[3], (m[2] || '').replace(/[()]/g, '')]);
      const ab = [], tail = ci < 0 ? [] : st.slice(ci + 1); for (const l of tail) { const s = l.s.replace(/^[^\p{L}\d]*(?:\p{L}{1,2}[_)\s]\s*)?/u, ''), m = /^(\p{Lu}[^:.]{2,40}?)(?::|$)/u.exec(s); if (m && !/[,;]|^[^(]*\)|^(Capacidades|Rango de)/.test(m[1]) && (s.includes(':') || s.length < 26)) ab.push([m[1].trim(), s.slice(m[0].length).trim()]); else if (ab.length) ab[ab.length - 1][1] += ' ' + s; }
      return { C, ini: d('iniciativa', 'initiative'), no: n('no de (?:la )?armadura', 'armor tn'), red: n('reduccion', 'reduction'), mancha: n('rango de mancha', 'mancha', 'taint rank'), um, mx: mx ? +mx[1] : um.length ? Math.max(...um.map(x => parseInt(x))) : null, arm: aw.map((a, i) => ({ n: a[3].trim(), a: [+a[1], +a[2]], d: dm[i] ? [+dm[i][1], +dm[i][2]] : dm[0] ? [+dm[0][1], +dm[0][2]] : null, s: a[4] })), sk, ab, pre };
    },
    show: x => [...Object.entries(x.C).filter(c => c[1]).map(([k, v]) => [k[0].toUpperCase() + k.slice(1), v]), ...[['Iniciativa', x.ini?.join('g')], ['NO', x.no], ['Reducción', x.red], ['Heridas', x.mx], ['Umbrales', x.um.join(' ')], ['Mancha', x.mancha]].filter(v => v[1] != null && v[1] !== ''), ...x.arm.map(a => [a.n, `${a.a.join('g')}, daño ${a.d?.join('g') || '?'}`]), ...x.sk.map(s => [s[0], s[1]]), ...(x.ab.length ? [['Capacidades', x.ab.map(a => a[0]).join('; ')]] : [])],
    make: (m, r, cat, x) => {
      const c = RS.create(m, 'npc', cat, r.name, []).rec, N = (k, v) => v != null && RS.set(c, k, 'number', String(v)), S = (k, v) => v && RS.set(c, k, 'string', String(v)), list = k => FG.kid(c, k) || c.appendChild(c.ownerDocument.createElement(k)), f = (w, k, t, v) => FG.setField(w, k, t, String(v));
      for (const [k, v] of Object.entries(x.C)) N('caract.' + k, v); N('caract.vacio', 0); N('rango', 1); if (x.ini) { N('inictira', x.ini[0]); N('iniguarda', x.ini[1]); } N('nofijo', x.no); N('reduccion', x.red); N('heridasmax', x.mx); S('umbrales', x.um.join(' ')); S('mancha', x.mancha); S('rasgo', x.ab.map(a => a[0]).join('; '));
      const Q = { cazar: 'percepcion', sigilo: 'agilidad', atletismo: 'fuerza', intimidacion: 'voluntad', defensa: 'reflejos', jiujutsu: 'agilidad', batalla: 'percepcion', actuacion: 'consciencia', sinceridad: 'consciencia', tentacion: 'consciencia', conocimiento: 'inteligencia' };
      for (const s of x.sk) { const w = RS.addRow(list('habilidades')), k = plain(s[0]); f(w, 'name', 'string', s[0]); f(w, 'caract', 'string', Q[k.split(/[ :]/)[0]] || (/armas|kenjutsu|bastones|cuchillos|lanzas/.test(k) ? 'agilidad' : 'inteligencia')); f(w, 'rango', 'number', s[1]); f(w, 'especialidades', 'string', s[2]); }
      for (const a of x.arm) { const w = RS.addRow(list('armas')); f(w, 'name', 'string', `${a.n} (${a.s.toLowerCase()})`); f(w, 'atira', 'number', a.a[0]); f(w, 'aguarda', 'number', a.a[1]); if (a.d) { f(w, 'dt', 'number', a.d[0]); f(w, 'dg', 'number', a.d[1]); } f(w, 'sinfuerza', 'number', 1); }
      FG.setText(c, 'notes', FG.blocksXml(FG.blocks(x.pre, FG.bodySize(x.pre.length ? x.pre : r.lines))) + x.ab.map(a => `<p><b>${FG.esc(a[0])}.</b> ${FG.esc(a[1])}</p>`).join('')); return c;
    } } },
};
})();
