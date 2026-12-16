/* Oficina PDF: conversor e editor de PDF que roda todo no navegador. */
{
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtSize = b => b < 1024 ? b + ' B' : b < 1048576 ? Math.round(b / 1024) + ' KB' : (b / 1048576).toFixed(1).replace('.', ',') + ' MB';
const ext = n => ((n.match(/\.([^.]+)$/) || [])[1] || '').toLowerCase();
const base = n => n.replace(/\.[^.]+$/, '') || 'arquivo';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PAGES = { a4: [595.28, 841.89], letter: [612, 792] };
const IMG_EXT = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'avif', 'jfif'];

/* ---------- bibliotecas, carregadas só quando precisa ---------- */
const LIBS = {
  pdflib: 'lib/pdf-lib.min.js', pdfjs: 'lib/pdf.min.js', mammoth: 'lib/mammoth.browser.min.js',
  xlsx: 'lib/xlsx.full.min.js', jszip: 'lib/jszip.min.js', h2c: 'lib/html2canvas.min.js'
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
    s.onerror = () => { delete loaded[n]; rej(new Error('Não consegui carregar a biblioteca ' + n + '. Verifique a conexão.')); };
    document.head.appendChild(s);
  }))));
}

/* ---------- ferramentas ---------- */
const CONV = 'Converter para PDF', EDIT = 'Editar PDF';
const TOOLS = [
  { id: 'imagens', group: CONV, name: 'Imagens para PDF', kind: 'convert', btn: 'Converter para PDF',
    desc: 'JPG, PNG, WEBP, GIF ou BMP. Junte várias fotos ou digitalizações num PDF só, na ordem que quiser.',
    accept: 'image/*', exts: IMG_EXT, opts: ['page', 'orient', 'margin', 'join'] },
  { id: 'word', group: CONV, name: 'Word para PDF', kind: 'convert', btn: 'Converter para PDF',
    desc: 'Documentos .docx com texto, títulos, listas, tabelas e imagens.',
    accept: '.docx', exts: ['docx', 'doc'], opts: ['page', 'join'] },
  { id: 'excel', group: CONV, name: 'Excel para PDF', kind: 'convert', btn: 'Converter para PDF',
    desc: 'Planilhas .xlsx, .xls, .ods ou .csv. Cada aba começa numa página nova.',
    accept: '.xlsx,.xls,.xlsm,.ods,.csv', exts: ['xlsx', 'xls', 'xlsm', 'ods', 'csv'], opts: ['page', 'orient', 'join'] },
  { id: 'powerpoint', group: CONV, name: 'PowerPoint para PDF', kind: 'convert', btn: 'Converter para PDF',
    desc: 'Apresentações .pptx: um slide por página, com textos, formas, imagens e tabelas.',
    accept: '.pptx', exts: ['pptx', 'ppt'], opts: ['join'] },
  { id: 'power-bi', group: CONV, name: 'Power BI para PDF', kind: 'convert', btn: 'Montar PDF',
    desc: 'Junte capturas de tela das páginas do relatório, ou PDFs exportados do Power BI, num único PDF.',
    accept: 'image/*,.pdf', exts: [...IMG_EXT, 'pdf', 'pbix', 'pbit'], opts: ['page', 'orient', 'margin'], forceJoin: true,
    note: `<p><b>Arquivos .pbix só abrem no Power BI.</b> Nenhum site consegue ler os dados e visuais de um .pbix sem o Power BI. Dois caminhos:</p>
      <ol><li>No Power BI Desktop: <b>Arquivo › Exportar › Exportar para PDF</b>. No Power BI online: <b>Exportar › PDF</b>.</li>
      <li>Ou tire capturas de tela de cada página do relatório (tecla Windows + Shift + S) e solte as imagens aqui.</li></ol>
      <p>Aqui você junta essas capturas e PDFs, na ordem certa, num arquivo só para enviar.</p>` },
  { id: 'varios', group: CONV, name: 'Vários formatos juntos', kind: 'convert', btn: 'Converter para PDF',
    desc: 'Misture imagens, Word, Excel, PowerPoint, texto e PDF. Sai tudo num PDF só ou um PDF por arquivo.',
    accept: 'image/*,.pdf,.docx,.xlsx,.xls,.xlsm,.ods,.csv,.pptx,.txt,.md',
    exts: [...IMG_EXT, 'pdf', 'docx', 'xlsx', 'xls', 'xlsm', 'ods', 'csv', 'pptx', 'txt', 'md', 'doc', 'ppt', 'pbix'],
    opts: ['page', 'orient', 'margin', 'join'] },

  { id: 'juntar', group: EDIT, name: 'Juntar PDFs', kind: 'merge', btn: 'Juntar PDFs',
    desc: 'Combine vários PDFs num só. Arraste para cima ou para baixo para mudar a ordem.',
    accept: '.pdf', exts: ['pdf'], opts: [] },
  { id: 'organizar', group: EDIT, name: 'Organizar páginas', kind: 'organize', btn: 'Salvar PDF',
    desc: 'Veja todas as páginas, arraste para reordenar, gire ou apague. Dá para misturar páginas de PDFs diferentes.',
    accept: '.pdf', exts: ['pdf'], opts: [] },
  { id: 'dividir', group: EDIT, name: 'Dividir e extrair', kind: 'split', btn: 'Dividir PDF',
    desc: 'Tire só as páginas que precisa, separe por intervalos ou salve cada página como um PDF.',
    accept: '.pdf', exts: ['pdf'], opts: ['split', 'ranges'] },
  { id: 'comprimir', group: EDIT, name: 'Comprimir PDF', kind: 'compress', btn: 'Comprimir',
    desc: 'Deixe o PDF mais leve para mandar por e-mail ou WhatsApp.',
    accept: '.pdf', exts: ['pdf'], opts: ['level'] },
  { id: 'pdf-imagens', group: EDIT, name: 'PDF para imagens', kind: 'toimg', btn: 'Gerar imagens',
    desc: 'Cada página vira uma imagem JPG ou PNG.',
    accept: '.pdf', exts: ['pdf'], opts: ['fmt', 'res'] },
  { id: 'marca-dagua', group: EDIT, name: 'Marca d\u2019água', kind: 'watermark', btn: 'Aplicar marca d\u2019água',
    desc: 'Escreva um texto na diagonal de todas as páginas, como CONFIDENCIAL ou CÓPIA.',
    accept: '.pdf', exts: ['pdf'], opts: ['wmText', 'wmSize', 'wmOpacity', 'wmColor'] },
  { id: 'numerar', group: EDIT, name: 'Numerar páginas', kind: 'numbers', btn: 'Numerar páginas',
    desc: 'Coloque número em todas as páginas, no canto ou no centro.',
    accept: '.pdf', exts: ['pdf'], opts: ['numPos', 'numFmt', 'numStart', 'numSize'] },
];

const OPTS = {
  page: { label: 'Tamanho da página', choices: [['a4', 'A4'], ['letter', 'Carta'], ['fit', 'Igual à imagem']] },
  orient: { label: 'Orientação', choices: [['auto', 'Automática'], ['p', 'Retrato'], ['l', 'Paisagem']] },
  margin: { label: 'Margem', choices: [['0', 'Sem margem'], ['18', 'Pequena'], ['42', 'Grande']], def: '18' },
  join: { label: 'Resultado', choices: [['one', 'Um PDF com tudo'], ['each', 'Um PDF por arquivo']] },
  split: { label: 'Como dividir', choices: [['extract', 'Extrair as páginas escolhidas'], ['ranges', 'Um PDF por intervalo'], ['each', 'Cada página num PDF']] },
  ranges: { label: 'Páginas', type: 'text', def: '1-3, 5', hint: 'Ex.: 1-3, 5, 8-10' },
  level: { label: 'Nível', choices: [['mid', 'Média (recomendado)'], ['low', 'Leve, mais qualidade'], ['high', 'Forte, menor arquivo'], ['lossless', 'Sem perda, mantém o texto']],
    hint: 'Os níveis com perda transformam as páginas em imagem: o texto deixa de ser selecionável.' },
  fmt: { label: 'Formato', choices: [['jpg', 'JPG'], ['png', 'PNG']] },
  res: { label: 'Resolução', choices: [['2', 'Alta (144 ppp)'], ['1.5', 'Média (108 ppp)'], ['3', 'Muito alta (216 ppp)']] },
  wmText: { label: 'Texto', type: 'text', def: 'CONFIDENCIAL' },
  wmSize: { label: 'Tamanho da letra', type: 'number', def: '60', min: 8, max: 300 },
  wmOpacity: { label: 'Transparência', choices: [['0.2', 'Discreta'], ['0.35', 'Média'], ['0.55', 'Forte']] },
  wmColor: { label: 'Cor', choices: [['0.5,0.5,0.5', 'Cinza'], ['0.78,0.2,0.12', 'Vermelho'], ['0.12,0.3,0.7', 'Azul'], ['0,0,0', 'Preto']] },
  numPos: { label: 'Posição', choices: [['bc', 'Embaixo, centro'], ['br', 'Embaixo, direita'], ['bl', 'Embaixo, esquerda'], ['tr', 'Em cima, direita'], ['tc', 'Em cima, centro']] },
  numFmt: { label: 'Formato', choices: [['n', '1'], ['nt', '1 / 10'], ['pag', 'Página 1 de 10'], ['p', 'Página 1']] },
  numStart: { label: 'Começar em', type: 'number', def: '1', min: 0, max: 99999 },
  numSize: { label: 'Tamanho da letra', type: 'number', def: '11', min: 6, max: 48 },
};

const state = { tool: null, files: [], pages: [], results: [], busy: false };

/* ---------- interface ---------- */
function renderNav() {
  const groups = [...new Set(TOOLS.map(t => t.group))];
  $('#tools').innerHTML = groups.map(g => `<section><h2>${g}</h2><ul>${TOOLS.filter(t => t.group === g)
    .map(t => `<li><a href="#${t.id}" data-id="${t.id}">${t.name}</a></li>`).join('')}</ul></section>`).join('');
}

function optHTML(key) {
  const o = OPTS[key], id = 'o-' + key;
  const hint = o.hint ? `<small>${o.hint}</small>` : '';
  if (o.type) {
    const lim = o.type === 'number' ? ` min="${o.min}" max="${o.max}" inputmode="numeric"` : '';
    return `<label for="${id}">${o.label}<input id="${id}" type="${o.type}" value="${esc(o.def)}"${lim}>${hint}</label>`;
  }
  return `<label for="${id}">${o.label}<select id="${id}">${o.choices.map(([v, l]) =>
    `<option value="${v}"${v === o.def ? ' selected' : ''}>${l}</option>`).join('')}</select>${hint}</label>`;
}
const opt = key => { const e = $('#o-' + key); return e ? e.value : (OPTS[key].def ?? OPTS[key].choices?.[0][0]); };

function selectTool(id) {
  const t = TOOLS.find(x => x.id === id) || TOOLS[0];
  if (state.busy) return;
  state.tool = t; state.files = []; state.pages = []; state.srcFiles = []; state.results = [];
  document.querySelectorAll('#tools a').forEach(a => a.dataset.id === t.id ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const cur = $(`#tools a[data-id="${t.id}"]`), nav = $('#tools');
  if (cur && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = cur.offsetLeft - 20;
  const exts = t.exts.filter(e => !['jfif', 'avif', 'doc', 'ppt', 'pbix', 'pbit', 'xlsm'].includes(e));
  $('#ws').innerHTML = `
    <h2>${t.name}</h2>
    <p class="lead">${t.desc}</p>
    ${t.note ? `<div class="note">${t.note}</div>` : ''}
    <label class="drop" id="drop">
      <input type="file" id="file-in" multiple accept="${t.accept}">
      <strong>Solte os arquivos aqui</strong>
      <span>${exts.map(e => e.toUpperCase()).join(', ')}</span>
      <span class="pick">Escolher arquivos</span>
    </label>
    <ul id="files" class="files"></ul>
    <div id="pages" class="pages"></div>
    ${t.opts.length ? `<div class="opts">${t.opts.map(optHTML).join('')}</div>` : ''}
    <div class="act">
      <button id="go" class="primary" disabled>${t.btn}</button>
      <button id="clear" class="ghost" hidden>Limpar</button>
      <span id="status" class="status">Adicione arquivos para começar.</span>
    </div>
    <div class="bar" id="bar"><i id="prog"></i></div>
    <div id="results" class="results"></div>`;
  const drop = $('#drop'), inp = $('#file-in');
  inp.addEventListener('change', () => { addFiles(inp.files); inp.value = ''; });
  for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); });
  for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files); });
  $('#go').addEventListener('click', run);
  $('#clear').addEventListener('click', () => selectTool(t.id));
}

function accepts(f) {
  const e = ext(f.name);
  return state.tool.exts.includes(e) || (state.tool.accept.includes('image/*') && f.type.startsWith('image/'));
}

async function addFiles(list) {
  if (state.busy) return;
  const all = [...list], ok = all.filter(accepts), bad = all.length - ok.length;
  if (bad) toast(`${bad} arquivo(s) ignorado(s): formato não aceito nesta ferramenta.`);
  if (!ok.length) return;
  state.results = []; $('#results').innerHTML = '';
  if (state.tool.kind === 'organize') return addPages(ok);
  state.files.push(...ok);
  renderFiles();
}

function tagOf(f) {
  const e = ext(f.name);
  if (IMG_EXT.includes(e) || f.type.startsWith('image/')) return 'IMG';
  return ({ docx: 'DOCX', xlsx: 'XLSX', xls: 'XLS', xlsm: 'XLSM', ods: 'ODS', csv: 'CSV', pptx: 'PPTX', pdf: 'PDF', txt: 'TXT', md: 'MD' })[e] || e.toUpperCase();
}

function renderFiles() {
  const ul = $('#files'), n = state.files.length;
  ul.innerHTML = state.files.map((f, i) => `<li>
    <span class="tag">${esc(tagOf(f))}</span>
    <span class="nm" title="${esc(f.name)}">${esc(f.name)}<span class="sz">${fmtSize(f.size)}</span>${f._err ? `<span class="err">${esc(f._err)}</span>` : ''}</span>
    <span class="ctl">
      <button class="icon" data-mv="-1" data-i="${i}" aria-label="Subir" ${i === 0 ? 'disabled' : ''}>&#8593;</button>
      <button class="icon" data-mv="1" data-i="${i}" aria-label="Descer" ${i === n - 1 ? 'disabled' : ''}>&#8595;</button>
      <button class="icon" data-rm="${i}" aria-label="Remover">&#215;</button>
    </span></li>`).join('');
  ul.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => {
    const i = +b.dataset.i, j = i + +b.dataset.mv;
    [state.files[i], state.files[j]] = [state.files[j], state.files[i]];
    renderFiles();
  });
  ul.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { state.files.splice(+b.dataset.rm, 1); renderFiles(); });
  const ready = n > 0;
  $('#go').disabled = !ready;
  $('#clear').hidden = !ready;
  setStatus(ready ? `${n} arquivo(s) na fila.` : 'Adicione arquivos para começar.');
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
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 4200);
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
      if (!['unavailable', 'not_granted', 'capability_disabled', 'capability_removed'].includes(e?.code)) return toast('Não foi possível salvar: ' + (e?.message || e));
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

function renderResults(errors = []) {
  const r = state.results, box = $('#results');
  let h = '';
  if (r.length) {
    h += `<h3>Pronto</h3>`;
    if (r.length > 1) h += `<div class="res"><span class="nm">Todos os arquivos (.zip)<small>${r.length} arquivos</small></span><button data-zip>Baixar tudo</button></div>`;
    h += r.map((x, i) => `<div class="res"><span class="nm" title="${esc(x.name)}">${esc(x.name)}<small>${fmtSize(x.blob.size)}${x.info ? ' · ' + esc(x.info) : ''}</small></span><button data-dl="${i}">Baixar</button></div>`).join('');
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
      const blob = await zip.generateAsync({ type: 'blob' });
      await save(blob, zipName());
    } catch (e) { toast(e.message || String(e)); }
    z.disabled = false; z.textContent = 'Baixar tudo';
  };
  if (r.length) box.querySelector('button')?.focus({ preventScroll: true });
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function uniq(name, used) {
  let n = name, k = 2;
  while (used.has(n)) n = base(name) + ` (${k++}).` + ext(name);
  used.add(n); return n;
}
const zipName = () => ({ 'pdf-imagens': 'imagens.zip', dividir: 'paginas.zip' })[state.tool.id] || 'pdfs.zip';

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
  setStatus(state.results.length ? 'Concluído.' : 'Nada foi gerado.');
  renderResults(errors);
  if (t.kind !== 'organize') renderFiles(), setStatus(state.results.length ? 'Concluído.' : 'Nada foi gerado.');
}

const pdfBlob = async doc => new Blob([await doc.save()], { type: 'application/pdf' });
const loadPdf = async f => {
  try { return await PDFLib.PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true }); }
  catch (e) { throw new Error(`${f.name}: não consegui abrir este PDF (pode estar corrompido ou protegido por senha).`); }
};

const HANDLERS = {
  async convert(errors) {
    const t = state.tool, files = state.files;
    const join = t.forceJoin ? 'one' : opt('join');
    const o = { page: opt('page'), orient: opt('orient'), margin: +opt('margin') };
    if (!t.opts.includes('page')) o.page = 'a4';
    if (!t.opts.includes('margin')) o.margin = t.id === 'imagens' ? 18 : 0;
    const total = files.length;
    let one = join === 'one' ? await PDFLib.PDFDocument.create() : null;
    for (let i = 0; i < total; i++) {
      const f = files[i];
      f._err = null;
      setStatus(`Convertendo ${i + 1} de ${total}: ${f.name}`);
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
      setStatus('Gerando o PDF…');
      state.results.push({ name, blob: await pdfBlob(one), info: plural(one.getPageCount(), 'página') });
    }
  },

  async merge(errors) {
    if (state.files.length < 2) throw new Error('Adicione pelo menos dois PDFs para juntar.');
    const out = await PDFLib.PDFDocument.create();
    for (let i = 0; i < state.files.length; i++) {
      const f = state.files[i];
      setStatus(`Juntando ${i + 1} de ${state.files.length}: ${f.name}`);
      try {
        const src = await loadPdf(f);
        (await out.copyPages(src, src.getPageIndices())).forEach(p => out.addPage(p));
      } catch (e) { errors.push(e.message); }
      progress((i + 1) / state.files.length);
    }
    if (out.getPageCount()) state.results.push({ name: 'juntado.pdf', blob: await pdfBlob(out), info: plural(out.getPageCount(), 'página') });
  },

  async organize() {
    const pages = state.pages;
    if (!pages.length) throw new Error('Não sobrou nenhuma página.');
    const out = await PDFLib.PDFDocument.create(), docs = new Map();
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      if (!docs.has(p.src)) docs.set(p.src, await loadPdf(p.src));
      const [cp] = await out.copyPages(docs.get(p.src), [p.i]);
      if (p.rot) cp.setRotation(PDFLib.degrees((cp.getRotation().angle + p.rot) % 360));
      out.addPage(cp);
      progress((i + 1) / pages.length);
    }
    const name = state.srcFiles.length === 1 ? base(state.srcFiles[0].name) + '-organizado.pdf' : 'organizado.pdf';
    state.results.push({ name, blob: await pdfBlob(out), info: plural(out.getPageCount(), 'página') });
  },

  async split(errors) {
    const mode = opt('split');
    for (const f of state.files) {
      setStatus(`Dividindo ${f.name}`);
      try {
        const src = await loadPdf(f), n = src.getPageCount();
        let groups;
        if (mode === 'each') groups = [...Array(n)].map((_, i) => [[i + 1, i + 1]]);
        else {
          const r = parseRanges(opt('ranges'), n);
          groups = mode === 'ranges' ? r.map(x => [x]) : [r];
        }
        for (let g = 0; g < groups.length; g++) {
          const idx = groups[g].flatMap(([a, b]) => range(a, b)).map(x => x - 1);
          const out = await PDFLib.PDFDocument.create();
          (await out.copyPages(src, idx)).forEach(p => out.addPage(p));
          const label = groups[g].map(([a, b]) => a === b ? a : `${a}-${b}`).join('_');
          state.results.push({ name: `${base(f.name)}-pag-${label}.pdf`, blob: await pdfBlob(out), info: plural(idx.length, 'página') });
          progress((g + 1) / groups.length);
          if (g % 10 === 9) await sleep(0);
        }
      } catch (e) { errors.push(e.message.startsWith(f.name) ? e.message : `${f.name}: ${e.message}`); }
    }
  },

  async compress(errors) {
    const level = opt('level');
    await need('pdfjs');
    const cfg = { low: [1.6, 0.8], mid: [1.3, 0.62], high: [1, 0.45] }[level];
    for (let k = 0; k < state.files.length; k++) {
      const f = state.files[k];
      setStatus(`Comprimindo ${f.name}`);
      try {
        let blob;
        if (level === 'lossless') {
          const doc = await loadPdf(f);
          blob = new Blob([await doc.save({ useObjectStreams: true })], { type: 'application/pdf' });
        } else {
          const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
          const out = await PDFLib.PDFDocument.create();
          for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i), vp1 = page.getViewport({ scale: 1 });
            const c = await renderPage(page, cfg[0]);
            const img = await out.embedJpg(await canvasBytes(c, 'image/jpeg', cfg[1]));
            out.addPage([vp1.width, vp1.height]).drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
            c.width = c.height = 0;
            progress((k + i / pdf.numPages) / state.files.length);
          }
          pdf.destroy();
          blob = await pdfBlob(out);
        }
        const pct = Math.round((1 - blob.size / f.size) * 100);
        if (blob.size >= f.size) {
          errors.push(`${f.name}: este PDF já está bem otimizado, o resultado ficou maior (${fmtSize(blob.size)}). Tente outro nível ou fique com o original.`);
        } else {
          state.results.push({ name: base(f.name) + '-comprimido.pdf', blob, info: `era ${fmtSize(f.size)}, ${pct}% menor` });
        }
      } catch (e) { errors.push(`${f.name}: ${e.message}`); }
    }
  },

  async toimg(errors) {
    await need('pdfjs');
    const fmt = opt('fmt'), scale = +opt('res'), mime = fmt === 'png' ? 'image/png' : 'image/jpeg';
    for (let k = 0; k < state.files.length; k++) {
      const f = state.files[k];
      try {
        const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
        const pad = String(pdf.numPages).length;
        for (let i = 1; i <= pdf.numPages; i++) {
          setStatus(`${f.name}: página ${i} de ${pdf.numPages}`);
          const c = await renderPage(await pdf.getPage(i), scale);
          const blob = await new Promise(r => c.toBlob(r, mime, 0.9));
          state.results.push({ name: `${base(f.name)}-${String(i).padStart(pad, '0')}.${fmt}`, blob, info: `${c.width} × ${c.height} px` });
          c.width = c.height = 0;
          progress((k + i / pdf.numPages) / state.files.length);
        }
        pdf.destroy();
      } catch (e) { errors.push(`${f.name}: ${e.message}`); }
    }
  },

  async watermark(errors) {
    const text = opt('wmText').trim(), size = clamp(+opt('wmSize') || 60, 8, 300), op = +opt('wmOpacity');
    const [r, g, b] = opt('wmColor').split(',').map(Number);
    if (!text) throw new Error('Escreva o texto da marca d\u2019água.');
    await eachPdf(errors, '-marca', async doc => {
      const font = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
      checkText(font, text);
      for (const p of doc.getPages()) {
        const { width: W, height: H } = p.getSize();
        const fs = Math.min(size, Math.hypot(W, H) * 0.8 / Math.max(1, font.widthOfTextAtSize(text, 1)));
        const tw = font.widthOfTextAtSize(text, fs), a = Math.atan2(H, W);
        const x = W / 2 - (tw / 2) * Math.cos(a) + (fs * 0.35) * Math.sin(a);
        const y = H / 2 - (tw / 2) * Math.sin(a) - (fs * 0.35) * Math.cos(a);
        p.drawText(text, { x, y, size: fs, font, color: PDFLib.rgb(r, g, b), opacity: op, rotate: PDFLib.degrees(a * 180 / Math.PI) });
      }
    });
  },

  async numbers(errors) {
    const pos = opt('numPos'), fm = opt('numFmt'), start = Math.max(0, Math.floor(+opt('numStart') || 0)), size = clamp(+opt('numSize') || 11, 6, 48);
    await eachPdf(errors, '-numerado', async doc => {
      const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
      const pages = doc.getPages(), total = pages.length + start - 1;
      pages.forEach((p, i) => {
        const n = i + start;
        const txt = { n: `${n}`, nt: `${n} / ${total}`, pag: `Página ${n} de ${total}`, p: `Página ${n}` }[fm];
        const { width: W, height: H } = p.getSize(), tw = font.widthOfTextAtSize(txt, size), m = 28;
        const x = pos[1] === 'c' ? (W - tw) / 2 : pos[1] === 'r' ? W - m - tw : m;
        const y = pos[0] === 'b' ? m - size * 0.2 : H - m - size * 0.8;
        p.drawText(txt, { x, y, size, font, color: PDFLib.rgb(0.15, 0.15, 0.15) });
      });
    });
  },
};

async function eachPdf(errors, suffix, fn) {
  for (let i = 0; i < state.files.length; i++) {
    const f = state.files[i];
    setStatus(`Processando ${f.name}`);
    try {
      const doc = await loadPdf(f);
      await fn(doc);
      state.results.push({ name: base(f.name) + suffix + '.pdf', blob: await pdfBlob(doc), info: plural(doc.getPageCount(), 'página') });
    } catch (e) { errors.push(e.message.startsWith(f.name) ? e.message : `${f.name}: ${e.message}`); }
    progress((i + 1) / state.files.length);
  }
}
function checkText(font, text) {
  try { font.encodeText(text); } catch { throw new Error('O texto tem caracteres que a fonte padrão do PDF não aceita (como emoji). Use letras, números e acentos comuns.'); }
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function parseRanges(s, n) {
  const out = [];
  for (const part of s.split(/[,;]+/).map(x => x.trim()).filter(Boolean)) {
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

/* ---------- renderização com PDF.js ---------- */
async function renderPage(page, scale) {
  const vp = page.getViewport({ scale });
  const c = document.createElement('canvas');
  c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return c;
}
async function canvasBytes(c, mime = 'image/jpeg', q = 0.9) {
  const b = await new Promise((res, rej) => c.toBlob(x => x ? res(x) : rej(new Error('Página grande demais para desenhar.')), mime, q));
  return new Uint8Array(await b.arrayBuffer());
}

/* ---------- organizar páginas ---------- */
async function addPages(files) {
  state.srcFiles = state.srcFiles || [];
  $('#go').disabled = true;
  try { await need('pdfjs', 'pdflib'); } catch (e) { return toast(e.message); }
  state.busy = true;
  for (const f of files) {
    try {
      const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
      state.srcFiles.push(f);
      const fi = state.srcFiles.length;
      for (let i = 1; i <= pdf.numPages; i++) {
        setStatus(`Lendo ${f.name}: página ${i} de ${pdf.numPages}`);
        progress(i / pdf.numPages);
        const page = await pdf.getPage(i);
        const s = 260 / Math.max(page.getViewport({ scale: 1 }).width, page.getViewport({ scale: 1 }).height);
        const c = await renderPage(page, s);
        state.pages.push({ src: f, fi, i: i - 1, rot: 0, thumb: c.toDataURL('image/jpeg', 0.7), key: Math.random().toString(36).slice(2) });
        if (i % 4 === 0) renderPages();
      }
      pdf.destroy();
    } catch (e) { toast(`${f.name}: não consegui abrir este PDF.`); }
  }
  state.busy = false;
  progress(null);
  renderPages();
}

let dragKey = null;
function renderPages() {
  const box = $('#pages'), multi = (state.srcFiles || []).length > 1;
  box.innerHTML = state.pages.map((p, k) => `<div class="pg" draggable="true" data-k="${p.key}">
    <div class="th"><img src="${p.thumb}" alt="Página ${p.i + 1}" style="transform:rotate(${p.rot}deg)"></div>
    <div class="lb"><span>${k + 1}</span><span>${multi ? 'arq. ' + p.fi + ', ' : ''}pág. ${p.i + 1}</span></div>
    <div class="ctl">
      <button class="icon" data-a="left" aria-label="Mover para trás" ${k === 0 ? 'disabled' : ''}>&#8592;</button>
      <button class="icon" data-a="rot" aria-label="Girar 90 graus">&#8635;</button>
      <button class="icon" data-a="del" aria-label="Apagar página">&#215;</button>
      <button class="icon" data-a="right" aria-label="Mover para frente" ${k === state.pages.length - 1 ? 'disabled' : ''}>&#8594;</button>
    </div></div>`).join('');
  const n = state.pages.length;
  $('#go').disabled = !n || state.busy;
  $('#clear').hidden = !n;
  if (!state.busy) setStatus(n ? `${plural(n, 'página')}. Arraste para reordenar.` : 'Adicione PDFs para começar.');
}
function pageAction(e) {
  const b = e.target.closest('button[data-a]'), card = e.target.closest('.pg');
  if (!b || !card || state.busy) return;
  const k = state.pages.findIndex(p => p.key === card.dataset.k), P = state.pages;
  const a = b.dataset.a;
  if (a === 'rot') P[k].rot = (P[k].rot + 90) % 360;
  if (a === 'del') P.splice(k, 1);
  if (a === 'left' && k > 0) [P[k - 1], P[k]] = [P[k], P[k - 1]];
  if (a === 'right' && k < P.length - 1) [P[k + 1], P[k]] = [P[k], P[k + 1]];
  renderPages();
  if (a === 'left' || a === 'right') $(`.pg[data-k="${P[a === 'left' ? k - 1 : k + 1].key}"] [data-a="${a}"]`)?.focus();
}
document.addEventListener('click', e => { if (e.target.closest('#pages')) pageAction(e); });
document.addEventListener('dragstart', e => { const c = e.target.closest?.('.pg'); if (!c) return; dragKey = c.dataset.k; c.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragKey); });
document.addEventListener('dragend', () => { dragKey = null; document.querySelectorAll('.pg').forEach(x => x.classList.remove('drag', 'tgt')); });
document.addEventListener('dragover', e => { const c = e.target.closest?.('.pg'); if (!c || !dragKey) return; e.preventDefault(); document.querySelectorAll('.pg.tgt').forEach(x => x !== c && x.classList.remove('tgt')); c.classList.add('tgt'); });
document.addEventListener('drop', e => {
  const c = e.target.closest?.('.pg'); if (!c || !dragKey) return;
  e.preventDefault();
  const P = state.pages, from = P.findIndex(p => p.key === dragKey), to = P.findIndex(p => p.key === c.dataset.k);
  if (from < 0 || to < 0 || from === to) return;
  const [m] = P.splice(from, 1); P.splice(to, 0, m);
  renderPages();
});

/* ---------- conversões ---------- */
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
    let iw = img.naturalWidth || 1000, ih = img.naturalHeight || 1000;
    const maxSide = 5000, k = Math.min(1, maxSide / Math.max(iw, ih));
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
  el.style.width = 'max-content';
  const [pw0] = pageSize(o, false);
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
  try { res = await mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() }, { styleMap: ["p[style-name='Title'] => h1.title:fresh", "p[style-name='Subtitle'] => h2:fresh", "p[style-name='Título'] => h1.title:fresh", "p[style-name='Subtítulo'] => h2:fresh"] }); }
  catch { throw new Error('não consegui ler este .docx. Ele pode estar corrompido ou protegido por senha.'); }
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
    if (c == null || (c.v === '' || c.v == null) && !c.f) continue;
    const a = XLSX.utils.decode_cell(k);
    if (a.r > mr) mr = a.r; if (a.c > mc) mc = a.c;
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
    const tmp = new DOMParser().parseFromString(html, 'text/html');
    const table = tmp.querySelector('table');
    if (!table) continue;
    table.querySelectorAll('td').forEach(td => { if (td.dataset.t === 'n') td.classList.add('num'); td.removeAttribute('id'); });
    const el = document.createElement('div');
    el.className = 'r-sheet';
    if (names.length > 1 || wb.SheetNames.length > 1) {
      const h = document.createElement('h3'); h.textContent = names[i]; el.appendChild(h);
    }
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
  const W = deck.widthPt, H = deck.heightPt;
  for (let i = 0; i < deck.count; i++) {
    const el = await deck.render(i);
    host.appendChild(el);
    try {
      await waitImages(el);
      const c = await html2canvas(el, { scale: 1600 / el.offsetWidth, backgroundColor: '#ffffff', logging: false, useCORS: true });
      await addCanvasPage(doc, c, W, H);
      c.width = c.height = 0;
    } finally { el.remove(); }
    sub?.((i + 1) / deck.count);
  }
  deck.dispose();
  if (!deck.count) throw new Error('a apresentação não tem slides.');
}

/* ---------- início ---------- */
renderNav();
const route = () => selectTool(location.hash.slice(1));
addEventListener('hashchange', route);
route();
setTimeout(getDl, 0);
document.addEventListener('dragover', e => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
document.addEventListener('drop', e => {
  if (!e.dataTransfer?.files?.length || e.target.closest?.('#drop')) return;
  e.preventDefault();
  if (state.tool) addFiles(e.dataTransfer.files);
});
}
