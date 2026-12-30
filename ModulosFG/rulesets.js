/* rulesets.js — lee un ruleset de Fantasy Grounds (.pak o carpeta) y saca qué tipos de ficha tiene
   y qué campos guarda cada una. Depende de core.js (FG). No usa la interfaz.
   capa  = lo leído de un solo ruleset: textos, plantillas, ventanas y tipos de registro.
   ficha = capa + las que importa (CoreRPG), ya resuelta en tipos y campos. */
(() => {
const RS = {}, { kid, kids } = FG;
RS.layers = new Map();   /* id en minúscula -> capa */
RS.learned = new Map();  /* id en minúscula -> tipos aprendidos de módulos */
const cache = new Map();
const key = s => String(s || '').trim().toLowerCase();

/* ---------- leer archivos ---------- */
const parseXml = t => { try { return FG.parse(t); } catch { return FG.parse(t.replace(/<!--[\s\S]*?-->/g, '')); } };
const txt = (e, t) => { const k = kid(e, t); return k ? k.textContent.trim() : undefined; };
const compact = c => {
  const o = { t: c.tagName }, st = kid(c, 'static'), src = kid(c, 'source'), par = kid(c, 'parameters'), put = (k, v) => { if (v !== undefined && v !== '' && v !== null) o[k] = v; };
  put('n', c.getAttribute('name')); put('mg', c.getAttribute('merge') || c.getAttribute('mergerule'));
  put('src', c.getAttribute('source'));
  if (src) put('src', txt(src, 'name') ?? (src.children.length ? undefined : src.textContent.trim()));
  if (st) { put('res', st.getAttribute('textres')); put('txt', st.getAttribute('text') || st.textContent.trim()); }
  const lr = kid(c, 'labelres') || kid(c, 'labeltextres'); if (lr) put('res', lr.textContent.trim());
  const lt = kid(c, 'label'); if (lt && !lt.children.length) { put('txt', lt.textContent.trim()); put('res', lt.getAttribute('textres')); }
  put('ds', txt(c, 'datasource')); const cl = kids(c, 'class'); if (cl.length) { put('cls', cl[0].textContent.trim()); if (cl.length > 1) o.more = cl.slice(1).map(x => x.textContent.trim()); }
  if (kid(c, 'sourceless')) o.off = 1;
  if (par) for (const k of ['labels', 'labelsres', 'values', 'defaultlabel', 'defaultlabelres']) put('p_' + k, txt(par, k));
  return o;
};
/* saca comentarios de Lua sin romper los textos entre comillas */
const luaClean = s => s.replace(/--\[(=*)\[[\s\S]*?\]\1\]|--[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, m => m[0] === '-' ? ' ' : m);
const body = (s, i) => { let n = 0, q = ''; for (let j = i; j < s.length; j++) { const c = s[j]; if (q) { if (c === '\\') j++; else if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (c === '{') n++; else if (c === '}' && !--n) return s.slice(i + 1, j); } return ''; };
const flat = s => { let o = '', n = 0, q = ''; for (let j = 0; j < s.length; j++) { const c = s[j]; if (q) { if (!n) o += c; if (c === '\\') { j++; if (!n) o += s[j]; } else if (c === q) q = ''; continue; } if (c === '"' || c === "'") q = c; if (c === '{') n++; if (!n) o += c; if (c === '}') n--; } return o; };
const strs = s => [...s.matchAll(/["']([^"']*)["']/g)].map(x => x[1]);
const sub = (b, k) => { const x = new RegExp(`(?:^|[^\\w])${k}\\s*=\\s*\\{`, 'i').exec(b); return x ? body(b, x.index + x[0].length - 1) : null; };
const recOf = b => {
  const f = flat(b), o = {}, dm = sub(b, 'aDataMap'), top = /(?:^|[^\w])aDataMap\s*=/.test(f);
  if (top && dm != null) o.map = strs(dm);
  const rc = /(?:^|[^\w])sRecordDisplayClass\s*=\s*["']([^"']+)/.exec(f); if (rc) o.cls = rc[1];
  if (/(?:^|[^\w])aRecordDisplayClasses\s*=/i.test(f)) o.all = strs(sub(b, 'aRecordDisplayClasses') || '');
  if (/bHidden\s*=\s*true/.test(b)) o.hid = 1; else if (/bHidden\s*=\s*false/.test(b)) o.hid = 0;
  return o;
};
RS.lua = (text, recs) => {
  const s = luaClean(text); let x;
  const re = /(?:\[\s*["']([\w.]+)["']\s*\]|(?:^|[{,;\s])([A-Za-z_]\w*))\s*=\s*\{/g;
  while ((x = re.exec(s))) { const r = recOf(body(s, x.index + x[0].length - 1)), k = x[1] || x[2]; if (r.map || (x[1] && (r.cls || r.all) && Object.keys(r).length)) recs[k] = { ...recs[k], ...r }; }
  const rc = /setRecordType(?:Info|Data)\s*\(\s*["']([\w.]+)["']\s*,\s*(nil|\{)/g;
  while ((x = rc.exec(s))) recs[x[1]] = x[2] === 'nil' ? { gone: 1 } : { ...recs[x[1]], ...recOf(body(s, x.index + x[0].length - 1)) };
};
/* files: Map ruta en minúscula -> () => Promise<Uint8Array> */
RS.readLayer = async (id, files) => {
  const L = { id, name: id, imports: [], str: {}, tpl: {}, cls: {}, recs: {}, bad: 0 }, seen = new Set(), scripts = [];
  const norm = p => p.replace(/\\/g, '/').replace(/^\.?\//, '').toLowerCase();
  const load = async p => {
    p = norm(p); if (seen.has(p) || !files.has(p)) return; seen.add(p);
    let r; try { r = parseXml(FG.decode(await files.get(p)())).documentElement; } catch { L.bad++; return; }
    for (const e of kids(r)) {
      const n = e.getAttribute('name');
      switch (e.tagName) {
        case 'includefile': await load(e.getAttribute('source') || ''); break;
        case 'importruleset': { const s = e.getAttribute('source') || e.getAttribute('name'); if (s) L.imports.push(s); break; }
        case 'description': { const t = txt(e, 'displayname') || txt(e, 'text') || txt(e, 'name'); if (t) L.name = t; break; }
        case 'string': if (n) L.str[n] = e.textContent; break;
        case 'script': if (e.getAttribute('file')) scripts.push(norm(e.getAttribute('file'))); break;
        case 'template': if (n && e.firstElementChild) L.tpl[n] = compact(e.firstElementChild); break;
        case 'windowclass': if (n) {
          const c = { ctl: kids(kid(e, 'sheetdata') || e).filter(x => kid(e, 'sheetdata')).map(compact) }, tb = kids(e, 'tab').map(t => txt(t, 'class')).filter(Boolean);
          if (tb.length) c.tab = tb; if (e.getAttribute('copy')) c.copy = e.getAttribute('copy'); if (e.getAttribute('merge')) c.mg = e.getAttribute('merge');
          if (/^(join|add|resolve)$/.test(c.mg) && L.cls[n]) L.cls[n] = join(L.cls[n], c); else L.cls[n] = c; } break;
      }
    }
  };
  if (!files.has('base.xml')) throw new Error('No trae base.xml: no es un ruleset');
  await load('base.xml'); for (const f of scripts) if (files.has(f)) RS.lua(FG.decode(await files.get(f)()), L.recs);
  L.name = L.name.replace(/\s+/g, ' ').slice(0, 80); return L;
};
const join = (a, b) => {
  const ctl = a.ctl.slice(); for (const c of b.ctl) { const i = c.n ? ctl.findIndex(x => x.n === c.n) : -1; if (c.mg === 'delete') { if (i >= 0) ctl.splice(i, 1); } else if (i < 0) ctl.push(c); else ctl[i] = c.mg === 'replace' ? c : { ...ctl[i], ...c, t: c.t || ctl[i].t }; }
  return { copy: b.copy || a.copy, tab: [...new Set([...(a.tab || []), ...(b.tab || [])])], ctl };
};
RS.fromZip = async (bytes, fname) => {
  let z; try { z = await JSZip.loadAsync(bytes); } catch { throw new Error('no se puede leer: está cifrado por la tienda de Fantasy Grounds o dañado. Con un módulo de ese juego aprendo sus campos'); }
  const names = Object.keys(z.files).filter(n => !z.files[n].dir), b = names.filter(n => /(^|[\\/])base\.xml$/i.test(n)).sort((a, b) => a.length - b.length)[0];
  if (!b) throw new Error('no trae base.xml: no parece un ruleset');
  const pre = b.slice(0, -8), files = new Map(); for (const n of names) if (n.startsWith(pre) && /\.(xml|lua)$/i.test(n)) files.set(n.slice(pre.length).replace(/\\/g, '/').toLowerCase(), () => z.file(n).async('uint8array'));
  return RS.readLayer(fname.replace(/^.*[\\/]/, '').replace(/\.(pak|zip)$/i, ''), files);
};
/* lista de File con webkitRelativePath: paks sueltos y rulesets descomprimidos */
RS.fromFolder = async (list, step) => {
  const out = [], bad = [], P = f => (f.webkitRelativePath || f.name).replace(/\\/g, '/'), bytes = f => f.arrayBuffer().then(b => new Uint8Array(b));
  const inMod = p => /(^|\/)(modules|campaigns|extensions|vault|tokens|images)\//i.test(p);
  const paks = list.filter(f => /\.pak$/i.test(f.name) && !inMod(P(f))), dirs = list.filter(f => /^base\.xml$/i.test(f.name) && !inMod(P(f))); let i = 0; const n = paks.length + dirs.length;
  for (const f of paks) { step?.(i++ / n, f.name); try { out.push(await RS.fromZip(await bytes(f), f.name)); } catch (e) { bad.push([f.name, e.message]); } }
  for (const f of dirs) { const d = P(f).slice(0, -8); step?.(i++ / n, d); if (!d) continue; const files = new Map(); for (const x of list) { const p = P(x); if (p.startsWith(d) && /\.(xml|lua)$/i.test(p)) files.set(p.slice(d.length).toLowerCase(), () => bytes(x)); }
    try { out.push(await RS.readLayer(d.replace(/\/$/, '').split('/').pop(), files)); } catch (e) { bad.push([d, e.message]); } }
  return { out, bad, found: n };
};

/* ---------- resolver tipos y campos ---------- */
const ENGINE = /^(generic|button|string|number|formattedtext|window|token|die|image|imagedata|scrollbar|windowreference|subwindow|chat|assetview|portrait)(control|field|window|entry|list)?$|^(windowlist|subwindow)$/, NOFIELD = /^(name|locked|token|token3dflat|picture|isidentified|customdie|link|shortcut|nonid_name|filter|menubar|scrollbar|title)$|iedit|_iadd|^button_|^idelete/i;
const HIDE = new Set(['charsheet', 'effect', 'modifier', 'picture', 'soundset', 'storytemplate', 'battlerandom']);
const chain = id => { const out = [], seen = new Set(); const go = i => { const L = RS.layers.get(key(i)); if (!L || seen.has(key(i))) return; seen.add(key(i)); L.imports.forEach(go); out.push(L); }; go(id); return out; };
RS.missing = id => { const L = RS.layers.get(key(id)); return L ? L.imports.filter(i => !RS.layers.has(key(i))) : []; };
const pretty = s => { const p = s.split('.').pop().replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2'); return p.charAt(0).toUpperCase() + p.slice(1); };
const resolve = id => {
  const Ls = chain(id); if (!Ls.length) return null;
  const str = {}, tpl = {}, cls = {}, recs = {};
  for (const L of Ls) {
    Object.assign(str, L.str); Object.assign(tpl, L.tpl);
    for (const [n, c] of Object.entries(L.cls)) { if (c.mg === 'delete') delete cls[n]; else cls[n] = cls[n] && /^(join|add|resolve)$/.test(c.mg || '') ? join(cls[n], c) : c; }
    for (const [k, r] of Object.entries(L.recs)) recs[k] = r.gone ? { gone: 1 } : { ...(recs[k]?.gone ? {} : recs[k]), ...r };
  }
  const T = memo(c => { /* control con lo que hereda de sus plantillas, y la cadena de nombres */
    let o = { ...c }, ch = [c.t], t = c.t; for (let i = 0; tpl[t] && i < 30; i++) { const p = tpl[t]; o = { ...p, ...o }; t = p.t; ch.push(t); } return { ...o, n: c.n, base: t, ch };
  });
  const S = (res, tx) => { const s = (res && str[res]) || tx || ''; return s.replace(/\\[nr]/g, ' ').replace(/\s+/g, ' ').trim(); };
  const labOf = c => { const s = S(c.res, c.txt).replace(/\s*[:：]\s*$/, ''); return s.length > 4 && s === s.toUpperCase() ? FG.titleCase(s) : s; };
  const has = (c, re) => c.ch.some(x => re.test(x));
  const kind = c => {
    if (c.off || c.base === 'numbercontrol' || c.base === 'stringcontrol') return '';
    if (c.base === 'stringfield') return 'string'; if (c.base === 'numberfield') return 'number'; if (c.base === 'formattedtextfield') return 'formattedtext';
    if (c.base === 'tokenfield') return 'token'; if (c.base === 'diefield') return 'dice'; if (c.base === 'windowlist') return 'list'; if (/^subwindow/.test(c.base)) return 'sub';
    if (has(c, /^(button_iconcycler|button_stringcycler|buttongroup_radio|combobox|control_select_base)$/) || /cycler|^combobox/.test(c.t)) return 'select';
    if (has(c, /^button_checkbox/) || c.base === 'buttonfield') return 'check';
    if (!ENGINE.test(c.base)) { /* plantilla que no está cargada: se deduce por el nombre */
      const t = c.base; if (c.cls && c.ds && /list/.test(t)) return 'list'; if (c.cls && /sub|content|header/.test(t)) return 'sub'; if (/label|header|anchor|frame|scroll|link|button|icon|line|resize|close/.test(t)) return '';
      if (/^(ft|formattedtext)|_ft|formatted/.test(t)) return 'formattedtext'; if (/number/.test(t)) return 'number'; if (/string/.test(t)) return 'string'; }
    return '';
  };
  const opts = c => { const l = c.p_labels ? c.p_labels.split('|') : c.p_labelsres ? c.p_labelsres.split('|').map(r => S(r, r)) : [], v = (c.p_values ?? '').split('|'); if (!c.p_values && !l.length) return null;
    const o = v.map((x, i) => [x.trim(), (l[i] ?? x).trim()]).filter(x => x[0]); const d = S(c.p_defaultlabelres, c.p_defaultlabel); return o.length ? [['', d || '-'], ...o] : null; };
  const classCtl = (n, seen = []) => { const c = cls[n]; if (!c || seen.includes(n)) return { ctl: [], tab: [] }; if (!c.copy) return { ctl: c.ctl, tab: c.tab || [] }; const b = classCtl(c.copy, [...seen, n]); return join(b, c); };
  const gather = (n, pre, depth, seen, out) => {
    if (seen.includes(n) || !cls[n]) return out; seen = [...seen, n];
    const { ctl, tab } = classCtl(n), all = ctl.map(T), labs = new Map(); let sec = '', prev = null;
    for (const c of all) if (c.n && (c.base === 'stringcontrol' || c.base === 'genericcontrol') && labOf(c)) labs.set(c.n.toLowerCase(), labOf(c));
    for (const c of all) {
      const k = kind(c), l = labOf(c);
      if (!k) { if (l && c.base !== 'buttoncontrol') { if (has(c, /header|^h[lsc]{1,2}\d?$|title/i)) { sec = l; prev = null; } else prev = { l, used: false }; } continue; }
      if (k === 'sub') { const p = c.ds ? (/^\.[A-Za-z]/.test(c.ds) ? pre + c.ds.slice(1) + '.' : null) : pre; if (p !== null) for (const x of [c.cls, ...(c.more || [])]) if (x) gather(x, p, depth, seen, out); continue; }
      let path = (c.src || c.n || '').trim(); if (k === 'list') path = c.ds || ''; path = path.replace(/^\.(?=[A-Za-z_])/, '');
      if (!path || /^\.|\.\.|@|\s/.test(path)) continue; path = path.replace(/^\.+/, '');
      const low = (c.n || path).toLowerCase();
      let lab = l || labs.get(low + '_label') || labs.get('label_' + low) || labs.get('l_' + low) || labs.get(low + 'label') || labs.get(low + '_header') || (prev && !prev.used ? prev.l : '');
      if (prev && !l) prev.used = true;
      if (k === 'list') {
        if (depth > 1 || !c.cls) continue; const f = gather(c.cls, '', depth + 1, seen, []);
        /* la fila suele abrir otra ventana con más campos */
        for (const x of classCtl(c.cls).ctl.map(T)) if (/^windowreference/.test(x.base) && x.cls && x.cls !== n) full(x.cls, '', depth + 1, [...seen, c.cls], f);
        const im = /^inventorylist$/.test(path) ? 1 : 0; if (f.length && !im) add(out, { k: pre + path, t: 'list', l: labs.get(low + '_header') || lab || pretty(path), sec, f: f.some(x => x.k === 'name') ? f : hasName(c.cls) ? [{ k: 'name', t: 'string', l: 'Nombre' }, ...f] : f }); continue;
      }
      const leaf = path.split('.').pop(); if (NOFIELD.test(leaf) && !(depth && leaf === 'name')) continue;
      const o = k === 'select' ? opts(c) : null, t = k === 'select' ? 'string' : k === 'check' ? 'number' : k;
      const f = { k: pre + path, t, l: leaf === 'name' ? 'Nombre' : lab || pretty(path), sec }; if (o) f.o = o; if (k === 'check') f.c = 1; add(out, f);
    }
    for (const x of tab) gather(x, pre, depth, seen, out);
    return out;
  };
  /* una ventana cuyo contenido se elige por código: X_header, X_main, X_stats... */
  const full = (c, pre, depth, seen, f) => {
    const n0 = f.length; gather(c, pre, depth, seen, f); if (f.slice(n0).filter(x => x.t !== 'formattedtext').length > 1) return f;
    for (const n of Object.keys(cls)) if (n.startsWith(c + '_') && /^_(header|main|text|stats|notes?|other|desc|description|details?|combat|skills|creature|spells|actions|data)(_|$)/.test(n.slice(c.length)) && !/_(name|empty|item|entry|list)$|_item_/.test(n)) gather(n, pre, depth, seen, f);
    return f;
  };
  const hasName = n => classCtl(n).ctl.map(T).some(c => (c.src || c.n) === 'name');
  const types = {};
  for (const k of Object.keys(str)) { const x = /^library_recordtype_label_(\w+)$/.exec(k); if (x && !recs[x[1]] && cls[x[1]]) recs[x[1]] = { map: [x[1]] }; }
  for (const [rt, r] of Object.entries(recs)) {
    if (r.gone || (r.hid && !/^(vehicle)$/.test(rt)) || HIDE.has(rt)) continue; const node = (r.map || [rt]).find(p => !/^reference\b/.test(p) && !p.includes('.')); if (!node || types[node]) continue;
    const c = r.cls || (r.all || []).find(x => cls[x]) || rt; if (!cls[c]) continue;
    const f = full(c, '', 0, [], []);
    types[node] = { rt, cls: c, label: S('library_recordtype_label_' + rt) || pretty(rt), one: S('library_recordtype_single_' + rt) || S('library_recordtype_label_' + rt) || pretty(rt), fields: f };
  }
  const me = Ls[Ls.length - 1]; return { id: me.id, name: me.name, types, from: 'ruleset' };
};
const memo = f => { const m = new Map(); return c => { if (!m.has(c)) m.set(c, f(c)); return m.get(c); }; };
const add = (out, f) => { const o = out.find(x => x.k === f.k); if (!o) out.push(f); else if (f.o && !o.o) o.o = f.o; };

/* ---------- aprender de fichas ya hechas ---------- */
RS.learn = m => {
  const types = {};
  const lib = new Map([...m.db.getElementsByTagName('recordtype')].map(x => [x.textContent.trim(), kid(x.parentNode, 'name')?.textContent.trim()]).filter(x => x[1])); /* nombres del índice del módulo */
  const scan = (e, pre, d, out) => { for (const c of kids(e)) {
    const t = c.getAttribute('type'), k = pre + c.tagName;
    if (t) { if (!NOFIELD.test(c.tagName) && !/^(windowreference|image|version)$/.test(t)) add(out, { k, t, l: pretty(k), sec: '' }); continue; }
    const ids = kids(c).filter(x => /^id-/.test(x.tagName));
    if (!ids.length) { if (c.children.length && !pre.includes('.')) scan(c, k + '.', d, out); continue; }
    if (d > 1) continue; let l = out.find(x => x.k === k); if (!l) out.push(l = { k, t: 'list', l: pretty(k), sec: '', f: [] });
    for (const r of ids) { if (kid(r, 'name') && !l.f.some(x => x.k === 'name')) l.f.unshift({ k: 'name', t: 'string', l: 'Nombre' }); scan(r, '', d + 1, l.f); }
  } };
  for (const n of FG.types(m)) { if (n === 'image') continue; const f = [], rs = FG.records(m, n); for (const r of rs.slice(0, 400)) scan(r, '', 0, f); const lb = FG.TYPES[n] || lib.get(n) || pretty(n); types[n] = { rt: FG.LIBTYPE[n] || n, cls: n, label: lb, one: lb, fields: f }; }
  return types;
};
const blend = (a, b) => { const o = { ...a }; for (const [n, t] of Object.entries(b || {})) { if (!o[n]) { o[n] = t; continue; } const f = o[n].fields.slice(); for (const x of t.fields) { const y = f.findIndex(z => z.k === x.k); if (y < 0) f.push(x); else if (x.f && f[y].f) { const g = f[y].f.slice(); for (const q of x.f) if (!g.some(z => z.k === q.k)) g.push(q); f[y] = { ...f[y], f: g }; } } o[n] = { ...o[n], fields: f }; } return o; };
RS.teach = (id, types) => { const k = key(id), o = RS.learned.get(k); RS.learned.set(k, { id: o?.id || id, types: blend(o?.types || {}, types) }); cache.clear(); };
RS.put = L => { RS.layers.set(key(L.id), L); cache.clear(); };
RS.drop = id => { RS.layers.delete(key(id)); RS.learned.delete(key(id)); if (key(id) === 'corerpg' && RS.CORE) RS.put(RS.CORE); cache.clear(); };

/* ficha de un ruleset. known: 'ruleset' leído, 'aprendido' de módulos, 'base' solo lo común de CoreRPG */
RS.get = id => {
  const k = key(id); if (cache.has(k)) return cache.get(k);
  const own = resolve(k), l = RS.learned.get(k), base = own || resolve('corerpg') || { types: {} };
  let r = { id: own?.id || l?.id || id, name: own?.name || l?.id || id, types: base.types, known: own ? 'ruleset' : l ? 'aprendido' : 'base' };
  if (l) { if (own) r.types = blend(own.types, l.types); else { r.types = { ...base.types }; for (const [n, t] of Object.entries(l.types)) r.types[n] = t.fields.length ? { ...t, label: base.types[n]?.label || t.label, one: base.types[n]?.one || t.one } : r.types[n] || t; } }
  cache.set(k, r); return r;
};
RS.list = () => { const o = new Map(); for (const L of RS.layers.values()) o.set(key(L.id), L.id); for (const [k, l] of RS.learned) if (!o.has(k)) o.set(k, l.id); return [...o.values()].map(RS.get).sort((a, b) => a.id.localeCompare(b.id)); };
RS.type = (id, node) => RS.get(id).types[node];

/* ---------- leer y escribir campos con ruta (caract.fuerza) ---------- */
RS.val = (rec, path) => { let e = rec; for (const p of path.split('.')) e = e && kid(e, p); return e; };
RS.set = (rec, path, type, v) => { const ps = path.split('.'), last = ps.pop(); let e = rec; for (const p of ps) e = kid(e, p) || e.appendChild(rec.ownerDocument.createElement(p)); return FG.setField(e, last, type, v); };
RS.setAny = (rec, f, v) => f.t === 'number' ? RS.set(rec, f.k, 'number', String(parseInt(String(v).replace(/[−–]/g, '-').replace(/\s/g, '')) || 0)) : RS.set(rec, f.k, f.t, v);
RS.addRow = list => { let n = 1; while (kid(list, 'id-' + String(n).padStart(5, '0'))) n++; return list.appendChild(list.ownerDocument.createElement('id-' + String(n).padStart(5, '0'))); };
/* el campo donde va el texto largo */
RS.bodyField = fs => { const s = fs.filter(f => f.t === 'string' && !f.o), re = /^(texto?|desc|descripci|effect|efecto|notes?|notas|details?|benefit)/i;
  return fs.find(f => f.t === 'formattedtext' && /^(text|description|notes)$/.test(f.k)) || fs.find(f => f.t === 'formattedtext') || s.find(f => re.test(f.k)) || s.find(f => re.test(f.l)) || null; };

/* ---------- texto del PDF -> campos ---------- */
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(), rx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/* sinónimos frecuentes en los manuales, para cuando la etiqueta del ruleset está en otro idioma */
const SYN = [['range', 'alcance'], ['area', 'area of effect', 'area de efecto', 'area afectada'], ['duration', 'duracion'], ['raises', 'aumentos'], ['level', 'nivel'], ['school', 'escuela'], ['components', 'componentes'], ['casting time', 'tiempo de lanzamiento', 'tiempo de ejecucion'], ['cost', 'coste', 'costo', 'precio', 'price'], ['weight', 'peso', 'bulk'], ['damage', 'dano'], ['armor class', 'clase de armadura', 'ac', 'ca'], ['hit points', 'puntos de golpe', 'puntos de vida', 'hp', 'pg', 'pv'], ['speed', 'velocidad', 'movimiento', 'move'], ['skills', 'habilidades'], ['languages', 'idiomas'], ['senses', 'sentidos'], ['type', 'tipo'], ['size', 'tamano'], ['strength', 'fuerza', 'str', 'fue'], ['dexterity', 'destreza', 'dex', 'des'], ['constitution', 'constitucion', 'con'], ['intelligence', 'inteligencia', 'int'], ['wisdom', 'sabiduria', 'wis', 'sab'], ['charisma', 'carisma', 'cha', 'car'], ['initiative', 'iniciativa'], ['reduction', 'reduccion'], ['armor', 'armadura'], ['prerequisites', 'prerequisite', 'requisitos', 'prerrequisitos'], ['saving throw', 'tirada de salvacion'], ['mastery', 'maestria'], ['wounds', 'heridas']];
const names = f => { const a = new Set([f.l, pretty(f.k), f.k.split('.').pop()].map(plain).map(s => s.replace(/\s*\(.*$/, '')).filter(s => s.length > 1)); for (const g of SYN) if (g.some(x => a.has(x))) g.forEach(x => a.add(x)); return [...a]; };
/* prepara las líneas: saca la basura que deja un escaneo antes de la etiqueta y abre las etiquetas dobles ("Anillo/Maestría: Aire 1 (Ilusión)") */
const expand = (fs, lines) => {
  const all = fs.flatMap(f => names(f).map(n => [n, f])).sort((a, b) => b[0].length - a[0].length), alt = [...new Set(all.map(a => rx(a[0])))].join('|'); if (!alt) return lines;
  const one = new RegExp(`^([^:]{1,6}?)(?<![a-z0-9])(?=(?:${alt})\\s*(?:\\([^)]{0,30}\\)\\s*)?[:/])`), two = new RegExp(`^(${alt})\\s*/\\s*(${alt})\\s*[:.]\\s*`), by = n => all.find(a => a[0] === n)?.[1], key = fs.find(f => f.t === 'string' && !f.o && /^(palabras? clave|claves?|keywords?|descriptor(es)?|subtipo|tipo|type)$/.test(plain(f.l)));
  return lines.flatMap(l => {
    let s = (l.s ?? l).normalize('NFC').replace(/\s+/g, ' ').trim(), p = plain(s); const m = one.exec(p), w = v => typeof l === 'string' ? v : { ...l, s: v, runs: [{ s: v }] }; let ch = false;
    if (m && p.length === s.length && !/[a-z]{4}/.test(m[1])) { s = s.slice(m[1].length); p = plain(s); ch = true; }
    const t = two.exec(p); if (!t || p.length !== s.length || by(t[1]) === by(t[2])) return [ch ? w(s) : l];
    const pair = [by(t[1]), by(t[2])], v = s.slice(t[0].length), par = /\(([^)]*)\)?\s*$/.exec(v), core = (par ? v.slice(0, par.index) : v).trim(), num = /\d+/.exec(core), n = pair.find(f => f.t === 'number'), o = pair.find(f => f !== n);
    if (!n) { const q = core.split(/\s*\/\s*/); return pair.map((f, i) => w(`${names(f)[0]}: ${q[i] ?? core}`)); }
    return [w(`${names(o)[0]}: ${core.replace(/\s*\d+.*$/, '')}`), ...(num ? [w(`${names(n)[0]}: ${num[0]}`)] : []), ...(par && key && !pair.includes(key) ? [w(`${names(key)[0]}: ${par[1]}`)] : [])];
  });
};
RS.names = names; RS.plain = plain; RS.rx = rx;
RS.fill = (fields, lines) => {
  lines = expand(fields.filter(f => /^(string|number)$/.test(f.t)), lines);
  const L = lines.map(l => ({ l, s: l.s ?? l, p: plain(l.s ?? l) })), got = new Map(), use = new Set(), fs = fields.filter(f => /^(string|number)$/.test(f.t));
  const all = fs.flatMap(f => names(f).map(n => [n, f])).sort((a, b) => b[0].length - a[0].length), alt = [...new Set(all.map(a => rx(a[0])))].join('|');
  if (alt) {
    const re = new RegExp(`(^|[^a-z0-9])(${alt})\\s*(?:\\([^)]{0,30}\\)\\s*)?[:：]\\s*`, 'g'); let open = null;
    L.forEach((x, i) => {
      if (x.s.length !== x.p.length) x.s = x.s.normalize('NFC').replace(/\s+/g, ' ').trim(); const same = x.s.length === x.p.length, src = same ? x.s : x.p, ms = [...x.p.matchAll(re)];
      if (open && !ms.length && !/^[•●▪■]/.test(x.s) && (/[,(;]$|\b(y|e|o|de|and|or|of)$/i.test(open.v) || (open.v.split('(').length > open.v.split(')').length))) { open.v += ' ' + x.s; got.set(open.f, open.v); use.add(i); return; }
      open = null; if (!ms.length) return; const st = ms[0].index + ms[0][1].length; if (st > 3 && !/[.;,)\]]\s*$/.test(x.p.slice(0, st).trimEnd()) && x.p.slice(0, st).trim()) { if (ms[0].index > 40) return; }
      ms.forEach((m, j) => { const f = all.find(a => a[0] === m[2] && !got.has(a[1]))?.[1], a = m.index + m[0].length, b = j + 1 < ms.length ? ms[j + 1].index + ms[j + 1][1].length : x.p.length; if (!f) return; const v = src.slice(a, b).trim().replace(/[;,|]$/, '').trim(); got.set(f, v); open = { f, v }; });
      if (!x.p.slice(0, st).replace(/[^a-z0-9]/g, '')) use.add(i);
    });
    const T = L.map(x => x.p).join('\n'); /* números sin dos puntos: "Fuerza 3" */
    for (const f of fs) if (f.t === 'number' && !got.has(f)) for (const n of names(f)) { if (n.length < 2) continue; const x = new RegExp(`(?:^|[^a-z0-9])${rx(n)}\\s*[:.]?\\s*([-+−–]?\\d{1,6})(?![\\d]*[gdk%]\\d)`, 'm').exec(T); if (x) { got.set(f, x[1]); break; } }
  }
  const vals = []; for (const [f, v] of got) { if (f.o) { const o = f.o.find(o => o[0] && (plain(o[1]) === plain(v) || plain(o[0]) === plain(v))) || f.o.find(o => o[0] && plain(v).startsWith(plain(o[1]))); if (o) vals.push([f, o[0]]); } else if (f.t === 'number') { const n = /[-+−–]?\d+/.exec(v); if (n) vals.push([f, n[0]]); } else vals.push([f, v]); }
  return { vals, rest: lines.filter((_, i) => !use.has(i)) };
};
/* alta de una ficha de cualquier tipo. lines: líneas del PDF, o nada para una vacía */
RS.create = (m, node, cat, name, lines) => {
  const t = RS.type(m.info.ruleset, node), fs = t?.fields || [], r = FG.addRecord(m, node, cat, `<name type="string">${FG.esc(name)}</name><locked type="number">1</locked>`); let n = 0;
  if (lines?.length) {
    const { vals, rest } = RS.fill(fs, lines); for (const [f, v] of vals) RS.setAny(r, f, v); n = vals.length;
    const b = RS.bodyField(fs), bl = FG.blocks(rest, FG.bodySize(lines)); if (bl.length) { if (b?.t === 'string') { if (!vals.some(v => v[0] === b)) RS.set(r, b.k, 'string', bl.map(x => x.text).join('\\n')); } else FG.setText(r, b?.k.includes('.') ? 'text' : b?.k || 'text', FG.blocksXml(bl)); }
  }
  return { rec: r, n };
};
window.RS = RS;
})();
