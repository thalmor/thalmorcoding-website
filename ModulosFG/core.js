/* core.js — lógica sin interfaz: XML de Fantasy Grounds, paquetes .mod, texto de PDF y fichas.
   Todo cuelga de window.FG. El documento XML del módulo es la única fuente de verdad:
   lo que la app no entiende se conserva tal cual. */
(() => {
const FG = {};
const TYPES = { encounter: 'Historia', npc: 'PNJ', image: 'Imágenes', item: 'Objetos', quest: 'Misiones', notes: 'Notas',
  battle: 'Encuentros', tables: 'Tablas', treasureparcels: 'Botines', storytemplate: 'Plantillas de historia',
  spell: 'Hechizos', skill: 'Habilidades', occupation: 'Ocupaciones', location: 'Lugares', vehicle: 'Vehículos' };
const SKIP = new Set(['library', 'reference', 'referencemanual', 'charsheet', 'partysheet', 'combattracker', 'options',
  'calendar', 'modifiers', 'effects', 'chat', 'hotkeys', 'desktop', 'holder', 'public']);
const LINKCLASS = { encounter: 'encounter', npc: 'npc', image: 'imagewindow', item: 'item', quest: 'quest', notes: 'note',
  battle: 'battle', tables: 'table', treasureparcels: 'treasureparcel' };
const LIBTYPE = { encounter: 'story', notes: 'note', tables: 'table', treasureparcels: 'treasureparcel' };
Object.assign(FG, { TYPES, LINKCLASS, LIBTYPE });

/* ---------- utilidades ---------- */
FG.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = s => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
FG.safeName = s => clean(s).replace(/[\\/:*?"<>|@\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
FG.safeFile = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').replace(/^[_.]+/, '') || 'archivo';
const kids = (el, tag) => [...el.children].filter(c => !tag || c.tagName === tag);
const kid = (el, tag) => kids(el, tag)[0] || null;
FG.kid = kid; FG.kids = kids;

FG.decode = bytes => {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  let enc = (head.match(/encoding=["']([\w-]+)["']/i) || [])[1] || 'utf-8';
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) enc = 'utf-16le';
  try { return new TextDecoder(enc).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
};
FG.parse = text => {
  const t = clean(text).replace(/^\uFEFF/, '').replace(/^\s*<\?xml[^>]*\?>/, '').replace(/&#(?:x0*(?:[0-8bcef]|1[0-9a-f])|0*(?:[0-8]|1[124-9]|2\d|3[01]));/gi, '');
  const d = new DOMParser().parseFromString(t, 'text/xml');
  if (d.getElementsByTagName('parsererror').length) throw new Error('El XML no es válido');
  return d;
};
FG.serialize = doc => '<?xml version="1.0" encoding="utf-8"?>\n' + new XMLSerializer().serializeToString(doc.documentElement ?? doc);
FG.fragment = (doc, xml) => [...FG.parse('<r>' + xml + '</r>').documentElement.childNodes].map(n => doc.importNode(n, true));

/* ---------- módulo ---------- */
FG.newModule = (name = 'Módulo nuevo', ruleset = 'CallOfCthulhu7E') => ({
  info: { name, category: '', author: '', ruleset }, dbPath: 'db.xml', files: new Map(), defRoot: null,
  db: FG.parse('<root version="4.4" dataversion="20230911" release="2|CoreRPG:6"></root>') });

FG.types = m => kids(m.db.documentElement).filter(e => !SKIP.has(e.tagName) && FG.recordsOf(e).length).map(e => e.tagName);
/* registros de un nodo de tipo: directos o dentro de <category> */
FG.recordsOf = el => kids(el).flatMap(c => c.tagName === 'category' ? FG.recordsOf(c) : (c.children.length ? [c] : []));
FG.records = (m, type) => { const el = kid(m.db.documentElement, type); return el ? FG.recordsOf(el) : []; };
FG.categoryOf = rec => rec.parentNode?.tagName === 'category' ? rec.parentNode.getAttribute('name') || '' : '';
FG.typeOf = rec => { let e = rec.parentNode; while (e?.tagName === 'category') e = e.parentNode; return e?.tagName; };
FG.nameOf = rec => kid(rec, 'name')?.textContent || '(sin nombre)';
FG.find = (m, type, id) => FG.records(m, type).find(r => r.tagName === id) || null;

const typeNode = (m, type) => kid(m.db.documentElement, type) || m.db.documentElement.appendChild(m.db.createElement(type));
FG.container = (m, type, cat) => {
  const t = typeNode(m, type);
  if (!cat) return t;
  let c = kids(t, 'category').find(c => c.getAttribute('name') === cat);
  if (!c) { c = m.db.createElement('category'); c.setAttribute('name', cat); c.setAttribute('baseicon', '0'); c.setAttribute('decalicon', '0'); t.append(c); }
  return c;
};
const pad = n => 'id-' + String(n).padStart(5, '0');
FG.freeId = (m, type) => {
  const used = new Set(FG.records(m, type).map(r => r.tagName)); let n = 1;
  for (const t of used) { const k = /^id-(\d+)$/.exec(t); if (k) n = Math.max(n, +k[1] + 1); }
  while (used.has(pad(n))) n++;
  return pad(n);
};
FG.setCategory = (m, rec, cat) => {
  const old = rec.parentNode, type = FG.typeOf(rec);
  FG.container(m, type, cat).append(rec);
  if (old.tagName === 'category' && !old.children.length) old.remove();
};
FG.setField = (rec, tag, type, value) => {
  let e = kid(rec, tag);
  if (!e) { e = rec.ownerDocument.createElement(tag); e.setAttribute('type', type); rec.append(e); }
  e.textContent = clean(value); return e;
};
FG.addRecord = (m, type, cat, xml) => {
  const id = FG.freeId(m, type), el = m.db.createElement(id);
  el.append(...FG.fragment(m.db, xml)); FG.container(m, type, cat).append(el); return el;
};
FG.addStory = (m, cat, name, bodyXml) => FG.addRecord(m, 'encounter', cat,
  `<name type="string">${FG.esc(clean(name))}</name><text type="formattedtext">${bodyXml || '<p></p>'}</text>`);
FG.uniquePath = (m, path) => {
  const low = new Set([...m.files.keys()].map(k => k.toLowerCase())); let p = path, i = 2;
  while (low.has(p.toLowerCase())) p = path.replace(/(\.\w+)?$/, x => '_' + i + x), i++;
  return p;
};
FG.addImage = (m, cat, name, file, data) => {
  const path = FG.uniquePath(m, 'images/' + FG.safeFile(file)), base = path.slice(7);
  m.files.set(path, data);
  return FG.addRecord(m, 'image', cat, `<image type="image"><allowplayerdrawing>on</allowplayerdrawing><color>#66FFFFFF</color><layers><layer>` +
    `<name>${FG.esc(base)}</name><id>0</id><parentid>-1</parentid><type>image</type><bitmap>${FG.esc(path)}</bitmap></layer></layers></image>` +
    `<locked type="number">1</locked><name type="string">${FG.esc(clean(name))}</name>`);
};
FG.imagePath = rec => { const b = rec.getElementsByTagName('bitmap')[0]; return b ? b.textContent.replace(/@.*$/, '').replace(/\\/g, '/') : ''; };
FG.fileFor = (m, path) => {
  if (!path) return null; const p = path.replace(/@.*$/, '').replace(/\\/g, '/');
  if (m.files.has(p)) return m.files.get(p);
  const low = p.toLowerCase(); for (const [k, v] of m.files) if (k.toLowerCase() === low) return v;
  return null;
};
const RT = (m, t) => window.RS?.type(m.info.ruleset, t);
/* nombre visible de un tipo de ficha: el del ruleset, o en español si es el común de CoreRPG */
FG.label = (m, t) => { const x = RT(m, t), c = window.RS?.type('CoreRPG', t); return x && (!c || x.label !== c.label) ? x.label : TYPES[t] || x?.label || t; };
FG.linkXml = (m, type, rec) => `<link class="${LINKCLASS[type] || RT(m, type)?.cls || type}" recordname="${type}.${rec.tagName}@${FG.esc(m.info.name)}">${FG.esc(FG.nameOf(rec))}</link>`;

/* recorre toda referencia: recordname (atributo o nodo), bitmap, y nodos de tipo token */
const eachRef = (root, fn) => {
  const all = [root, ...root.getElementsByTagName('*')];
  for (const e of all) {
    if (e.hasAttribute?.('recordname')) { const v = e.getAttribute('recordname'), n = fn(v, 'rec', e); if (n !== v) e.setAttribute('recordname', n); }
    if (e.children?.length) continue;
    const k = e.tagName === 'recordname' ? 'rec' : (e.tagName === 'bitmap' || e.getAttribute?.('type') === 'token') ? 'file' : '';
    if (k && e.textContent) { const v = e.textContent, n = fn(v, k, e); if (n !== v) e.textContent = n; }
  }
};
FG.eachRef = eachRef;
FG.rename = (m, name) => {
  name = FG.safeName(name) || 'Módulo'; const old = '@' + m.info.name;
  if (name === m.info.name) return name;
  eachRef(m.db.documentElement, v => v.endsWith(old) ? v.slice(0, -old.length) + '@' + name : v);
  m.info.name = name; return name;
};

/* ---------- leer paquetes ---------- */
const rank = n => ['db.xml', 'client.xml', 'common.xml'].indexOf(n.split(/[\\/]/).pop().toLowerCase());
const DEF = ['name', 'category', 'author', 'ruleset'];
FG.readZip = async (bytes, fname) => {
  const z = await JSZip.loadAsync(bytes), names = Object.keys(z.files).filter(n => !z.files[n].dir && !/(^|\/)(__MACOSX|\.DS_Store)/.test(n));
  const mods = names.filter(n => /\.mod$/i.test(n));
  const dbName = names.filter(n => /(^|[\\/])(db|client|common)\.xml$/i.test(n))
    .sort((a, b) => a.split('/').length - b.split('/').length || rank(a) - rank(b))[0];
  if (!dbName) {
    if (mods.length) return FG.readZip(await z.file(mods[0]).async('uint8array'), mods[0].split('/').pop());
    throw new Error('El archivo no trae db.xml ni client.xml: no parece un módulo ni una campaña');
  }
  const base = dbName.replace(/[^\\/]*$/, ''), m = FG.newModule();
  m.db = FG.parse(FG.decode(await z.file(dbName).async('uint8array')));
  m.dbPath = dbName.slice(base.length); m.info.name = FG.safeName((fname || 'Módulo').replace(/\.(mod|zip)$/i, ''));
  const edits = []; let camp = false, def = null;
  for (const n of names) {
    if (n === dbName || !n.startsWith(base)) continue;
    const rel = n.slice(base.length).replace(/\\/g, '/'), data = await z.file(n).async('uint8array');
    if (rel === 'definition.xml') { def = FG.parse(FG.decode(data)).documentElement; continue; }
    if (rel === 'campaign.xml') { camp = true; const r = FG.parse(FG.decode(data)).getElementsByTagName('ruleset')[0]; if (r) { m.info.ruleset = r.textContent.trim(); m.rsOk = true; } continue; }
    if (/^moduledb\/[^/]+\.xml$/i.test(rel)) { edits.push({ name: rel.slice(9, -4), data }); continue; }
    m.files.set(rel, data);
  }
  if (def) { m.defRoot = def; for (const k of DEF) m.info[k] = kid(def, k)?.textContent.trim() || (k === 'name' ? m.info.name : ''); m.rsOk = !!m.info.ruleset && !/^any$/i.test(m.info.ruleset); }
  camp = camp || (!def && isCampaign(m.db));
  if (camp) FG.campaignToModule(m, base.replace(/\/$/, '').split('/').pop());
  return { module: m, campaign: camp, edits };
};
const isCampaign = db => ['charsheet', 'partysheet', 'combattracker', 'options'].some(t => kid(db.documentElement, t));
FG.readXml = (bytes, fname) => {
  const m = FG.newModule(); m.db = FG.parse(FG.decode(bytes)); m.info.name = FG.safeName(fname.replace(/\.xml$/i, ''));
  if (m.db.documentElement.tagName !== 'root') throw new Error('No es un archivo de datos de Fantasy Grounds: falta el nodo <root>');
  const campaign = isCampaign(m.db);
  if (campaign) FG.campaignToModule(m, m.info.name === 'db' ? '' : m.info.name);
  return { module: m, campaign, edits: [] };
};
/* una campaña trae personajes, opciones, etc. que no van en un módulo */
FG.campaignToModule = (m, folder) => {
  if (folder) m.info.name = FG.safeName(folder);
  const root = m.db.documentElement;
  for (const e of kids(root)) if (!TYPES[e.tagName] && (SKIP.has(e.tagName) || !(RT(m, e.tagName) || FG.recordsOf(e).some(r => kid(r, 'name'))))) e.remove();
  for (const t of ['holder', 'public']) for (const e of [...root.getElementsByTagName(t)]) if (e.parentNode && !e.textContent.trim()) e.remove();
  eachRef(root, (v, k) => {
    if (k === 'file') { v = v.replace(/^campaign[\\/]/, ''); return /^tokens[\\/]/.test(v) && !v.includes('@') ? v + '@' + m.info.name : v; }
    return /^\w+\.[\w-]+/.test(v) && !v.includes('@') && !v.startsWith('.') ? v + '@' + m.info.name : v;
  });
  for (const k of [...m.files.keys()]) if (!/^(images|tokens|portraits)\//i.test(k)) m.files.delete(k);
};

/* ---------- sumar otro módulo / aplicar ediciones ---------- */
FG.merge = (m, b) => {
  const ids = new Map(), paths = new Map(), added = []; let n = 0;
  for (const [p, d] of b.files) {
    if (!/^(images|tokens|portraits)\//i.test(p) && /\.(xml|txt|md)$/i.test(p)) continue;
    const np = FG.uniquePath(m, p); m.files.set(np, d); paths.set(p.toLowerCase(), np);
  }
  for (const t of kids(b.db.documentElement)) {
    if (SKIP.has(t.tagName)) continue;
    const used = new Set(FG.records(m, t.tagName).map(r => r.tagName));
    for (const r of FG.recordsOf(t)) {
      const id = used.has(r.tagName) ? FG.freeId(m, t.tagName) : r.tagName; used.add(id);
      const el = m.db.createElement(id);
      for (const a of r.attributes) el.setAttribute(a.name, a.value);
      el.append(...[...r.childNodes].map(c => m.db.importNode(c, true)));
      FG.container(m, t.tagName, FG.categoryOf(r)).append(el);
      ids.set(t.tagName + '.' + r.tagName, t.tagName + '.' + id); added.push(el); n++;
    }
  }
  const suf = '@' + b.info.name;
  for (const el of added) eachRef(el, (v, k) => {
    const mine = v.endsWith(suf), bare = mine ? v.slice(0, -suf.length) : v;
    if (!mine && v.includes('@')) return v;
    if (k === 'file') { const p = paths.get(bare.replace(/\\/g, '/').toLowerCase()); return p ? p + (mine ? '@' + m.info.name : '') : v; }
    const key = bare.split('.').slice(0, 2).join('.');
    return ids.has(key) ? ids.get(key) + bare.slice(key.length) + '@' + m.info.name : v;
  });
  return n;
};
/* moduledb/<módulo>.xml: cambios hechos en la campaña sobre un módulo */
FG.applyEdits = (m, doc) => {
  let changed = 0, created = 0;
  const deep = (dst, src) => {
    if (src.hasAttribute('type') || !src.children.length) { dst.replaceWith(m.db.importNode(src, true)); return; }
    for (const c of kids(src)) { if (c.tagName === 'holder' || c.tagName === 'public') continue; const d = kid(dst, c.tagName); d ? deep(d, c) : dst.append(m.db.importNode(c, true)); }
  };
  for (const t of kids(doc.documentElement)) {
    if (SKIP.has(t.tagName)) continue;
    const have = new Map(FG.records(m, t.tagName).map(r => [r.tagName, r]));
    for (const r of FG.recordsOf(t)) {
      const d = have.get(r.tagName);
      if (d) { deep(d, r); changed++; }
      else if (kid(r, 'name')) { FG.container(m, t.tagName, FG.categoryOf(r)).append(m.db.importNode(r, true)); created++; }
    }
  }
  return { changed, created };
};

/* ---------- revisar y exportar ---------- */
FG.check = m => {
  const out = [], suf = '@' + m.info.name, names = new Map();
  for (const t of FG.types(m)) for (const r of FG.records(m, t)) {
    const nm = FG.nameOf(r), where = { type: t, id: r.tagName, name: nm };
    if (!kid(r, 'name')?.textContent.trim()) out.push({ ...where, msg: 'no tiene nombre' });
    const key = t + '|' + FG.categoryOf(r) + '|' + nm; if (names.has(key)) out.push({ ...where, msg: 'está repetido en la misma categoría' }); names.set(key, 1);
    eachRef(r, (v, k) => {
      if (k === 'file') { const own = !v.includes('@') || v.endsWith(suf); if (own && !FG.fileFor(m, v)) out.push({ ...where, msg: 'usa un archivo que falta: ' + v.replace(suf, '') }); }
      else if (v.endsWith(suf)) { const [ty, id] = v.slice(0, -suf.length).split('.'); if ((TYPES[ty] || kid(m.db.documentElement, ty)) && !SKIP.has(ty) && !FG.find(m, ty, id)) out.push({ ...where, msg: 'tiene un enlace roto (' + v.replace(suf, '') + ')' }); }
      return v;
    });
  }
  return out;
};
FG.ensureLibrary = m => {
  const root = m.db.documentElement; let lib = kid(root, 'library');
  if (!lib) { lib = m.db.createElement('library'); root.prepend(lib); }
  let e = kids(lib)[0];
  if (!e) {
    e = m.db.createElement('m_' + (FG.safeFile(m.info.name).toLowerCase().replace(/[^a-z0-9]+/g, '') || 'modulo').slice(0, 30)); e.setAttribute('static', 'true');
    e.append(...FG.fragment(m.db, `<categoryname type="string"></categoryname><name type="string"></name><entries></entries>`)); lib.append(e);
  }
  FG.setField(e, 'categoryname', 'string', m.info.category || m.info.author); FG.setField(e, 'name', 'string', m.info.name);
  const ent = kid(e, 'entries') || e.appendChild(m.db.createElement('entries'));
  const have = new Set([...ent.getElementsByTagName('recordtype')].map(x => x.textContent.trim()));
  const oldStyle = ent.children.length && !have.size; /* índices armados a mano: no se tocan */
  if (!oldStyle) for (const t of FG.types(m)) {
    const rt = LIBTYPE[t] || RT(m, t)?.rt || t; if (have.has(rt) || !(TYPES[t] || RT(m, t))) continue;
    ent.append(...FG.fragment(m.db, `<${rt}><librarylink type="windowreference"><class>reference_list</class><recordname>..</recordname></librarylink>` +
      `<name type="string">${FG.esc(FG.label(m, t))}</name><recordtype type="string">${rt}</recordtype></${rt}>`));
  }
};
FG.definition = m => {
  const d = m.defRoot ? FG.parse(new XMLSerializer().serializeToString(m.defRoot)) : FG.parse('<root version="4.4" dataversion="20230911"></root>');
  const set = (k, v) => { let e = kid(d.documentElement, k); if (!e) { e = d.createElement(k); d.documentElement.append(e); } e.textContent = v; };
  const had = kid(d.documentElement, 'displayname')?.textContent, oldName = m.defRoot && kid(m.defRoot, 'name')?.textContent;
  set('name', m.info.name); if (!had || had === oldName) set('displayname', m.info.name);
  set('category', m.info.category); set('author', m.info.author); set('ruleset', m.info.ruleset);
  return FG.serialize(d);
};
FG.build = async m => {
  FG.ensureLibrary(m);
  const z = new JSZip(), xml = FG.serialize(m.db), used = new Set();
  eachRef(m.db.documentElement, (v, k) => { if (k === 'file') used.add(v.replace(/@.*$/, '').replace(/\\/g, '/').toLowerCase()); return v; });
  z.file('definition.xml', FG.definition(m)); z.file(m.dbPath, xml);
  for (const [p, d] of m.files) {
    if (m.mine?.has(p) && !used.has(p.toLowerCase())) continue; /* archivo agregado acá y después descartado */
    z.file(p, d, { createFolders: false, compression: /\.(jpe?g|png|webp|webm|mp3|ogg)$/i.test(p) ? 'STORE' : 'DEFLATE' });
  }
  return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
};

/* ---------- texto con formato: FG <-> HTML del editor ---------- */
const XS = new XMLSerializer();
const rawChip = (el, label, cls) => `<span class="chip ${cls}" contenteditable="false" data-x="${FG.esc(XS.serializeToString(el))}">${FG.esc(label)}</span>`;
FG.toHtml = el => {
  const inl = n => n.nodeType === 3 || n.nodeType === 4 ? FG.esc(n.data) : n.nodeType !== 1 ? '' :
    /^[biu]$/.test(n.tagName) ? `<${n.tagName}>${[...n.childNodes].map(inl).join('')}</${n.tagName}>` :
    n.tagName === 'link' ? rawChip(n, n.textContent || 'enlace', 'lk') : rawChip(n, `<${n.tagName}>`, 'raw');
  const all = n => [...n.childNodes].map(inl).join('');
  return [...el.childNodes].map(n => {
    if (n.nodeType !== 1) return n.data?.trim() ? `<p>${FG.esc(n.data)}</p>` : '';
    switch (n.tagName) {
      case 'p': return `<p>${all(n) || '<br>'}</p>`;
      case 'h': return `<h3>${all(n)}</h3>`;
      case 'frame': return `<blockquote>${all(n)}</blockquote>`;
      case 'list': return `<ul>${kids(n).map(l => `<li>${all(l)}</li>`).join('')}</ul>`;
      case 'table': return `<table data-a="${FG.esc(attrs(n))}"><tbody>${kids(n).map(r => `<tr data-a="${FG.esc(attrs(r))}">${kids(r).map(c => `<td data-a="${FG.esc(attrs(c))}"${c.getAttribute('colspan') ? ` colspan="${+c.getAttribute('colspan') || 1}"` : ''}>${all(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      case 'linklist': return `<div class="links" contenteditable="false" data-x="${FG.esc(XS.serializeToString(n))}">${kids(n).map(l => `<span class="chip lk" data-r="${FG.esc(l.getAttribute('recordname') || '')}">${FG.esc(l.textContent)}</span>`).join('')}</div>`;
      default: return `<div class="links" contenteditable="false" data-x="${FG.esc(XS.serializeToString(n))}"><span class="chip raw">&lt;${FG.esc(n.tagName)}&gt; ${FG.esc(n.textContent.slice(0, 60))}</span></div>`;
    }
  }).join('');
};
const attrs = n => [...n.attributes].map(a => `${a.name}="${FG.esc(a.value)}"`).join(' ');
const BLOCK = /^(P|DIV|H[1-6]|BLOCKQUOTE|UL|OL|LI|TABLE|TBODY|TR|TD|TH|SECTION|ARTICLE)$/;
FG.toXml = root => {
  const inl = n => {
    if (n.nodeType === 3) return FG.esc(clean(n.data).replace(/[\n\t\u00a0]+/g, ' ')).replace(/&#39;/g, "'").replace(/&quot;/g, '"');
    if (n.nodeType !== 1) return '';
    if (n.dataset?.x) return n.dataset.x;
    const s = [...n.childNodes].map(inl).join(''), t = n.tagName;
    const tag = /^(B|STRONG)$/.test(t) ? 'b' : /^(I|EM)$/.test(t) ? 'i' : t === 'U' ? 'u' : '';
    return tag && s ? `<${tag}>${s}</${tag}>` : t === 'BR' ? ' ' : s;
  };
  const out = [];
  const block = (n, tag) => { /* separa en los <br> y en bloques anidados */
    let buf = ''; const flush = () => { const s = buf.trim(); if (s) out.push(`<${tag}>${s}</${tag}>`); buf = ''; };
    for (const c of n.childNodes) {
      if (c.nodeType === 1 && c.tagName === 'BR') flush();
      else if (c.nodeType === 1 && (BLOCK.test(c.tagName))) { flush(); one(c); }
      else buf += inl(c);
    }
    flush();
  };
  const one = n => {
    const t = n.tagName;
    if (n.dataset.x && BLOCK.test(t)) out.push(n.dataset.x);
    else if (/^H[1-6]$/.test(t)) block(n, 'h');
    else if (t === 'BLOCKQUOTE') { const p = [...n.childNodes].map(c => BLOCK.test(c.tagName || '') ? ' ' + inl(c) + ' ' : inl(c)).join('').trim(); if (p) out.push(`<frame>${p}</frame>`); }
    else if (t === 'UL' || t === 'OL') { const li = [...n.querySelectorAll('li')].map(l => inl(l).trim()).filter(Boolean); if (li.length) out.push('<list>' + li.map(l => `<li>${l}</li>`).join('') + '</list>'); }
    else if (t === 'TABLE') out.push(`<table${n.dataset.a ? ' ' + n.dataset.a : ''}>` + [...n.rows].map(r => `<tr${r.dataset.a ? ' ' + r.dataset.a : ''}>` + [...r.cells].map(c => `<td${c.dataset.a ? ' ' + c.dataset.a : ''}>${inl(c)}</td>`).join('') + '</tr>').join('') + '</table>');
    else block(n, 'p');
  };
  const wrap = document.createElement('div'); let cur = null;
  for (const n of [...root.childNodes]) { /* junta texto suelto en un párrafo */
    if (n.nodeType === 1 && BLOCK.test(n.tagName)) { cur = null; wrap.append(n.cloneNode(true)); }
    else if (n.nodeType === 1 || n.data?.trim()) { cur = cur || wrap.appendChild(document.createElement('p')); cur.append(n.cloneNode(true)); }
  }
  for (const n of wrap.childNodes) one(n);
  return out.join('') || '<p></p>';
};
/* une historias en la primera: { name, heads } deja los nombres como subtítulos. Los enlaces a las demás pasan a la primera */
const bare = n => n.replace(/^\d+\s*-\s*/, '').trim(), stub = n => (bare(n).match(/[\p{L}\d]/gu) || []).length < 2;
FG.bare = bare; FG.stub = stub;
FG.mergeStories = (m, recs, o = {}) => {
  const [a, ...more] = recs, doc = m.db; let T = kid(a, 'text'); if (!T) { FG.setText(a, 'text', '<p></p>'); T = kid(a, 'text'); }
  const el = (t, s) => { const e = doc.createElement(t); e.textContent = s; return e; }, blank = e => !e.textContent.trim() && !e.children.length;
  for (const n of kids(T)) if (n.tagName === 'p' && blank(n)) n.remove();
  for (const b of more) {
    const tail = []; while (T.lastElementChild?.tagName === 'linklist') { tail.unshift(T.lastElementChild); T.lastElementChild.remove(); }
    const B = kids(kid(b, 'text') || el('text', '')).filter(n => !(n.tagName === 'p' && blank(n))), nm = bare(FG.nameOf(b)), z = T.lastElementChild, f = B[0], one = stub(nm), text = e => e.textContent.trim();
    const seam = z && f && z.tagName === f.tagName && /^(p|frame)$/.test(f.tagName) && !TERM.test(text(z)), low = f && /^\p{Ll}/u.test(text(f));
    if (one && /^\p{L}$/u.test(nm)) { const p = kids(T).find(n => n.tagName === 'p'); /* era la letra capital del comienzo */
      if (p && /^\p{Ll}/u.test(text(p))) p.prepend(nm.toUpperCase()); else if (!p && low) f.prepend(nm.toUpperCase()); }
    if (seam && (one || low || !o.heads)) { let t = z.lastChild; while (t?.lastChild) t = t.lastChild; const w = !one && low ? nm + ' ' : '';
      if (!w && t?.nodeType === 3 && /\p{L}-\s*$/u.test(t.data) && low) t.data = t.data.replace(/-\s*$/, ''); else z.append(' ' + w);
      z.append(...f.childNodes); B.shift(); }
    else if (o.heads && !one) T.append(el('h', nm));
    T.append(...B, ...tail);
  }
  if (!T.children.length) T.append(el('p', ''));
  /* nombres: el elegido, y se corre la numeración de las que siguen */
  const old = new Map(), ren = (r, n) => { old.set(r.tagName, FG.nameOf(r)); FG.setField(r, 'name', 'string', n); }, no = r => /^(\d+)( - .*)$/s.exec(FG.nameOf(r)), all = FG.records(m, 'encounter'), gone = new Set(more);
  const cut = more.map(no).filter(Boolean).map(x => +x[1]);
  if (no(a) && cut.length === more.length) { const cat = FG.categoryOf(a).replace(/ - \d\d .*$/, ''); for (const r of all) { if (gone.has(r) || r === a || FG.categoryOf(r).replace(/ - \d\d .*$/, '') !== cat) continue; const x = no(r), d = x && cut.filter(c => c < +x[1]).length; if (d) ren(r, String(+x[1] - d).padStart(x[1].length, '0') + x[2]); } }
  if (o.name && o.name !== FG.nameOf(a)) ren(a, o.name); else old.set(a.tagName, FG.nameOf(a));
  const ids = new Set(more.map(r => r.tagName)), here = v => { const x = /^encounter\.(id-\d+)(@(.*))?$/.exec(v); return x && (!x[2] || x[3] === m.info.name) ? x : null; };
  for (const r of more) { const p = r.parentNode; r.remove(); if (p.tagName === 'category' && !p.children.length) p.remove(); }
  for (const l of [...m.db.getElementsByTagName('link')]) { const x = here(l.getAttribute('recordname') || ''); if (!x || ids.has(x[1])) continue; const e = FG.find(m, 'encounter', x[1]); if (e && old.get(x[1]) === l.textContent) l.textContent = FG.nameOf(e); }
  eachRef(m.db.documentElement, (v, k, e) => { const x = k === 'rec' && here(v); if (!x || !ids.has(x[1])) return v; if (e.tagName === 'link') e.setAttribute('data-gone', '1'); return `encounter.${a.tagName}${x[2] || ''}`; });
  for (const l of [...m.db.getElementsByTagName('link')]) { if (!l.hasAttribute('data-gone')) continue; l.removeAttribute('data-gone'); let R = l.parentNode; while (R && !/^id-/.test(R.tagName)) R = R.parentNode;
    if (R === a || R && [...R.getElementsByTagName('link')].some(q => q !== l && q.getAttribute('recordname') === l.getAttribute('recordname'))) { const p = l.parentNode; l.remove(); if (p.tagName === 'linklist' && !p.children.length) p.remove(); } else if (l.parentNode.tagName === 'linklist') l.textContent = FG.nameOf(a); }
  return a;
};
FG.setText = (rec, tag, xml) => { let e = kid(rec, tag); if (!e) { e = rec.ownerDocument.createElement(tag); e.setAttribute('type', 'formattedtext'); rec.append(e); } e.replaceChildren(...FG.fragment(rec.ownerDocument, xml)); };

/* ---------- texto del PDF ---------- */
const TERM = /[.!?…:»”"\])]\s*$/, CAP = /^\s*\p{L}\s*$/u;
const joinText = (a, b) => /[\p{L}]-$/u.test(a) && /^\p{Ll}/u.test(b) ? a.slice(0, -1) + b : /\u00AD$/.test(a) ? a.slice(0, -1) + b : a + (a && !/\s$/.test(a) && b ? ' ' : '') + b;
/* items: {s,x,y,w,h,b,i} en orden de lectura (y crece hacia arriba) */
/* columnas: busca las franjas verticales sin texto. s: palabras o tramos {x,r,h}. cols: 'auto' o un número */
FG.gutters = (s, cols) => {
  s = s.filter(q => q.r > q.x); if (s.length < 6) return []; const xs = s.map(q => q.x).sort((a, b) => a - b), rs = s.map(q => q.r).sort((a, b) => a - b), hs = s.map(q => q.h).sort((a, b) => a - b), h = hs[hs.length >> 1], x0 = xs[s.length * .02 | 0], x1 = rs[Math.ceil(s.length * .98) - 1], W = x1 - x0; if (W < 60) return [];
  const cov = new Uint16Array(Math.ceil(rs[rs.length - 1]) + 2); for (const q of s) for (let x = Math.max(0, Math.round(q.x)); x < q.r; x++) cov[x]++;
  const mid = [...cov.slice(Math.max(0, x0 | 0), x1 | 0)].sort((a, b) => a - b), med = mid[mid.length >> 1] || 1;
  const find = (N, win) => Array.from({ length: N - 1 }, (_, k) => { const c = x0 + W * (k + 1) / N, a = Math.max(1, Math.round(c - W / N * win)), b = Math.round(c + W / N * win); let m = 1e9; for (let x = a; x <= b; x++) m = Math.min(m, cov[x] || 0);
    const t = m + med * .04; let best = null, s0 = -1; for (let x = a; x <= b + 1; x++) { const ok = x <= b && (cov[x] || 0) <= t; if (ok && s0 < 0) s0 = x; if (!ok && s0 >= 0) { const w = x - s0; if (!best || w > best.w) best = { x: (s0 + x) / 2, w, n: m }; s0 = -1; } } return best; });
  if (cols !== 'auto') return find(+cols, .4).map(g => g.x);
  for (const N of [4, 3, 2]) { const g = find(N, .22); if (g.some(q => q.n > Math.max(1, med * .08) || q.w < h * .6)) continue; const e = [x0, ...g.map(q => q.x), x1];
    const full = e.slice(1).every((r, k) => { const l = e[k], rows = new Map(); for (const q of s) { const m = (q.x + q.r) / 2; if (m < l || m > r) continue; const y = Math.round(q.y / (h * .8)), o = rows.get(y) || [1e9, 0]; rows.set(y, [Math.min(o[0], q.x), Math.max(o[1], q.r)]); } const w = [...rows.values()].map(o => o[1] - o[0]).sort((a, b) => a - b); return w.length >= 8 && w[w.length >> 1] > (r - l) * .5 && r - l > h * 7; });
    if (full) return g.map(q => q.x); }
  return [];
};
/* lee columna por columna. Lo que cruza varias columnas (títulos anchos, cuadros) corta solo las columnas que cruza */
FG.span = (x, g) => { const a = g.filter(q => q < x.x + x.h * 1.5).length, b = g.filter(q => q < x.r - x.h * 1.5).length; if (b > a) return [a, b]; const m = g.filter(q => q < (x.x + x.r) / 2).length; return [m, m]; };
FG.order = (L, g) => {
  const S = new Map(L.map(x => [x, FG.span(x, g)])), by = (a, b) => b.y - a.y;
  const go = (l, a, b) => { if (!l.length) return []; if (a === b) return [...l].sort(by); const wide = l.filter(x => S.get(x)[1] > S.get(x)[0]).sort(by), full = wide.filter(x => S.get(x)[0] <= a && S.get(x)[1] >= b), out = [];
    if (full.length) { let hi = Infinity; for (const f of [...full, null]) { const lo = f ? f.y : -Infinity; out.push(...go(l.filter(x => !full.includes(x) && x.y < hi && x.y >= lo), a, b)); if (f) { out.push(f); hi = f.y; } } return out; }
    if (wide.length) { let p = 1e9, q = -1; for (const x of wide) { p = Math.min(p, S.get(x)[0]); q = Math.max(q, S.get(x)[1]); } if (p > a || q < b) { const at = (u, v) => l.filter(x => S.get(x)[0] >= u && S.get(x)[1] <= v); for (let k = a; k < p; k++) out.push(...go(at(k, k), k, k)); out.push(...go(at(p, q), p, q)); for (let k = q + 1; k <= b; k++) out.push(...go(at(k, k), k, k)); return out; } }
    for (let k = a; k <= b; k++) out.push(...l.filter(x => S.get(x)[0] === k).sort(by)); return out; };
  return go(L, 0, g.length);
};
/* renglones leídos de un escaneo (l.w: dónde empieza y termina cada palabra): corta los que juntaron columnas y los ordena */
FG.cols = (L, cols = 'auto', figs) => {
  if (cols === '1') return [...L].sort((a, b) => b.y - a.y || a.x - b.x);
  const g = FG.gutters(L.flatMap(l => (l.w || [[l.x, l.r]]).map(([x, r]) => ({ x, r, h: l.h, y: l.y }))), cols); if (!g.length) return L;
  const out = []; for (const l of L) { const t = l.s.split(' '), w = l.w; if (!w || w.length !== t.length) { out.push(l); continue; } let a = 0; const put = b => { const s = t.slice(a, b).join(' '), k = w.slice(a, b); if (s) out.push({ ...l, s, w: k, x: k[0][0], r: k[k.length - 1][1], runs: [{ s }] }); a = b; };
    for (const q of g) for (let i = a + 1; i < w.length; i++) if (w[i - 1][1] <= q + l.h * .5 && w[i][0] >= q - l.h * .5 && w[i][0] - w[i - 1][1] > l.h * .6) { put(i); break; }
    put(w.length); }
  /* un renglón que cruza columnas pegado a un dibujo es su epígrafe */
  const cap = new Set(); for (const f of figs || []) for (const l of out) { const [a, b] = FG.span(l, g); if (b > a && l.x > f.x - 20 && l.r < f.r + 20 && l.s.length < 120 && (l.y - f.y1 > -l.h && l.y - f.y1 < l.h * 1.6 || f.y0 - l.y > 0 && f.y0 - l.y < l.h * 2.4)) { f.cap = f.cap ? f.cap + ' ' + l.s : l.s; cap.add(l); } }
  /* el lector a veces parte un renglón en dos: se vuelve a unir dentro de la columna */
  { const o2 = out.filter(l => !cap.has(l)), dead = new Set(); for (const l of [...o2].sort((a, b) => a.x - b.x)) { if (dead.has(l) || !l.w) continue; const [a, b] = FG.span(l, g); if (a !== b) continue; for (const m of o2) { if (m === l || dead.has(m) || !m.w || m.x < l.r - 2 || Math.abs(m.y - l.y) > Math.min(l.h, m.h) * .5 || m.x - l.r > l.h * 3) continue; const [c, d] = FG.span(m, g); if (c !== a || d !== a) continue; l.s += ' ' + m.s; l.w = [...l.w, ...m.w]; l.r = m.r; l.runs = [{ s: l.s }]; dead.add(m); } }
    out.splice(0, out.length, ...o2.filter(l => !dead.has(l))); }
  const L2 = out, gr = L2.filter(l => l.gr), C = l => FG.span(l, g)[0];
  /* recuadro gris de varias columnas: se lee entero, después de lo que tiene arriba en su primera columna */
  if (gr.length > 11) { const by = {}; for (const l of gr) (by[C(l)] ||= []).push(l); for (const k in by) { const v = by[k].sort((a, b) => b.y - a.y), t = [[]]; v.forEach((l, i) => { if (i && v[i - 1].y - l.y > l.h * 6) t.push([]); t[t.length - 1].push(l); }); by[k] = t.sort((a, b) => b.length - a.length)[0]; } const ks = Object.keys(by).map(Number).filter(k => by[k].length > 3), top = k => Math.max(...by[k].map(l => l.y)), bot = k => Math.min(...by[k].map(l => l.y)), h = gr[0].h;
    const box = ks.filter((k, i) => (ks.includes(k - 1) && Math.abs(top(k) - top(k - 1)) < h * 3 && Math.abs(bot(k) - bot(k - 1)) < h * 6) || (ks.includes(k + 1) && Math.abs(top(k) - top(k + 1)) < h * 3 && Math.abs(bot(k) - bot(k + 1)) < h * 6));
    if (box.length > 1) { const T = Math.max(...box.map(top)) + 1, B = Math.min(...box.map(bot)) - 1, inn = new Set(L2.filter(l => box.includes(C(l)) && l.y <= T && l.y >= B)), rest = FG.order(L2.filter(l => !inn.has(l)), g); let at = -1; rest.forEach((l, i) => { if (C(l) === box[0] && l.y > T) at = i; }); if (at < 0) at = rest.findLastIndex(l => C(l) < box[0]); rest.splice(at + 1, 0, ...FG.order([...inn], g)); return rest; } }
  return FG.order(L2, g);
};
/* negrita y títulos de un escaneo, según el grosor de la letra y las marcas de la página. l.lv: 1 capítulo, 2 sección, 3 subtítulo */
FG.dress = pages => {
  const all = pages.flatMap(p => p.lines).filter(l => l.ocr && l.w?.[0]?.length > 2), ts = []; for (const l of all) l.s.split(' ').forEach((t, i) => { if (t.length > 3 && l.w[i]?.[2]) ts.push(l.w[i][2]); }); if (ts.length < 60) return false;
  ts.sort((a, b) => a - b); const M = ts[ts.length >> 1], body = FG.bodySize(all);
  for (const l of all) { const t = l.s.split(' '), big = Math.max(1, l.h / body), b = t.map((x, i) => (x.match(/[\p{L}\d]/gu) || []).length < 3 || !l.w[i]?.[2] ? null : l.w[i][2] / big > M * 1.28); for (let i = 0; i < b.length; i++) if (b[i] === null) b[i] = b[i - 1] ?? b.slice(i).find(x => x !== null) ?? false;
    for (let i = 1; i + 1 < b.length; i++) if (b[i - 1] === b[i + 1] && b[i] !== b[i - 1] && t[i].length < 6) b[i] = b[i - 1];
    const runs = []; let n = 0; t.forEach((x, i) => { const s = (i ? ' ' : '') + x, p = runs[runs.length - 1]; if (b[i]) n += x.length; if (p && p.b === b[i]) p.s += s; else runs.push({ s, b: b[i] }); }); l.runs = runs; l.bf = n / t.join('').length; l.hd = false; delete l.lv; delete l.hc; l.big = big; }
  let marks = 0; for (const p of pages) { const L = p.lines; for (let i = 0; i < L.length; i++) { const l = L[i]; if (l.bf === undefined || l.lv) continue; const m = l.w[0][3] || 0; let n = 1; const next = () => { const a = L[i + n - 1], b = L[i + n]; return b && b.bf !== undefined && (!b.w[0][3] || m) && Math.abs(b.big - l.big) < .5 && a.y - b.y > 0 && a.y - b.y < Math.max(l.h, body) * 1.75 && Math.abs(b.x - l.x) < 60 && b; }; let lv = 0;
      if (l.big > 1.7 && l.s.length < 70 && /\p{L}{3}/u.test(l.s)) { lv = 1; while (n < 3 && next()) n++; }
      else if (m && l.bf > .6 && !/^["“«]/.test(l.s)) { lv = m === 2 ? 1 : 2; while (n < 4 && next() && next().bf > .6 && !/^["“«]/.test(next().s)) n++; marks++; }
      else if (l.bf > .85 && /^([¿¡(]*\p{Lu}|\d{1,2}[.)ªº])/u.test(l.s)) { while (n < 4 && next() && next().bf > .85) n++; const s = L.slice(i, i + n).map(x => x.s).join(' '), a = L[i - 1]; if (n < 4 && s.length < 110 && !/[”"»]/.test(s) && !/^[^\d(][^.(]{1,28}:\s/.test(s) && !/[,;:]$/.test(s) && !(/\p{L}{2}[.] [^\p{Ll}]/u.test(s) && !/[.!?]$/.test(s)) && !(a && a.bf > .2 && a.y > l.y && a.y - l.y < body * 1.6) && (s.match(/\p{L}/gu) || []).length > 2) lv = 3; }
      for (let q = 0; q < n; q++) if (lv) Object.assign(L[i + q], { lv, hd: true, hc: q > 0 }); else if (q) break; i += lv ? n - 1 : 0; } }
  return marks > 1;
};
/* une los bloques de varias páginas: el párrafo que sigue en la otra página queda entero */
FG.join = per => { const all = []; for (const x of per) { const l = all[all.length - 1], f = x[0]; if (l && f && l.t === f.t && (f.t === 'p' || f.t === 'q') && !/[.!?…:»”")]$/.test(l.text)) { const hy = /\p{L}-$/u.test(l.text), lo = hy && /^\p{Ll}/u.test(f.text), q = l.runs[l.runs.length - 1]; q.s = lo ? q.s.trimEnd().slice(0, -1) : hy ? q.s.trimEnd() : q.s + ' '; l.runs.push(...f.runs); l.text = (lo ? l.text.slice(0, -1) : hy ? l.text : l.text + ' ') + f.text; all.push(...x.slice(1)); } else all.push(...x); } return all; };
/* entradas agrupadas por capítulo: { name, chap, body, page } */
FG.outline = bl => {
  const fix = s => s.replace(/(\d)\*/g, '$1ª').replace(/\s+[\p{Ll}\W]$/u, m => /[.!?…”»)]$/.test(m) ? m : ''), out = []; let ch = '', c = null, k = 0; for (const b of bl) {
    if (b.t === 'h' && b.lv < 3) { if (b.lv === 1) { ch = fix(b.text); k++; } c = { name: sentence(fix(b.text)), chap: ch && sentence(ch), k, body: [], page: b.page, lv: b.lv }; out.push(c); continue; }
    if (!c) out.push(c = { name: 'Introducción', chap: '', k: 0, body: [], page: b.page, lv: 2 }); c.body.push(b); }
  /* "Episodio II" dos veces seguidas y después "IV": el lector perdió un palito */
  const V = { I: 1, V: 5, X: 10, L: 50 }, val = r => [...r].reduce((a, c, i) => a + (V[c] < V[r[i + 1]] ? -V[c] : V[c]), 0), rom = n => [[40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']].reduce((a, [v, s]) => { while (n >= v) { a += s; n -= v; } return a; }, ''), R = /^(\p{L}+\s+)([IVXL]+)(?=[\s:.]|$)/u;
  const ks = [...new Set(out.map(e => e.k))], num = ks.map(k => { const m = R.exec(out.find(e => e.k === k).chap); return m ? { k, w: m[1], n: val(m[2]) } : null; });
  num.forEach((a, i) => { const p = num[i - 1], q = num[i + 1]; if (a && p && a.w === p.w && a.n === p.n && q && q.w === a.w && q.n === p.n + 2) { a.n++; for (const e of out) if (e.k === a.k) { e.chap = e.chap.replace(R, `$1${rom(a.n)}`); if (e.lv === 1) e.name = e.name.replace(R, `$1${rom(a.n)}`); } } });
  return out.filter(e => e.body.length);
};
FG.lines = (items, cols = 'auto', width = 600) => {
  const g = +cols > 1 ? FG.gutters(items.filter(i => i.s?.trim()).map(i => ({ x: i.x, r: i.x + i.w, h: i.h, y: i.y })), cols) : null, L = []; let l = null;
  for (const it of items) {
    if (!it.s) continue;
    if (!it.s.trim()) { if (l) l.sp = true; continue; }
    const gap = l ? it.x - l.r : 0, cap = l && (CAP.test(l.s) && l.h > it.h * 1.8 || CAP.test(it.s) && it.h > l.h * 1.8);
    if (l && !cap && Math.abs(it.y - l.y) < Math.max(l.h, it.h) * .45 && gap > -l.h * .6 && gap < Math.max(l.h, it.h) * 2.2 && !g?.some(q => l.r <= q + 2 && it.x >= q - 2 && gap > it.h * .5)) {
      const space = (l.sp || gap > it.h * .18) && !/\s$/.test(l.s) && !/^\s/.test(it.s);
      l.runs.push({ s: (space ? ' ' : '') + it.s, b: it.b, i: it.i }); l.s += (space ? ' ' : '') + it.s; l.r = it.x + it.w; if (it.s.length > 2) l.h = Math.max(l.h, it.h);
    } else L.push(l = { s: it.s, x: it.x, y: it.y, r: it.x + it.w, h: it.h, runs: [{ s: it.s, b: it.b, i: it.i }] });
    l.sp = false;
  }
  if (g) return FG.order(L, g);
  if (cols === 'auto' && items.length > 40) { /* PDF que guarda el texto renglón por renglón, saltando de columna: se ordena por columnas */
    const q = FG.gutters(items.filter(i => i.s?.trim()).map(i => ({ x: i.x, r: i.x + i.w, h: i.h, y: i.y })), 'auto'); if (q.length) { const k = L.map(x => q.filter(m => m < (x.x + x.r) / 2).length); if (k.filter((v, i) => i && v !== k[i - 1]).length > L.length * .4) return FG.lines(items, q.length + 1, width); } }
  if (cols === '1') return L.sort((a, b) => Math.abs(b.y - a.y) < 2 ? a.x - b.x : b.y - a.y);
  return L;
};
FG.bodySize = lines => { const n = new Map(); for (const l of lines) { const k = Math.round(l.h * 2) / 2; n.set(k, (n.get(k) || 0) + l.s.length); } return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || 10; };
/* letra capital: ocupa varios renglones y el PDF la puede guardar antes, después o en minúscula. Se pega al primer renglón que tiene al lado */
const capital = (lines, body) => {
  const out = [...lines]; for (const d of lines) { if (!CAP.test(d.s) || d.h < body * 1.8) continue;
    const near = out.filter(l => l !== d && l.s.trim() && l.h < d.h * .7 && l.x > d.x && l.x < d.r + body * 2.5 && l.y >= d.y - body * .5 && l.y < d.y + d.h * 1.15).sort((a, b) => b.y - a.y); if (!near.length) continue;
    const c = d.s.trim().toUpperCase(), top = near[0]; out.splice(out.indexOf(d), 1);
    for (const l of near) out[out.indexOf(l)] = { ...l, x: d.x, ...(l === top ? { s: c + l.s.trimStart(), runs: [{ s: c, b: l.runs[0]?.b, i: l.runs[0]?.i }, ...l.runs.map((r, i) => i ? r : { ...r, s: r.s.trimStart() })] } : {}) }; }
  return out;
};
/* versalitas mal codificadas: "ConTraaTaCa", "el enTorno" */
const smallCaps = s => { const odd = w => /\p{Ll}\p{Lu}/u.test(w) && !/^(Mc|Mac|Fitz|De|Di|Du|La|Le|Van|Von|O['’])\p{Lu}\p{Ll}+\P{L}*$/u.test(w), ws = s.split(/([\s-]+)/); if (!ws.some(odd)) return s; s = ws.map(w => odd(w) ? w.toLowerCase() : w).join(''); return s.replace(/\p{L}/u, c => c.toUpperCase()); };
FG.blocks = (lines, body = FG.bodySize(lines)) => {
  lines = capital(lines, body);
  const out = []; let cur = null, prev = null, drop = null;
  const edge = l => { let r = 0; for (const o of lines) if (Math.abs(o.x - l.x) < body * 2.5 && Math.abs(o.h - l.h) < 1.5) r = Math.max(r, o.r); return r; };
  const left = l => { const c = new Map(); for (const o of lines) if (Math.abs(o.x - l.x) < body * 3) { const k = Math.round(o.x); c.set(k, (c.get(k) || 0) + 1); } return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] ?? l.x; };
  for (let l of lines) {
    const s = l.s.trim(); if (!s) continue;
    if (s.length === 1 && /\p{Lu}/u.test(s) && l.h > body * 1.8) { drop = l; continue; } /* letra capital */
    if (drop) { l = { ...l, s: drop.s.trim() + l.s.trimStart(), runs: [{ s: drop.s.trim() }, ...l.runs], x: left(l) }; }
    const allBold = l.runs.every(r => r.b || !r.s.trim());
    const head = typeof l.hd === 'boolean' ? l.hd : l.h >= body * 1.18 || (allBold && s.length < 60 && !/[.,;:]$/.test(s) && /^\p{Lu}/u.test(s) && s === s.toUpperCase() && /\p{L}{3}/u.test(s));
    const bullet = /^[•●▪■◆♦·–]\s*/.test(s), t = head ? 'h' : bullet ? 'li' : 'p';
    let brk = !cur || cur.t === 'h' !== head || bullet || !!drop || (l.bf !== undefined && !head && prev?.bf !== undefined && TERM.test(prev.s) && (l.bf > .9 && prev.bf < .1 || l.bf < .1 && prev.bf > .9));
    if (!brk) {
      const jump = l.y > prev.y + body, dy = prev.y - l.y;
      if (head && l.lv) brk = !l.hc; else if (head) brk = Math.abs(l.h - prev.h) > 1 || jump || dy > l.h * 2.2;
      else if (jump) brk = TERM.test(prev.s);
      else brk = dy > body * 1.9 || (l.x - left(l) > body * .6 && cur.t === 'p' && TERM.test(prev.s)) || (TERM.test(prev.s) && prev.r < edge(prev) - body * 2.5);
    }
    let runs = l.runs.map(r => ({ ...r })); if (bullet) { runs[0].s = runs[0].s.replace(/^\s*[•●▪■◆♦·–]\s*/, ''); }
    if (brk) out.push(cur = { t, runs, h: l.h, ls: [l], ...(l.lv ? { lv: l.lv } : {}) });
    else {
      const last = cur.runs[cur.runs.length - 1], first = runs[0], full = cur.runs.map(r => r.s).join('');
      if (/\p{L}[-\u00AD]$/u.test(full) && /^\p{Ll}/u.test(first.s)) last.s = last.s.slice(0, -1); else if (!/\s$/.test(last.s) && !/\p{L}-$/u.test(full)) last.s += ' ';
      cur.runs.push(...runs); cur.ls.push(l);
    }
    prev = l; drop = null;
  }
  for (const b of out) { b.text = b.runs.map(r => r.s).join('').replace(/\s+/g, ' ').trim(); if (b.t === 'h' && !b.ls[0].ocr) { const f = smallCaps(b.text); if (f !== b.text) { b.text = f; b.runs = [{ s: f }]; } }
    if (b.t === 'p' && b.ls[0].bf !== undefined) { const n = b.runs.reduce((a, r) => a + (r.b ? r.s.length : 0), 0) / b.runs.reduce((a, r) => a + r.s.length, 0); if (n > .85 && (b.text.length > 60 || /^["“«-]/.test(b.text))) b.t = 'q'; } } /* todo en negrita: texto para leer en voz alta */
  return out.filter(b => b.text);
};
const sentence = s => s === s.toUpperCase() && /\p{L}{4}/u.test(s) ? s.charAt(0) + s.slice(1).toLowerCase() : s;
FG.titleCase = sentence;
FG.blocksXml = bl => {
  let x = '', li = '';
  const run = b => { const m = []; for (const r of b.runs) { const s = clean(r.s).replace(/\s+/g, ' '), p = m[m.length - 1]; if (p && !p.b === !r.b && !p.i === !r.i) p.s += s; else m.push({ s, b: r.b, i: r.i }); }
    return m.map(r => { let e = FG.esc(r.s).replace(/&#39;/g, "'"); if (!r.s.trim() || b.t === 'h' || b.t === 'q' || !(r.b || r.i)) return e; const [, l, c, t] = /^(\s*)([\s\S]*?)(\s*)$/.exec(e); e = c; if (r.i) e = `<i>${e}</i>`; if (r.b) e = `<b>${e}</b>`; return l + e + t; }).join('').trim(); };
  for (const b of bl) {
    if (b.t === 'li') { li += `<li>${run(b)}</li>`; continue; }
    if (li) { x += `<list>${li}</list>`; li = ''; }
    x += b.t === 'q' ? `<frame>${run(b)}</frame>` : b.t === 'h' ? `<h>${run(b)}</h>` : `<p>${run(b)}</p>`;
  }
  return x + (li ? `<list>${li}</list>` : '');
};
/* saca números de página y encabezados repetidos. pages: [{lines, height}] */
FG.stripMargins = pages => {
  const seen = new Map(), key = l => l.s.replace(/[\d\s]+/g, '').toLowerCase(), inM = (l, p) => l.y > p.height * .92 || l.y < p.height * .08;
  for (const p of pages) for (const k of new Set(p.lines.filter(l => inM(l, p)).map(key))) seen.set(k, (seen.get(k) || 0) + 1);
  for (const p of pages) p.lines = p.lines.filter(l => !(inM(l, p) && (/^[\s\d·|–-]+$/.test(l.s) || (pages.length > 1 && key(l) && seen.get(key(l)) > Math.min(2, pages.length - 1)))));
  return pages;
};
/* corta un rango en entradas según los títulos más grandes que el texto */
FG.splitByHeadings = bl => {
  const out = []; let c = null;
  for (const b of bl) {
    if (b.t === 'h') { if (c && !c.body.length) { if (/^[«“"]/.test(b.text) && b.text.length > 25) { c.quote = { ...b, t: 'p' }; continue; } c.name += ' - ' + sentence(b.text); continue; } c = { name: sentence(b.text), body: [], page: b.page }; out.push(c); }
    else { if (!c) out.push(c = { name: 'Introducción', body: [], page: b.page }); c.body.push(b); }
  }
  for (const e of out) if (e.quote) { e.body.unshift(e.quote); delete e.quote; }
  return out;
};

/* ---------- fichas de La llamada de Cthulhu 7.ª ---------- */
const AB = { strength: ['FUE', 'STR'], constitution: ['CON'], size: ['TAM', 'SIZ'], dexterity: ['DES', 'DEX'], intelligence: ['INT'], appearance: ['APA', 'APP'], power: ['POD', 'POW'], education: ['EDU'], sanity: ['COR', 'SAN', 'Cordura', 'Sanity'], luck: ['Suerte', 'Luck', 'SUE'] };
FG.AB = AB;
FG.parseNpc = text => {
  const raw = clean(text).replace(/\u00a0/g, ' ').replace(/[−–](?=\s*\d*D?\d)/g, '-');
  const lines = raw.split('\n').map(s => s.trim()).filter(Boolean);
  const T = lines.reduce(joinText, ''), n = { name: '', text: '', ab: {}, hp: 0, mp: 0, mov: '8', db: 'None', build: 0, dodge: 0, skills: '', weapons: [], notes: '', found: [] };
  const labels = Object.values(AB).flat().join('|');
  const row = lines.findIndex((l, i) => (l.match(new RegExp(`\\b(${labels})\\b`, 'g')) || []).length >= 4 && !/\d/.test(l) && /\d/.test(lines[i + 1] || ''));
  const vals = {};
  if (row >= 0) { const ks = lines[row].match(new RegExp(`\\b(${labels})\\b`, 'g')), vs = lines.slice(row + 1, row + 1 + ks.length).join(' ').match(/\d+|[-—–]|n\/?a/gi) || []; ks.forEach((k, i) => vals[k] = parseInt(vs[i]) || 0); }
  for (const [k, ls] of Object.entries(AB)) {
    for (const l of ls) {
      const x = new RegExp(`(?:^|[^\\p{L}])${l}\\b\\s*[:.]?\\s*(\\d{1,4})`, 'u').exec(T);
      if (x && !(l in vals)) vals[l] = +x[1];
      if (l in vals) { n.ab[k] = vals[l]; n.found.push(ls[0]); break; }
    }
  }
  const num = (re, d = 0) => { const x = re.exec(T); return x ? +x[1] : d; };
  n.hp = num(/(?:puntos? de vida|\bPV\b|\bP\. ?V\.|hit points|\bHP\b)\s*[:.]?\s*(\d+)/i); n.mp = num(/(?:puntos? de magia|\bPM\b|magic points|\bMP\b)\s*[:.]?\s*(\d+)/i);
  const mv = /(?:\bmov(?:imiento)?|\bmove)\b\s*[:.]?\s*(\d+(?:\s*\/\s*\d+[^,.;]{0,14})?)/i.exec(T); if (mv) n.mov = mv[1].trim();
  const bd = /(?:bonificaci[oó]n (?:al|de) da[ñn]o|bonif\.? (?:al|de) da[ñn]o|\bBD\b|damage bonus|\bDB\b)\s*(?:\(BD\))?\s*[:.]?\s*(ningun[oa]|none|[+-]?\s*\d+(?:D\d+)?)/i.exec(T);
  if (bd) n.db = /^(n|0|\+0)/i.test(bd[1]) ? 'None' : bd[1].replace(/\s+/g, '').toUpperCase().replace(/^(?=\d)/, '+');
  const bu = /(?:corpulencia|\bbuild)\s*[:.]?\s*([+-]?\s*\d+)/i.exec(T); if (bu) n.build = parseInt(bu[1].replace(/\s/g, ''));
  n.dodge = num(/(?:esquivar|dodge)\s*[:.]?\s*(\d{1,3})\s*%/i);
  /* ataques: "Nombre 50% (25/10), daño 1D8+BD" */
  const spans = [], D = '\\d*D\\d+(?:\\s*[+-]\\s*(?:\\d*D\\d+|\\d+|BD|DB|½ ?BD|½ ?DB))*|\\d+(?:\\s*\\+\\s*(?:BD|DB))?';
  const rw = new RegExp(`(\\p{Lu}[\\p{L}\\d .'’/()-]{1,60}?)\\s*[:.]?\\s*(\\d{1,3})\\s*%\\s*(?:\\(\\s*\\d+\\s*/\\s*\\d+\\s*\\))?\\s*[,;.:]?\\s*(?:(?:da[ñn]os?|damage)\\s*[:.]?\\s*)(${D})`, 'giu');
  for (let x; (x = rw.exec(T));) {
    let nm = x[1].replace(/^.*(?:combate|ataques?|combat|attacks)\s+(?=\p{Lu})/iu, '').trim(); if (/esquivar|dodge/i.test(nm)) nm = nm.replace(/.*(?:esquivar|dodge)\s*/i, '') || nm;
    const bonus = n.db === 'None' ? '' : n.db;
    const dmg = x[3].replace(/\s+/g, '').replace(/\+(BD|DB)/i, bonus).replace(/\+½(BD|DB)/i, bonus ? '+' + bonus.replace(/^[+]/, '') + '/2' : '').toLowerCase();
    n.weapons.push({ name: nm, attack: +x[2], damage: dmg }); spans.push([x.index, x.index + x[0].length]);
  }
  const STOP = '(?:habilidades|skills|idiomas|languages|hechizos|conjuros|spells|armadura|armor|p[eé]rdida de cordura|sanity loss|combate|combat|ataques(?: por asalto)?|attacks(?: per round)?|talentos(?: pulp)?|esquivar|dodge)';
  const sect = re => { const x = new RegExp(`(?:^|[^\\p{L}])(?:${re})\\s*(?:\\([^)]*\\))?\\s*:\\s*([\\s\\S]*?)(?=[^\\p{L}]${STOP}\\s*(?:\\([^)]*\\))?\\s*:|$)`, 'iu').exec(T); return x ? x[1].trim() : ''; };
  const sk = sect('habilidades|skills') || (/(?:^|\n)\s*(?:habilidades|skills)\s*\n([\s\S]*)/i.exec(raw)?.[1].replace(/\n/g, ' ') ?? '');
  const lang = sect('idiomas|languages'), list = [];
  for (const src of [sk, lang]) for (const x of src.matchAll(/(\p{Lu}[^,;%]*?)\s*:?\s*(\d{1,3})\s*%/gu)) if (!n.weapons.some(w => w.name === x[1].trim())) list.push(`${x[1].trim()} ${x[2]}%`);
  n.skills = list.join(', \\n') + (list.length ? '.' : '');
  n.notes = [['Armadura', 'armadura|armor'], ['Hechizos', 'hechizos|conjuros|spells'], ['Pérdida de Cordura', 'p[eé]rdida de cordura|sanity loss'], ['Talentos', 'talentos(?: pulp)?|pulp talents'], ['Ataques por asalto', 'ataques por asalto|attacks per round']]
    .map(([l, re]) => { const s = sect(re); return s && `${l}: ${s.replace(/\s+/g, ' ')}`; }).filter(Boolean).map(s => s.slice(0, 1500)).join('\\n');
  const first = lines[0] || '', stat = lines.findIndex(l => new RegExp(`\\b(FUE|STR)\\b`).test(l));
  if (stat !== 0) { const c = /^([^,(:]+)(.*)$/.exec(first); n.name = (c ? c[1] : first).trim().split(' ').map(w => /^\p{Lu}{2,}$/u.test(w) ? sentence(w.length > 3 ? w : w.toLowerCase()) : w).join(' ').replace(/^\p{L}/u, c => c.toUpperCase()).slice(0, 80);
    n.text = [c ? c[2].replace(/^[,\s]+/, '') : '', ...lines.slice(1, stat < 0 ? undefined : stat)].reduce(joinText, '').trim(); }
  if (!n.mp && n.ab.power) n.mp = Math.floor(n.ab.power / 5);
  return n;
};
FG.derive = ab => {
  const s = (ab.strength || 0) + (ab.size || 0), t = s < 65 ? ['-2', -2] : s < 85 ? ['-1', -1] : s < 125 ? ['None', 0] : s < 165 ? ['+1D4', 1] : s < 205 ? ['+1D6', 2] : (k => [`+${k}D6`, k + 1])(2 + Math.floor((s - 205) / 80));
  const f = ab.strength || 0, d = ab.dexterity || 0, z = ab.size || 0;
  return { hp: Math.floor(((ab.constitution || 0) + z) / 10), mp: Math.floor((ab.power || 0) / 5), db: t[0], build: t[1], dodge: Math.floor(d / 2), mov: String(f < z && d < z ? 7 : f > z && d > z ? 9 : 8) };
};
FG.weaponsXml = ws => ws.map((w, i) => `<${pad(i + 1)}><attack type="number">${parseInt(w.attack) || 0}</attack><damage type="string">${FG.esc(clean(w.damage))}</damage><name type="string">${FG.esc(clean(w.name))}</name></${pad(i + 1)}>`).join('');
FG.addNpc = (m, cat, n) => {
  const s = (t, v) => `<${t} type="string">${FG.esc(clean(v))}</${t}>`, N = (t, v) => `<${t} type="number">${parseInt(v) || 0}</${t}>`;
  const text = `<text type="formattedtext"><p>${FG.esc(clean(n.text))}</p></text>`;
  if (m.info.ruleset !== 'CallOfCthulhu7E') return FG.addRecord(m, 'npc', cat, s('name', n.name) + '<locked type="number">1</locked>' + text);
  return FG.addRecord(m, 'npc', cat, `<abilities>${Object.keys(AB).sort().map(k => N(k, n.ab[k])).join('')}</abilities>${s('dbdesc', n.db)}<derived>${N('build', n.build)}${N('dodge', n.dodge)}<pulp_dodge type="number">0</pulp_dodge></derived>` +
    `${N('hp', n.hp)}<ismook type="number">0</ismook><istemplate type="number">0</istemplate><locked type="number">1</locked>${s('move', n.mov)}${N('mp', n.mp)}${s('name', n.name)}${s('notes', n.notes)}` +
    `<picture type="token"></picture><pulpweaponlist/>${s('skills', n.skills)}${text}<token type="token"></token>${s('type', n.type || 'Humano')}<vehicle_record><mov type="number">0</mov></vehicle_record><vehiclearmor type="number">0</vehiclearmor><version type="string">7</version><weaponlist>${FG.weaponsXml(n.weapons)}</weaponlist>`);
};
FG.emptyNpc = name => ({ name, text: '', ab: { strength: 50, constitution: 50, size: 50, dexterity: 50, intelligence: 50, appearance: 50, power: 50, education: 50, sanity: 50, luck: 0 }, hp: 10, mp: 10, mov: '8', db: 'None', build: 0, dodge: 25, skills: '', weapons: [{ name: 'Pelea', attack: 25, damage: '1d3' }], notes: '' });
/* texto plano o markdown simple */
FG.plainBlocks = t => clean(t).replace(/\r/g, '').split(/\n\s*\n+/).flatMap(par => {
  const ls = par.split('\n').map(s => s.trim()).filter(Boolean); if (!ls.length) return [];
  if (/^#+\s/.test(ls[0])) return [{ t: 'h', s: ls[0].replace(/^#+\s*/, '') }, ...(ls.length > 1 ? [{ t: 'p', s: ls.slice(1).reduce(joinText, '') }] : [])];
  if (ls.every(l => /^[-*•]\s/.test(l))) return ls.map(l => ({ t: 'li', s: l.replace(/^[-*•]\s*/, '') }));
  return [{ t: 'p', s: ls.reduce(joinText, '') }];
}).map(b => ({ t: b.t, runs: [{ s: b.s }], text: b.s }));
/* corta un rango en fichas: cada una es un título con sus líneas */
FG.splitRecords = bl => { const out = []; let c = null; for (const b of bl) { if (b.t === 'h') { if (c && !c.lines.length) c.name = sentence(b.text); else out.push(c = { name: sentence(b.text), lines: [] }); } else c?.lines.push(...(b.ls || [])); } return out.filter(e => e.lines.length); };
window.FG = FG;
})();
