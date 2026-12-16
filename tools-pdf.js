/* Ferramentas que trabalham sobre PDFs: organizar, converter de PDF, segurança e otimização. */
{
'use strict';
const { $, esc, fmtSize, ext, base, sleep, clamp, range, plural, need, register, state, opt, setStatus, progress, toast,
  pdfBlob, loadPdf, pdfjsDoc, parseRanges, pickPages, renderPage, canvasBytes } = window.OF;

const PDF = { accept: '.pdf', exts: ['pdf'] };
const WHICH = {
  which: { label: 'Quais páginas', choices: [['all', 'Todas'], ['odd', 'Ímpares'], ['even', 'Pares'], ['ranges', 'Escolher páginas']] },
  pages: { label: 'Páginas', type: 'text', def: '', ph: '1-3, 5, 8-10' },
};

/* processa cada PDF da fila com fn(doc, file) e salva com sufixo */
async function eachPdf(errors, suffix, fn, saveOpts) {
  for (let i = 0; i < state.files.length; i++) {
    const f = state.files[i];
    setStatus(`Processando ${f.name}`);
    try {
      const doc = await loadPdf(f);
      const info = await fn(doc, f);
      state.results.push({ name: base(f.name) + suffix + '.pdf', blob: await pdfBlob(doc, saveOpts), info: info || plural(doc.getPageCount(), 'página') });
    } catch (e) { errors.push(e.message.startsWith(f.name) ? e.message : `${f.name}: ${e.message}`); }
    progress((i + 1) / state.files.length);
  }
}
function checkText(font, text) {
  try { font.encodeText(text); } catch { throw new Error('o texto tem caracteres que a fonte padrão do PDF não aceita (como emoji). Use letras, números e acentos comuns.'); }
}
/* só os caracteres que a fonte padrão do PDF consegue escrever */
function safeText(font, s) {
  let out = '';
  for (const ch of s) { try { font.encodeText(ch); out += ch; } catch { out += ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '') || '?'; } }
  try { font.encodeText(out); return out; } catch { return out.replace(/[^\x20-\x7e]/g, '?'); }
}

/* =================== ORGANIZAR =================== */
register({ group: 'Organizar', id: 'juntar', name: 'Juntar PDFs', keys: 'unir combinar mesclar merge', ...PDF,
  desc: 'Combine vários PDFs num só. Use as setas para mudar a ordem.', btn: 'Juntar', opts: [],
  async handler(errors) {
    if (state.files.length < 2) throw new Error('Adicione pelo menos dois PDFs para juntar.');
    const out = await PDFLib.PDFDocument.create();
    for (let i = 0; i < state.files.length; i++) {
      const f = state.files[i];
      setStatus(`Juntando ${i + 1} de ${state.files.length}: ${f.name}`);
      try { const src = await loadPdf(f); (await out.copyPages(src, src.getPageIndices())).forEach(p => out.addPage(p)); }
      catch (e) { errors.push(e.message); }
      progress((i + 1) / state.files.length);
    }
    if (out.getPageCount()) state.results.push({ name: 'juntado.pdf', blob: await pdfBlob(out), info: plural(out.getPageCount(), 'página') });
  } });

/* organizar: grade de miniaturas */
register({ group: 'Organizar', id: 'organizar', name: 'Organizar páginas', keys: 'reordenar mover apagar excluir girar inserir', ...PDF,
  afterRun() { renderPages(); },
  desc: 'Veja todas as páginas, arraste para reordenar, gire, apague ou insira páginas em branco. Dá para misturar páginas de PDFs diferentes.',
  btn: 'Salvar', opts: [],
  init() {
    state.pages = []; state.srcFiles = [];
    $('#files').hidden = true;
    $('#extra').innerHTML = `<div class="pgtools" hidden><button class="ghost" data-pa="blank">Página em branco</button><button class="ghost" data-pa="rev">Inverter</button><button class="ghost" data-pa="rotall">Girar todas</button></div><div id="pages" class="pages"></div>`;
    $('#extra').addEventListener('click', e => {
      const b = e.target.closest('[data-pa]');
      if (b && !state.busy) {
        const P = state.pages;
        if (b.dataset.pa === 'blank') P.push({ blank: true, rot: 0, key: key() });
        if (b.dataset.pa === 'rev') P.reverse();
        if (b.dataset.pa === 'rotall') P.forEach(p => p.rot = (p.rot + 90) % 360);
        renderPages();
      } else pageAction(e);
    });
    bindPageDrag();
  },
  async onFiles(files) {
    const fresh = files.filter(f => !state.srcFiles.includes(f));
    state.files = []; // o controle é pela grade
    $('#go').disabled = true;
    try { await need('pdfjs', 'pdflib'); } catch (e) { return toast(e.message); }
    state.busy = true;
    for (const f of fresh) {
      try {
        const pdf = await pdfjsDoc(f);
        state.srcFiles.push(f);
        const fi = state.srcFiles.length;
        for (let i = 1; i <= pdf.numPages; i++) {
          setStatus(`${i} de ${pdf.numPages}`);
          progress(i / pdf.numPages);
          const page = await pdf.getPage(i), v = page.getViewport({ scale: 1 });
          const c = await renderPage(page, 260 / Math.max(v.width, v.height));
          state.pages.push({ src: f, fi, i: i - 1, rot: 0, thumb: c.toDataURL('image/jpeg', 0.7), key: key(), w: v.width, h: v.height });
          if (i % 6 === 0) renderPages();
        }
        pdf.destroy();
      } catch (e) { toast(e.message); }
    }
    state.busy = false;
    progress(null);
    renderPages();
  },
  async handler() {
    const pages = state.pages;
    if (!pages.length) throw new Error('Não sobrou nenhuma página.');
    const out = await PDFLib.PDFDocument.create(), docs = new Map();
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      if (p.blank) {
        const ref = pages.find(x => !x.blank);
        const pg = out.addPage(ref ? [ref.w, ref.h] : OF.PAGES.a4);
        if (p.rot) pg.setRotation(PDFLib.degrees(p.rot));
      } else {
        if (!docs.has(p.src)) docs.set(p.src, await loadPdf(p.src));
        const [cp] = await out.copyPages(docs.get(p.src), [p.i]);
        if (p.rot) cp.setRotation(PDFLib.degrees((cp.getRotation().angle + p.rot) % 360));
        out.addPage(cp);
      }
      progress((i + 1) / pages.length);
    }
    const name = state.srcFiles.length === 1 ? base(state.srcFiles[0].name) + '-organizado.pdf' : 'organizado.pdf';
    state.results.push({ name, blob: await pdfBlob(out), info: plural(out.getPageCount(), 'página') });
    state.files = [];
  } });
const key = () => Math.random().toString(36).slice(2);
let dragKey = null;
function renderPages() {
  const box = $('#pages'); if (!box) return;
  const multi = (state.srcFiles || []).length > 1, P = state.pages, n = P.length;
  box.innerHTML = P.map((p, k) => `<div class="pg" draggable="true" data-k="${p.key}">
    <div class="th">${p.blank ? '<span class="blank" style="transform:rotate(' + p.rot + 'deg)">em branco</span>' : `<img src="${p.thumb}" alt="Página ${p.i + 1}" style="transform:rotate(${p.rot}deg)">`}</div>
    <div class="lb"><span>${k + 1}</span><span>${p.blank ? 'nova' : (multi ? 'arq. ' + p.fi + ', ' : '') + 'pág. ' + (p.i + 1)}</span></div>
    <div class="ctl">
      <button class="icon" data-a="left" aria-label="Mover para trás" ${k === 0 ? 'disabled' : ''}>&#8592;</button>
      <button class="icon" data-a="rot" aria-label="Girar 90 graus">&#8635;</button>
      <button class="icon" data-a="dup" aria-label="Duplicar página">&#10697;</button>
      <button class="icon" data-a="del" aria-label="Apagar página">&#215;</button>
      <button class="icon" data-a="right" aria-label="Mover para frente" ${k === n - 1 ? 'disabled' : ''}>&#8594;</button>
    </div></div>`).join('');
  const tools = $('.pgtools'); if (tools) tools.hidden = !n;
  $('#go').disabled = !n || state.busy;
  $('#clear').hidden = !n;
  if (!state.busy) setStatus(n ? plural(n, 'página') : '');
}
function pageAction(e) {
  const b = e.target.closest('button[data-a]'), card = e.target.closest('.pg');
  if (!b || !card || state.busy) return;
  const P = state.pages, k = P.findIndex(p => p.key === card.dataset.k), a = b.dataset.a;
  if (a === 'rot') P[k].rot = (P[k].rot + 90) % 360;
  if (a === 'del') P.splice(k, 1);
  if (a === 'dup') P.splice(k + 1, 0, { ...P[k], key: key() });
  if (a === 'left' && k > 0) [P[k - 1], P[k]] = [P[k], P[k - 1]];
  if (a === 'right' && k < P.length - 1) [P[k + 1], P[k]] = [P[k], P[k + 1]];
  renderPages();
  if (a === 'left' || a === 'right') $(`.pg[data-k="${P[a === 'left' ? k - 1 : k + 1].key}"] [data-a="${a}"]`)?.focus();
}
function bindPageDrag() {
  const box = $('#pages');
  box.addEventListener('dragstart', e => { const c = e.target.closest('.pg'); if (!c) return; dragKey = c.dataset.k; c.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragKey); });
  box.addEventListener('dragend', () => { dragKey = null; box.querySelectorAll('.pg').forEach(x => x.classList.remove('drag', 'tgt')); });
  box.addEventListener('dragover', e => { const c = e.target.closest('.pg'); if (!c || !dragKey) return; e.preventDefault(); box.querySelectorAll('.pg.tgt').forEach(x => x !== c && x.classList.remove('tgt')); c.classList.add('tgt'); });
  box.addEventListener('drop', e => {
    const c = e.target.closest('.pg'); if (!c || !dragKey) return;
    e.preventDefault(); e.stopPropagation();
    const P = state.pages, from = P.findIndex(p => p.key === dragKey), to = P.findIndex(p => p.key === c.dataset.k);
    if (from < 0 || to < 0 || from === to) return;
    const [m] = P.splice(from, 1); P.splice(to, 0, m);
    renderPages();
  });
}

register({ group: 'Organizar', id: 'dividir', name: 'Dividir e extrair', keys: 'separar split extrair páginas', ...PDF,
  desc: 'Tire só as páginas que precisa, separe por intervalos, a cada N páginas, ou salve cada página como um PDF.',
  btn: 'Dividir', zipName: 'paginas.zip', opts: ['split', 'ranges', 'every'],
  options: {
    split: { label: 'Como dividir', choices: [['extract', 'Extrair páginas'], ['ranges', 'Um PDF por intervalo'], ['every', 'A cada N páginas'], ['each', 'Uma por página']] },
    ranges: { label: 'Páginas', type: 'text', def: '', ph: '1-3, 5, 8-10' },
    every: { label: 'A cada N páginas', type: 'number', def: '2', min: 1, max: 9999 },
  },
  async handler(errors) {
    const mode = opt('split');
    for (const f of state.files) {
      setStatus(`Dividindo ${f.name}`);
      try {
        const src = await loadPdf(f), n = src.getPageCount();
        let groups;
        if (mode === 'each') groups = range(1, n).map(i => [[i, i]]);
        else if (mode === 'every') { const k = Math.max(1, Math.floor(+opt('every') || 1)); groups = []; for (let i = 1; i <= n; i += k) groups.push([[i, Math.min(n, i + k - 1)]]); }
        else { const r = parseRanges(opt('ranges'), n); groups = mode === 'ranges' ? r.map(x => [x]) : [r]; }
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
  } });

register({ group: 'Organizar', id: 'girar', name: 'Girar PDF', keys: 'rotacionar virar deitado', ...PDF,
  desc: 'Gire todas as páginas, só as pares ou ímpares, ou as que você escolher.', btn: 'Girar', opts: ['angle', 'which', 'pages'],
  options: { angle: { label: 'Girar', choices: [['90', '90° direita'], ['270', '90° esquerda'], ['180', '180°']] }, ...WHICH },
  async handler(errors) {
    const ang = +opt('angle');
    await eachPdf(errors, '-girado', async doc => {
      const pages = doc.getPages();
      for (const i of pickPages(opt('which'), opt('pages'), pages.length)) pages[i].setRotation(PDFLib.degrees((pages[i].getRotation().angle + ang) % 360));
    });
  } });

/* recortar: automático (tira bordas brancas) ou margens manuais, com prévia */
register({ group: 'Organizar', id: 'recortar', name: 'Recortar margens', keys: 'cortar crop bordas margem', ...PDF,
  desc: 'Tire as bordas brancas automaticamente ou corte uma medida fixa de cada lado.', btn: 'Recortar',
  opts: ['cropMode', 'cTop', 'cRight', 'cBottom', 'cLeft', 'which', 'pages'],
  options: {
    cropMode: { label: 'Modo', choices: [['auto', 'Automático'], ['manual', 'Manual (mm)']] },
    cTop: { label: 'Em cima (mm)', type: 'number', def: '10', min: 0, max: 500, step: 0.5 },
    cRight: { label: 'Direita (mm)', type: 'number', def: '10', min: 0, max: 500, step: 0.5 },
    cBottom: { label: 'Embaixo (mm)', type: 'number', def: '10', min: 0, max: 500, step: 0.5 },
    cLeft: { label: 'Esquerda (mm)', type: 'number', def: '10', min: 0, max: 500, step: 0.5 },
    ...WHICH,
  },
  init() {
    $('#extra').innerHTML = '<div class="cropview" hidden><canvas id="cropc"></canvas></div>';
    document.querySelectorAll('#o-cropMode,#o-cTop,#o-cRight,#o-cBottom,#o-cLeft').forEach(e => e.addEventListener('input', cropPreview));
  },
  async onFiles() { await cropPreview(); },
  async handler(errors) {
    await need('pdfjs');
    const auto = opt('cropMode') === 'auto', mm = 72 / 25.4;
    const m = ['cTop', 'cRight', 'cBottom', 'cLeft'].map(k => Math.max(0, +opt(k) || 0) * mm);
    for (let fi = 0; fi < state.files.length; fi++) {
      const f = state.files[fi];
      try {
        const doc = await loadPdf(f), pages = doc.getPages();
        const pdf = auto ? await pdfjsDoc(f) : null;
        const sel = pickPages(opt('which'), opt('pages'), pages.length);
        for (let k = 0; k < sel.length; k++) {
          const i = sel[k], p = pages[i], box = p.getCropBox();
          setStatus(`${f.name}: página ${i + 1}`);
          let [t, r, b, l] = m;
          if (auto) [t, r, b, l] = await whiteMargins(await pdf.getPage(i + 1), box);
          /* as margens são na página como ela aparece; converte para a página sem rotação */
          const rot = p.getRotation().angle % 360;
          const map = { 0: [t, r, b, l], 90: [l, t, r, b], 180: [b, l, t, r], 270: [r, b, l, t] }[rot] || [t, r, b, l];
          [t, r, b, l] = map;
          const w = box.width - l - r, h = box.height - t - b;
          if (w < 20 || h < 20) throw new Error('o recorte é maior que a página.');
          p.setCropBox(box.x + l, box.y + b, w, h);
          p.setMediaBox(box.x + l, box.y + b, w, h);
          progress((fi + (k + 1) / sel.length) / state.files.length);
        }
        pdf?.destroy();
        state.results.push({ name: base(f.name) + '-recortado.pdf', blob: await pdfBlob(doc), info: plural(pages.length, 'página') });
      } catch (e) { errors.push(e.message.startsWith(f.name) ? e.message : `${f.name}: ${e.message}`); }
    }
  } });
async function whiteMargins(page, box) {
  const v = page.getViewport({ scale: 1 }), s = 1.2;
  const c = await renderPage(page, s), ctx = c.getContext('2d'), { width: W, height: H } = c;
  const d = ctx.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    if (d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  c.width = c.height = 0;
  if (x1 < 0) return [0, 0, 0, 0];
  const pad = 12;
  const px = q => q / s;
  /* em pontos da página exibida (já com rotação) */
  return [Math.max(0, px(y0) - pad), Math.max(0, v.width - px(x1 + 1) - pad), Math.max(0, v.height - px(y1 + 1) - pad), Math.max(0, px(x0) - pad)].map(z => Math.max(0, z));
}
let cropTok = 0;
async function cropPreview() {
  const f = state.files[0], view = $('.cropview');
  if (!f || !view) return;
  const tok = ++cropTok;
  try {
    const pdf = await pdfjsDoc(f), page = await pdf.getPage(1), v = page.getViewport({ scale: 1 });
    const s = Math.min(1.2, 420 / v.width);
    const c = await renderPage(page, s);
    let [t, r, b, l] = opt('cropMode') === 'auto' ? await whiteMargins(page) : ['cTop', 'cRight', 'cBottom', 'cLeft'].map(k => Math.max(0, +opt(k) || 0) * 72 / 25.4);
    pdf.destroy();
    if (tok !== cropTok) return;
    const out = $('#cropc'); out.width = c.width; out.height = c.height;
    const ctx = out.getContext('2d');
    ctx.drawImage(c, 0, 0);
    ctx.fillStyle = 'rgba(200,55,30,0.35)';
    ctx.fillRect(0, 0, c.width, t * s); ctx.fillRect(0, c.height - b * s, c.width, b * s);
    ctx.fillRect(0, t * s, l * s, c.height - (t + b) * s); ctx.fillRect(c.width - r * s, t * s, r * s, c.height - (t + b) * s);
    view.hidden = false;
  } catch (e) { toast(e.message); }
}

/* =================== CONVERTER DE PDF =================== */
/* Lê o texto de uma página em linhas, com posição, tamanho e negrito */
async function pageLines(page) {
  const v = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const items = [];
  for (const it of tc.items) {
    if (!it.str || !it.str.trim() && !it.hasEOL) { if (it.str) items.push(null); continue; }
    const tr = pdfjsLib.Util.transform(v.transform, it.transform);
    const size = Math.hypot(tr[2], tr[3]) || it.height || 10;
    const st = tc.styles[it.fontName] || {};
    items.push({ x: tr[4], y: tr[5], w: it.width * (v.scale || 1), size, str: it.str, bold: /bold|black|heavy|semibold/i.test(it.fontName + ' ' + (st.fontFamily || '')) });
  }
  const list = items.filter(Boolean).sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const it of list) {
    const ln = lines.find(l => Math.abs(l.y - it.y) < Math.max(2, Math.min(l.size, it.size) * 0.5));
    if (ln) { ln.items.push(it); ln.size = Math.max(ln.size, it.size); } else lines.push({ y: it.y, size: it.size, items: [it] });
  }
  lines.sort((a, b) => a.y - b.y);
  for (const l of lines) {
    l.items.sort((a, b) => a.x - b.x);
    l.x = l.items[0].x;
    l.x1 = Math.max(...l.items.map(i => i.x + i.w));
    /* células: separa quando há um vão grande entre pedaços de texto */
    l.cells = [];
    let cur = null;
    for (const it of l.items) {
      if (cur && it.x - cur.x1 < it.size * 1.2) { cur.text += (it.x - cur.x1 > it.size * 0.15 && !/\s$/.test(cur.text) && !/^\s/.test(it.str) ? ' ' : '') + it.str; cur.x1 = it.x + it.w; }
      else { cur = { x: it.x, x1: it.x + it.w, text: it.str }; l.cells.push(cur); }
    }
    l.text = l.cells.map(c => c.text.trim()).join('   ');
    l.bold = l.items.every(i => i.bold);
  }
  return { lines, width: v.width, height: v.height };
}
function paragraphs(lines, width) {
  const sizes = lines.map(l => l.size).sort((a, b) => a - b);
  const body = sizes[Math.floor(sizes.length / 2)] || 11;
  const out = [];
  let cur = null, prev = null;
  for (const l of lines) {
    /* linhas com várias colunas viram linhas de tabela */
    if (l.cells.length >= 2) {
      const last = out[out.length - 1];
      if (last?.table && prev && l.y - prev.y < Math.max(l.size, prev.size) * 2.6) last.table.push(l);
      else out.push({ table: [l], size: l.size });
      cur = null; prev = l; continue;
    }
    const gap = prev ? l.y - prev.y : 0;
    const heading = l.size > body * 1.25 || (l.bold && l.text.length < 90 && l.size >= body);
    const newPara = !cur || heading || cur.heading || gap > Math.max(l.size, prev.size) * 1.75 || Math.abs(l.size - prev.size) > 1.5 || (prev.x1 < width * 0.62 && prev.text.length < 60);
    if (newPara) { cur = { text: l.text, size: l.size, heading, bold: l.bold, align: Math.abs((l.x + l.x1) / 2 - width / 2) < width * 0.06 && l.x > width * 0.2 ? 'center' : 'left' }; out.push(cur); }
    else cur.text += (/-$/.test(cur.text) ? '' : ' ') + l.text.trim();
    prev = l;
  }
  /* uma "tabela" de uma linha só volta a ser texto */
  return { paras: out.map(p => p.table && p.table.length < 2 ? { text: p.table[0].text, size: p.size, bold: p.table[0].bold, align: 'left' } : p), body };
}
/* distribui as células de várias linhas em colunas comuns */
function gridOf(lines) {
  const cols = [];
  for (const x of lines.flatMap(l => l.cells.map(c => c.x)).sort((a, b) => a - b)) {
    const c = cols.find(c => Math.abs(c.x - x) < 14);
    if (c) { c.n++; c.x = (c.x * (c.n - 1) + x) / c.n; } else cols.push({ x, n: 1 });
  }
  cols.sort((a, b) => a.x - b.x);
  return { cols, rows: lines.map(l => {
    const row = [];
    for (const c of l.cells) {
      let k = 0, best = Infinity;
      cols.forEach((col, j) => { const d = Math.abs(col.x - c.x); if (d < best) { best = d; k = j; } });
      while (row[k] != null && k < cols.length) k++;
      row[k] = c.text.trim();
    }
    return Array.from({ length: cols.length }, (_, i) => row[i] ?? '');
  }) };
}
const xmlEsc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
async function makeDocx(bodyXml, images, pageW, pageH, landscape) {
  await need('jszip');
  const zip = new JSZip();
  const rels = images.map((im, i) => `<Relationship Id="rIdImg${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/img${i}.jpg"/>`).join('');
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`);
  images.forEach((im, i) => zip.file(`word/media/img${i}.jpg`, im));
  const tw = v => Math.round(v * 20);
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${bodyXml}<w:sectPr><w:pgSz w:w="${tw(pageW)}" w:h="${tw(pageH)}"${landscape ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${images.length ? 0 : 1134}" w:right="${images.length ? 0 : 1134}" w:bottom="${images.length ? 0 : 1134}" w:left="${images.length ? 0 : 1134}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
const PB = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
function picXml(i, wPt, hPt) {
  const e = v => Math.round(v * 12700);
  return `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${e(wPt)}" cy="${e(hPt)}"/><wp:docPr id="${i + 1}" name="Pagina ${i + 1}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${i + 1}" name="p${i}.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg${i}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${e(wPt)}" cy="${e(hPt)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}

register({ group: 'Converter de PDF', id: 'pdf-word', name: 'PDF para Word', keys: 'docx editar texto', ...PDF,
  desc: 'Transforma o PDF num documento .docx para editar no Word, com títulos e parágrafos.', btn: 'Converter',
  opts: ['wordMode'], zipName: 'word.zip',
  options: { wordMode: { label: 'Como converter', choices: [['text', 'Texto editável'], ['image', 'Cópia fiel (imagem)']],
    } },
  async handler(errors) {
    await need('pdfjs');
    const mode = opt('wordMode');
    for (let fi = 0; fi < state.files.length; fi++) {
      const f = state.files[fi];
      try {
        const pdf = await pdfjsDoc(f);
        let body = '', images = [], chars = 0, pw = 595.28, ph = 841.89;
        for (let i = 1; i <= pdf.numPages; i++) {
          setStatus(`${f.name}: página ${i} de ${pdf.numPages}`);
          const page = await pdf.getPage(i);
          const v = page.getViewport({ scale: 1 });
          if (i === 1) { pw = v.width; ph = v.height; }
          if (mode === 'image') {
            const c = await renderPage(page, 2);
            images.push(await canvasBytes(c, 'image/jpeg', 0.88));
            body += (i > 1 ? PB : '') + picXml(i - 1, pw, ph * (v.height / v.width) / (ph / pw));
            c.width = c.height = 0;
          } else {
            const { lines, width } = await pageLines(page);
            const { paras, body: bs } = paragraphs(lines, width);
            if (i > 1) body += PB;
            for (const p of paras) {
              if (p.table) {
                const { rows, cols } = gridOf(p.table), sz = Math.round(clamp(p.size, 6, 40) * 2);
                const avail = 9638, cw = Math.floor(avail / cols.length);
                const bd = '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="999999"/>`).join('') + '</w:tblBorders>';
                body += `<w:tbl><w:tblPr><w:tblW w:w="${avail}" w:type="dxa"/>${bd}</w:tblPr><w:tblGrid>${cols.map(() => `<w:gridCol w:w="${cw}"/>`).join('')}</w:tblGrid>` +
                  rows.map((r, ri) => `<w:tr>${r.map(c => { chars += c.length; return `<w:tc><w:tcPr><w:tcW w:w="${cw}" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:spacing w:after="0"/></w:pPr><w:r><w:rPr>${ri === 0 && p.table[0].bold ? '<w:b/>' : ''}<w:sz w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(c)}</w:t></w:r></w:p></w:tc>`; }).join('')}</w:tr>`).join('') +
                  '</w:tbl><w:p/>';
                continue;
              }
              chars += p.text.length;
              const sz = Math.round(clamp(p.size, 6, 72) * 2);
              const style = p.heading ? (p.size > bs * 1.6 ? 'Heading1' : 'Heading2') : '';
              body += `<w:p><w:pPr>${p.align === 'center' ? '<w:jc w:val="center"/>' : ''}<w:spacing w:after="${p.heading ? 120 : 160}"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>${p.bold || style ? '<w:b/>' : ''}<w:sz w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(p.text)}</w:t></w:r></w:p>`;
            }
          }
          progress((fi + i / pdf.numPages) / state.files.length);
        }
        pdf.destroy();
        if (mode !== 'image' && chars < 20) { errors.push(`${f.name}: o PDF parece ser uma imagem digitalizada, sem texto. Rode o OCR primeiro (Otimizar › OCR) ou escolha "Cópia fiel".`); continue; }
        const blob = await makeDocx(body || '<w:p/>', images, pw, ph, pw > ph);
        state.results.push({ name: base(f.name) + '.docx', blob, info: plural(pdf.numPages, 'página') });
      } catch (e) { errors.push(e.message.startsWith(f.name) ? e.message : `${f.name}: ${e.message}`); }
    }
  } });

/* número no formato brasileiro ou internacional */
function toNumber(s) {
  const t = s.trim().replace(/^R\$\s*/, '').replace(/\s/g, '');
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) || /^-?\d+,\d+$/.test(t)) return +t.replace(/\./g, '').replace(',', '.');
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) return +t.replace(/,/g, '');
  if (/^-?\d+(\.\d+)?$/.test(t)) return +t;
  return null;
}
register({ group: 'Converter de PDF', id: 'pdf-excel', name: 'PDF para Excel', keys: 'xlsx planilha tabela', ...PDF,
  desc: 'Tira as tabelas do PDF para uma planilha .xlsx. Funciona melhor com relatórios e extratos gerados por sistema.',
  btn: 'Converter', opts: ['sheets'], zipName: 'planilhas.zip',
  options: { sheets: { label: 'Abas', choices: [['page', 'Uma aba por página'], ['one', 'Tudo numa aba só']] } },
  async handler(errors) {
    await need('pdfjs', 'xlsx');
    for (const f of state.files) {
      try {
        const pdf = await pdfjsDoc(f), wb = XLSX.utils.book_new(), all = [];
        let cells = 0;
        for (let i = 1; i <= pdf.numPages; i++) {
          setStatus(`${f.name}: página ${i} de ${pdf.numPages}`);
          const { lines } = await pageLines(await pdf.getPage(i));
          const rows = gridOf(lines).rows.map(r => r.map(t => { if (t) cells++; const n = toNumber(t); return n != null ? n : t; }));
          if (opt('sheets') === 'page') XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows.length ? rows : [['']]), `Página ${i}`);
          else all.push(...rows, []);
          progress(i / pdf.numPages);
        }
        pdf.destroy();
        if (cells < 3) { errors.push(`${f.name}: não achei texto no PDF. Se ele for digitalizado, rode o OCR primeiro.`); continue; }
        if (opt('sheets') === 'one') XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(all), 'PDF');
        const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
        state.results.push({ name: base(f.name) + '.xlsx', blob: new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), info: plural(pdf.numPages, 'página') });
      } catch (e) { errors.push(e.message.startsWith(f.name) ? e.message : `${f.name}: ${e.message}`); }
    }
  } });

register({ group: 'Converter de PDF', id: 'pdf-powerpoint', name: 'PDF para PowerPoint', keys: 'pptx slides apresentação', ...PDF,
  desc: 'Cada página vira um slide de uma apresentação .pptx, com a mesma aparência.', btn: 'Converter', opts: [], zipName: 'apresentacoes.zip',
  async handler(errors) {
    await need('pdfjs', 'pptxgen');
    for (const f of state.files) {
      try {
        const pdf = await pdfjsDoc(f), pptx = new PptxGenJS();
        const v1 = (await pdf.getPage(1)).getViewport({ scale: 1 });
        const W = 10, H = +(10 * v1.height / v1.width).toFixed(3);
        pptx.defineLayout({ name: 'PDF', width: W, height: H });
        pptx.layout = 'PDF';
        for (let i = 1; i <= pdf.numPages; i++) {
          setStatus(`${f.name}: página ${i} de ${pdf.numPages}`);
          const page = await pdf.getPage(i), v = page.getViewport({ scale: 1 });
          const c = await renderPage(page, 1600 / Math.max(v.width, v.height));
          const s = Math.min(W / v.width, H / v.height), w = v.width * s, h = v.height * s;
          pptx.addSlide().addImage({ data: c.toDataURL('image/jpeg', 0.88), x: (W - w) / 2, y: (H - h) / 2, w, h });
          c.width = c.height = 0;
          progress(i / pdf.numPages);
        }
        pdf.destroy();
        const blob = await pptx.write({ outputType: 'blob' });
        state.results.push({ name: base(f.name) + '.pptx', blob, info: plural(pdf.numPages, 'slide') });
      } catch (e) { errors.push(e.message.startsWith(f.name) ? e.message : `${f.name}: ${e.message}`); }
    }
  } });

register({ group: 'Converter de PDF', id: 'pdf-imagens', name: 'PDF para imagens', keys: 'jpg png foto', ...PDF,
  desc: 'Cada página vira uma imagem JPG ou PNG.', btn: 'Converter', opts: ['fmt', 'res', 'which', 'pages'], zipName: 'imagens.zip',
  options: {
    fmt: { label: 'Formato', choices: [['jpg', 'JPG'], ['png', 'PNG']] },
    res: { label: 'Resolução', choices: [['2', 'Alta (144 ppp)'], ['1.5', 'Média (108 ppp)'], ['4.1667', 'Impressão (300 ppp)']] }, ...WHICH,
  },
  async handler(errors) {
    await need('pdfjs');
    const fmt = opt('fmt'), scale = +opt('res'), mime = fmt === 'png' ? 'image/png' : 'image/jpeg';
    for (let k = 0; k < state.files.length; k++) {
      const f = state.files[k];
      try {
        const pdf = await pdfjsDoc(f), pad = String(pdf.numPages).length;
        const sel = pickPages(opt('which'), opt('pages'), pdf.numPages);
        for (let j = 0; j < sel.length; j++) {
          const i = sel[j] + 1;
          setStatus(`${f.name}: página ${i} de ${pdf.numPages}`);
          const c = await renderPage(await pdf.getPage(i), scale, { forms: true });
          const blob = await new Promise(r => c.toBlob(r, mime, 0.9));
          state.results.push({ name: `${base(f.name)}-${String(i).padStart(pad, '0')}.${fmt}`, blob, info: `${c.width} × ${c.height} px` });
          c.width = c.height = 0;
          progress((k + (j + 1) / sel.length) / state.files.length);
        }
        pdf.destroy();
      } catch (e) { errors.push(e.message.startsWith(f.name) ? e.message : `${f.name}: ${e.message}`); }
    }
  } });

register({ group: 'Converter de PDF', id: 'pdf-texto', name: 'PDF para texto', keys: 'txt copiar extrair', ...PDF,
  desc: 'Extrai todo o texto do PDF num arquivo .txt, página por página.', btn: 'Extrair', opts: [],
  async handler(errors) {
    await need('pdfjs');
    for (const f of state.files) {
      try {
        const pdf = await pdfjsDoc(f);
        let out = '', chars = 0;
        for (let i = 1; i <= pdf.numPages; i++) {
          const { lines, width } = await pageLines(await pdf.getPage(i));
          const { paras } = paragraphs(lines, width);
          const t = paras.map(p => p.table ? gridOf(p.table).rows.map(r => r.join('\t')).join('\n') : p.text).join('\n\n');
          chars += t.length;
          out += (i > 1 ? '\n\n' : '') + `--- Página ${i} ---\n\n` + t;
          progress(i / pdf.numPages);
        }
        pdf.destroy();
        if (chars < 10) { errors.push(`${f.name}: não achei texto. Se o PDF for digitalizado, use o OCR.`); continue; }
        state.results.push({ name: base(f.name) + '.txt', blob: new Blob([out], { type: 'text/plain;charset=utf-8' }), info: `${chars.toLocaleString('pt-BR')} caracteres` });
      } catch (e) { errors.push(e.message.startsWith(f.name) ? e.message : `${f.name}: ${e.message}`); }
    }
  } });

/* =================== EDITAR (simples) =================== */
register({ group: 'Editar e assinar', id: 'marca-dagua', name: 'Marca d\u2019água', keys: 'confidencial carimbo cópia logo', ...PDF,
  desc: 'Escreva um texto, como CONFIDENCIAL ou CÓPIA, ou ponha uma imagem (logotipo) em todas as páginas.', btn: 'Aplicar',
  opts: ['wmType', 'wmText', 'wmImg', 'wmPos', 'wmSize', 'wmOpacity', 'wmColor', 'which', 'pages'],
  options: {
    wmType: { label: 'Tipo', choices: [['text', 'Texto'], ['image', 'Imagem']] },
    wmText: { label: 'Texto', type: 'text', def: 'CONFIDENCIAL' },
    wmImg: { label: 'Imagem (PNG ou JPG)', type: 'file' },
    wmPos: { label: 'Posição', choices: [['diag', 'Diagonal'], ['center', 'Centro'], ['tile', 'Repetida'], ['br', 'Canto inferior'], ['tl', 'Canto superior']] },
    wmSize: { label: 'Tamanho', type: 'number', def: '60', min: 8, max: 400, },
    wmOpacity: { label: 'Transparência', choices: [['0.2', 'Discreta'], ['0.35', 'Média'], ['0.55', 'Forte'], ['1', 'Sem transparência']] },
    wmColor: { label: 'Cor do texto', type: 'color', def: '#808080' },
    ...WHICH,
  },
  init() { const f = $('#o-wmImg'); if (f) f.accept = 'image/png,image/jpeg'; },
  async handler(errors) {
    const type = opt('wmType'), text = opt('wmText').trim(), op = +opt('wmOpacity'), pos = opt('wmPos');
    const size = clamp(+opt('wmSize') || 60, 4, 400);
    const hex = opt('wmColor') || '#808080', rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    let imgBytes = null, isPng = false;
    if (type === 'image') {
      const file = $('#o-wmImg')?.files?.[0];
      if (!file) throw new Error('Escolha a imagem da marca d\u2019água.');
      imgBytes = new Uint8Array(await file.arrayBuffer()); isPng = /png/i.test(file.type) || /\.png$/i.test(file.name);
    } else if (!text) throw new Error('Escreva o texto da marca d\u2019água.');
    await eachPdf(errors, '-marca', async doc => {
      const font = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
      const img = imgBytes ? await (isPng ? doc.embedPng(imgBytes) : doc.embedJpg(imgBytes)) : null;
      if (!img) checkText(font, text);
      const pages = doc.getPages();
      for (const i of pickPages(opt('which'), opt('pages'), pages.length)) {
        const p = pages[i], { width: W, height: H } = p.getSize(), box = p.getCropBox();
        const put = (cx, cy, ang) => {
          const a = ang * Math.PI / 180;
          if (img) {
            const w = W * size / 100, h = w * img.height / img.width;
            p.drawImage(img, { x: cx - (w / 2) * Math.cos(a) + (h / 2) * Math.sin(a), y: cy - (w / 2) * Math.sin(a) - (h / 2) * Math.cos(a), width: w, height: h, opacity: op, rotate: PDFLib.degrees(ang) });
          } else {
            const fs = pos === 'diag' ? Math.min(size, Math.hypot(W, H) * 0.8 / Math.max(1, font.widthOfTextAtSize(text, 1))) : size;
            const tw = font.widthOfTextAtSize(text, fs), c = fs * 0.35;
            p.drawText(text, { x: cx - (tw / 2) * Math.cos(a) + c * Math.sin(a), y: cy - (tw / 2) * Math.sin(a) - c * Math.cos(a), size: fs, font, color: PDFLib.rgb(...rgb), opacity: op, rotate: PDFLib.degrees(ang) });
          }
        };
        const X = box.x, Y = box.y, cw = box.width, ch = box.height;
        const diag = Math.atan2(ch, cw) * 180 / Math.PI;
        if (pos === 'diag') put(X + cw / 2, Y + ch / 2, diag);
        else if (pos === 'center') put(X + cw / 2, Y + ch / 2, 0);
        else if (pos === 'tile') { for (let yy = 1; yy <= 4; yy++) for (let xx = 1; xx <= 3; xx++) put(X + cw * (xx - 0.5) / 3, Y + ch * (yy - 0.5) / 4, 30); }
        else {
          const ew = img ? W * size / 100 : font.widthOfTextAtSize(text, size), eh = img ? ew * img.height / img.width : size;
          put(pos === 'br' ? X + cw - 24 - ew / 2 : X + 24 + ew / 2, pos === 'br' ? Y + 24 + eh / 2 : Y + ch - 24 - eh / 2, 0);
        }
      }
    });
  } });

register({ group: 'Editar e assinar', id: 'numerar', name: 'Numerar páginas', keys: 'número paginação rodapé cabeçalho', ...PDF,
  desc: 'Coloque número em todas as páginas, com texto de cabeçalho ou rodapé se quiser.', btn: 'Numerar',
  opts: ['numPos', 'numFmt', 'numStart', 'numSize', 'numSkip', 'numExtra'],
  options: {
    numPos: { label: 'Posição', choices: [['bc', 'Embaixo, centro'], ['br', 'Embaixo, direita'], ['bl', 'Embaixo, esquerda'], ['tr', 'Em cima, direita'], ['tc', 'Em cima, centro'], ['tl', 'Em cima, esquerda']] },
    numFmt: { label: 'Formato', choices: [['n', '1'], ['nt', '1 / 10'], ['pag', 'Página 1 de 10'], ['p', 'Página 1'], ['dash', '- 1 -']] },
    numStart: { label: 'Começar em', type: 'number', def: '1', min: 0, max: 99999 },
    numSize: { label: 'Tamanho da letra', type: 'number', def: '11', min: 6, max: 48 },
    numSkip: { label: 'Pular páginas iniciais', type: 'number', def: '0', min: 0, max: 9999, },
    numExtra: { label: 'Texto extra', type: 'text', def: '', ph: 'Opcional' },
  },
  async handler(errors) {
    const pos = opt('numPos'), fm = opt('numFmt'), start = Math.max(0, Math.floor(+opt('numStart') || 0));
    const size = clamp(+opt('numSize') || 11, 6, 48), skip = Math.max(0, Math.floor(+opt('numSkip') || 0)), extra = opt('numExtra').trim();
    await eachPdf(errors, '-numerado', async doc => {
      const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
      if (extra) checkText(font, extra);
      const pages = doc.getPages(), total = pages.length - skip + start - 1;
      pages.forEach((p, i) => {
        if (i < skip) return;
        const n = i - skip + start;
        let txt = { n: `${n}`, nt: `${n} / ${total}`, pag: `Página ${n} de ${total}`, p: `Página ${n}`, dash: `- ${n} -` }[fm];
        if (extra) txt = pos[1] === 'l' ? `${txt}   ${extra}` : `${extra}   ${txt}`;
        const box = p.getCropBox(), tw = font.widthOfTextAtSize(txt, size), m = 28;
        const rot = p.getRotation().angle % 360;
        /* posição na página como ela aparece */
        const vw = rot % 180 ? box.height : box.width, vh = rot % 180 ? box.width : box.height;
        const vx = pos[1] === 'c' ? (vw - tw) / 2 : pos[1] === 'r' ? vw - m - tw : m;
        const vy = pos[0] === 'b' ? m - size * 0.2 : vh - m - size * 0.8;
        const [x, y] = { 0: [vx, vy], 90: [box.width - vy, vx], 180: [box.width - vx, box.height - vy], 270: [vy, box.height - vx] }[rot] || [vx, vy];
        p.drawText(txt, { x: box.x + x, y: box.y + y, size, font, color: PDFLib.rgb(0.15, 0.15, 0.15), rotate: PDFLib.degrees(rot) });
      });
    });
  } });

/* =================== SEGURANÇA =================== */
register({ group: 'Segurança', id: 'proteger', name: 'Proteger com senha', keys: 'senha criptografar bloquear segurança', ...PDF,
  desc: 'Coloque uma senha para abrir o PDF e escolha o que quem abrir pode fazer. Usa criptografia AES-256.',
  btn: 'Proteger', opts: ['pw1', 'pw2', 'permPrint', 'permCopy', 'permEdit'],
  options: {
    pw1: { label: 'Senha', type: 'password', def: '' },
    pw2: { label: 'Repita a senha', type: 'password', def: '' },
    permPrint: { label: 'Permitir imprimir', type: 'check', def: true },
    permCopy: { label: 'Permitir copiar', type: 'check', def: true },
    permEdit: { label: 'Permitir editar', type: 'check', def: false },
  },
  async handler(errors) {
    const pw = $('#o-pw1').value, pw2 = $('#o-pw2').value;
    if (pw.length < 4) throw new Error('Use uma senha com pelo menos 4 caracteres.');
    if (pw !== pw2) throw new Error('As duas senhas não são iguais.');
    if (!crypto?.getRandomValues) throw new Error('Este navegador não oferece criptografia. Atualize o navegador.');
    const owner = Array.from(crypto.getRandomValues(new Uint8Array(18)), b => b.toString(16).padStart(2, '0')).join('');
    const pr = opt('permPrint'), cp = opt('permCopy'), ed = opt('permEdit');
    for (let i = 0; i < state.files.length; i++) {
      const f = state.files[i];
      try {
        const doc = await loadPdf(f);
        doc.encrypt({ userPassword: pw, ownerPassword: owner, permissions: {
          printing: pr ? 'highResolution' : false, copying: cp, contentAccessibility: true,
          modifying: ed, annotating: ed, fillingForms: true, documentAssembly: ed } });
        state.results.push({ name: base(f.name) + '-protegido.pdf', blob: await pdfBlob(doc), info: 'abre só com a senha', password: pw });
      } catch (e) { errors.push(e.message.startsWith(f.name) ? e.message : `${f.name}: ${e.message}`); }
      progress((i + 1) / state.files.length);
    }
    $('#o-pw1').value = $('#o-pw2').value = '';
  } });

register({ group: 'Segurança', id: 'desbloquear', name: 'Desbloquear PDF', keys: 'tirar remover senha liberar', ...PDF,
  desc: 'Tire a senha e as restrições (imprimir, copiar) de um PDF seu. Você precisa saber a senha de abertura, se houver.',
  btn: 'Desbloquear', opts: ['upw'],
  options: { upw: { label: 'Senha do PDF', type: 'password', def: '', } },
  async handler(errors) {
    const pw = $('#o-upw').value;
    for (let i = 0; i < state.files.length; i++) {
      const f = state.files[i];
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        let doc;
        try { doc = await PDFLib.PDFDocument.load(bytes, { password: pw }); }
        catch (e) {
          let enc = false;
          try { enc = (await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true })).isEncrypted; } catch { /* */ }
          throw new Error(enc ? (pw ? 'senha incorreta.' : 'este PDF pede senha para abrir. Digite a senha.') : 'não consegui abrir este PDF.');
        }
        const was = doc.isEncrypted;
        state.results.push({ name: base(f.name) + '-desbloqueado.pdf', blob: await pdfBlob(doc), info: was ? 'sem senha e sem restrições' : 'este PDF já não tinha senha' });
      } catch (e) { errors.push(`${f.name}: ${e.message}`); }
      progress((i + 1) / state.files.length);
    }
    $('#o-upw').value = '';
  } });

/* =================== OTIMIZAR =================== */
register({ group: 'Otimizar', id: 'comprimir', name: 'Comprimir PDF', keys: 'reduzir diminuir tamanho leve email whatsapp', ...PDF,
  desc: 'Deixe o PDF mais leve para mandar por e-mail ou WhatsApp.', btn: 'Comprimir', opts: ['level'],
  options: { level: { label: 'Nível', choices: [['mid', 'Média'], ['low', 'Leve'], ['high', 'Forte'], ['lossless', 'Sem perda (mantém o texto)']] } },
  async handler(errors) {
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
          blob = await pdfBlob(doc, { useObjectStreams: true });
        } else {
          const pdf = await pdfjsDoc(f), out = await PDFLib.PDFDocument.create();
          for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i), vp1 = page.getViewport({ scale: 1 });
            const c = await renderPage(page, cfg[0], { forms: true });
            const img = await out.embedJpg(await canvasBytes(c, 'image/jpeg', cfg[1]));
            out.addPage([vp1.width, vp1.height]).drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
            c.width = c.height = 0;
            progress((k + i / pdf.numPages) / state.files.length);
          }
          pdf.destroy();
          blob = await pdfBlob(out);
        }
        const pct = Math.round((1 - blob.size / f.size) * 100);
        if (blob.size >= f.size) errors.push(`${f.name}: este PDF já está bem otimizado, o resultado ficou maior (${fmtSize(blob.size)}). Tente outro nível ou fique com o original.`);
        else state.results.push({ name: base(f.name) + '-comprimido.pdf', blob, info: `era ${fmtSize(f.size)}, ${pct}% menor` });
      } catch (e) { errors.push(e.message.startsWith(f.name) ? e.message : `${f.name}: ${e.message}`); }
    }
  } });

/* OCR: reconhece o texto de PDFs digitalizados ou imagens */
let ocrWorker = null;
async function getOcr() {
  if (ocrWorker) return ocrWorker;
  await need('tesseract', 'tesspor');
  const abs = p => new URL(p, location.href).href;
  /* idioma embutido em .js: vira blob e o worker busca em blob:...#/por.traineddata.gz */
  const bin = atob(window.TESS_POR), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const langUrl = URL.createObjectURL(new Blob([u8])) + '#';
  ocrWorker = await Tesseract.createWorker('por', 1, {
    workerPath: abs('lib/tesseract/worker.min.js'), corePath: abs('lib/tesseract/'), langPath: langUrl,
    cacheMethod: 'none', gzip: true, workerBlobURL: false,
    logger: m => { if (m.status === 'recognizing text' && ocrWorker?._onProg) ocrWorker._onProg(m.progress); },
    errorHandler: e => console.error(e)
  });
  return ocrWorker;
}
register({ group: 'Otimizar', id: 'ocr', name: 'OCR: reconhecer texto', keys: 'digitalizado escaneado scanner pesquisável texto imagem', ...PDF,
  accept: '.pdf,image/*', exts: ['pdf', ...OF.IMG_EXT],
  desc: 'Transforma PDFs digitalizados e fotos de documentos em PDF pesquisável: dá para buscar, selecionar e copiar o texto.',
  btn: 'Reconhecer', opts: ['ocrOut', 'ocrQ'],
  
  options: {
    ocrOut: { label: 'Resultado', choices: [['pdf', 'PDF pesquisável'], ['txt', 'Texto (.txt)'], ['both', 'Os dois']] },
    ocrQ: { label: 'Qualidade', choices: [['2.4', 'Normal'], ['3.4', 'Alta (lenta)']] },
  },
  async handler(errors) {
    await need('pdfjs');
    setStatus('Carregando…');
    let w;
    try { w = await getOcr(); } catch (e) { console.error(e); ocrWorker = null; throw new Error('Não consegui iniciar o OCR neste navegador. Tente no Chrome, Edge ou Firefox atualizado.'); }
    const outMode = opt('ocrOut'), scale = +opt('ocrQ');
    for (let k = 0; k < state.files.length; k++) {
      const f = state.files[k];
      try {
        const isImg = !/\.pdf$/i.test(f.name);
        let doc, pdf, n;
        if (isImg) {
          doc = await PDFLib.PDFDocument.create();
          await OF.appendImage(doc, f, { page: 'fit', orient: 'auto', margin: 0 });
          const bytes = await doc.save();
          doc = await PDFLib.PDFDocument.load(bytes);
          pdf = await pdfjsDoc(bytes);
        } else { doc = await loadPdf(f); pdf = await pdfjsDoc(f); }
        n = pdf.numPages;
        const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
        let text = '';
        for (let i = 1; i <= n; i++) {
          setStatus(`${f.name}: lendo a página ${i} de ${n}`);
          const page = await pdf.getPage(i), v = page.getViewport({ scale });
          const c = await renderPage(page, scale);
          w._onProg = p => progress((k + (i - 1 + p) / n) / state.files.length);
          const { data } = await w.recognize(c, {}, { text: true, blocks: true });
          c.width = c.height = 0;
          text += (i > 1 ? `\n\n--- Página ${i} ---\n\n` : (n > 1 ? '--- Página 1 ---\n\n' : '')) + (data.text || '').trim();
          if (outMode !== 'txt') {
            const pg = doc.getPage(i - 1);
            for (const b of data.blocks || []) for (const par of b.paragraphs || []) for (const ln of par.lines || []) for (const wd of ln.words || []) {
              const s = safeText(font, wd.text || '').trim();
              if (!s || (wd.confidence ?? 100) < 25) continue;
              const { x0, y0, x1, y1 } = wd.bbox;
              const [ax, ay] = v.convertToPdfPoint(x0, y1), [bx, by] = v.convertToPdfPoint(x1, y1);
              const ang = Math.atan2(by - ay, bx - ax), len = Math.hypot(bx - ax, by - ay);
              const fs = clamp(len / Math.max(0.1, font.widthOfTextAtSize(s, 1)), 1, 300);
              pg.drawText(s, { x: ax, y: ay, size: fs, font, opacity: 0, rotate: PDFLib.radians(ang) });
            }
          }
          await sleep(0);
        }
        pdf.destroy();
        if (outMode !== 'txt') state.results.push({ name: base(f.name) + '-ocr.pdf', blob: await pdfBlob(doc), info: `${plural(n, 'página')}, com texto pesquisável` });
        if (outMode !== 'pdf') state.results.push({ name: base(f.name) + '-ocr.txt', blob: new Blob([text], { type: 'text/plain;charset=utf-8' }), info: `${text.length.toLocaleString('pt-BR')} caracteres` });
      } catch (e) { console.error(e); errors.push(e.message.startsWith(f.name) ? e.message : `${f.name}: ${e.message}`); }
    }
  } });

/* metadados */
register({ group: 'Otimizar', id: 'metadados', name: 'Propriedades do PDF', keys: 'metadados título autor assunto palavras-chave', ...PDF, single: true,
  desc: 'Veja e mude título, autor, assunto e palavras-chave do PDF, ou limpe tudo antes de enviar.', btn: 'Salvar',
  opts: ['mTitle', 'mAuthor', 'mSubject', 'mKeys', 'mCreator', 'mClear'],
  options: {
    mTitle: { label: 'Título', type: 'text', def: '' }, mAuthor: { label: 'Autor', type: 'text', def: '' },
    mSubject: { label: 'Assunto', type: 'text', def: '' }, mKeys: { label: 'Palavras-chave', type: 'text', def: '', ph: 'separadas por vírgula' },
    mCreator: { label: 'Aplicativo de origem', type: 'text', def: '' },
    mClear: { label: 'Apagar tudo', type: 'check', def: false },
  },
  async onFiles(files) {
    await need('pdflib');
    try {
      const d = await loadPdf(files[0]);
      $('#o-mTitle').value = d.getTitle() || ''; $('#o-mAuthor').value = d.getAuthor() || '';
      $('#o-mSubject').value = d.getSubject() || ''; $('#o-mKeys').value = d.getKeywords() || ''; $('#o-mCreator').value = d.getCreator() || '';
      const pd = d.getCreationDate(), md = d.getModificationDate();
      setStatus(`${plural(d.getPageCount(), 'página')}${pd ? ' · criado em ' + pd.toLocaleDateString('pt-BR') : ''}${md ? ' · alterado em ' + md.toLocaleDateString('pt-BR') : ''}`);
    } catch (e) { toast(e.message); }
  },
  async handler(errors) {
    await eachPdf(errors, '', async doc => {
      if (opt('mClear')) {
        doc.setTitle(''); doc.setAuthor(''); doc.setSubject(''); doc.setKeywords([]); doc.setCreator(''); doc.setProducer('');
      } else {
        doc.setTitle(opt('mTitle')); doc.setAuthor(opt('mAuthor')); doc.setSubject(opt('mSubject'));
        doc.setKeywords(opt('mKeys').split(',').map(s => s.trim()).filter(Boolean)); doc.setCreator(opt('mCreator'));
        doc.setProducer('Oficina PDF');
      }
      doc.setModificationDate(new Date());
      return opt('mClear') ? 'propriedades apagadas' : 'propriedades atualizadas';
    });
  } });
}
