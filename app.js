/* Oficina PDF: núcleo, interface e ferramentas de conversão para PDF. Tudo roda no navegador. */
{
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtSize = b => b < 1024 ? b + ' B' : b < 1048576 ? Math.round(b / 1024) + ' KB' : (b / 1048576).toFixed(1).replace('.', ',') + ' MB';
const ext = n => ((n.match(/\.([^.]+)$/) || [])[1] || '').toLowerCase();
const base = n => n.replace(/\.[^.]+$/, '') || 'arquivo';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const PAGES = { a4: [595.28, 841.89], letter: [612, 792] };
const IMG_EXT = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'avif', 'jfif'];

/* ---------- bibliotecas, carregadas só quando precisa ---------- */
const LIBS = {
  pdflib: 'lib/pdf-lib.min.js', pdfjs: 'lib/pdf.min.js', docxp: 'lib/docx-preview.js', exceljs: 'lib/exceljs.min.js',
  xlsx: 'lib/xlsx.full.min.js', jszip: 'lib/jszip.min.js', h2c: 'lib/html2canvas.min.js',
  pptxgen: 'lib/pptxgen.bundle.js', tesseract: 'lib/tesseract/tesseract.min.js', tesspor: 'lib/tesseract/por.traineddata.js'
};
const loaded = {};
function need(...names) {
  return Promise.all(names.map(n => loaded[n] || (loaded[n] = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = LIBS[n];
    s.onload = () => {
      if (n === 'pdfjs') window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
      res();
    };
    s.onerror = () => { delete loaded[n]; rej(new Error('Não consegui carregar a biblioteca ' + n + '. Verifique a conexão e recarregue a página.')); };
    document.head.appendChild(s);
  }))));
}

/* ---------- registro de ferramentas ---------- */
const GROUPS = ['Converter para PDF', 'Converter de PDF', 'Traduzir', 'Organizar', 'Editar e assinar', 'Segurança', 'Otimizar'];
const TOOLS = [], HANDLERS = {};
const OPTS = {
  page: { label: 'Tamanho da página', choices: [['a4', 'A4'], ['letter', 'Carta'], ['fit', 'Igual à imagem']] },
  orient: { label: 'Orientação', choices: [['auto', 'Automática'], ['p', 'Retrato'], ['l', 'Paisagem']] },
  margin: { label: 'Margem', choices: [['0', 'Sem margem'], ['18', 'Pequena'], ['42', 'Grande']], def: '18' },
  join: { label: 'Resultado', choices: [['one', 'Um PDF com tudo'], ['each', 'Um PDF por arquivo']] },
};
function register(tool) {
  if (tool.handler) HANDLERS[tool.kind = tool.kind || tool.id] = tool.handler;
  if (tool.options) Object.assign(OPTS, tool.options);
  const i = TOOLS.findIndex(t => t.id === tool.id);
  if (i >= 0) TOOLS[i] = tool; else TOOLS.push(tool);
}

const state = { tool: null, files: [], results: [], busy: false };

const P = {
  img: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-6-6-9 9"/>',
  doc: '<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6"/>',
  lines: '<path d="M9 13h7M9 17h7"/>',
  grid: '<path d="M9 11v9M6 15h12M6 11h12"/>',
  slide: '<rect x="8" y="11" width="8" height="6"/>',
  bars: '<path d="M9 18v-4M12.5 18v-7M16 18v-5"/>',
  arrow: '<path d="M12 9v8M8.5 13.5L12 17l3.5-3.5"/>',
};
const ICON = {
  imagens: P.img, word: P.doc + '<path d="M8.5 12l1.5 6 2-4 2 4 1.5-6"/>', excel: P.doc + P.grid, powerpoint: P.doc + P.slide, 'power-bi': '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 17v-4M12 17V8M16 17v-7"/>',
  varios: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  'pdf-word': P.doc + P.lines, 'pdf-excel': P.doc + P.grid, 'pdf-powerpoint': P.doc + P.slide, 'pdf-imagens': P.img, 'pdf-texto': P.doc + '<path d="M9 12h6M12 12v6"/>',
  juntar: '<path d="M8 3v6a4 4 0 004 4 4 4 0 014 4v4M16 3v6a4 4 0 01-4 4"/>', organizar: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
  dividir: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.1 8.1L20 20M8.1 15.9L20 4"/>', girar: '<path d="M21 12a9 9 0 11-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  recortar: '<path d="M6 2v16h16"/><path d="M2 6h16v16"/>', editar: '<path d="M4 20h4L19 9l-4-4L4 16z"/>', assinar: '<path d="M3 17c3-6 5-9 7-9s-1 8 1 8 3-5 5-5 1 4 3 4h2"/><path d="M3 21h18"/>',
  formulario: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h4"/>', 'marca-dagua': '<path d="M12 3s6 7 6 11a6 6 0 01-12 0c0-4 6-11 6-11z"/>', numerar: '<path d="M4 9h16M4 15h16M10 3L8 21M16 3l-2 18"/>',
  traduzir: '<path d="M4 5h8M8 3v2M5.5 5c.8 3 2.8 5.3 5.5 6.5M10.5 5c-.8 3-3 5.7-6.5 7"/><path d="M13 21l4-9 4 9M14.5 17.5h5"/>',
  proteger: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>', desbloquear: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 017.7-1.5"/>',
  comprimir: '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>', ocr: '<path d="M3 7V4h3M18 4h3v3M21 17v3h-3M6 20H3v-3"/><path d="M8 9h8M8 12h8M8 15h5"/>', metadados: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
};
const icon = id => `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[id] || P.doc}</svg>`;
function home() {
  state.cleanup?.(); state.cleanup = null; state.tool = null;
  document.body.classList.add('home');
  document.querySelectorAll('#tools a').forEach(a => a.removeAttribute('aria-current'));
  document.title = 'Oficina PDF';
  $('#ws').innerHTML = GROUPS.map(g => [g, TOOLS.filter(t => t.group === g)]).filter(([, l]) => l.length).map(([g, l]) =>
    `<section class="grp"><h2>${g}</h2><div class="cards">${l.map(t => `<a class="card" href="#${t.id}">${icon(t.id)}<span>${t.name}</span></a>`).join('')}</div></section>`).join('');
}

/* ---------- interface ---------- */
function renderNav() {
  const sorted = GROUPS.map(g => [g, TOOLS.filter(t => t.group === g)]).filter(([, l]) => l.length);
  $('#tools').innerHTML = `
    <label class="find"><span class="sr">Buscar ferramenta</span><input id="find" type="search" placeholder="Buscar ferramenta" autocomplete="off"></label>
    <label class="pickmob"><span class="sr">Ferramenta</span><select id="toolsel">${sorted.map(([g, l]) =>
      `<optgroup label="${g}">${l.map(t => `<option value="${t.id}">${t.name}</option>`).join('')}</optgroup>`).join('')}</select></label>
    ${sorted.map(([g, l]) => `<section><h2>${g}</h2><ul>${l.map(t =>
      `<li><a href="#${t.id}" data-id="${t.id}" data-k="${esc((t.name + ' ' + (t.keys || '') + ' ' + g).toLowerCase())}">${t.name}</a></li>`).join('')}</ul></section>`).join('')}
    <p class="none" hidden>Nenhuma ferramenta com esse nome.</p>`;
  const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  $('#find').addEventListener('input', e => {
    const q = norm(e.target.value.trim());
    let any = 0;
    document.querySelectorAll('#tools section').forEach(s => {
      let n = 0;
      s.querySelectorAll('li').forEach(li => { const ok = !q || norm(li.firstChild.dataset.k).includes(q); li.hidden = !ok; n += ok; });
      s.hidden = !n; any += n;
    });
    $('#tools .none').hidden = !!any;
  });
  $('#find').addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const a = [...document.querySelectorAll('#tools li:not([hidden]) a')][0];
    if (a) { location.hash = a.dataset.id; a.focus(); }
  });
  $('#toolsel').addEventListener('change', e => { location.hash = e.target.value; });
}

function optHTML(key) {
  const o = OPTS[key], id = 'o-' + key;
  const hint = o.hint ? `<small>${o.hint}</small>` : '';
  if (o.type === 'check') return `<label class="chk" for="${id}"><input id="${id}" type="checkbox"${o.def ? ' checked' : ''}> <span>${o.label}${hint}</span></label>`;
  if (o.type) {
    const lim = o.type === 'number' ? ` min="${o.min}" max="${o.max}" step="${o.step || 1}" inputmode="decimal"` : '';
    const ph = o.ph ? ` placeholder="${esc(o.ph)}"` : '';
    const ac = o.type === 'password' ? ' autocomplete="new-password"' : '';
    return `<label for="${id}">${o.label}<input id="${id}" type="${o.type}" value="${esc(o.def ?? '')}"${lim}${ph}${ac}>${hint}</label>`;
  }
  return `<label for="${id}">${o.label}<select id="${id}">${o.choices.map(([v, l]) =>
    `<option value="${v}"${v === o.def ? ' selected' : ''}>${l}</option>`).join('')}</select>${hint}</label>`;
}
const opt = key => {
  const e = $('#o-' + key);
  if (e) return e.type === 'checkbox' ? e.checked : e.value;
  const o = OPTS[key];
  return o.type === 'check' ? !!o.def : (o.def ?? o.choices?.[0][0]);
};

function dropHTML(t, multi = true) {
  const exts = t.exts.filter(e => !['jfif', 'avif', 'doc', 'ppt', 'pbix', 'pbit', 'xlsm'].includes(e));
  return `<label class="drop" id="drop">
      <input type="file" id="file-in"${multi ? ' multiple' : ''} accept="${t.accept}">
      <span class="pick">Escolher</span>
      <span>ou solte aqui · ${exts.slice(0, 8).map(e => e.toUpperCase()).join(' ')}${exts.length > 8 ? ' …' : ''}</span>
    </label>`;
}
function bindDrop(cb) {
  const drop = $('#drop'), inp = $('#file-in');
  if (!drop) return;
  inp.addEventListener('change', () => { cb([...inp.files]); inp.value = ''; });
  for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); });
  for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); if (e.dataTransfer?.files?.length) cb([...e.dataTransfer.files]); });
}

function selectTool(id) {
  if (state.busy) { toast('Aguarde terminar.'); return; }
  const t = TOOLS.find(x => x.id === id);
  if (!t) return home();
  document.body.classList.remove('home');
  state.cleanup?.(); state.cleanup = null;
  state.tool = t; state.files = []; state.results = []; state.extra = {};
  document.querySelectorAll('#tools a').forEach(a => a.dataset.id === t.id ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const sel = $('#toolsel'); if (sel) sel.value = t.id;
  document.title = t.name + ' · Oficina PDF';
  const head = `<div class="wshead"><a class="back" href="#inicio">&#8249; Início</a><h2>${icon(t.id)}${t.name}</h2></div>${t.note ? `<div class="note">${t.note}</div>` : ''}`;
  const ws = $('#ws');
  if (t.mount) { ws.innerHTML = head + '<div id="custom"></div>'; t.mount($('#custom'), t); return; }
  ws.innerHTML = `${head}
    ${dropHTML(t, !t.single)}
    <ul id="files" class="files"></ul>
    <div id="extra"></div>
    ${t.opts?.length ? `<div class="opts">${t.opts.map(optHTML).join('')}</div>` : ''}
    <div class="act">
      <button id="go" class="primary" disabled>${t.btn}</button>
      <button id="clear" class="ghost" hidden>Limpar</button>
      <span id="status" class="status"></span>
    </div>
    <div class="bar" id="bar"><i id="prog"></i></div>
    <div id="results" class="results"></div>`;
  bindDrop(addFiles);
  $('#go').addEventListener('click', run);
  $('#clear').addEventListener('click', () => selectTool(t.id));
  t.init?.();
}

function accepts(f, t = state.tool) {
  const e = ext(f.name);
  return t.exts.includes(e) || (t.accept.includes('image/*') && f.type.startsWith('image/'));
}

async function addFiles(list) {
  if (state.busy) return;
  const t = state.tool, all = [...list], ok = all.filter(f => accepts(f));
  if (all.length - ok.length) toast(`${all.length - ok.length} ignorado(s): formato não aceito`);
  if (!ok.length) return;
  state.results = []; $('#results') && ($('#results').innerHTML = '');
  if (t.single) state.files = [ok[0]];
  else state.files.push(...ok);
  renderFiles();
  try { await t.onFiles?.(state.files); } catch (e) { toast(e.message || String(e)); }
}

function tagOf(f) {
  const e = ext(f.name);
  if (IMG_EXT.includes(e) || f.type.startsWith('image/')) return 'IMG';
  return e.toUpperCase() || 'ARQ';
}

function renderFiles() {
  const ul = $('#files'), n = state.files.length;
  if (!ul) return;
  ul.innerHTML = state.files.map((f, i) => `<li>
    <span class="tag">${esc(tagOf(f))}</span>
    <span class="nm" title="${esc(f.name)}">${esc(f.name)}<span class="sz">${fmtSize(f.size)}</span>${f._err ? `<span class="err">${esc(f._err)}</span>` : ''}</span>
    <span class="ctl">${n > 1 ? `
      <button class="icon" data-mv="-1" data-i="${i}" aria-label="Subir" ${i === 0 ? 'disabled' : ''}>&#8593;</button>
      <button class="icon" data-mv="1" data-i="${i}" aria-label="Descer" ${i === n - 1 ? 'disabled' : ''}>&#8595;</button>` : ''}
      <button class="icon" data-rm="${i}" aria-label="Remover">&#215;</button>
    </span></li>`).join('');
  ul.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => {
    const i = +b.dataset.i, j = i + +b.dataset.mv;
    [state.files[i], state.files[j]] = [state.files[j], state.files[i]];
    renderFiles();
  });
  ul.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => {
    state.files.splice(+b.dataset.rm, 1); renderFiles();
    if (!state.files.length) state.tool.onClear?.();
  });
  $('#go').disabled = !n;
  $('#clear').hidden = !n;
  setStatus(n > 1 ? `${n} arquivos` : '');
}

function setStatus(s) { const e = $('#status'); if (e) e.textContent = s; }
function progress(p) {
  const bar = $('#bar'); if (!bar) return;
  bar.classList.toggle('on', p != null);
  $('#prog').style.width = ((p || 0) * 100).toFixed(1) + '%';
}
let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 5000);
}

/* ---------- salvar arquivos ---------- */
let dlP = null;
function getDl() {
  if (!window.claude?.use) return Promise.resolve(null);
  return dlP || (dlP = Promise.resolve(window.claude.use('downloads')).catch(() => null));
}
async function save(blob, name) {
  const d = await getDl();
  if (d) {
    try { await d.save({ filename: name, data: blob }); return; }
    catch (e) {
      if (e?.code === 'declined') return;
      if (e?.code === 'host_unavailable') return toast('Este app não consegue salvar arquivos. Abra a página num navegador ou computador.');
      if (e?.code === 'rate_limited') return toast('Espere um instante e tente de novo.');
      if (e?.code === 'rejected_extension') return toast('Este tipo de arquivo não pode ser baixado aqui.');
      if (!['unavailable', 'not_granted', 'capability_disabled', 'capability_removed'].includes(e?.code)) return toast('Não foi possível salvar: ' + (e?.message || e));
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

function uniq(name, used) {
  let n = name, k = 2;
  while (used.has(n)) n = base(name) + ` (${k++}).` + ext(name);
  used.add(n); return n;
}

function renderResults(errors = [], box = $('#results')) {
  const r = state.results;
  if (!box) return;
  let h = '';
  if (r.length) {
    
    if (r.length > 1) h += `<div class="res"><span class="th zip">ZIP</span><span class="nm">Tudo (.zip)<small>${r.length} arquivos</small></span><button data-zip>Baixar tudo</button></div>`;
    h += r.map((x, i) => `<div class="res"><span class="th" data-th="${i}">${esc(ext(x.name).toUpperCase())}</span><span class="nm" title="${esc(x.name)}">${esc(x.name)}<small>${fmtSize(x.blob.size)}${x.info ? ' · ' + esc(x.info) : ''}</small></span><button data-dl="${i}">Baixar</button></div>`).join('');
  }
  if (errors.length) h += `<ul class="errs">${errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`;
  box.innerHTML = h;
  box.querySelectorAll('[data-dl]').forEach(b => b.onclick = () => save(r[+b.dataset.dl].blob, r[+b.dataset.dl].name));
  const z = box.querySelector('[data-zip]');
  if (z) z.onclick = async () => {
    z.disabled = true; z.textContent = 'Compactando…';
    try {
      await need('jszip');
      const zip = new JSZip(), used = new Set();
      for (const x of r) zip.file(uniq(x.name, used), x.blob);
      await save(await zip.generateAsync({ type: 'blob' }), state.tool.zipName || 'arquivos.zip');
    } catch (e) { toast(e.message || String(e)); }
    z.disabled = false; z.textContent = 'Baixar tudo';
  };
  if (r.length) box.querySelector('button')?.focus({ preventScroll: true });
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  thumbs(box, r);
}

/* miniaturas dos resultados */
async function thumbs(box, r) {
  const slots = [...box.querySelectorAll('[data-th]')].slice(0, 24);
  for (const s of slots) {
    const x = r[+s.dataset.th];
    if (!x) continue;
    try {
      let url;
      if (/^image\//.test(x.blob.type) || /\.(png|jpe?g)$/i.test(x.name)) url = URL.createObjectURL(x.blob);
      else if (/\.pdf$/i.test(x.name)) {
        await need('pdfjs');
        const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await x.blob.arrayBuffer()), password: x.password }).promise;
        const pg = await pdf.getPage(1), v = pg.getViewport({ scale: 1 });
        const c = await renderPage(pg, 96 / Math.max(v.width, v.height));
        url = c.toDataURL('image/jpeg', 0.75);
        pdf.destroy();
      } else continue;
      if (!s.isConnected) return;
      s.textContent = '';
      s.classList.add('img');
      const img = new Image(); img.src = url; img.alt = ''; s.appendChild(img);
    } catch { /* sem miniatura */ }
  }
}

/* ---------- executar ---------- */
async function run() {
  if (state.busy) return;
  const t = state.tool;
  state.busy = true; state.results = [];
  $('#go').disabled = true; $('#clear').disabled = true;
  $('#results').innerHTML = '';
  progress(0);
  const errors = [];
  try {
    await need('pdflib');
    await HANDLERS[t.kind](errors);
  } catch (e) {
    console.error(e);
    errors.push(e.message || String(e));
  }
  progress(null);
  state.busy = false;
  $('#go').disabled = false; $('#clear').disabled = false;
  if (t.afterRun) t.afterRun(); else renderFiles();
  setStatus(state.results.length ? 'Pronto' : '');
  renderResults(errors);
}

const pdfBlob = async (doc, o) => new Blob([await doc.save(o)], { type: 'application/pdf' });
class PdfPasswordError extends Error {}
async function loadPdf(f, password) {
  const bytes = f instanceof Uint8Array ? f : new Uint8Array(await f.arrayBuffer());
  const name = f.name || 'PDF';
  try {
    return await PDFLib.PDFDocument.load(bytes, { password: password ?? '', updateMetadata: false });
  } catch (e) {
    if (password == null || password === '') {
      let enc = false;
      try { enc = (await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true })).isEncrypted; } catch { /* */ }
      if (enc) throw new PdfPasswordError(`${name}: este PDF tem senha. Use a ferramenta Desbloquear PDF primeiro.`);
    } else if (/password|senha|decrypt/i.test(e.message || '')) throw new PdfPasswordError('Senha incorreta.');
    throw new Error(`${name}: não consegui abrir este PDF (pode estar corrompido).`);
  }
}
async function pdfjsDoc(f, password) {
  await need('pdfjs');
  const data = f instanceof Uint8Array ? f.slice() : new Uint8Array(await f.arrayBuffer());
  try { return await pdfjsLib.getDocument({ data, password, isEvalSupported: false }).promise; }
  catch (e) {
    if (e?.name === 'PasswordException') throw new PdfPasswordError(`${f.name || 'PDF'}: este PDF tem senha. Use a ferramenta Desbloquear PDF primeiro.`);
    throw new Error(`${f.name || 'PDF'}: não consegui abrir este PDF (pode estar corrompido).`);
  }
}

function parseRanges(s, n) {
  const out = [];
  for (const part of String(s).split(/[,;]+/).map(x => x.trim()).filter(Boolean)) {
    let a, b, m;
    if ((m = part.match(/^(\d*)\s*-\s*(\d*)$/)) && (m[1] || m[2])) { a = m[1] ? +m[1] : 1; b = m[2] ? +m[2] : n; }
    else if (/^\d+$/.test(part)) a = b = +part;
    else throw new Error(`não entendi "${part}". Use algo como 1-3, 5, 8-10.`);
    if (a > b) [a, b] = [b, a];
    if (a < 1 || b > n) throw new Error(`o intervalo "${part}" passa do total de ${n} páginas.`);
    out.push([a, b]);
  }
  if (!out.length) throw new Error('diga quais páginas quer, por exemplo 1-3, 5.');
  return out;
}
/* páginas escolhidas por um seletor "todas | ímpares | pares | intervalo" (índices a partir de 0) */
function pickPages(which, rangesText, n) {
  if (which === 'odd') return range(1, n).filter(i => i % 2).map(i => i - 1);
  if (which === 'even') return range(1, n).filter(i => !(i % 2)).map(i => i - 1);
  if (which === 'ranges') return [...new Set(parseRanges(rangesText, n).flatMap(([a, b]) => range(a, b)))].map(i => i - 1);
  return range(0, n - 1);
}

/* ---------- renderização com PDF.js ---------- */
async function renderPage(page, scale, opts = {}) {
  const vp = page.getViewport({ scale });
  const c = document.createElement('canvas');
  c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp, annotationMode: opts.forms ? 2 : 1 }).promise;
  return c;
}
async function canvasBytes(c, mime = 'image/jpeg', q = 0.9) {
  const b = await new Promise((res, rej) => c.toBlob(x => x ? res(x) : rej(new Error('Página grande demais para desenhar.')), mime, q));
  return new Uint8Array(await b.arrayBuffer());
}

/* ---------- conversões para PDF ---------- */
async function appendFile(doc, f, o, sub) {
  const e = ext(f.name);
  if (f.type.startsWith('image/') || IMG_EXT.includes(e)) return appendImage(doc, f, o);
  if (e === 'pdf') {
    const src = await loadPdf(f);
    (await doc.copyPages(src, src.getPageIndices())).forEach(p => doc.addPage(p));
    return;
  }
  if (e === 'docx') return appendWord(doc, f, o, sub);
  if (['xlsx', 'xls', 'xlsm', 'ods', 'csv'].includes(e)) return appendExcel(doc, f, o, sub);
  if (e === 'pptx') return appendPptx(doc, f, sub);
  if (['txt', 'md'].includes(e)) return appendText(doc, f, o, sub);
  if (e === 'doc') throw new Error('o formato .doc antigo não é suportado. Abra no Word e use Salvar como › .docx.');
  if (e === 'ppt') throw new Error('o formato .ppt antigo não é suportado. Abra no PowerPoint e use Salvar como › .pptx.');
  if (e === 'pbix' || e === 'pbit') throw new Error('arquivos do Power BI só abrem no Power BI. Exporte para PDF por lá (Arquivo › Exportar › PDF) ou use capturas de tela.');
  throw new Error('formato não suportado.');
}

function pageSize(o, landscape) {
  const [a, b] = PAGES[o.page] || PAGES.a4;
  return landscape ? [b, a] : [a, b];
}

async function appendImage(doc, f, o) {
  const url = URL.createObjectURL(f);
  try {
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch { throw new Error('não consegui abrir esta imagem. Formatos aceitos: JPG, PNG, WEBP, GIF, BMP.'); }
    const iw = img.naturalWidth || 1000, ih = img.naturalHeight || 1000;
    const k = Math.min(1, 5000 / Math.max(iw, ih));
    const c = document.createElement('canvas');
    c.width = Math.round(iw * k); c.height = Math.round(ih * k);
    const ctx = c.getContext('2d');
    const lossless = /png|gif|webp|bmp|svg/.test(f.type) || ['png', 'gif', 'webp', 'bmp', 'svg'].includes(ext(f.name));
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const image = lossless && f.size < 8e6
      ? await doc.embedPng(await canvasBytes(c, 'image/png'))
      : await doc.embedJpg(await canvasBytes(c, 'image/jpeg', 0.92));
    c.width = c.height = 0;
    const land = o.orient === 'l' || (o.orient === 'auto' && iw > ih);
    const m = o.margin || 0;
    let W, H;
    if (o.page === 'fit') { W = iw * 0.75 + 2 * m; H = ih * 0.75 + 2 * m; }
    else [W, H] = pageSize(o, land);
    const s = Math.min((W - 2 * m) / iw, (H - 2 * m) / ih), w = iw * s, h = ih * s;
    doc.addPage([W, H]).drawImage(image, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
  } finally { URL.revokeObjectURL(url); }
}

async function addCanvasPage(doc, c, W, H) {
  const img = await doc.embedJpg(await canvasBytes(c, 'image/jpeg', 0.9));
  doc.addPage([W, H]).drawImage(img, { x: 0, y: 0, width: W, height: H });
}

async function waitImages(el) {
  await Promise.all([...el.querySelectorAll('img')].map(i => i.complete ? 0 : i.decode().catch(() => 0)));
  if (document.fonts?.ready) await document.fonts.ready;
}

/* Desenha um bloco de HTML em páginas, quebrando entre parágrafos, linhas de tabela etc. */
async function htmlToPages(doc, el, o, sub, sel) {
  await need('h2c');
  const host = $('#render-host');
  const PT = 96 / 72, m = (o.margin ?? 54) * PT;
  const [pw0] = pageSize(o, false);
  el.style.width = 'max-content';
  el.style.minWidth = (pw0 * PT - 2 * m) + 'px';
  el.style.maxWidth = o.wrap ? (pw0 * PT - 2 * m) + 'px' : 'none';
  host.appendChild(el);
  try {
    await waitImages(el);
    const land = o.orient === 'l' || (o.orient === 'auto' && el.scrollWidth > pw0 * PT - 2 * m + 2);
    const [W, H] = pageSize(o, land);
    const cw = W * PT - 2 * m, ch = H * PT - 2 * m;
    el.style.minWidth = cw + 'px';
    if (o.wrap) el.style.maxWidth = cw + 'px';
    const fullW = Math.max(cw, el.scrollWidth), s = Math.min(1, cw / fullW), ph = ch / s;
    const r0 = el.getBoundingClientRect();
    const blocks = [...el.querySelectorAll(sel)].map(b => { const r = b.getBoundingClientRect(); return [r.top - r0.top, r.bottom - r0.top]; });
    const total = el.scrollHeight, cuts = [];
    let start = 0;
    while (start < total - 1) {
      let end = start + ph;
      if (end >= total) end = total;
      else {
        let best = 0;
        for (const [t, b] of blocks) if (t < end && b > end && t > start + 24 && t > best) best = t;
        if (best) end = best;
      }
      cuts.push([start, end]);
      start = end;
    }
    const SC = 2;
    let font = null;
    for (let i = 0; i < cuts.length; i++) {
      const [a, b] = cuts[i];
      const shot = await html2canvas(el, {
        scale: SC, backgroundColor: '#ffffff', logging: false, useCORS: true,
        x: 0, y: a, width: fullW, height: Math.ceil(b - a),
        windowWidth: Math.max(document.documentElement.clientWidth, fullW + 100)
      });
      const pc = document.createElement('canvas');
      pc.width = Math.round(W * PT * SC); pc.height = Math.round(H * PT * SC);
      const ctx = pc.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, pc.width, pc.height);
      ctx.drawImage(shot, m * SC, m * SC, shot.width * s, shot.height * s);
      await addCanvasPage(doc, pc, W, H);
      shot.width = shot.height = pc.width = pc.height = 0;
      if (o.text !== false) textLayer(doc.getPage(doc.getPageCount() - 1), el, font || (font = await doc.embedFont(PDFLib.StandardFonts.Helvetica)), H, { s, ox: m, oy: m, a, b });
      sub?.((i + 1) / cuts.length);
    }
  } finally { el.remove(); }
}


/* Word: o docx-preview desenha o documento com fontes, cores, tabelas, imagens,
   cabeçalho e rodapé; cada página vira imagem com uma camada de texto invisível. */
const BULLETS = { '\uF0B7': '•', '\uF0A7': '▪', '\uF0D8': '➢', '\uF0FC': '✓', '\uF076': '❖', '\uF0A8': '□', '\uF06E': '■', '\uF0E0': '➔', '\uF0B2': '○' };
async function appendWord(doc, f, o, sub) {
  await need('jszip', 'h2c', 'pdflib');
  await need('docxp');
  const buf = await f.arrayBuffer();
  const OPT = {
    inWrapper: false, breakPages: true, ignoreLastRenderedPageBreak: true, experimental: true,
    renderHeaders: true, renderFooters: true, renderFootnotes: true, renderEndnotes: true, useBase64URL: false
  };
  const host = $('#render-host');
  const st = document.createElement('div'), box = document.createElement('div');
  box.className = 'r-docx';
  host.append(st, box);
  const blobs = new Set();
  const freeBlobs = keep => box.querySelectorAll('img').forEach(i => { if (i.src.startsWith('blob:') && !keep) URL.revokeObjectURL(i.src); });
  try {
    /* O .docx não diz onde cada página termina: desenha, acha o que passou da folha,
       insere uma quebra de página ali e desenha de novo, até tudo caber. */
    let plan = [];
    const key = b => b.i * 1e6 + (b.r || 0);
    for (let it = 0; it < 400; it++) {
      let d;
      try { d = await docx.parseAsync(buf, OPT); } catch { throw new Error('não consegui ler este .docx. Ele pode estar corrompido ou protegido por senha.'); }
      const starts = prepDocx(d, plan);
      const pn = d.documentPart.body.props?.pageNumber?.start, pn0 = pn != null && Number.isFinite(+pn) ? +pn : 1;
      const nodes = await docx.renderDocument(d, OPT);
      freeBlobs(false);
      st.replaceChildren(...nodes.filter(n => n.nodeName === 'STYLE'));
      box.replaceChildren(...nodes.filter(n => n.nodeName !== 'STYLE'));
      for (const el of st.querySelectorAll('style'))
        el.textContent = el.textContent.replace(/[\uF020-\uF0FF]/g, c => BULLETS[c] || '•').replace(/font-family: ?(Symbol|Wingdings)[^;]*;/g, '');
      const secs = box.querySelectorAll(':scope > section.docx');
      secs.forEach((sec, k) => {
        if (sec.style.minHeight) sec.style.height = sec.style.minHeight;
        sec.querySelectorAll('.of-fld-page').forEach(e => { e.textContent = k + pn0; });
        sec.querySelectorAll('.of-fld-pages').forEach(e => { e.textContent = secs.length; });
      });
      window.__docxApplyTabs?.();
      window.__docxApplyTabs = null;
      const add = docxBreaks(box, starts);
      if (!add.length) break;
      /* as quebras depois desta foram planejadas com o conteúdo antigo: refaz */
      plan = plan.filter(b => key(b) < key(add[0]));
      plan.push(...add);
      setStatus(`${f.name}: montando as páginas`);
    }
    await waitImages(box);
    const pages = [...box.querySelectorAll(':scope > section.docx')];
    if (!pages.length) throw new Error('o documento está vazio.');
    const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
    for (let i = 0; i < pages.length; i++) {
      const sec = pages[i], w = sec.offsetWidth, h = sec.offsetHeight, W = w * 0.75, H = h * 0.75;
      const shot = await html2canvas(sec, {
        scale: 2, backgroundColor: '#ffffff', logging: false, useCORS: true,
        windowWidth: Math.max(document.documentElement.clientWidth, w + 100)
      });
      await addCanvasPage(doc, shot, W, H);
      shot.width = shot.height = 0;
      textLayer(doc.getPage(doc.getPageCount() - 1), sec, font, H);
      sub?.((i + 1) / pages.length);
    }
  } finally { freeBlobs(false); box.remove(); st.remove(); }
}

/* Campos PAGE e NUMPAGES: o docx-preview não calcula; troca por marcadores preenchidos depois. */
function docxFields(root) {
  const kind = t => /^\s*PAGE\b/i.test(t || '') ? 'page' : /^\s*(NUMPAGES|SECTIONPAGES)\b/i.test(t || '') ? 'pages' : null;
  const mark = (k, r) => ({ type: 'run', cssStyle: r?.cssStyle, verticalAlign: r?.verticalAlign, className: 'of-fld-' + k, children: [{ type: 'text', text: '0' }] });
  const para = p => {
    let st = null;
    const out = [];
    for (const r of p.children) {
      if (r?.type === 'simpleField') { const k = kind(r.instruction); out.push(k ? mark(k) : r); continue; }
      if (r?.type !== 'run' || !r.children) { if (!st?.skip) out.push(r); continue; }
      if (r.fieldRun) {
        for (const c of r.children) {
          if (c.type === 'complexField' && c.charType === 'begin') st = { instr: '' };
          else if (c.type === 'instruction' && st) st.instr += c.text || '';
          else if (c.type === 'complexField' && c.charType === 'separate' && st) { if (kind(st.instr)) { out.push(mark(kind(st.instr), r)); st.skip = true; } }
          else if (c.type === 'complexField' && c.charType === 'end') { if (st && !st.skip && kind(st.instr)) out.push(mark(kind(st.instr), r)); st = null; }
        }
        out.push(r);
        continue;
      }
      if (!st?.skip) out.push(r);
    }
    p.children = out;
  };
  const walk = e => {
    if (!e || typeof e !== 'object' || !Array.isArray(e.children)) return;
    if (e.type === 'paragraph') para(e);
    e.children.forEach(walk);
  };
  walk(root);
}

/* Marca cada bloco do corpo (ofb<i>) e aplica as quebras planejadas. Devolve os blocos que abrem seção. */
function prepDocx(d, plan) {
  for (const part of d.parts || []) if (part.rootElement) docxFields(part.rootElement);
  for (const part of [d.footnotesPart, d.endnotesPart]) for (const n of part?.notes || []) docxFields(n);
  docxFields(d.documentPart.body);
  const body = d.documentPart.body.children;
  const starts = new Set([0]);
  body.forEach((e, i) => {
    e.className = [e.className, 'ofb', 'ofb' + i].filter(Boolean).join(' ');
    if (e.sectionProps) starts.add(i + 1);
  });
  const brk = () => ({ type: 'paragraph', children: [{ type: 'run', children: [{ type: 'break', break: 'page' }] }], cssStyle: { display: 'none' } });
  const byEl = {};
  for (const b of plan) (byEl[b.i] ??= []).push(b.r ?? 0);
  for (const i of Object.keys(byEl).map(Number).sort((x, y) => y - x)) {
    const e = body[i], cuts = [...new Set(byEl[i])].sort((x, y) => x - y);
    if (!e) continue;
    const ins = [];
    if (cuts[0] === 0) ins.push(brk());
    const rc = cuts.filter(c => c > 0);
    if (e.type === 'table' && rc.length) {
      const rows = e.children, hdr = [];
      for (const r of rows) { if (r.isHeader) hdr.push(r); else break; }
      const bounds = [0, ...rc, rows.length];
      for (let k = 0; k < bounds.length - 1; k++) {
        const part = rows.slice(bounds[k], bounds[k + 1]);
        const h = k ? hdr.filter(x => !part.includes(x)) : [];
        if (k) ins.push(brk());
        ins.push({ ...e, children: [...h.map(x => ({ ...x })), ...part], className: `${e.className} ofr${bounds[k]} ofh${h.length}` });
      }
    } else ins.push(e);
    body.splice(i, 1, ...ins);
  }
  return starts;
}

/* Acha a primeira página que passou da folha e devolve onde quebrar. */
function docxBreaks(box, starts) {
  const idx = el => { const m = / ofb(\d+)\b/.exec(' ' + el.className); return m ? +m[1] : null; };
  for (const pg of box.querySelectorAll(':scope > section.docx')) {
    const art = pg.querySelector(':scope > article');
    if (!art) continue;
    const ar = art.getBoundingClientRect(), cap = art.clientHeight;
    const kids = [...art.children].filter(c => c.getClientRects().length);
    if (!kids.some(c => c.getBoundingClientRect().bottom > ar.bottom + 1)) continue;
    /* página que abre seção: só uma quebra (o cabeçalho das próximas muda); nas outras, preenche de uma vez */
    const single = starts.has(idx(kids[0]));
    const out = [];
    let top = ar.top, n = 0;
    for (const c of kids) {
      const r = c.getBoundingClientRect(), i = idx(c);
      if (r.bottom - top <= cap + 1) { n++; continue; }
      if (c.tagName === 'TABLE' && c.rows.length > 1 && i != null) {
        const off = +(/\bofr(\d+)/.exec(c.className)?.[1] || 0), hd = +(/\bofh(\d+)/.exec(c.className)?.[1] || 0);
        const rows = [...c.rows];
        for (let k = 0; k < rows.length; k++) {
          const rb = rows[k].getBoundingClientRect();
          if (rb.bottom - top <= cap + 1 || !n || k <= hd && k === 0) { n++; continue; }
          if (k <= hd) { n++; continue; }
          out.push(k === hd && !off ? { i } : { i, r: off + k - hd });
          top = rb.top; n = 1;
          if (single) return out;
        }
        continue;
      }
      if (!n || i == null) { n++; continue; }
      out.push({ i });
      top = r.top; n = 1;
      if (single) return out;
    }
    if (out.length) return out;
  }
  return [];
}

/* Texto invisível sobre a imagem da página: permite selecionar e pesquisar. */
function textLayer(pg, root, font, H, t = {}) {
  const r0 = root.getBoundingClientRect(), k = 0.75, ok = {}, range = document.createRange();
  const sc = t.s || 1, ox = t.ox || 0, oy = t.oy || 0, a = t.a ?? 0, b = t.b ?? r0.height;
  const safe = s => [...s].filter(c => ok[c] ?? (ok[c] = (() => { try { font.encodeText(c); return true; } catch { return false; } })())).join('');
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    const re = /\S+/g;
    for (let m; (m = re.exec(n.data));) {
      range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
      const r = range.getClientRects()[0];
      if (!r || r.width < 1) continue;
      const top = r.top - r0.top, mid = top + r.height / 2;
      if (mid < a || mid >= b) continue;
      const s = safe(m[0]);
      if (!s) continue;
      const w = r.width * sc * k, hgt = r.height * sc * k;
      const size = Math.min(300, Math.max(1, w / Math.max(0.1, font.widthOfTextAtSize(s, 1))));
      const x = (ox + (r.left - r0.left) * sc) * k, y = H - (oy + (top + r.height - a) * sc) * k + hgt * 0.22;
      try { pg.drawText(s, { x, y, size, font, opacity: 0 }); } catch { }
    }
  }
}

function trimSheet(ws) {
  let mr = -1, mc = -1;
  for (const k in ws) {
    if (k[0] === '!') continue;
    const c = ws[k];
    if (c == null || ((c.v === '' || c.v == null) && !c.f)) continue;
    const a = XLSX.utils.decode_cell(k);
    if (a.r > mr) mr = a.r;
    if (a.c > mc) mc = a.c;
    if (c.t === 'n' && (!c.z || c.z === 'General') && typeof c.v === 'number' && !Number.isInteger(c.v))
      c.w = c.v.toLocaleString('pt-BR', { maximumSignificantDigits: 10, useGrouping: false });
    else if (c.t === 'n' && c.z && c.z !== 'General' && typeof c.w === 'string' && !XLSX.SSF.is_date(c.z))
      c.w = c.w.replace(/[.,]/g, ch => ch === '.' ? ',' : '.');
  }
  (ws['!merges'] || []).forEach(mg => { mr = Math.max(mr, mg.e.r); mc = Math.max(mc, mg.e.c); });
  if (mr < 0) return false;
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: mr, c: mc } });
  return true;
}

async function appendExcel(doc, f, o, sub) {
  await need('xlsx');
  let wb, buf = await f.arrayBuffer();
  try { wb = XLSX.read(buf, { type: 'array', cellStyles: false, cellDates: true, cellNF: true }); }
  catch { throw new Error('não consegui ler esta planilha. Ela pode estar corrompida ou protegida por senha.'); }
  if (['xlsx', 'xlsm'].includes(ext(f.name))) {
    let xw = null;
    try { await need('exceljs'); xw = new ExcelJS.Workbook(); await xw.xlsx.load(buf); }
    catch {
      /* planilhas geradas por outros programas usam caminhos absolutos que o ExcelJS não entende */
      try {
        await need('jszip');
        const z = await JSZip.loadAsync(buf);
        for (const n of Object.keys(z.files).filter(n => /^xl\/.+\/_rels\/.+\.rels$/.test(n)))
          z.file(n, (await z.file(n).async('string')).replace(/Target="\/xl\/([^"]+)"/g, 'Target="../$1"'));
        for (const n of Object.keys(z.files).filter(n => /^xl\/drawings\/[^/]+\.xml$/.test(n))) {
          const t = await z.file(n).async('string');
          if (/<wsDr[\s>]/.test(t)) z.file(n, t.replace(/<(\/?)([A-Za-z]+)(?=[\s>\/])/g, '<$1xdr:$2').replace('xmlns="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"', 'xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"'));
        }
        try { xw = new ExcelJS.Workbook(); await xw.xlsx.load(await z.generateAsync({ type: 'arraybuffer' })); }
        catch {
          /* último recurso: sem as imagens */
          for (const n of Object.keys(z.files).filter(n => /^xl\/worksheets\/_rels\/.+\.rels$/.test(n)))
            z.file(n, (await z.file(n).async('string')).replace(/<Relationship [^>]*\/drawing"[^>]*\/>/g, ''));
          for (const n of Object.keys(z.files).filter(n => /^xl\/worksheets\/[^/]+\.xml$/.test(n)))
            z.file(n, (await z.file(n).async('string')).replace(/<drawing [^>]*\/>/g, ''));
          xw = new ExcelJS.Workbook(); await xw.xlsx.load(await z.generateAsync({ type: 'arraybuffer' }));
        }
      } catch { xw = null; }
    }
    if (xw) return appendExcelStyled(doc, wb, xw, o, sub);
  }
  const names = wb.SheetNames.filter(n => { const ws = wb.Sheets[n]; return ws && !ws['!type'] && trimSheet(ws); });
  if (!names.length) throw new Error('a planilha está vazia.');
  for (let i = 0; i < names.length; i++) {
    const ws = wb.Sheets[names[i]];
    const html = XLSX.utils.sheet_to_html(ws, { header: '', footer: '' });
    const table = new DOMParser().parseFromString(html, 'text/html').querySelector('table');
    if (!table) continue;
    table.querySelectorAll('td').forEach(td => { if (td.dataset.t === 'n') td.classList.add('num'); td.removeAttribute('id'); });
    const el = document.createElement('div');
    el.className = 'r-sheet';
    if (wb.SheetNames.length > 1) { const h = document.createElement('h3'); h.textContent = names[i]; el.appendChild(h); }
    el.appendChild(document.adoptNode(table));
    await htmlToPages(doc, el, { ...o, margin: 36 }, p => sub?.((i + p) / names.length), 'tr,h3');
  }
}

/* Excel com formatação: cores, fontes, bordas, alinhamento, larguras, mesclagens e imagens. */
const XL_IDX = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080', '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF', '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99', '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333'];
function xlTheme(xw) {
  const def = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '0563C1', '954F72'];
  try {
    const x = new DOMParser().parseFromString(xw._themes?.theme1 || '', 'application/xml');
    const sch = x.getElementsByTagNameNS('*', 'clrScheme')[0];
    if (!sch) return def;
    const get = n => { const e = sch.getElementsByTagNameNS('*', n)[0]?.firstElementChild; return e && (e.getAttribute('lastClr') || e.getAttribute('val')); };
    const t = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'].map(get);
    return t.map((c, i) => (c && /^[0-9A-F]{6}$/i.test(c)) ? c : def[i]);
  } catch { return def; }
}
function xlColor(c, theme, fallback) {
  if (!c) return fallback;
  let hex = null;
  if (c.argb) hex = String(c.argb).slice(-6);
  else if (c.theme != null) hex = theme[c.theme];
  else if (c.indexed != null) hex = c.indexed === 64 ? '000000' : XL_IDX[c.indexed];
  if (!hex || !/^[0-9A-F]{6}$/i.test(hex)) return fallback;
  let [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
  const t = c.tint || 0;
  if (t) {
    const max = Math.max(r, g, b) / 255, min = Math.min(r, g, b) / 255;
    let l = (max + min) / 2, s = 0, h = 0;
    const d = max - min;
    if (d) {
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      const R = r / 255, G = g / 255, B = b / 255;
      h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
      h /= 6;
    }
    l = t < 0 ? l * (1 + t) : l * (1 - t) + t;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = x => { x = (x + 1) % 1; return x < 1 / 6 ? p + (q - p) * 6 * x : x < 0.5 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p; };
    [r, g, b] = s ? [f(h + 1 / 3), f(h), f(h - 1 / 3)].map(x => Math.round(x * 255)) : [l, l, l].map(x => Math.round(x * 255));
  }
  return `rgb(${r},${g},${b})`;
}
const XL_BORDER = { thin: '1px solid', hair: '1px dotted', dotted: '1px dotted', dashed: '1px dashed', dashDot: '1px dashed', dashDotDot: '1px dashed', medium: '2px solid', mediumDashed: '2px dashed', mediumDashDot: '2px dashed', mediumDashDotDot: '2px dashed', slantDashDot: '2px dashed', thick: '3px solid', double: '3px double' };

async function appendExcelStyled(doc, wb, xw, o, sub) {
  const theme = xlTheme(xw);
  const sheets = xw.worksheets.filter(ws => ws.state !== 'hidden' && ws.state !== 'veryHidden' && wb.Sheets[ws.name] && trimSheet(wb.Sheets[ws.name]));
  if (!sheets.length) throw new Error('a planilha está vazia.');
  const host = $('#render-host');
  for (let si = 0; si < sheets.length; si++) {
    const xs = sheets[si], ws = wb.Sheets[xs.name];
    let rg = XLSX.utils.decode_range(ws['!ref']);
    const pa = xs.pageSetup?.printArea;
    if (pa) try { rg = XLSX.utils.decode_range(String(pa).split(',')[0].replace(/\$/g, '').replace(/^.*!/, '')); } catch { }
    const imgs = (xs.getImages?.() || []).map(im => ({ im, tl: im.range?.tl, br: im.range?.br, ext: im.range?.ext })).filter(x => x.tl);
    for (const x of imgs) {
      rg.e.c = Math.max(rg.e.c, Math.ceil(x.br?.nativeCol ?? x.br?.col ?? x.tl.nativeCol ?? x.tl.col ?? 0));
      rg.e.r = Math.max(rg.e.r, Math.ceil(x.br?.nativeRow ?? x.br?.row ?? x.tl.nativeRow ?? x.tl.row ?? 0));
    }
    const cover = new Set(), span = {};
    for (const m of (xs.model?.merges || [])) {
      try {
        const d = XLSX.utils.decode_range(m);
        span[d.s.r + ',' + d.s.c] = [d.e.r - d.s.r + 1, d.e.c - d.s.c + 1];
        for (let r = d.s.r; r <= d.e.r; r++) for (let c = d.s.c; c <= d.e.c; c++) if (r !== d.s.r || c !== d.s.c) cover.add(r + ',' + c);
      } catch { }
    }
    const colW = [], dW = xs.properties?.defaultColWidth || 8.43;
    for (let c = rg.s.c; c <= rg.e.c; c++) {
      const col = xs.getColumn(c + 1);
      colW.push(col.hidden ? 0 : Math.round(((col.width || dW) * 7 + 5)));
    }
    const dH = xs.properties?.defaultRowHeight || 15;
    const grid = xs.pageSetup?.showGridLines;
    const table = document.createElement('table');
    table.className = 'xl' + (grid ? ' grid' : '');
    const cg = document.createElement('colgroup');
    colW.forEach(w => { const c = document.createElement('col'); c.style.width = w + 'px'; cg.appendChild(c); });
    table.appendChild(cg);
    const tb = document.createElement('tbody');
    table.appendChild(tb);
    for (let r = rg.s.r; r <= rg.e.r; r++) {
      const xr = xs.getRow(r + 1);
      const tr = document.createElement('tr');
      if (xr.hidden) { tr.style.display = 'none'; tb.appendChild(tr); continue; }
      tr.style.height = Math.round((xr.height || dH) * 4 / 3) + 'px';
      for (let c = rg.s.c; c <= rg.e.c; c++) {
        if (cover.has(r + ',' + c)) continue;
        const td = document.createElement('td');
        const sp = span[r + ',' + c];
        if (sp) { if (sp[0] > 1) td.rowSpan = Math.min(sp[0], rg.e.r - r + 1); if (sp[1] > 1) td.colSpan = Math.min(sp[1], rg.e.c - c + 1); }
        if (!colW[c - rg.s.c] && !sp) td.style.display = 'none';
        const xc = xs.getCell(r + 1, c + 1), sc = ws[XLSX.utils.encode_cell({ r, c })];
        const st = xc.style || {}, fn = st.font || {}, al = st.alignment || {}, fl = st.fill, bd = st.border || {};
        const css = td.style;
        if (fn.name) css.fontFamily = `"${fn.name}", Calibri, Carlito, Arial, sans-serif`;
        if (fn.size) css.fontSize = (fn.size * 4 / 3) + 'px';
        if (fn.bold) css.fontWeight = '700';
        if (fn.italic) css.fontStyle = 'italic';
        if (fn.underline || fn.strike) css.textDecoration = [fn.underline && 'underline', fn.strike && 'line-through'].filter(Boolean).join(' ');
        if (fn.color) css.color = xlColor(fn.color, theme, '#000');
        if (fl?.type === 'pattern' && fl.pattern && fl.pattern !== 'none') css.background = xlColor(fl.pattern === 'solid' ? fl.fgColor : (fl.fgColor || fl.bgColor), theme, '');
        else if (fl?.type === 'gradient' && fl.stops?.length) css.background = xlColor(fl.stops[0].color, theme, '');
        for (const side of ['top', 'right', 'bottom', 'left']) {
          const b = bd[side];
          if (b?.style && XL_BORDER[b.style]) css['border' + side[0].toUpperCase() + side.slice(1)] = `${XL_BORDER[b.style]} ${xlColor(b.color, theme, '#000')}`;
        }
        let text = '', isNum = false;
        const v = xc.value;
        if (v && typeof v === 'object' && v.richText) {
          for (const run of v.richText) {
            const s = document.createElement('span');
            s.textContent = run.text;
            const rf = run.font || {};
            if (rf.bold) s.style.fontWeight = '700';
            if (rf.italic) s.style.fontStyle = 'italic';
            if (rf.size) s.style.fontSize = (rf.size * 4 / 3) + 'px';
            if (rf.color) s.style.color = xlColor(rf.color, theme, '');
            if (rf.name) s.style.fontFamily = `"${rf.name}", Calibri, Arial, sans-serif`;
            if (rf.underline) s.style.textDecoration = 'underline';
            td.appendChild(s);
          }
        } else {
          if (sc) { text = sc.w ?? (sc.v instanceof Date ? sc.v.toLocaleDateString('pt-BR') : (sc.v ?? '')); isNum = sc.t === 'n' || sc.t === 'd'; }
          else if (v != null && typeof v !== 'object') { text = String(v); isNum = typeof v === 'number'; }
          else if (v && typeof v === 'object') { const res = v.result ?? v.text ?? ''; text = res instanceof Date ? res.toLocaleDateString('pt-BR') : String(res?.error ?? res); isNum = typeof res === 'number'; }
          td.textContent = String(text);
        }
        const h = al.horizontal;
        css.textAlign = h === 'centerContinuous' || h === 'center' ? 'center' : h === 'right' ? 'right' : h === 'left' ? 'left' : h === 'justify' || h === 'distributed' ? 'justify' : (isNum ? 'right' : (sc?.t === 'b' ? 'center' : 'left'));
        css.verticalAlign = al.vertical === 'top' ? 'top' : al.vertical === 'middle' ? 'middle' : 'bottom';
        if (al.wrapText) { css.whiteSpace = 'pre-wrap'; css.overflowWrap = 'anywhere'; }
        if (al.indent) css.paddingLeft = (3 + al.indent * 9) + 'px';
        if (al.textRotation === 90 || al.textRotation === 180 || al.textRotation === 'vertical') css.writingMode = 'vertical-rl';
        tr.appendChild(td);
      }
      /* como no Excel, texto sem quebra invade as células vazias ao lado */
      const tds = [...tr.cells];
      tds.forEach((td, k) => {
        if (td.style.whiteSpace === 'pre-wrap' || !td.textContent || td.colSpan > 1) return;
        const nx = tds[k + 1];
        if (!nx || !nx.textContent) td.style.overflow = 'visible';
      });
      tb.appendChild(tr);
    }
    const el = document.createElement('div');
    el.className = 'r-xl';
    const wrap = document.createElement('div');
    wrap.className = 'xlw';
    wrap.appendChild(table);
    el.appendChild(wrap);
    /* imagens ancoradas nas células */
    if (imgs.length) {
      host.appendChild(el);
      const rowsEl = [...tb.rows], w0 = wrap.getBoundingClientRect();
      const colX = [0]; colW.forEach(w => colX.push(colX[colX.length - 1] + w));
      const at = (a, axis) => {
        const n = axis === 'c' ? (a.nativeCol ?? Math.floor(a.col)) : (a.nativeRow ?? Math.floor(a.row));
        const off = (axis === 'c' ? a.nativeColOff : a.nativeRowOff) || 0;
        const i = n - (axis === 'c' ? rg.s.c : rg.s.r);
        let base;
        if (axis === 'c') base = colX[Math.max(0, Math.min(i, colX.length - 1))];
        else { const tr = rowsEl[Math.max(0, Math.min(i, rowsEl.length - 1))]; base = tr ? tr.getBoundingClientRect().top - w0.top + (i >= rowsEl.length ? tr.offsetHeight : 0) : 0; }
        return base + off / 9525;
      };
      for (const { im, tl, br, ext: ex } of imgs) {
        const media = xw.getImage?.(im.imageId);
        if (!media) continue;
        const data = media.buffer ? URL.createObjectURL(new Blob([media.buffer], { type: 'image/' + (media.extension || 'png') })) : media.base64 ? (media.base64.startsWith('data:') ? media.base64 : `data:image/${media.extension || 'png'};base64,${media.base64}`) : null;
        if (!data) continue;
        const img = document.createElement('img');
        img.src = data;
        const x = at(tl, 'c'), y = at(tl, 'r');
        let w = ex?.width, hh = ex?.height;
        if (br) { w = at(br, 'c') - x; hh = at(br, 'r') - y; }
        Object.assign(img.style, { position: 'absolute', left: x + 'px', top: y + 'px', width: (w || 100) + 'px', height: (hh || 60) + 'px' });
        wrap.appendChild(img);
      }
      el.remove();
    }
    const ori = o.orient === 'auto' && xs.pageSetup?.orientation === 'landscape' ? 'l' : o.orient === 'auto' && xs.pageSetup?.orientation === 'portrait' && !xs.pageSetup?.fitToWidth ? 'auto' : o.orient;
    await htmlToPages(doc, el, { ...o, orient: ori, margin: 36 }, p => sub?.((si + p) / sheets.length), 'tr,h3');
  }
}

async function appendText(doc, f, o, sub) {
  const text = await f.text();
  const el = document.createElement('div');
  el.className = 'r-doc r-text';
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const d = document.createElement('div');
    d.className = 'ln';
    d.textContent = line || '\u00a0';
    el.appendChild(d);
  }
  await htmlToPages(doc, el, { ...o, orient: o.orient === 'l' ? 'l' : 'p', margin: 56, wrap: true }, sub, '.ln');
}

async function appendPptx(doc, f, sub) {
  await need('jszip', 'h2c');
  let deck;
  try { deck = await window.PptxRender.load(await f.arrayBuffer()); }
  catch (e) { console.error(e); throw new Error('não consegui ler esta apresentação. Ela pode estar corrompida ou protegida por senha.'); }
  const host = $('#render-host');
  let font = null;
  for (let i = 0; i < deck.count; i++) {
    const el = await deck.render(i);
    host.appendChild(el);
    try {
      await waitImages(el);
      const c = await html2canvas(el, { scale: 1600 / el.offsetWidth, backgroundColor: '#ffffff', logging: false, useCORS: true });
      await addCanvasPage(doc, c, deck.widthPt, deck.heightPt);
      c.width = c.height = 0;
      textLayer(doc.getPage(doc.getPageCount() - 1), el, font || (font = await doc.embedFont(PDFLib.StandardFonts.Helvetica)), deck.heightPt, { s: deck.widthPt / (el.offsetWidth * 0.75) });
    } finally { el.remove(); }
    sub?.((i + 1) / deck.count);
  }
  deck.dispose();
  if (!deck.count) throw new Error('a apresentação não tem slides.');
}

async function convertHandler(errors) {
  const t = state.tool, files = state.files;
  const join = t.forceJoin ? 'one' : opt('join');
  const o = { page: opt('page'), orient: opt('orient'), margin: +opt('margin') };
  if (!t.opts.includes('page')) o.page = 'a4';
  if (!t.opts.includes('margin')) o.margin = 0;
  const total = files.length;
  const one = join === 'one' ? await PDFLib.PDFDocument.create() : null;
  for (let i = 0; i < total; i++) {
    const f = files[i];
    f._err = null;
    setStatus(`${i + 1} de ${total}`);
    const sub = p => progress((i + p) / total);
    try {
      const doc = one || await PDFLib.PDFDocument.create();
      await appendFile(doc, f, o, sub);
      if (!one) state.results.push({ name: base(f.name) + '.pdf', blob: await pdfBlob(doc), info: plural(doc.getPageCount(), 'página') });
    } catch (e) {
      console.error(e);
      f._err = e.message || String(e);
      errors.push(`${f.name}: ${f._err}`);
    }
    sub(1);
  }
  if (one && one.getPageCount()) {
    const name = files.length === 1 ? base(files[0].name) + '.pdf' : (t.id === 'power-bi' ? 'relatorio.pdf' : 'convertido.pdf');
    setStatus('Gerando…');
    state.results.push({ name, blob: await pdfBlob(one), info: plural(one.getPageCount(), 'página') });
  }
}

const CONV = 'Converter para PDF';
[
  { id: 'imagens', name: 'Imagens para PDF', keys: 'jpg png foto scanner',
    desc: 'JPG, PNG, WEBP, GIF ou BMP. Junte várias fotos ou digitalizações num PDF só, na ordem que quiser.',
    accept: 'image/*', exts: IMG_EXT, opts: ['page', 'orient', 'margin', 'join'] },
  { id: 'word', name: 'Word para PDF', keys: 'docx documento',
    desc: 'Documentos .docx com texto, títulos, listas, tabelas e imagens.',
    accept: '.docx', exts: ['docx', 'doc'], opts: ['join'] },
  { id: 'excel', name: 'Excel para PDF', keys: 'xlsx planilha csv',
    desc: 'Planilhas .xlsx, .xls, .ods ou .csv. Cada aba começa numa página nova.',
    accept: '.xlsx,.xls,.xlsm,.ods,.csv', exts: ['xlsx', 'xls', 'xlsm', 'ods', 'csv'], opts: ['page', 'orient', 'join'] },
  { id: 'powerpoint', name: 'PowerPoint para PDF', keys: 'pptx apresentação slides',
    desc: 'Apresentações .pptx: um slide por página, com textos, formas, imagens e tabelas.',
    accept: '.pptx', exts: ['pptx', 'ppt'], opts: ['join'] },
  { id: 'power-bi', name: 'Power BI para PDF', keys: 'pbix relatório dashboard', btn: 'Montar',
    desc: 'Junte capturas de tela das páginas do relatório, ou PDFs exportados do Power BI, num único PDF.',
    accept: 'image/*,.pdf', exts: [...IMG_EXT, 'pdf', 'pbix', 'pbit'], opts: ['page', 'orient', 'margin'], forceJoin: true,
    note: '<p>O .pbix só abre no Power BI. Exporte de lá em PDF (Arquivo › Exportar › PDF) ou use capturas de tela.</p>' },
  { id: 'varios', name: 'Vários formatos juntos', keys: 'misturar todos',
    desc: 'Misture imagens, Word, Excel, PowerPoint, texto e PDF. Sai tudo num PDF só ou um PDF por arquivo.',
    accept: 'image/*,.pdf,.docx,.xlsx,.xls,.xlsm,.ods,.csv,.pptx,.txt,.md',
    exts: [...IMG_EXT, 'pdf', 'docx', 'xlsx', 'xls', 'xlsm', 'ods', 'csv', 'pptx', 'txt', 'md', 'doc', 'ppt', 'pbix'],
    opts: ['page', 'orient', 'margin', 'join'] },
].forEach(t => register({ group: CONV, btn: 'Converter', kind: 'convert', handler: convertHandler, ...t }));

/* ---------- API para os outros arquivos ---------- */
window.OF = {
  $, esc, fmtSize, ext, base, sleep, clamp, range, plural, PAGES, IMG_EXT,
  need, register, state, opt, optHTML, dropHTML, bindDrop, renderFiles, renderResults, run,
  setStatus, progress, toast, save, pdfBlob, loadPdf, pdfjsDoc, PdfPasswordError,
  parseRanges, pickPages, renderPage, canvasBytes, selectTool, appendImage, icon
};

/* ---------- início (depois que todos os scripts registraram suas ferramentas) ---------- */
function start() {
  renderNav();
  const route = () => { const h = location.hash.slice(1); if (!h || h === 'inicio') home(); else selectTool(h); };
  addEventListener('hashchange', route);
  route();
  setTimeout(getDl, 0);
  document.addEventListener('dragover', e => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  document.addEventListener('drop', e => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    if (state.tool && !state.tool.mount) addFiles(e.dataTransfer.files);
    else state.tool?.onDropAnywhere?.([...e.dataTransfer.files]);
  });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else setTimeout(start);
}
