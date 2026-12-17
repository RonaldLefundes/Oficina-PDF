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
  pdflib: 'lib/pdf-lib.min.js', pdfjs: 'lib/pdf.min.js', mammoth: 'lib/mammoth.browser.min.js',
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
const GROUPS = ['Converter para PDF', 'Converter de PDF', 'Organizar', 'Editar e assinar', 'Segurança', 'Otimizar'];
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
      sub?.((i + 1) / cuts.length);
    }
  } finally { el.remove(); }
}

const DOC_SEL = 'p,li,h1,h2,h3,h4,h5,h6,tr,img,blockquote,pre,.ln';

async function appendWord(doc, f, o, sub) {
  await need('mammoth');
  let res;
  try {
    res = await mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() }, {
      styleMap: ["p[style-name='Title'] => h1.title:fresh", "p[style-name='Subtitle'] => h2:fresh",
        "p[style-name='Título'] => h1.title:fresh", "p[style-name='Subtítulo'] => h2:fresh"]
    });
  } catch { throw new Error('não consegui ler este .docx. Ele pode estar corrompido ou protegido por senha.'); }
  const el = document.createElement('div');
  el.className = 'r-doc';
  el.innerHTML = res.value || '<p></p>';
  el.querySelectorAll('a').forEach(a => a.removeAttribute('href'));
  await htmlToPages(doc, el, { ...o, orient: 'p', margin: 64, wrap: true }, sub, DOC_SEL);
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
  }
  (ws['!merges'] || []).forEach(mg => { mr = Math.max(mr, mg.e.r); mc = Math.max(mc, mg.e.c); });
  if (mr < 0) return false;
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: mr, c: mc } });
  return true;
}

async function appendExcel(doc, f, o, sub) {
  await need('xlsx');
  let wb;
  try { wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellStyles: false, cellDates: true }); }
  catch { throw new Error('não consegui ler esta planilha. Ela pode estar corrompida ou protegida por senha.'); }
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
  for (let i = 0; i < deck.count; i++) {
    const el = await deck.render(i);
    host.appendChild(el);
    try {
      await waitImages(el);
      const c = await html2canvas(el, { scale: 1600 / el.offsetWidth, backgroundColor: '#ffffff', logging: false, useCORS: true });
      await addCanvasPage(doc, c, deck.widthPt, deck.heightPt);
      c.width = c.height = 0;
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
    accept: '.docx', exts: ['docx', 'doc'], opts: ['page', 'join'] },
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
