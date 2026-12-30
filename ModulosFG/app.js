/* app.js — interfaz. La lógica del formato está en core.js */
{
const $ = id => document.getElementById(id), esc = FG.esc;
let M, cur = null, sample = false, undo = [], touched = null, dirtyFiles = true;
let pdf = null, pno = 1, zoom = 0, scale = 1, items = [], divs = [], lastRange = null, cropping = false, drawId = 0;
const sessionCat = { v: '' };

/* ---------- avisos y diálogos ---------- */
let tt; const toast = (s, ms = 4200) => { $('toast').textContent = s; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => $('toast').hidden = true, ms); };
const busy = f => { $('busy').hidden = f == null; $('busy').firstChild.style.width = (f || 0) * 100 + '%'; };
const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { console.error(e); busy(null); toast(e?.message || 'No se pudo completar', 12000); } };
const ask = (html, wire) => new Promise(res => {
  const d = $('dlg'); let done = false; const end = v => { if (done) return; done = true; d.onclose = null; if (d.open) d.close(); res(v); };
  const ti = /^\s*<h2>([\s\S]*?)<\/h2>/.exec(html); d.innerHTML = `<div class="dt"><h2>${ti?.[1] || ''}</h2><button type="button" class="rnd" data-v="" aria-label="Cerrar" title="Cerrar">×</button></div><div class="db">${ti ? html.slice(ti[0].length) : html}</div>`; d.classList.remove('wide'); d.onclose = () => d.open || end(null); /* el cierre del diálogo anterior avisa tarde */ d.querySelectorAll('[data-v]').forEach(b => b.onclick = e => { e.preventDefault(); end(b.dataset.v || null); });
  const f = d.querySelector('form'); if (f) f.onsubmit = e => { e.preventDefault(); end(Object.fromEntries([...f.elements].filter(x => x.name).map(x => [x.name, x.type === 'checkbox' ? x.checked : x.value]))); };
  wire?.(d, end); d.showModal(); d.querySelector('.db').scrollTop = 0;
});
const confirmBox = (t, p, ok) => ask(`<h2>${esc(t)}</h2><p>${esc(p)}</p><div class="end"><button data-v="">Cancelar</button><button class="main" data-v="1">${esc(ok)}</button></div>`);

/* ---------- estado, deshacer, autoguardado ---------- */
const snap = () => { undo.push({ xml: FG.serialize(M.db), info: { ...M.info }, cur: cur && [cur.type, cur.id], sample }); if (undo.length > 12) undo.shift(); $('bUndo').disabled = false; };
$('bUndo').onclick = () => {
  const u = undo.pop(); if (!u) return; M.db = FG.parse(u.xml); M.info = u.info; sample = u.sample; cur = null; touched = null; $('bUndo').disabled = !undo.length;
  refresh(); if (u.cur) open(...u.cur, false); else draw(); save(); toast('Deshecho');
};
let dbp; const idb = () => dbp ||= new Promise((ok, no) => { const r = indexedDB.open('taller-fg', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const put = async (k, v) => { try { const t = (await idb()).transaction('k', 'readwrite'); t.objectStore('k').put(v, k); } catch { /* sin guardado local */ } };
const get = async k => { try { const d = await idb(); return await new Promise(ok => { const r = d.transaction('k').objectStore('k').get(k); r.onsuccess = () => ok(r.result); r.onerror = () => ok(); }); } catch { } };
let st; const save = () => { clearTimeout(st); st = setTimeout(saveNow, 700); };
const saveNow = () => { clearTimeout(st); if (!M) return;
  put('mod', { xml: FG.serialize(M.db), info: M.info, dbPath: M.dbPath, def: M.defRoot && new XMLSerializer().serializeToString(M.defRoot), mine: [...(M.mine || [])], sample, cur: cur && [cur.type, cur.id] });
  if (dirtyFiles) { put('files', [...M.files]); dirtyFiles = false; } };
addEventListener('pagehide', saveNow); document.addEventListener('visibilitychange', () => document.hidden && saveNow());
const setModule = (m, isSample = false) => { M = m; M.mine ||= new Set(); sample = isSample; undo = []; cur = null; touched = null; dirtyFiles = true; $('bUndo').disabled = true; refresh(); draw(); save(); };
const leaveSample = () => { if (sample) { const k = undo; setModule(fresh()); undo = k; } };

/* ---------- pestañas y lista ---------- */
const tab = t => { for (const s of ['reader', 'tree', 'edit']) $(s).classList.toggle('show', s === t); $('tabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === t)); if (t === 'reader' && pdf && !zoom) render(); };
$('tabs').onclick = e => e.target.dataset.t && tab(e.target.dataset.t);
const cmp = new Intl.Collator('es', { numeric: true }).compare;
const fold = new Map();
const refresh = () => {
  $('modname').textContent = M.info.name; $('sample').hidden = !sample;
  const f = $('fil').value.trim().toLowerCase(), cats = new Set(), ord = Object.keys(FG.TYPES), types = FG.types(M).sort((x, y) => ((ord.indexOf(x) + 99) % 99 - (ord.indexOf(y) + 99) % 99) || cmp(x, y));
  $('list').innerHTML = types.map(t => {
    const by = new Map(); let n = 0;
    for (const r of FG.records(M, t)) { const c = FG.categoryOf(r); if (c) cats.add(c); const nm = FG.nameOf(r); if (f && !nm.toLowerCase().includes(f)) continue; n++; (by.get(c) || by.set(c, []).get(c)).push([nm, r.tagName]); }
    if (!n) return '';
    const op = !!f || (fold.has(t) ? fold.get(t) : n < 60 || cur?.type === t); return `<h3 tabindex="0" role="button" aria-expanded="${op}" data-fold="${esc(t)}">${esc(FG.label(M, t))}<span>${n}</span></h3>` + (!op ? '' : [...by].sort((a, b) => cmp(a[0], b[0])).map(([c, rs]) => `<h4>${esc(c || 'Sin categoría')}<button data-cat="${esc(c)}" data-ty="${esc(t)}">Renombrar</button></h4>` +
      rs.sort((a, b) => cmp(a[0], b[0])).map(([nm, id]) => `<a tabindex="0" data-ty="${esc(t)}" data-id="${esc(id)}"${cur && cur.type === t && cur.id === id ? ' aria-current="true"' : ''}>${esc(nm)}</a>`).join('')).join(''));
  }).join('') || `<p style="padding:14px">${f ? 'Nada coincide con el filtro.' : 'Todavía no hay contenido. Creá una entrada, sacala del PDF o abrí un módulo que ya tengas.'}</p>`;
  $('cats').innerHTML = [...cats].map(c => `<option value="${esc(c)}">`).join('');
};
$('fil').oninput = refresh;
$('list').onclick = async e => {
  const o = e.target.closest('[data-fold]'); if (o) { fold.set(o.dataset.fold, o.getAttribute('aria-expanded') !== 'true'); return refresh(); }
  const a = e.target.closest('a'); if (a) return open(a.dataset.ty, a.dataset.id);
  const b = e.target.closest('[data-cat]'); if (!b) return;
  const r = await ask(`<h2>Renombrar categoría</h2><form><label>Nombre<input name="n" id="catn" value="${esc(b.dataset.cat)}"></label><div class="end"><button type="button" data-v="">Cancelar</button><button class="main">Guardar</button></div></form>`);
  if (!r || r.n === b.dataset.cat) return; snap();
  for (const x of FG.records(M, b.dataset.ty).filter(x => FG.categoryOf(x) === b.dataset.cat)) FG.setCategory(M, x, r.n.trim());
  refresh(); draw(); save();
};
$('list').onkeydown = e => { if (e.key === 'Enter' && e.target.matches('a,h3')) e.target.click(); };
const open = (type, id, show = true) => { cur = { type, id }; touched = null; refresh(); draw(); $('form').scrollTop = 0; if (show) tab('edit'); save(); };
const rec = () => cur && FG.find(M, cur.type, cur.id);
const edited = () => { const k = cur.type + cur.id; if (touched !== k) { snap(); touched = k; } save(); };
const defCat = () => rec() ? FG.categoryOf(rec()) : sessionCat.v || M.info.name;

/* ---------- ficha ---------- */
const NL = s => s.replace(/\\n/g, '\n'), LN = s => s.replace(/\r?\n/g, '\\n');
const ABL = { strength: 'FUE', constitution: 'CON', size: 'TAM', dexterity: 'DES', intelligence: 'INT', appearance: 'APA', power: 'POD', education: 'EDU', sanity: 'COR', luck: 'Suerte' };
const richHtml = tag => `<div><div id="tools"><button data-c="bold" aria-label="Negrita"><b>N</b></button><button data-c="italic" aria-label="Cursiva"><i>C</i></button><button data-c="underline" aria-label="Subrayado"><u>S</u></button><button data-b="h3">Título</button><button data-b="p">Párrafo</button><button data-b="blockquote">Recuadro para leer</button><button data-c="insertUnorderedList">Lista</button><button id="tLink">Enlace</button></div><div class="rich" id="rich" data-tag="${tag}" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Texto" style="margin-top:8px"></div></div>`;
const tokHtml = '<label>Ficha de mapa (token)<select id="tok"></select></label>';
const bindTok = r => {
  const now = (FG.kid(r, 'token')?.textContent ?? '').replace(/@.*$/, ''), opts = [...M.files.keys()].filter(k => /^tokens\/.*\.(png|jpe?g|webp)$/i.test(k)); if (now && !opts.includes(now)) opts.unshift(now);
  $('tok').innerHTML = `<option value="">Sin token</option>${opts.map(o => `<option${o === now ? ' selected' : ''}>${esc(o)}</option>`).join('')}<option value="+">Cargar imagen…</option>`;
  $('tok').onchange = e => { const x = e.target.value; const set = p => { edited(); FG.setField(r, 'token', 'token', p && p + '@' + M.info.name); };
    if (x !== '+') return set(x); e.target.value = now; pickImages(fs => { const f = fs[0], p = FG.uniquePath(M, 'tokens/' + FG.safeFile(f.name)); M.files.set(p, f.data); M.mine.add(p); dirtyFiles = true; set(p); draw(); }); };
};
/* ---------- ficha según el ruleset ---------- */
const ftSel = {}; let BF = new Map(), bfn = 0;
const ctl = (r, f) => { const k = 'b' + bfn++, v = RS.val(r, f.k)?.textContent ?? ''; BF.set(k, { r, f }); const L = esc(f.l), at = `id="${k}" data-bf="${k}"`;
  if (f.c) return `<label class="ck"><input type="checkbox" ${at} ${v && v !== '0' ? 'checked' : ''}>${L}</label>`;
  if (f.o) { const o = f.o.some(x => x[0] === v) ? f.o : [...f.o, [v, v]]; return `<label>${L}<select ${at}>${o.map(x => `<option value="${esc(x[0])}"${x[0] === v ? ' selected' : ''}>${esc(x[1])}</option>`).join('')}</select></label>`; }
  if (f.t === 'number') return `<label>${L}<input ${at} inputmode="numeric" value="${esc(v)}"></label>`;
  if (isLong(f, v)) return `<label>${L}<textarea ${at} rows="${Math.min(10, 2 + (v.length / 70 | 0))}">${esc(NL(v))}</textarea></label>`;
  return `<label>${L}<input ${at} value="${esc(v)}"></label>`; };
const isLong = (f, v) => f.t === 'string' && !f.o && (v.length > 70 || v.includes('\\n') || /^(texto?|desc|descripci|efecto|effect|notas|notes|skills|habilidades|benefit)/i.test(f.k.split('.').pop()));
const group = (r, fs) => { const S = fs.filter(f => /^(string|dice|number)$/.test(f.t)), val = f => RS.val(r, f.k)?.textContent ?? '', num = S.filter(f => f.t === 'number' && !f.o && !f.c), ck = S.filter(f => f.c), lg = S.filter(f => isLong(f, val(f))), st = S.filter(f => !num.includes(f) && !ck.includes(f) && !lg.includes(f));
  const w = (c, a) => a.length ? `<div class="${c}">${a.map(f => ctl(r, f)).join('')}</div>` : ''; return w('nums', num) + w('two', st) + (ck.length ? `<div class="row">${ck.map(f => ctl(r, f)).join('')}</div>` : '') + lg.map(f => ctl(r, f)).join(''); };
const rowName = (r, i) => FG.kid(r, 'name')?.textContent || 'Fila ' + (i + 1);
const rowHint = (r, f) => f.f.filter(x => x.k !== 'name' && x.t !== 'list').map(x => [x, RS.val(r, x.k)?.textContent]).filter(x => x[1] && x[1] !== '0' && x[1].length < 26).slice(0, 4).map(([x, v]) => `${x.l} ${x.o?.find(o => o[0] === v)?.[1] ?? v}`).join(', ');
const listHtml = (r, f, i) => { const L = RS.val(r, f.k), rs = L ? FG.kids(L).filter(c => /^id-/.test(c.tagName)) : []; return `<div data-l="${i}"><h3 class="sec">${esc(f.l)}</h3>${rs.map((w, n) => `<details data-r="${esc(w.tagName)}"><summary>${esc(rowName(w, n))} <small>${esc(rowHint(w, f))}</small></summary><div>${group(w, f.f)}<div class="row"><button data-del>Quitar</button></div></div></details>`).join('')}<button data-addrow>+ Agregar</button></div>`; };
const schemaForm = r => {
  BF = new Map(); const t = RS.type(M.info.ruleset, cur.type), fs = cur.type === 'encounter' ? [] : t?.fields || [], have = new Set(fs.map(f => f.k)); let h = '';
  const ex = cur.type === 'encounter' ? [] : FG.kids(r).filter(c => /^(string|number)$/.test(c.getAttribute('type')) && !['name', 'locked', 'token', 'picture', 'version'].includes(c.tagName) && !have.has(c.tagName)).map(c => ({ k: c.tagName, t: c.getAttribute('type'), l: c.tagName }));
  if (cur.type === 'npc') h += `<div class="two">${tokHtml}</div>`;
  const plainF = fs.filter(f => /^(string|dice|number)$/.test(f.t)), show = plainF.filter((f, i) => i < 46 || !/^0?$/.test(RS.val(r, f.k)?.textContent ?? '')), rest = plainF.filter(f => !show.includes(f)); let sec = null, run = [];
  const flush = () => { if (run.length) h += (sec ? `<h3 class="sec">${esc(sec)}</h3>` : '') + group(r, run); run = []; };
  for (const f of show) { if (f.sec !== sec) { flush(); sec = f.sec; } run.push(f); } flush();
  if (rest.length) h += `<details><summary>Más campos <small>${rest.length} vacíos</small></summary><div>${group(r, rest)}</div></details>`;
  fs.forEach((f, i) => { if (f.t === 'list') h += listHtml(r, f, i); });
  if (ex.length) h += `<details${t ? '' : ' open'}><summary>Otros datos <small>${ex.length} campos que el ruleset no muestra</small></summary><div>${group(r, ex)}</div></details>`;
  const ft = [...new Set([...FG.kids(r).filter(c => c.getAttribute('type') === 'formattedtext').map(c => c.tagName), ...(t?.fields || []).filter(f => f.t === 'formattedtext' && !f.k.includes('.')).map(f => f.k)])]; if (!ft.length && (cur.type === 'encounter' || !fs.length)) ft.push('text');
  if (ft.length) { const k = cur.type, full = ft.find(x => FG.kid(r, x)?.textContent.trim()), tag = ft.includes(ftSel[k]) ? ftSel[k] : full || (ft.includes('text') ? 'text' : ft[0]), nm = x => (t?.fields || []).find(f => f.k === x)?.l || x;
    h += (ft.length > 1 ? `<label>Texto<select id="ftsel">${ft.map(x => `<option value="${esc(x)}"${x === tag ? ' selected' : ''}>${esc(nm(x))}${FG.kid(r, x)?.textContent.trim() ? '' : ' (vacío)'}</option>`).join('')}</select></label>` : '') + richHtml(tag); }
  return h;
};
const bindForm = (F, r) => {
  const fs = RS.type(M.info.ruleset, cur.type)?.fields || []; if ($('tok')) bindTok(r);
  F.querySelectorAll('[data-bf]').forEach(i => { const { r: w, f } = BF.get(i.dataset.bf); i[i.tagName === 'SELECT' || i.type === 'checkbox' ? 'onchange' : 'oninput'] = () => { edited(); RS.setAny(w, f, i.type === 'checkbox' ? +i.checked : i.tagName === 'TEXTAREA' ? LN(i.value) : i.value); if (w !== r && f.k === 'name') i.closest('details').querySelector('summary').firstChild.data = i.value + ' '; }; });
  if ($('ftsel')) $('ftsel').onchange = e => { ftSel[cur.type] = e.target.value; const y = F.scrollTop; draw(); F.scrollTop = y; };
  F.querySelectorAll('[data-l]').forEach(b => b.onclick = e => { const f = fs[b.dataset.l], y = F.scrollTop, again = id => { draw(); F.scrollTop = y; if (id) { const d = F.querySelector(`[data-l="${b.dataset.l}"] [data-r="${id}"]`); d.open = true; d.querySelector('input,select,textarea')?.focus(); } };
    if (e.target.matches('[data-addrow]')) { edited(); const ps = f.k.split('.'); let L = r; for (const p of ps) L = FG.kid(L, p) || L.appendChild(r.ownerDocument.createElement(p)); const w = RS.addRow(L); FG.setField(w, 'name', 'string', ''); again(w.tagName); }
    if (e.target.matches('[data-del]')) { edited(); FG.kid(RS.val(r, f.k), e.target.closest('[data-r]').dataset.r).remove(); again(); } });
};
let urls = [];
const draw = () => {
  urls.forEach(URL.revokeObjectURL); urls = [];
  const r = rec(), F = $('form'); $('ebar').hidden = !r; $('eJoin').hidden = cur?.type !== 'encounter';
  if (!r) { $('tRec').textContent = 'Ficha'; F.innerHTML = '<div id="empty"><h2>Elegí algo para editar</h2><p class="dim">Tocá una entrada en Contenido o creá una nueva.</p></div>'; return; }
  const v = t => FG.kid(r, t)?.textContent ?? '', inp = (l, t, ty = 'string', x = '') => `<label>${l}<input id="f_${t}" data-f="${t}" data-t="${ty}" value="${esc(v(t))}" ${x}></label>`;
  $('tRec').textContent = FG.TYPES[cur.type] && FG.label(M, cur.type) === FG.TYPES[cur.type] ? FG.TYPES[cur.type] : RS.type(M.info.ruleset, cur.type)?.one || FG.label(M, cur.type); const top = `<div class="gb hd">${inp('Nombre', 'name')}<label class="cat">Categoría<input id="f_cat" list="cats" value="${esc(FG.categoryOf(r))}"></label></div>`; let h = '';
  const coc = cur.type === 'npc' && FG.kid(r, 'abilities');
  if (cur.type === 'image') {
    const p = FG.imagePath(r), d = FG.fileFor(M, p); if (d) urls.push(URL.createObjectURL(new Blob([d], { type: p.endsWith('.svg') ? 'image/png' : 'image/' + (p.split('.').pop().toLowerCase().replace('jpg', 'jpeg')) })));
    h += d ? `<img alt="" src="${urls[0]}"><p class="dim">${esc(p)}, ${(d.length / 1024 | 0).toLocaleString('es-AR')} KB</p>` : `<p>Falta el archivo ${esc(p || 'de imagen')}.</p>`;
    h += '<div class="row"><button id="iSwap">Cambiar archivo</button></div>';
  } else if (coc) {
    const A = FG.kid(r, 'abilities'), D = FG.kid(r, 'derived'), g = (n, t) => n && FG.kid(n, t)?.textContent || '0';
    const der = (l, t) => `<label>${l}<input id="d_${t}" data-d="${t}" inputmode="numeric" value="${esc(g(D, t))}"></label>`;
    h += `<div class="ab">${Object.entries(ABL).map(([k, l]) => `<label>${l}<input id="a_${k}" data-a="${k}" inputmode="numeric" value="${esc(g(A, k))}"></label>`).join('')}</div>` +
      `<div class="ab">${inp('PV', 'hp', 'number')}${inp('PM', 'mp', 'number')}${inp('MOV', 'move')}${inp('BD', 'dbdesc')}${der('Corpul.', 'build')}${der('Esquivar', 'dodge')}</div>` +
      `<div class="row"><button id="bDer">Calcular PV, PM, BD y MOV</button><label class="ck"><input type="checkbox" id="mook" ${v('ismook') === '1' ? 'checked' : ''}>Es secuaz (Pulp)</label></div>` +
      `<div class="two">${inp('Tipo', 'type')}${tokHtml}</div>` +
      `<div><h3 style="margin-bottom:6px">Ataques</h3><div id="weps"></div><button id="wAdd">+ Ataque</button></div>` +
      `<label>Habilidades<textarea id="f_skills" data-n="skills" rows="4">${esc(NL(v('skills')))}</textarea></label><label>Notas del Guardián<textarea id="f_notes" data-n="notes" rows="4">${esc(NL(v('notes')))}</textarea></label><h3>Descripción</h3>` + richHtml('text');
  } else {
    h += schemaForm(r);
  }
  F.innerHTML = top + `<div class="gb">${h}</div>`;
  /* campos simples */
  F.querySelectorAll('[data-f]').forEach(i => i.oninput = () => { edited(); FG.setField(r, i.dataset.f, i.dataset.t, i.dataset.t === 'number' ? parseInt(i.value) || 0 : i.value); if (i.dataset.f === 'name') { clearTimeout(refresh.t); refresh.t = setTimeout(refresh, 250); } });
  $('f_cat').onchange = e => { edited(); sessionCat.v = e.target.value.trim(); FG.setCategory(M, r, sessionCat.v); refresh(); };
  if (!coc && cur.type !== 'image') bindForm(F, r);
  if ($('rich')) {
    const R = $('rich'); R.innerHTML = FG.toHtml(FG.kid(r, R.dataset.tag) || r.ownerDocument.createElement('text')) || '<p><br></p>';
    R.oninput = () => { edited(); FG.setText(r, R.dataset.tag, FG.toXml(R)); };
    R.onpaste = e => { e.preventDefault(); const t = e.clipboardData.getData('text/plain'); const b = FG.plainBlocks(t); if (b.length <= 1) document.execCommand('insertText', false, b[0]?.text || ''); else insertBlocks(b); };
    R.onclick = e => { const c = e.target.closest('[data-r],.lk'); if (!c) return; const rn = c.dataset.r || /recordname="([^"]*)"/.exec(c.dataset.x || '')?.[1] || ''; const [t, id] = rn.replace(/@.*$/, '').split('.'); if (t && FG.find(M, t, id)) open(t, id); else toast('Ese enlace apunta a otro módulo o a algo que no está'); };
    $('tools').onmousedown = e => e.preventDefault();
    $('tools').onclick = e => { const b = e.target.closest('button'); if (!b || b.id === 'tLink') return; R.focus(); document.execCommand('styleWithCSS', false, false); if (b.dataset.b) document.execCommand('formatBlock', false, b.dataset.b); else document.execCommand(b.dataset.c); };
    $('tLink').onclick = guard(pickLink);
  }
  if (cur.type === 'image') $('iSwap').onclick = () => pickImages(async fs => { edited(); const f = fs[0], p = FG.uniquePath(M, 'images/' + FG.safeFile(f.name)); M.files.set(p, f.data); M.mine.add(p); dirtyFiles = true; for (const t of ['bitmap']) { const b = r.getElementsByTagName(t)[0]; if (b) b.textContent = p; } draw(); save(); });
  if (coc) {
    const num = (box, k, x) => FG.setField(FG.kid(r, box) || r.appendChild(r.ownerDocument.createElement(box)), k, 'number', parseInt(x) || 0);
    F.querySelectorAll('[data-a]').forEach(i => i.oninput = () => { edited(); num('abilities', i.dataset.a, i.value); });
    F.querySelectorAll('[data-d]').forEach(i => i.oninput = () => { edited(); num('derived', i.dataset.d, i.value); });
    F.querySelectorAll('[data-n]').forEach(i => i.oninput = () => { edited(); FG.setField(r, i.dataset.n, 'string', LN(i.value)); });
    $('mook').onchange = e => { edited(); FG.setField(r, 'ismook', 'number', e.target.checked ? 1 : 0); };
    $('bDer').onclick = () => { edited(); const ab = {}; F.querySelectorAll('[data-a]').forEach(i => ab[i.dataset.a] = parseInt(i.value) || 0); const d = FG.derive(ab);
      FG.setField(r, 'hp', 'number', d.hp); FG.setField(r, 'mp', 'number', d.mp); FG.setField(r, 'move', 'string', d.mov); FG.setField(r, 'dbdesc', 'string', d.db); num('derived', 'build', d.build); if (!+$('d_dodge').value) num('derived', 'dodge', d.dodge); draw(); };
    const W = () => { let l = FG.kid(r, 'weaponlist'); return l || r.appendChild(r.ownerDocument.createElement('weaponlist')); };
    const wd = () => { $('weps').innerHTML = FG.kids(W()).map((w, i) => { const g = t => esc(FG.kid(w, t)?.textContent ?? ''); return `<div class="wep" data-i="${i}"><input data-w="name" aria-label="Ataque" value="${g('name')}"><input data-w="attack" aria-label="Porcentaje" inputmode="numeric" value="${g('attack')}"><input data-w="damage" aria-label="Daño" value="${g('damage')}"><button aria-label="Quitar ataque">×</button></div>`; }).join(''); };
    wd(); $('weps').oninput = e => { edited(); const w = FG.kids(W())[e.target.closest('.wep').dataset.i], k = e.target.dataset.w; FG.setField(w, k, k === 'attack' ? 'number' : 'string', k === 'attack' ? parseInt(e.target.value) || 0 : e.target.value); };
    $('weps').onclick = e => { if (e.target.tagName !== 'BUTTON') return; edited(); FG.kids(W())[e.target.closest('.wep').dataset.i].remove(); wd(); };
    $('wAdd').onclick = () => { edited(); const l = W(); let n = 1; while (FG.kid(l, 'id-' + String(n).padStart(5, '0'))) n++; const w = r.ownerDocument.createElement('id-' + String(n).padStart(5, '0')); FG.setField(w, 'attack', 'number', 25); FG.setField(w, 'damage', 'string', '1d3'); FG.setField(w, 'name', 'string', 'Ataque'); l.append(w); wd(); };
    bindTok(r);
  }
};
const insertBlocks = b => { document.execCommand('insertHTML', false, FG.toHtml(FG.parse('<text>' + FG.blocksXml(b) + '</text>').documentElement)); };
const pickLink = async () => {
  const sel = getSelection(), rg = sel.rangeCount && $('rich').contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
  const all = FG.types(M).flatMap(t => FG.records(M, t).filter(r => !(t === cur.type && r.tagName === cur.id)).map(r => [t, r.tagName, FG.nameOf(r)]));
  if (!all.length) return toast('Todavía no hay otra cosa para enlazar');
  const k = await ask(`<h2>Enlazar a…</h2><input id="lq" type="search" placeholder="Buscar" aria-label="Buscar"><div id="lr" style="margin:10px 0;max-height:46vh;overflow:auto;display:grid;gap:6px"></div><div class="end"><button data-v="">Cancelar</button></div>`, (d, end) => {
    const go = () => { const q = $('lq').value.toLowerCase(); $('lr').innerHTML = all.map((a, i) => [a, i]).filter(([a]) => a[2].toLowerCase().includes(q)).slice(0, 80).map(([a, i]) => `<button class="opt" data-i="${i}">${esc(a[2])}<small>${esc(FG.label(M, a[0]))}</small></button>`).join(''); };
    $('lq').oninput = go; go(); $('lr').onclick = e => { const b = e.target.closest('[data-i]'); if (b) end(b.dataset.i); };
  });
  if (k == null) return; const [t, id] = all[k], R = $('rich'), x = `<linklist>${FG.linkXml(M, t, FG.find(M, t, id))}</linklist>`;
  const box = document.createElement('div'); box.innerHTML = FG.toHtml(FG.parse('<t>' + x + '</t>').documentElement);
  let at = rg?.startContainer; while (at && at.parentNode !== R) at = at === R ? null : at.parentNode;
  at ? at.after(box.firstChild) : R.append(box.firstChild); R.oninput();
};
$('eDel').onclick = async () => { const r = rec(); if (!r) return; snap(); const p = r.parentNode, n = FG.nameOf(r); r.remove(); if (p.tagName === 'category' && !p.children.length) p.remove(); cur = null; refresh(); draw(); save(); toast(`«${n}» borrado. Podés recuperarlo con Deshacer.`); };
$('eDup').onclick = () => { const r = rec(); if (!r) return; snap(); const id = FG.freeId(M, cur.type), e = M.db.createElement(id); e.append(...[...r.childNodes].map(n => n.cloneNode(true))); r.after(e); FG.setField(e, 'name', 'string', FG.nameOf(r) + ' (copia)'); open(cur.type, id); };
$('eJoin').onclick = guard(async () => {
  const r = rec(); if (!r || cur.type !== 'encounter') return; const by = new Map(); for (const x of FG.records(M, 'encounter')) { const c = FG.categoryOf(x); (by.get(c) || by.set(c, []).get(c)).push(x); }
  const gs = [...by].sort((a, b) => cmp(a[0], b[0])).map(([c, rs]) => [c, rs.sort((a, b) => cmp(FG.nameOf(a), FG.nameOf(b)))]), all = gs.flatMap(g => g[1]); if (all.length < 2) return toast('Hace falta otra entrada de historia para unir');
  const i = all.indexOf(r), t = FG.kid(r, 'text')?.textContent.trim() || '', back = i > 0 && !/^0+ - /.test(FG.nameOf(all[i - 1])) && (FG.stub(FG.nameOf(r)) || /^\p{Ll}/u.test(t)) || i === all.length - 1, on = new Set([i, back ? i - 1 : i + 1]); let k = 0, mine = false;
  const f = await ask(`<h2>Unir entradas</h2><form><p>Marcá las que van juntas. Se unen en el orden de la lista.</p><div id="jl" class="jl">${gs.map(([c, rs]) => `<h4>${esc(c || 'Sin categoría')}</h4>` + rs.map(x => `<label class="ck"><input type="checkbox" data-j="${k}"${on.has(k++) ? ' checked' : ''}><span>${esc(FG.nameOf(x))}</span></label>`).join('')).join('')}</div><label>Nombre<input name="n" id="jn"></label><label class="ck"><input type="checkbox" name="h" checked>Dejar los otros nombres como subtítulos</label><div class="end"><button type="button" data-v="">Cancelar</button><button class="main" id="jok">Unir</button></div></form>`, d => {
    const go = () => { const c = [...d.querySelectorAll('[data-j]:checked')]; $('jok').disabled = c.length < 2; $('jok').textContent = c.length < 2 ? 'Unir' : `Unir ${c.length}`; if (!mine && c[0]) $('jn').value = FG.nameOf(all[c[0].dataset.j]); on.clear(); c.forEach(x => on.add(+x.dataset.j)); };
    $('jl').onchange = go; $('jn').oninput = () => mine = true; go(); setTimeout(() => { const L = $('jl'), q = L?.querySelector(`[data-j="${Math.max(0, i - 1)}"]`)?.parentNode; if (q) L.scrollTop = q.offsetTop - L.offsetTop - 8; }, 30); });
  if (!f || on.size < 2) return; const rs = [...on].sort((a, b) => a - b).map(j => all[j]); snap(); const a = FG.mergeStories(M, rs, { name: f.n.trim(), heads: f.h }); open('encounter', a.tagName); toast(`${rs.length} entradas unidas. Con «Deshacer» volvés atrás.`, 6000);
});
$('eXml').onclick = async () => {
  const r = rec(); if (!r) return;
  const pretty = [...r.childNodes].map(n => new XMLSerializer().serializeToString(n)).filter(s => s.trim()).join('\n');
  const f = await ask(`<h2>XML de la ficha</h2><form><label>${esc(cur.type)}.${esc(cur.id)}<textarea name="x" id="xmlt" rows="16" spellcheck="false" style="font:14px/1.5 ui-monospace,Consolas,monospace">${esc(pretty)}</textarea></label><div class="end"><button type="button" id="xc">Copiar</button><button type="button" data-v="">Cerrar</button><button class="main">Aplicar cambios</button></div></form>`, () => $('xc').onclick = () => navigator.clipboard.writeText($('xmlt').value).then(() => $('xc').textContent = 'Copiado', () => $('xmlt').select()));
  if (!f || f.x === pretty) return; let ns; try { ns = FG.fragment(M.db, f.x); } catch { return toast('Ese XML tiene un error y no se aplicó', 6000); }
  snap(); r.replaceChildren(...ns); refresh(); draw(); save();
};

/* ---------- altas ---------- */
const add = fn => { leaveSample(); snap(); const e = fn(); dirtyFiles = true; const t = FG.typeOf(e); open(t, e.tagName); return e; };
$('nStory').onclick = () => { add(() => FG.addStory(M, sample ? '' : defCat(), 'Entrada nueva')); $('f_name').select(); };
const isCoc = () => M.info.ruleset === 'CallOfCthulhu7E';
$('nNpc').onclick = () => { add(() => isCoc() ? FG.addNpc(M, defCat(), FG.emptyNpc('PNJ nuevo')) : RS.create(M, 'npc', defCat(), 'PNJ nuevo').rec); $('f_name').select(); };
/* tipos del ruleset elegido, para crear a mano o desde el PDF */
const typeList = () => Object.entries(RS.get(M.info.ruleset).types).filter(([n]) => !/^(image|encounter)$/.test(n)).map(([n, t]) => [n, FG.label(M, n), t]).sort((a, b) => cmp(a[1], b[1]));
let lastType = ''; const plainFields = t => t.fields.filter(f => f.t !== 'list').length;
const pickType = async title => { const st = RS.get(M.info.ruleset), l = typeList(); l.sort((a, b) => (b[0] === lastType) - (a[0] === lastType));
  const k = await ask(`<h2>${esc(title)}</h2><p class="dim">${st.known === 'base' ? `No tengo leído el ruleset ${esc(M.info.ruleset)}: muestro solo los tipos comunes. Cargalo desde Rulesets.` : `Tipos de ficha de ${esc(st.name)}`}</p><div style="display:grid;gap:6px;max-height:54vh;overflow:auto">${l.map(([n, lb, t]) => `<button class="opt" data-v="${esc(n)}">${esc(lb)}<small>${esc(t.fields.slice(0, 6).map(f => f.l).join(', '))}${t.fields.length > 6 ? `… (${plainFields(t)} campos)` : ''}</small></button>`).join('')}</div><div class="end" style="margin-top:12px"><button data-v="">Cancelar</button></div>`); if (k) lastType = k; return k; };
$('nAny').onclick = async () => { const k = await pickType('Ficha nueva'); if (!k) return; add(() => RS.create(M, k, defCat(), FG.label(M, k) + ': nueva').rec); $('f_name').select(); };
$('nImg').onclick = () => pickImages(fs => { leaveSample(); snap(); let e; for (const f of fs) e = newImage(f.name.replace(/\.\w+$/, ''), f.name, f.data); open('image', e.tagName); });
const newImage = (name, file, data, cat = defCat()) => { const had = new Set(M.files.keys()), e = FG.addImage(M, cat, name, file, data); for (const k of M.files.keys()) if (!had.has(k)) M.mine.add(k); dirtyFiles = true; return e; };
const pickImages = cb => { const i = $('fImg'); i.value = ''; i.onchange = guard(async () => { const fs = []; for (const f of i.files) fs.push(await asImage(f)); if (fs.length) await cb(fs); }); i.click(); };
/* Fantasy Grounds usa jpg, png y webp: el resto se convierte */
const asImage = async f => { if (/\.(jpe?g|png|webp)$/i.test(f.name)) return { name: f.name, data: new Uint8Array(await f.arrayBuffer()) };
  const b = await createImageBitmap(f), c = document.createElement('canvas'); c.width = b.width; c.height = b.height; c.getContext('2d').drawImage(b, 0, 0); return { name: f.name.replace(/\.\w+$/, '') + '.png', data: await bytes(c, 'image/png') }; };
const bytes = (c, type = 'image/jpeg', q = .88) => new Promise((ok, no) => c.toBlob(async b => b ? ok(new Uint8Array(await b.arrayBuffer())) : no(new Error('No se pudo crear la imagen')), type, q));

/* ---------- abrir y agregar ---------- */
const readPack = async f => { const b = new Uint8Array(await f.arrayBuffer()), p = /\.xml$/i.test(f.name) ? FG.readXml(b, f.name) : await FG.readZip(b, f.name); learnFrom(p.module); return p; };
/* si el ruleset no está leído, se aprenden los campos de las fichas que trae */
const learnFrom = m => { if (!m.rsOk || RS.get(m.info.ruleset).known === 'ruleset') return 0; const t = RS.learn(m), n = Object.keys(t).length; if (n) { RS.teach(m.info.ruleset, t); saveRs(); } return n; };
const saveRs = () => put('rs', { layers: [...RS.layers.values()].filter(L => L !== RS.CORE), learned: [...RS.learned.values()] });
/* ---------- rulesets ---------- */
const loadPaks = async fs => { const ok = [], bad = []; let i = 0; for (const f of fs) { busy(i++ / fs.length); try {
      if (/\.mod$/i.test(f.name)) { const m = await readPack(f); if (RS.get(m.module.info.ruleset).known === 'aprendido') ok.push(m.module.info.ruleset); else bad.push([f.name, m.module.rsOk ? `es un módulo de ${m.module.info.ruleset}, que ya tengo leído` : 'el módulo no dice para qué ruleset es']); }
      else { const L = await RS.fromZip(new Uint8Array(await f.arrayBuffer()), f.name); RS.put(L); ok.push(L.id); } } catch (e) { bad.push([f.name, e.message]); } } busy(null); return { ok, bad }; };
const afterRs = async (ok, bad) => { saveRs(); refresh(); draw(); rsMsg = [ok.length ? `Leídos: ${[...new Set(ok)].join(', ')}.` : '', ...bad.map(b => `${b[0]}: ${b[1]}`)].filter(Boolean); await rsDialog(); };
let rsMsg = []; const KN = { ruleset: 'Leído del ruleset', aprendido: 'Aprendido de un módulo', base: 'Sin leer' };
const rsDialog = async () => {
  const l = RS.list(), msg = rsMsg; rsMsg = [];
  const v = await ask(`<h2>Rulesets</h2>${msg.length ? `<ul id="probs" style="margin-bottom:12px">${msg.map(m => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}<p>Elegí la carpeta <b>rulesets</b> de Fantasy Grounds y leo todos los juegos que tengas. En Windows está en <code>%appdata%\\SmiteWorks\\Fantasy Grounds\\rulesets</code>: pegá esa ruta en la barra de direcciones de la ventana. Los archivos no salen de tu equipo.${RS.layers.has('corerpg') ? '' : ' <b>Incluí CoreRPG.pak</b>: casi todos los juegos se apoyan en él y viene con Fantasy Grounds.'}</p>
    <div class="row" style="margin-bottom:14px"><button class="main" data-v="dir">Elegir carpeta</button><button data-v="files">Elegir archivos .pak</button></div>
    <div class="rsl">${l.map(g => { const ts = Object.entries(g.types).filter(([n]) => n !== 'image'), mis = RS.missing(g.id); return `<details><summary><b>${esc(g.id)}</b>${key(g.id) === key(M.info.ruleset) ? ' (el de este módulo)' : ''}<small>${esc(g.name !== g.id ? g.name + '. ' : '')}${(RS.CORE && RS.layers.get(key(g.id)) === RS.CORE) ? 'Viene incluido' : KN[g.known]}, ${ts.length} tipos de ficha${mis.length ? `. Falta ${esc(mis.join(', '))}, en el que se apoya` : ''}</small></summary><div>${ts.map(([n, t]) => `<b>${esc(t.label)}</b> <span class="dim">${esc(t.fields.map(f => f.l).slice(0, 12).join(', '))}${t.fields.length > 12 ? '…' : ''}</span>`).join('<br>')}<div class="row" style="margin-top:10px"><button data-v="use:${esc(g.id)}">Usar en este módulo</button>${(RS.CORE && RS.layers.get(key(g.id)) === RS.CORE) ? '' : `<button data-v="del:${esc(g.id)}">Quitar</button>`}</div></div></details>`; }).join('')}</div>
    <p class="dim">Los rulesets comprados suelen venir cifrados y no se pueden leer. Para esos, elegí un módulo (.mod) del mismo juego y aprendo los campos de sus fichas.</p><div class="end"><button data-v="">Cerrar</button></div>`);
  if (v === 'files') pick('fRs', guard(async fs => { const { ok, bad } = await loadPaks(fs); await afterRs(ok, bad); }));
  if (v === 'dir') pick('fDir', guard(async fs => { const r = await RS.fromFolder(fs, p => busy(p)); busy(null); r.out.forEach(RS.put); if (!r.found) r.bad.push(['Esa carpeta', 'no tiene archivos .pak ni rulesets. Fijate que sea la carpeta rulesets']); await afterRs(r.out.map(L => L.id), r.bad); }));
  if (v?.startsWith('del:')) { RS.drop(v.slice(4)); saveRs(); refresh(); draw(); return rsDialog(); }
  if (v?.startsWith('use:')) { leaveSample(); snap(); M.info.ruleset = v.slice(4); keepRs(); refresh(); draw(); save(); toast(`Este módulo ahora es para ${M.info.ruleset}`); }
};
const key = s => String(s || '').trim().toLowerCase();
const keepRs = () => { try { localStorage.setItem('fg-rs', M.info.ruleset); } catch { } }, lastRs = () => { try { return localStorage.getItem('fg-rs') || undefined; } catch { } }, fresh = () => FG.newModule(undefined, lastRs());
$('bRs').onclick = () => guard(rsDialog)();
const count = m => FG.types(m).map(t => `${FG.records(m, t).length} de ${FG.label(m, t).toLowerCase()}`).join(', ') || 'sin contenido';
const openFile = guard(async f => {
  if (/\.pdf$/i.test(f.name)) return loadPdf(f);
  const p = await readPack(f);
  if (!sample && FG.types(M).length && !await confirmBox('Abrir otro módulo', `«${M.info.name}» se cierra. Si no lo exportaste, se pierde lo que cambiaste.`, 'Abrir')) return;
  setModule(p.module); tab('tree');
  toast(`${p.campaign ? 'Campaña abierta como módulo' : 'Módulo abierto'}: ${count(p.module)}`, 6000);
  if (p.edits.length) await offerEdits(p.edits);
});
/* una campaña guarda aparte lo que se editó sobre sus módulos */
const offerEdits = async ed => {
  const list = ed.map(e => { try { const d = FG.parse(FG.decode(e.data)); let n = 0; for (const t of FG.kids(d.documentElement)) n += FG.recordsOf(t).length; return { ...e, d, n }; } catch { return null; } }).filter(e => e?.n);
  if (!list.length) return;
  const k = await ask(`<h2>La campaña tiene cambios sobre módulos</h2><p>Es lo que editaste en Fantasy Grounds dentro de un módulo ya hecho. Para verlo completo, abrí primero ese .mod y después agregá la campaña.</p><div style="display:grid;gap:8px">${list.map((e, i) => `<button class="opt" data-v="a${i}">${e.name === M.info.name ? 'Aplicar a este módulo' : 'Aplicar igual'}: ${esc(e.name)}<small>${e.n} fichas con cambios</small></button>`).join('')}<button class="opt" data-v="">No aplicar nada</button></div>`);
  if (k) applyEd(list[+k.slice(1)].d);
};
const applyEd = d => { snap(); const r = FG.applyEdits(M, d); refresh(); draw(); save(); toast(`${r.changed} fichas actualizadas, ${r.created} nuevas`); };
const addFiles = guard(async fs => {
  for (const f of fs) {
    const n = f.name;
    if (/\.pdf$/i.test(n)) { await loadPdf(f); continue; }
    if (/\.pak$/i.test(n)) { const { ok, bad } = await loadPaks([f]); saveRs(); refresh(); draw(); toast(ok.length ? `Ruleset leído: ${ok[0]}, ${Object.keys(RS.get(ok[0]).types).length} tipos de ficha` : bad[0].join(': '), 8000); continue; }
    if (/\.(jpe?g|png|webp|gif|bmp)$/i.test(n)) { leaveSample(); const im = await asImage(f); snap(); const e = newImage(n.replace(/\.\w+$/, ''), im.name, im.data); open('image', e.tagName, false); tab('tree'); toast('Imagen agregada: ' + n); continue; }
    if (/\.(txt|md)$/i.test(n)) { leaveSample(); const b = FG.plainBlocks(await f.text()), es = FG.splitByHeadings(b); snap(); let e; const c = n.replace(/\.\w+$/, ''); for (const x of es) e = FG.addStory(M, c, es.length === 1 && x.name === 'Introducción' ? c : x.name, FG.blocksXml(x.body)); if (e) open('encounter', e.tagName, false); tab('tree'); toast(`${es.length} ${es.length === 1 ? 'entrada agregada' : 'entradas agregadas'} desde ${n}`); continue; }
    if (!/\.(mod|zip|xml)$/i.test(n)) { toast('No sé leer ' + n + '. Sirven .mod, .pak, .zip, .xml, .pdf, .txt, .md e imágenes.', 6000); continue; }
    const p = await readPack(f), same = p.edits.find(e => e.name === M.info.name) || (/\.xml$/i.test(n) && p.module.info.name === M.info.name ? { name: n, raw: 1 } : null);
    if (sample && !same) { setModule(p.module); tab('tree'); toast('Abierto: ' + count(p.module), 6000); if (p.edits.length) await offerEdits(p.edits); continue; }
    const how = await ask(`<h2>Agregar ${esc(n)}</h2><p>Trae ${esc(count(p.module))}.</p><div style="display:grid;gap:8px">
      ${p.edits.length ? `<button class="opt" data-v="edits">Aplicar los cambios hechos en la campaña${same ? ' sobre este módulo' : ''}<small>Los textos que pegaste o corregiste dentro de Fantasy Grounds</small></button>` : ''}
      ${FG.types(p.module).length ? `<button class="opt" data-v="new">Sumar como contenido nuevo<small>Nada se pisa: si un número interno se repite, se cambia y se corrigen los enlaces</small></button>` : ''}
      ${!p.edits.length ? `<button class="opt" data-v="over">Actualizar las fichas que coinciden<small>Reemplaza las que tienen el mismo identificador, por ejemplo con un archivo de moduledb</small></button>` : ''}
      <button class="opt" data-v="">Cancelar</button></div>`);
    if (how === 'new') { snap(); const k = FG.merge(M, p.module); dirtyFiles = true; refresh(); draw(); save(); tab('tree'); toast(`${k} fichas agregadas`); }
    else if (how === 'over') { applyEd(p.module.db); tab('tree'); }
    else if (how === 'edits') { if (same) { applyEd(FG.parse(FG.decode(same.data))); tab('tree'); } else await offerEdits(p.edits); }
  }
});
const pick = (id, fn) => { const i = $(id); i.value = ''; i.onchange = () => i.files.length && fn(i.multiple ? [...i.files] : i.files[0]); i.click(); };
$('bOpen').onclick = () => pick('fOpen', openFile); $('bAdd').onclick = () => pick('fAdd', addFiles);
$('bPdf').onclick = $('bPdf2').onclick = () => pick('fPdf', f => guard(loadPdf)(f));
addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('over'); }); addEventListener('dragleave', e => !e.relatedTarget && document.body.classList.remove('over'));
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('over'); if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]); });
$('bClear').onclick = () => { setModule(fresh()); };
$('bNew').onclick = async () => { if (!sample && FG.types(M).length && !await confirmBox('Módulo nuevo', `«${M.info.name}» se cierra. Si no lo exportaste, se pierde lo que cambiaste.`, 'Empezar de cero')) return; setModule(fresh()); $('modname').click(); };

/* ---------- datos y exportación ---------- */
const COMMON = ['CallOfCthulhu7E', '5E', 'PFRPG2', 'SavageWorlds'];
const rsOptions = () => { const l = RS.list(), ids = new Set(l.map(g => key(g.id))), o = (v, t) => `<option value="${esc(v)}"${key(v) === key(M.info.ruleset) ? ' selected' : ''}>${esc(t)}</option>`, more = [M.info.ruleset, ...COMMON, 'Any'].filter((x, i, a) => x && !ids.has(key(x)) && a.findIndex(y => key(y) === key(x)) === i);
  return `<optgroup label="Los que tengo leídos">${l.map(g => o(g.id, g.name && g.name !== g.id ? `${g.id} (${g.name})` : g.id)).join('')}</optgroup><optgroup label="Sin leer">${more.map(x => o(x, x === 'Any' ? 'Any (cualquiera)' : x)).join('')}<option value="+">Otro…</option></optgroup>`; };
const rsWire = () => { const st = () => { const v = $('i_rs').value, g = RS.get(v); $('i_st').textContent = v === '+' || !v ? 'Escribí el nombre del archivo del ruleset, sin .pak' : /^any$/i.test(v) ? 'Se ofrece en todos los juegos. Sirve para historias e imágenes.' : g.known === 'base' ? (key(v) === 'callofcthulhu7e' ? 'Tiene ficha de PNJ propia en el Taller.' : 'No está leído: las fichas muestran solo lo común. Cargalo desde Rulesets.') : `${Object.keys(g.types).length} tipos de ficha listos para usar.`; };
  $('i_rs').onchange = () => { if ($('i_rs').value === '+') { const i = document.createElement('input'); i.name = 'ruleset'; i.id = 'i_rs'; $('i_rs').replaceWith(i); i.oninput = st; i.focus(); } st(); }; st(); };
const infoFields = () => `<label>Nombre<input name="name" id="i_name" value="${esc(M.info.name)}" required></label><div class="row" style="align-items:end"><label style="flex:1">Categoría<input name="category" id="i_cat" value="${esc(M.info.category)}" placeholder="Por ejemplo, la campaña"></label><label style="flex:1">Autor<input name="author" id="i_aut" value="${esc(M.info.author)}"></label></div><label>Ruleset<select name="ruleset" id="i_rs">${rsOptions()}</select></label><p class="dim" id="i_st" style="margin:0"></p>`;
const applyInfo = r => { snap(); FG.rename(M, r.name); M.info.category = r.category.trim(); M.info.author = r.author.trim(); M.info.ruleset = (r.ruleset === '+' ? '' : r.ruleset || '').trim() || 'CoreRPG'; keepRs(); refresh(); draw(); save(); };
$('modname').onclick = async () => { const r = await ask(`<h2>Datos del módulo</h2><form>${infoFields()}<div class="end"><button type="button" data-v="">Cancelar</button><button class="main">Guardar</button></div></form>`, rsWire); if (r) applyInfo(r); };
let dl = null; const inClaude = !!window.claude?.use; if (inClaude) window.claude.use('downloads').then(d => dl = d, () => { });
const saveFile = async (name, data) => {
  if (inClaude) {
    if (!dl) dl = await window.claude.use('downloads'); if (!dl) throw new Error('Desde acá no se puede descargar. Abrí la página en el navegador de la computadora.');
    const z = new JSZip(); z.file(name, data, { compression: 'STORE' });
    try { await dl.save({ filename: name.replace(/\.mod$/, '.zip'), data: await z.generateAsync({ type: 'blob' }) }); return true; }
    catch (e) { if (e.code === 'declined') return false; throw new Error(e.code === 'host_unavailable' ? 'Esta app no puede guardar archivos. Abrí la página en un navegador o en la computadora.' : 'No se pudo descargar: ' + (e.message || e.code)); }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
};
$('bSave').onclick = guard(async () => {
  if (!FG.types(M).length) return toast('El módulo está vacío: agregá algo antes de exportar');
  const pr = FG.check(M), g = RS.get(M.info.ruleset);
  if (g.known === 'ruleset') for (const t of FG.types(M)) if (!g.types[t] && !FG.LIBTYPE[t]) pr.unshift({ name: FG.label(M, t), msg: `no existe en ${M.info.ruleset}: esas ${FG.records(M, t).length} fichas no se van a ver` });
  const r = await ask(`<h2>Exportar módulo</h2><form>${infoFields()}<div>${pr.length ? `<b>${pr.length} ${pr.length === 1 ? 'cosa' : 'cosas'} para revisar</b><ul id="probs">${pr.slice(0, 60).map(p => `<li>${esc(p.name)} ${esc(p.msg)}</li>`).join('')}</ul>` : 'Revisado: no hay enlaces rotos ni archivos faltantes.'}</div>
    <p class="dim" style="margin:0">${inClaude ? 'Baja un .zip con el .mod adentro. Descomprimilo y copiá el .mod' : 'Copiá el .mod'} en la carpeta <b>modules</b> de Fantasy Grounds y activalo en Biblioteca, Módulos.</p>
    <div class="end"><button type="button" data-v="">Cancelar</button><button class="main">Descargar</button></div></form>`, rsWire);
  if (!r) return; applyInfo(r); busy(.5); const data = await FG.build(M); busy(null); save();
  if (await saveFile(FG.safeName(M.info.name) + '.mod', data)) toast(inClaude ? 'Listo. Adentro del .zip está el .mod para la carpeta modules.' : 'Listo. Copialo en la carpeta modules.', 7000);
});

/* ---------- lector de PDF ---------- */
/* El motor del PDF se trae al abrir la página y queda en memoria: si se pide recién al abrir un PDF,
   puede fallar por falta de señal o porque venció el permiso de la página. */
const grabEngine = async () => { const t = $('pdfworker'); if (t) return t.textContent; const r = await fetch('pdf.worker.min.js'); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); };
let engine = grabEngine().catch(() => null), engineUrl = null, workerOk;
const useWorker = async () => { let code = await engine; if (!code) code = await (engine = grabEngine().catch(() => null)); if (code && !engineUrl) engineUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })); pdfjsLib.GlobalWorkerOptions.workerSrc = engineUrl || 'pdf.worker.min.js';
  /* se prueba una vez antes de usarlo: pdf.js recuerda el primer fallo y después ya no reintenta */
  workerOk ??= !!engineUrl && await new Promise(ok => { try { const w = new Worker(engineUrl), end = v => { clearTimeout(t); w.terminate(); ok(v); }, t = setTimeout(() => end(false), 8000); w.onmessage = () => end(true); w.onerror = () => end(false); } catch { ok(false); } });
  if (!workerOk) await useInline(); };
/* plan B: el mismo motor dentro de la página, sin proceso aparte. Más lento pero no depende del navegador */
const useInline = async () => { if (window.pdfjsWorker) return; const code = await engine; await new Promise((ok, no) => { const s = document.createElement('script'); if (code) { s.textContent = code; document.head.append(s); ok(); } else { s.src = 'pdf.worker.min.js'; s.onload = ok; s.onerror = () => no(new Error('no se pudo cargar el lector')); document.head.append(s); } }); };
const readFile = async f => { try { return await f.arrayBuffer(); } catch { throw new Error('El teléfono no dejó leer el archivo. Si está en la nube, descargalo primero y elegilo desde Descargas.'); } };
const openDoc = async f => {
  const data = await readFile(f), n = data.byteLength; if (!n) throw new Error('El archivo llegó vacío. Esperá a que termine la descarga y probá de nuevo.');
  const head = new TextDecoder('latin1').decode(new Uint8Array(data, 0, Math.min(1024, n))); if (!head.includes('%PDF-')) throw new Error('Ese archivo no es un PDF, o la descarga quedó incompleta. Bajalo de nuevo.');
  let cancelled = false; const t = pdfjsLib.getDocument({ data, isEvalSupported: false }); t.onProgress = p => p.total && busy(p.loaded / p.total);
  t.onPassword = (cb, why) => ask(`<h2>El PDF tiene contraseña</h2><form><label>${why === 2 ? 'No era esa. Probá de nuevo' : 'Contraseña'}<input name="p" id="pw" type="password" autocomplete="off"></label><div class="end"><button class="main">Abrir</button></div></form>`).then(r => { if (r) cb(r.p); else { cancelled = true; t.destroy(); } });
  try { return await t.promise; } catch (e) { if (cancelled) e.cancelled = true; throw e; }
};
const loadPdf = async (f, page = 1, keep = true) => {
  busy(.1); let doc;
  try {
    await useWorker();
    try { doc = await openDoc(f); }
    catch (e) { if (e.cancelled || e?.name === 'InvalidPDFException' || /^(El teléfono|El archivo llegó|Ese archivo)/.test(e.message)) throw e; console.warn('PDF, segundo intento', e); await useInline(); doc = await openDoc(f); }
  } catch (e) {
    if (e.cancelled) return;
    if (/^(El teléfono|El archivo llegó|Ese archivo)/.test(e.message)) throw e;
    throw new Error(e?.name === 'InvalidPDFException' ? 'Ese PDF está dañado o la descarga quedó incompleta. Bajalo de nuevo.' : 'No se pudo abrir el PDF. Detalle: ' + (e?.message || e?.name || e));
  } finally { busy(null); }
  pdf?.destroy(); pdf = doc; if (keep) put('pdf', f);
  pdf.fname = f.name || 'PDF'; $('tPdf').textContent = pdf.fname.replace(/\.pdf$/i, ''); $('drop').hidden = true; for (const i of ['page', 'rbar', 'acts']) $(i).hidden = false; if (keep) tab('reader'); $('pTot').textContent = 'de ' + pdf.numPages; await go(page);
};
const go = async n => { if (!pdf) return; pno = Math.min(pdf.numPages, Math.max(1, n | 0)); $('pNum').value = pno; $('pPrev').disabled = pno < 2; $('pNext').disabled = pno >= pdf.numPages; put('pno', pno); await render(); $('view').scrollTop = 0; };
let task = null;
const render = async () => {
  const id = ++drawId, pg = await pdf.getPage(pno); if (id !== drawId) return;
  const w0 = pg.getViewport({ scale: 1 }).width, room = $('view').clientWidth - 28; if (room < 50) return;
  scale = zoom || Math.min(2.2, room / w0); const vp = pg.getViewport({ scale }), P = $('page'), dpr = Math.min(2, devicePixelRatio || 1);
  P.style.width = vp.width + 'px'; P.style.height = vp.height + 'px'; P.style.setProperty('--scale-factor', scale);
  const c = document.createElement('canvas'); c.width = vp.width * dpr; c.height = vp.height * dpr; c.style.cssText = `width:${vp.width}px;height:${vp.height}px`; P.querySelector('canvas').replaceWith(c);
  const T = P.querySelector('.textLayer'); T.replaceChildren(); lastRange = null; info();
  if (task) task.cancel(); task = pg.render({ canvasContext: c.getContext('2d'), viewport: vp, transform: [dpr, 0, 0, dpr, 0, 0] });
  try { await task.promise; } catch (e) { if (e?.name === 'RenderingCancelledException') return; throw e; }
  if (id !== drawId) return; const tc = await pg.getTextContent(); if (id !== drawId) return;
  items = toItems(pg, tc); divs = [];
  await pdfjsLib.renderTextLayer({ textContentSource: tc, container: T, viewport: vp, textDivs: divs }).promise;
  if (id !== drawId) return; const noText = !items.some(i => i.s.trim()), got = noText && ocrOk((await ocrLoad())[pno]); if (id !== drawId) return; $('aOcr').hidden = !noText || !!got;
  if (got) { const cx = document.createElement('canvas').getContext('2d'), H = pg.getViewport({ scale: 1 }).height; items = []; divs = []; for (const l of FG.cols(wake(got), lastCols, figsOf(got))) { const d = document.createElement('span'), fs = l.h * .8 * scale; cx.font = fs + 'px sans-serif'; d.textContent = l.s; d.style.cssText = `left:${l.x * scale}px;top:${(H - l.y - l.h) * scale + l.h * .1 * scale}px;font:${fs}px sans-serif;transform:scaleX(${(l.r - l.x) * scale / (cx.measureText(l.s).width || 1)})`; T.append(d, document.createElement('br')); divs.push(d); items.push({ s: l.s, x: l.x, y: l.y, w: l.r - l.x, h: l.h }); } }
  divs.forEach((d, i) => d.dataset.i = i); mark(); info();
};
const fontOf = (pg, n) => { try { return pg.commonObjs.has(n) ? pg.commonObjs.get(n)?.name || '' : ''; } catch { return ''; } };
const toItems = (pg, tc) => { const fn = {}; return tc.items.filter(i => i.str !== undefined).map(i => { const n = fn[i.fontName] ??= fontOf(pg, i.fontName), t = i.transform; return { s: i.str, x: t[4], y: t[5], w: i.width, h: Math.hypot(t[2], t[3]) || i.height, b: /bold|black|heavy|semibold|demi/i.test(n), i: /italic|oblique/i.test(n) }; }); };
/* texto elegido: la selección, o la página entera */
const info = () => { const n = lastRange ? lastRange.toString().trim().length : 0; $('selinfo').textContent = !items.some(i => i.s.trim()) && divs.length === 0 ? 'Esta página no tiene texto para copiar: es una imagen escaneada. Tocá «Leer texto de la página» o «Cargar todo el PDF».' : n ? `${n.toLocaleString('es-AR')} caracteres elegidos` : 'Sin nada marcado se usa la página entera.'; };
document.addEventListener('selectionchange', () => { const s = getSelection(), T = $('page').querySelector('.textLayer'); if (!s.rangeCount || !T.contains(s.anchorNode)) return; lastRange = s.isCollapsed ? null : s.getRangeAt(0).cloneRange(); info(); });
const chosen = () => {
  if (!lastRange) return items; const R = lastRange, out = [];
  divs.forEach((d, i) => { if (!items[i] || !R.intersectsNode(d)) return; const s = items[i].s, n = d.firstChild; let a = 0, b = s.length; if (n && R.startContainer === n) a = R.startOffset; if (n && R.endContainer === n) b = R.endOffset; if (b > a) out.push({ ...items[i], s: s.slice(a, b), x: items[i].x + items[i].w * a / s.length, w: items[i].w * (b - a) / s.length }); });
  return out;
};
const grab = async () => {
  const pg = await pdf.getPage(pno), v = pg.getViewport({ scale: 1 }), page = { lines: FG.lines(items, 'auto', v.width), height: v.height };
  const body = FG.bodySize(page.lines); if (!lastRange) { FG.stripMargins([page]); page.lines = page.lines.filter(l => !((l.y > v.height * .93 || l.y < v.height * .06) && l.h <= body * 1.1 && l.s.length < 60)); return { bl: FG.blocks(page.lines, body), lines: page.lines }; }
  const l = FG.lines(chosen(), 'auto', v.width); return { bl: FG.blocks(l, body), lines: l };
};
const need = r => { if (!r.bl.length) { toast('No hay texto para tomar en esta página. Si es un escaneo, tocá «Leer texto de la página».', 6000); return false; } return true; };
$('acts').onmousedown = e => e.preventDefault();
$('aNew').onclick = guard(async () => { const g = await grab(); if (!need(g)) return; const b = g.bl; let name = `Página ${pno}`; if (b[0].t === 'h' && b.length > 1) name = FG.titleCase(b.shift().text); const c = sample ? sessionCat.v : defCat(); add(() => FG.addStory(M, c || pdf.fname.replace(/\.pdf$/i, ''), name.slice(0, 120), FG.blocksXml(b))); toast('Entrada creada: ' + name); });
$('aApp').onclick = guard(async () => { const r = rec(); if (sample || !r || !FG.kids(r).some(c => c.getAttribute('type') === 'formattedtext')) return toast('Primero abrí la entrada donde querés sumar el texto'); const g = await grab(); if (!need(g)) return; snap(); const t = FG.kid(r, 'text') || FG.kids(r).find(c => c.getAttribute('type') === 'formattedtext'); if (!t.textContent.trim() && !t.getElementsByTagName('link').length) t.replaceChildren(); t.append(...FG.fragment(M.db, FG.blocksXml(g.bl))); draw(); save(); toast(`Sumado a «${FG.nameOf(r)}»`); });
/* ficha de cualquier tipo con lo marcado: la primera línea es el nombre y lo demás se reparte por etiquetas */
const fromPage = async node => {
  const g = await grab(); if (!need(g)) return; const l = g.lines.filter(x => x.s.trim()), name = FG.titleCase(l[0].s.trim().replace(/\s*[:.]$/, '')).slice(0, 120); let n = 0;
  add(() => { const c = RS.create(M, node, defCat(), name, l.slice(1)); n = c.n; return c.rec; }); toast(n ? `Ficha creada con ${n} ${n === 1 ? 'campo reconocido' : 'campos reconocidos'}. Comparala con el libro.` : 'Ficha creada con el nombre y el texto. No reconocí campos por su etiqueta.', 7000);
};
$('aRec').onclick = guard(async () => { if (!lastRange) return toast('Marcá en la página el bloque de la ficha, desde el nombre hasta el final', 6000); const keep = lastRange, k = await pickType('Crear ficha con lo marcado'); if (!k) return; lastRange = keep; await fromPage(k); });
$('aNpc').onclick = guard(async () => {
  if (lastRange && !isCoc()) return fromPage('npc');
  if (!lastRange) return toast('Marcá en la página el bloque del PNJ, desde el nombre hasta el final', 6000);
  const g = await grab(); if (!need(g)) return; leaveSample(); const n = FG.parseNpc(g.lines.map(l => l.s).join('\n')); n.name ||= 'PNJ nuevo';
  const ty = /serpiente|criatura|monstruo|mitos|bestia/i.test(n.name) ? 'Criatura' : 'Humano';
  add(() => FG.addNpc(M, defCat(), { ...n, type: ty })); toast(n.found.length ? `Ficha creada con ${n.found.length} características, ${n.weapons.length} ataques. Comparala con el libro.` : 'No encontré características en lo marcado. Quedó la ficha con el nombre y el texto.', 7000);
});
$('aRange').onclick = guard(async () => {
  const N = pdf.numPages, scan = await scanned([pno, Math.min(N, pno + 1), Math.min(N, pno + 4)]);
  const r = await ask(`<h2>Extraer varias páginas</h2><form><div class="row"><label style="flex:1">Desde<input name="a" id="ra" type="number" min="1" max="${pdf.numPages}" value="${pno}"></label><label style="flex:1">Hasta<input name="b" id="rb" type="number" min="1" max="${pdf.numPages}" value="${Math.min(pdf.numPages, pno + 4)}"></label></div>
    <label>Crear como<select name="as" id="ras"><option value="encounter">Historia</option>${typeList().map(([n, l]) => `<option value="${esc(n)}">${esc(l)}, una ficha por título</option>`).join('')}</select></label>
    <label id="rhl">Separar en entradas<select name="how" id="rh"><option value="h">Una por título, agrupadas por capítulo<option value="p">Una por página<option value="1">Todo en una sola</select></label>
    ${colsSel()}
    ${langSel()}
    <label class="ck"><input type="checkbox" name="force" id="rf">Leer siempre de la imagen, aunque la página traiga texto</label>
    <p class="dim" style="margin:0">${scan ? 'Estas páginas están escaneadas: leo el texto de las imágenes acá mismo, sin subir nada.' : 'Si alguna página está escaneada, leo el texto de la imagen.'} Lo ya leído queda guardado.</p>
    <label>Categoría<input name="cat" id="rcat" list="cats" value="${esc(sample ? pdf.fname.replace(/\.pdf$/i, '') : defCat())}"></label>
    <label class="ck"><input type="checkbox" name="num" id="rn" checked>Numerar para que queden en orden</label>
    <label class="ck rst"><input type="checkbox" name="index" id="ri" checked>Agregar un índice con enlaces</label>
    <label class="ck rst"><input type="checkbox" name="imgs" id="rg" checked>Sacar también los dibujos y mapas</label>
    <div class="end"><button type="button" data-v="">Cancelar</button><button class="main">Extraer</button></div></form>`, () => $('ras').onchange = e => { const h = e.target.value === 'encounter'; $('rhl').hidden = !h; $('rn').checked = h; $('rn').parentNode.hidden = !h; document.querySelectorAll('#dlg .rst').forEach(x => x.hidden = !h); });
  if (!r) return; const a = Math.max(1, +r.a | 0), b = Math.min(pdf.numPages, +r.b | 0); if (b < a) return toast('El rango de páginas está al revés');
  lastLang = r.lang || lastLang; lastCols = r.cols; const R = await readPages(a, b, { cols: lastCols, force: r.force, imgs: r.imgs && r.as === 'encounter' }); if (!R) return;
  const pages = R.pp, body = FG.bodySize(pages.flatMap(p => p.lines)); FG.stripMargins(pages); const mk = FG.dress(pages); if (!mk) AUTO.heads(pages.flatMap(p => p.lines), body);
  if (r.as !== 'encounter') {
    const rs = FG.splitRecords(pages.flatMap(p => FG.blocks(p.lines, body))); if (!rs.length) return toast('No encontré títulos en esas páginas. Probá marcando cada ficha y usando «Crear otra ficha».', 7000);
    leaveSample(); snap(); lastType = r.as; let first, k = 0; for (const e of rs) { const c = RS.create(M, r.as, r.cat.trim(), e.name.slice(0, 120), e.lines); first ||= c.rec; if (c.n) k++; }
    open(r.as, first.tagName, false); tab('tree'); return toast(`${rs.length} fichas creadas, ${k} con campos reconocidos. Revisalas: pueden haberse colado títulos de sección.`, 8000);
  }
  const per = pages.map(p => FG.blocks(p.lines, body).map(x => ({ ...x, page: p.n }))); let es;
  if (r.how === 'p') es = per.map((x, i) => ({ name: 'Página ' + pages[i].n, body: x, page: pages[i].n }));
  else { const all = FG.join(per); es = r.how !== 'h' ? [{ name: `Páginas ${a} a ${b}`, body: all, page: a }] : mk ? FG.outline(all) : FG.splitByHeadings(all); }
  es = es.filter(e => e.body.length); if (!es.length) return toast('No encontré texto en esas páginas', 6000);
  const cat = r.cat.trim() || defCat(), im = pickFigs(R.imgs); for (let i = 0; i < im.length; i++) { busy(i / im.length); im[i].name = figName(im[i]); im[i].data = await shotAt(pdf, im[i].n, im[i].box); }
  leaveSample(); snap(); const first = await buildStories(es, im, cat, { num: r.num, index: r.index });
  open('encounter', first.tagName, false); tab('tree'); toast(`${es.length} ${es.length === 1 ? 'entrada creada' : 'entradas creadas'}${im.length ? ` y ${im.length} ${im.length === 1 ? 'imagen' : 'imágenes'}` : ''}`);
});
/* imágenes de la página */
const shot = box => shotAt(pdf, pno, box), shotAt = async (D, n, box) => { const pg = await D.getPage(n), v1 = pg.getViewport({ scale: 1 }), b = box || [0, 0, 1, 1], s = Math.min(6, 2200 / Math.max(v1.width * b[2], v1.height * b[3])), v = pg.getViewport({ scale: s });
  const c = document.createElement('canvas'); c.width = Math.round(v.width * b[2]); c.height = Math.round(v.height * b[3]); await pg.render({ canvasContext: c.getContext('2d'), viewport: v, transform: [1, 0, 0, 1, -v.width * b[0], -v.height * b[1]] }).promise; return bytes(c); };
const shotTo = async box => { busy(.5); const d = await shot(box); busy(null); const c = sample ? '' : defCat(); leaveSample(); snap(); const e = newImage(`Imagen de la página ${pno}`, `${FG.safeFile(pdf.fname.replace(/\.pdf$/i, '')).slice(0, 30)}_p${pno}.jpg`, d, c || M.info.name); open('image', e.tagName); $('f_name').select(); toast('Imagen agregada. Ponele un nombre.'); };
$('aImg').onclick = guard(() => shotTo());
const crop = on => { cropping = on; $('crop').hidden = !on; $('crop').replaceChildren(); $('aCrop').classList.toggle('on', on); $('aCrop').textContent = on ? 'Cancelar recorte' : 'Recortar imagen'; };
$('aCrop').onclick = () => { crop(!cropping); if (cropping) toast('Arrastrá sobre la página para marcar el recuadro'); };
let c0 = null; const at = e => { const r = $('crop').getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
const boxOf = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])];
$('crop').onpointerdown = e => { c0 = at(e); $('crop').setPointerCapture(e.pointerId); $('crop').innerHTML = '<i></i>'; };
$('crop').onpointermove = e => { if (!c0) return; const b = boxOf(c0, at(e)); $('crop').firstChild.style.cssText = `left:${b[0] * 100}%;top:${b[1] * 100}%;width:${b[2] * 100}%;height:${b[3] * 100}%`; };
$('crop').onpointercancel = () => c0 = null;
$('crop').onpointerup = guard(async e => { if (!c0) return; const b = boxOf(c0, at(e)); c0 = null; if (b[2] < .02 || b[3] < .02) return $('crop').replaceChildren(); crop(false); await shotTo(b); });

/* ---------- carga automática del PDF ---------- */
let ocrC = { key: '', pages: {} }; /* páginas ya leídas de un escaneo, para no repetir */
const ocrKey = () => (pdf.fingerprints?.[0] || pdf.fname) + ':' + pdf.numPages;
const ocrLoad = async () => { const k = ocrKey(); if (ocrC.key !== k) { const s = await get('ocr'); ocrC = s?.key === k ? s : { key: k, pages: {} }; } return ocrC.pages; };
const ocrOk = l => l?.l ? l : null; /* lo leído con versiones anteriores no guardaba negritas ni dibujos: se lee de nuevo */
const ocrSave = () => put('ocr', ocrC);
const wake = o => o.l.map(x => ({ ...x, runs: [{ s: x.s }] })), sleep = l => ({ l: l.map(({ runs, ...x }) => x), fig: l.fig || [] }), figsOf = o => o.fig.map(f => ({ ...f }));
const cores = () => { const n = navigator.hardwareConcurrency || 2; return Math.max(1, Math.min(4, n - 1, (navigator.deviceMemory || 4) < 4 || innerWidth < 700 ? 2 : 4)); };
const pageText = async n => { const pg = await pdf.getPage(n), v = pg.getViewport({ scale: 1 }), tc = await pg.getTextContent(); return { pg, v, tc, scan: tc.items.reduce((a, i) => a + (i.str || '').trim().length, 0) < 25 }; };
const ocrPage = async (pg, v, n) => { const k = 1700 / v.width, vp = pg.getViewport({ scale: k }), c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height); await pg.render({ canvasContext: c.getContext('2d', { alpha: false }), viewport: vp }).promise; if (n !== pno) pg.cleanup(); const l = await OCR.page(c, k, v.height); c.width = c.height = 0; return l; };
const LANG = [['spa', 'Español'], ['eng', 'Inglés'], ['spa+eng', 'Español e inglés']];
let lastLang = 'spa', lastCols = 'auto';
const colsSel = () => `<label>Columnas de la página<select name="cols" id="rc">${[['auto', 'Automático'], ['1', 'Una'], ['2', 'Dos'], ['3', 'Tres'], ['4', 'Cuatro']].map(([k, l]) => `<option value="${k}"${k === lastCols ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
const langSel = () => `<label>Idioma del libro<select name="lang" id="cl">${LANG.map(l => `<option value="${l[0]}"${l[0] === lastLang ? ' selected' : ''}>${l[1]}</option>`).join('')}</select></label>`;
/* cuántas de estas páginas son escaneadas */
const scanned = async ns => { let k = 0; for (const n of new Set(ns)) if ((await pageText(n)).scan) k++; return k; };
/* saca los que se repiten en muchas páginas (fondos, marcos) y los que ocupan la hoja entera */
const pickFigs = imgs => { const same = {}; for (const i of imgs) { const k = i.box.join(); same[k] = (same[k] || 0) + 1; } return imgs.filter(i => same[i.box.join()] < 4 && i.box[2] * i.box[3] < .98).slice(0, 80); };
/* nombre de un dibujo: su epígrafe, si lo tiene */
const figName = x => x.cap ? x.cap.replace(/\s+/g, ' ').replace(/[.\s]+$/, '').slice(0, 90) : `Imagen de la página ${x.n}`;
/* crea las historias: una categoría por capítulo, los dibujos enlazados en su entrada y un índice con enlaces.
   es: [{ name, chap, k, body, page }], imgs: [{ n, name, data }] */
const buildStories = async (es, imgs, cat, o) => {
  const w = Math.max(2, String(es.length).length), done = [], per = imgs.map(() => null), chs = [...new Set(es.filter(e => e.chap).map(e => e.k))]; let first = null; const seen = {}; for (const x of imgs) { const q = seen[x.name] = (seen[x.name] || 0) + 1; if (q > 1) x.name += ` (${q})`; }
  imgs.forEach((x, q) => { let best = -1; es.forEach((e, i) => { const t = e.body.reduce((s, b) => s + (b.page === x.n ? b.text.length : 0), 0); if (t > 0 && (best < 0 || t > per[q].t)) { best = i; per[q] = { i, t }; } }); if (!per[q]) { const i = es.findLastIndex(e => e.page <= x.n); if (i >= 0) per[q] = { i, t: 0 }; } });
  for (let i = 0; i < es.length; i++) { const e = es[i], c = e.chap ? `${cat} - ${String(chs.indexOf(e.k) + 1).padStart(2, '0')} ${e.chap}`.slice(0, 120) : cat, links = [];
    for (let q = 0; q < imgs.length; q++) if (per[q]?.i === i) { const x = imgs[q], r = newImage(x.name, `${FG.safeFile(pdf.fname.replace(/\.pdf$/i, '')).slice(0, 30)}_p${x.n}.jpg`, x.data, `${cat} - Imágenes`); links.push(FG.linkXml(M, 'image', r)); }
    const r = FG.addStory(M, c, ((o.num && es.length > 1 ? String(i + 1).padStart(w, '0') + ' - ' : '') + e.name).slice(0, 140), FG.blocksXml(e.body) + (links.length ? `<linklist>${links.join('')}</linklist>` : '')); done.push([e, r]); first ||= r;
    if (i % 25 === 24) { busy(i / es.length); await new Promise(z => setTimeout(z)); } }
  if (o.index && es.length > 4) { let x = '', ch = null, l = ''; const flush = () => { if (l) x += `<linklist>${l}</linklist>`; l = ''; }; for (const [e, r] of done) { if (e.chap !== ch) { flush(); ch = e.chap; if (ch) x += `<h>${FG.esc(ch)}</h>`; } l += FG.linkXml(M, 'encounter', r); } flush(); first = FG.addStory(M, cat, '0'.repeat(w) + ' - Índice', x); }
  busy(null); return first;
};
/* lee de a hasta b, con avance y posibilidad de frenar. Las escaneadas pasan por el lector */
const readPages = async (a, b, o = {}) => {
  const D = pdf, c = await ocrLoad(), pages = new Map(), imgs = [], tot = b - a + 1; let stop = false, done = 0, scans = 0, t0 = 0, ocrDone = 0, over, fail = null;
  const prog = ask(`<h2>Leyendo el PDF</h2><p id="pgt" role="status">Página ${a} de ${b}</p><div class="prog"><i id="pgb"></i></div><p class="dim" id="pge">Dejá esta ventana abierta hasta que termine.</p><div class="end"><button data-v="stop">Frenar y usar lo leído</button></div>`, (d, end) => over = end).then(v => { if (v !== 'ok') stop = true; });
  const tick = () => { if (!$('pgt')) return; $('pgt').textContent = `${done} de ${tot} páginas${scans ? `, ${scans} escaneadas` : ''}`; $('pgb').style.width = done / tot * 100 + '%'; if (ocrDone > 3) { const m = (performance.now() - t0) / ocrDone * (tot - done) / 60000; $('pge').textContent = m < 1 ? 'Falta menos de un minuto.' : `Faltan unos ${Math.round(m)} minutos. Dejá esta ventana abierta.`; } };
  const run = new Set();
  try {
    for (let n = a; n <= b && !stop && !fail && pdf === D; n++) {
      const { pg, v, tc, scan: s } = await pageText(n);
      if (!s && !o.force) { await pg.getOperatorList(); pages.set(n, { n, height: v.height, lines: FG.lines(toItems(pg, tc), o.cols, v.width) }); if (o.imgs) for (const x of await bigImages(pg, v)) imgs.push({ n, box: x }); if (n !== pno) pg.cleanup(); done++; tick(); continue; }
      scans++; const ready = () => { const figs = figsOf(c[n]), lines = FG.cols(wake(c[n]), o.cols, figs); pages.set(n, { n, height: v.height, lines, figs }); if (o.imgs) for (const f of figs) imgs.push({ n, box: f.box, cap: f.cap }); done++; tick(); }; if (ocrOk(c[n])) { ready(); continue; }
      if (!OCR.size() || !t0) { $('pge') && ($('pge').textContent = 'Preparando el lector de escaneos…'); await OCR.start(lastLang, cores()); t0 = performance.now(); $('pge') && ($('pge').textContent = 'Dejá esta ventana abierta hasta que termine.'); tick(); }
      const job = ocrPage(pg, v, n).then(l => { c[n] = sleep(l); ocrDone++; ready(); if (ocrDone % 8 === 0) ocrSave(); }).catch(e => fail = e).finally(() => run.delete(job)); run.add(job); if (run.size > OCR.size()) await Promise.race(run);
    }
    await Promise.all(run);
  } catch (e) { fail = e; } finally { if (ocrDone) ocrSave(); OCR.stop(); over('ok'); await prog; }
  if (pdf !== D) return null; if (fail && !pages.size) throw fail; if (fail) toast('Se cortó antes de terminar: ' + (fail.message || fail) + '. Sigo con lo leído.', 9000);
  const pp = [...pages.values()].sort((x, y) => x.n - y.n); if (!pp.length) { toast('No llegué a leer ninguna página'); return null; } if ((ocrDone || scans) && b >= pno && a <= pno) render();
  return { pp, imgs, ocr: scans > 0 };
};
$('aOcr').onclick = guard(async () => { const n = pno, d = pdf, c = await ocrLoad(); toast('Leyendo la página. La primera vez tarda un poco más.', 60000); busy(.3); try { await OCR.start(lastLang, 1); busy(.6); const { pg, v } = await pageText(n), l = await ocrPage(pg, v, n); if (d !== pdf) return; c[n] = sleep(l); ocrSave(); } finally { busy(null); } if (pno === n) await render(); toast(c[n].l.length ? `Listo: ${c[n].l.length} renglones. Ya podés marcar el texto.` : 'No encontré texto en esta página'); });

/* imágenes grandes puestas en una página: [x, y, ancho, alto] en proporción */
const bigImages = async (pg, v) => {
  const o = await pg.getOperatorList(), O = pdfjsLib.OPS, mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]; let m = v.transform; const st = [], out = [];
  o.fnArray.forEach((f, i) => { const a = o.argsArray[i]; if (f === O.save) st.push(m); else if (f === O.restore) m = st.pop() || v.transform; else if (f === O.transform) m = mul(m, a); else if (f === O.paintFormXObjectBegin) { st.push(m); if (a?.[0]) m = mul(m, a[0]); } else if (f === O.paintFormXObjectEnd) m = st.pop() || v.transform;
    else if (f === O.paintImageXObject || f === O.paintJpegXObject || f === O.paintInlineImageXObject) { const xs = [m[4], m[4] + m[0], m[4] + m[2], m[4] + m[0] + m[2]], ys = [m[5], m[5] + m[1], m[5] + m[3], m[5] + m[1] + m[3]], x = Math.max(0, Math.min(...xs)), y = Math.max(0, Math.min(...ys)), w = Math.min(v.width, Math.max(...xs)) - x, h = Math.min(v.height, Math.max(...ys)) - y; if (w > 90 && h > 90 && w * h > v.width * v.height * .06) out.push([x / v.width, y / v.height, w / v.width, h / v.height].map(q => Math.round(q * 1000) / 1000)); } });
  return out;
};

$('aAuto').onclick = guard(async () => {
  const D = pdf, N = D.numPages, rs = RS.get(M.info.ruleset), scan = await scanned([pno, Math.ceil(N / 3), Math.ceil(N * 2 / 3)]);
  const r = await ask(`<h2>Cargar todo el PDF</h2><form><p style="margin:0">Busco las fichas de <b>${esc(rs.name)}</b> y te muestro la lista para revisar antes de crearlas.${rs.known === 'base' && !isCoc() ? ' <b>Todavía no tengo leído ese ruleset</b>: cargalo desde Rulesets para reconocer sus fichas.' : ''}</p>
    <div class="row"><label style="flex:1">Desde la página<input name="a" id="ca" type="number" min="1" max="${N}" value="1"></label><label style="flex:1">Hasta la página<input name="b" id="cb" type="number" min="1" max="${N}" value="${N}"></label></div>
    <div><label class="ck"><input type="checkbox" name="recs" id="c1" checked>Fichas del ruleset</label><label class="ck" style="margin-top:8px"><input type="checkbox" name="story" id="c2" checked>El resto del texto, como historia</label><label class="ck" style="margin-top:8px"><input type="checkbox" name="imgs" id="c3" ${scan > 1 ? '' : 'checked'}>Mapas e imágenes grandes</label></div>
    ${colsSel()}
    ${scan ? `${langSel()}<p class="dim" style="margin:0">Este PDF tiene páginas escaneadas: leo el texto de las imágenes acá mismo, sin subir nada. Si el libro es largo, poné solo las páginas que te interesan. Lo ya leído queda guardado.</p>` : ''}
    <label>Categoría<input name="cat" id="cc" list="cats" value="${esc(D.fname.replace(/\.pdf$/i, ''))}"></label>
    <div class="end"><button type="button" data-v="">Cancelar</button><button class="main">Analizar</button></div></form>`);
  if (!r) return; const a = Math.max(1, +r.a | 0), b = Math.min(N, +r.b | 0); if (b < a) return toast('El rango de páginas está al revés'); lastLang = r.lang || lastLang; lastCols = r.cols;

  const R = await readPages(a, b, { cols: lastCols, imgs: r.imgs, force: r.force }); if (!R) return; const { pp, imgs } = R; FG.stripMargins(pp);

  const S = r.recs ? AUTO.scan(pp, M.info.ruleset) : AUTO.scan(pp, M.info.ruleset, new Set()), st = r.story ? AUTO.stories(S.rest, S.body, S.V) : [];
  const im = pickFigs(imgs);
  if (!S.recs.length && !st.length && !im.length) return toast('No encontré texto ni imágenes en esas páginas', 7000);
  await review(S, st, im, r.cat.trim(), a);
});

/* lista para revisar: nada se crea hasta aceptar */
const review = async (S, st, im, cat, from) => {
  const D = pdf, have = {}, isIn = (t, n) => { have[t] ||= new Set(sample ? [] : FG.records(M, t).map(x => key(FG.nameOf(x)))); return have[t].has(key(n)); }, by = new Map(); for (const r of S.recs) (by.get(r.type) || by.set(r.type, []).get(r.type)).push(r); let k = 0; const all = [];
  const it = (o, sub, warn, on = true) => { const i = all.push({ o, on }) - 1; return `<div class="it${warn ? ' ver' : ''}${on ? '' : ' off'}"><input type="checkbox" data-i="${i}" ${on ? 'checked' : ''} aria-label="Crear ${esc(o.name)}"><input type="text" data-n="${i}" value="${esc(o.name)}" aria-label="Nombre"><small>${warn ? `<em>${esc(warn[0].toUpperCase() + warn.slice(1))}.</em> ` : ''}${sub}</small><span class="pg">pág. ${o.page}</span></div>`; };
  const grp = (t, l, h) => `<section data-g="${t}"><h3><input type="checkbox" data-all checked aria-label="Todas: ${esc(l)}">${esc(l)}<span></span></h3>${h}</section>`;
  let h = [...by].sort((x, y) => y[1].length - x[1].length).map(([t, rs]) => grp(t, FG.label(M, t), rs.map(r => { const dup = isIn(t, r.name); return it(r, esc(r.vals.slice(0, 8).map(([l, v]) => `${l} ${v}`).join(', ')) || 'Solo el nombre y el texto', [...r.warn, ...(dup ? ['ya está en el módulo'] : [])].join(', '), !dup); }).join(''))).join('');
  if (st.length) h += grp('encounter', 'Historia', st.map((s, i) => { s.o = i; const tx = s.body.map(b => b.text).join(' '); return it(Object.assign(s, { type: 'encounter' }), esc(tx.slice(0, 130)) + (tx.length > 130 ? '…' : ''), ''); }).join(''));
  const urlz = []; if (im.length) { busy(.2); for (const x of im) { x.type = 'image'; x.page = x.n; x.name = figName(x) + (!x.cap && im.filter(y => y.n === x.n).length > 1 ? ` (${im.filter(y => y.n === x.n).indexOf(x) + 1})` : ''); x.data = await shotAt(D, x.n, x.box); urlz.push(x.url = URL.createObjectURL(new Blob([x.data], { type: 'image/jpeg' }))); } busy(null); h += grp('image', 'Imágenes', im.map(x => it(x, `<img alt="" src="${x.url}">`, '')).join('')); }
  const nw = S.recs.filter(r => r.warn.length).length;
  const v = await ask(`<h2>Revisar antes de crear</h2><p>${S.recs.length ? `Encontré <b>${S.recs.length} ${S.recs.length === 1 ? 'ficha' : 'fichas'}</b>${nw ? `, ${nw} para mirar con cuidado` : ''}. ` : 'No encontré fichas de este ruleset. '}Corregí los nombres y destildá lo que no quieras.</p><div class="row"><label class="ck"><input type="checkbox" id="rvw">Ver solo las marcadas para revisar</label></div><div class="rv">${h}</div><div class="end" style="position:sticky;bottom:-4px;background:var(--ivory);padding:10px 0 2px"><button data-v="">Cancelar</button><button class="main" id="rvok" data-v="go"></button></div>`, d => {
    d.classList.add('wide'); const R = d.querySelector('.rv'), cnt = () => { let n = 0; R.querySelectorAll('section').forEach(s => { const c = [...s.querySelectorAll('[data-i]')], m = c.filter(x => x.checked).length; n += m; s.querySelector('h3 span').textContent = `${m} de ${c.length}`; const q = s.querySelector('[data-all]'); q.checked = m > 0; q.indeterminate = m > 0 && m < c.length; }); $('rvok').textContent = n === 1 ? 'Crear 1 entrada' : `Crear ${n} entradas`; $('rvok').disabled = !n; };
    R.onchange = e => { const t = e.target; if (t.matches('[data-all]')) t.closest('section').querySelectorAll('[data-i]').forEach(x => { x.checked = t.checked; all[x.dataset.i].on = t.checked; x.parentNode.classList.toggle('off', !t.checked); }); if (t.dataset.i) { all[t.dataset.i].on = t.checked; t.parentNode.classList.toggle('off', !t.checked); } if (t.dataset.n) all[t.dataset.n].o.name = t.value.trim() || all[t.dataset.n].o.name; cnt(); };
    d.querySelector('#rvw').onchange = e => R.querySelectorAll('.it').forEach(x => x.hidden = e.target.checked && !x.classList.contains('ver')); cnt(); });
  $('dlg').classList.remove('wide'); urlz.forEach(URL.revokeObjectURL); if (v !== 'go') return; let go = all.filter(x => x.on).map(x => x.o); leaveSample(); snap(); let n = 0, bad = 0, first = null; const sto = go.filter(o => o.type === 'encounter'), pics = sto.length ? go.filter(o => o.type === 'image') : []; go = go.filter(o => o.type !== 'encounter' && !pics.includes(o));
  for (const o of go) { try { let e; if (o.type === 'image') e = newImage(o.name, `${FG.safeFile(D.fname.replace(/\.pdf$/i, '')).slice(0, 30)}_p${o.n}.jpg`, o.data, cat); else e = AUTO.make(M, o, cat); first ||= [o.type, e.tagName]; n++; } catch (x) { console.error(x); bad++; } if (n % 25 === 0) { busy(n / go.length); await new Promise(r => setTimeout(r)); } }
  if (sto.length) { const f = await buildStories(sto, pics, cat, { num: 1, index: 1 }); first ||= ['encounter', f.tagName]; n += sto.length + pics.length; }
  busy(null); if (first) open(...first, false); tab('tree'); toast(`${n} ${n === 1 ? 'entrada creada' : 'entradas creadas'}${bad ? `, ${bad} no se pudieron crear` : ''}. Con «Deshacer» volvés atrás de una vez.`, 9000);
};

/* navegación, zoom y búsqueda */
$('pPrev').onclick = () => guard(go)(pno - 1); $('pNext').onclick = () => guard(go)(pno + 1); $('pNum').onchange = e => guard(go)(+e.target.value || pno);
const setZoom = z => { zoom = z; guard(render)(); }; $('zIn').onclick = () => setZoom(Math.min(5, scale * 1.25)); $('zOut').onclick = () => setZoom(Math.max(.3, scale / 1.25)); $('zFit').onclick = () => setZoom(0);
let rz; new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(() => pdf && !zoom && guard(render)(), 200); }).observe($('view'));
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); let qs = '';
const mark = () => { const q = plain(qs); divs.forEach((d, i) => d.classList.toggle('hit', !!q && plain(items[i]?.s || '').includes(q))); };
$('q').onkeydown = guard(async e => {
  if (e.key !== 'Enter' || !pdf) return; const q = plain($('q').value.trim()), again = q === plain(qs); qs = $('q').value.trim(); if (!q) return mark();
  for (let k = again ? 1 : 0; k <= pdf.numPages; k++) { const n = (pno - 1 + k) % pdf.numPages + 1; busy(k / pdf.numPages); const tc = await (await pdf.getPage(n)).getTextContent(); if (plain(tc.items.map(i => i.str || '').join(' ').replace(/\s+/g, ' ')).includes(q)) { busy(null); if (n !== pno) await go(n); else { mark(); if (again) toast('No aparece en otra página'); } $('page').querySelector('.hit')?.scrollIntoView({ block: 'center' }); return; } }
  busy(null); toast('No aparece en el PDF');
});
addEventListener('keydown', e => { if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable || $('dlg').open) return; if (pdf && e.key === 'PageDown') { e.preventDefault(); go(pno + 1); } if (pdf && e.key === 'PageUp') { e.preventDefault(); go(pno - 1); } if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); $('bUndo').click(); } if (e.key === 'Escape' && cropping) crop(false); });

/* ---------- arranque ---------- */
const example = () => {
  const m = FG.newModule('Ejemplo - El faro de Punta Gris'); m.info.category = 'Ejemplos';
  const n = FG.addNpc(m, 'El faro', { ...FG.emptyNpc('Tobías Ferro, farero'), text: 'Lleva treinta años en el faro y hace tres que no duerme de noche. Habla bajo, como si alguien escuchara.', ab: { strength: 65, constitution: 70, size: 60, dexterity: 45, intelligence: 60, appearance: 40, power: 35, education: 50, sanity: 28, luck: 40 }, hp: 13, mp: 7, db: '+1D4', build: 1, dodge: 22, type: 'Humano', skills: 'Escuchar 60%, \\nMecánica 55%, \\nNavegar 65%.', weapons: [{ name: 'Pelea', attack: 40, damage: '1d3+1d4' }, { name: 'Arpón', attack: 45, damage: '1d8+1d4' }], notes: 'Si lo presionan con Intimidar, apaga la luz.' });
  const s = FG.addStory(m, 'El faro', '01 - La luz que no gira', `<h>Llegada</h><p>El grupo desembarca al anochecer. La lámpara está encendida pero <b>no gira</b>: apunta fija a un punto del mar.</p><frame>El haz corta la niebla como una pared blanca. Donde termina, el agua está quieta.</frame><list><li>Descubrir: la nafta del motor alcanza, alguien lo trabó.</li><li>Escuchar: golpes parejos debajo de la escalera.</li></list><linklist>${FG.linkXml(m, 'npc', n)}</linklist>`);
  return [m, s];
};
(async () => {
  const [m, s] = example(); setModuleQuiet(m); cur = { type: 'encounter', id: s.tagName }; refresh(); draw(); tab(innerWidth <= 1080 ? 'reader' : 'reader');
  const sv = await get('rs'); if (sv) try { sv.layers.forEach(RS.put); for (const l of sv.learned) RS.teach(l.id, l.types); } catch (e) { console.error(e); }
  const g = await get('mod'); if (g?.xml) try {
    const x = FG.newModule(); x.db = FG.parse(g.xml); x.info = g.info; x.dbPath = g.dbPath || 'db.xml'; x.defRoot = g.def ? FG.parse(g.def).documentElement : null; x.files = new Map(await get('files') || []); x.mine = new Set(g.mine);
    if (!g.sample) { M = x; sample = false; cur = g.cur ? { type: g.cur[0], id: g.cur[1] } : null; dirtyFiles = false; refresh(); draw(); }
  } catch (e) { console.error(e); }
  const f = await get('pdf'); if (f) guard(loadPdf)(f, await get('pno') || 1, false);
})();
function setModuleQuiet(m) { M = m; M.mine = new Set(); sample = true; }
}
