/* Editor visual: escrever, assinar, marcar, destacar, apagar e tarjar; e preenchimento de formulários. */
{
'use strict';
const { $, esc, base, clamp, plural, need, register, state, setStatus, progress, toast, pdfBlob, loadPdf, pdfjsDoc,
  renderPage, canvasBytes, dropHTML, bindDrop, renderResults } = window.OF;

const FONTS = {
  helv: { css: 'Arial, Helvetica, sans-serif', pdf: ['Helvetica', 'HelveticaBold'], base: 0.946, label: 'Sem serifa' },
  times: { css: '"Times New Roman", Times, serif', pdf: ['TimesRoman', 'TimesRomanBold'], base: 0.938, label: 'Com serifa' },
  courier: { css: '"Courier New", Courier, monospace', pdf: ['Courier', 'CourierBold'], base: 0.866, label: 'Máquina de escrever' },
};
const TOOLSET = [
  ['select', 'Selecionar', '<path d="M5 3l14 8-6 1.5L10 19z"/>'],
  ['text', 'Texto', '<path d="M5 5h14M12 5v14"/>'],
  ['sign', 'Assinatura', '<path d="M3 17c3-6 5-9 7-9s-1 8 1 8 3-5 5-5 1 4 3 4h2"/>'],
  ['image', 'Imagem', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 16l5-5 5 5 3-3 5 5"/>'],
  ['check', 'Marcar ✓', '<path d="M4 12l5 5 11-11"/>'],
  ['cross', 'Marcar ✗', '<path d="M6 6l12 12M18 6L6 18"/>'],
  ['date', 'Data', '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'],
  ['highlight', 'Destacar', '<path d="M4 20h16M7 16l9-9 3 3-9 9H7z"/>'],
  ['white', 'Apagar (cobrir de branco)', '<rect x="4" y="7" width="16" height="10" rx="1"/><path d="M8 12h8"/>'],
  ['redact', 'Tarja preta', '<rect x="3" y="8" width="18" height="8" fill="currentColor"/>'],
  ['rect', 'Retângulo', '<rect x="4" y="6" width="16" height="12"/>'],
  ['line', 'Linha', '<path d="M4 18L20 6"/>'],
];
const svgI = p => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const AREA = ['highlight', 'white', 'redact', 'rect', 'line'];
const uid = () => Math.random().toString(36).slice(2, 10);
const today = () => new Date().toLocaleDateString('pt-BR');

let E = null; // estado do editor aberto

function mount(root, t, start) {
  root.innerHTML = `${dropHTML(t, false)}
    <div id="ed" class="ed" hidden></div>
    <div class="act" id="edAct" hidden>
      <button id="edSave" class="primary">Salvar</button>
      <button id="edOther" class="ghost">Outro PDF</button>
      <span id="status" class="status"></span>
    </div>
    <div class="bar" id="bar"><i id="prog"></i></div>
    <div id="results" class="results"></div>`;
  bindDrop(files => open(files[0], t, start));
  t.onDropAnywhere = files => { const f = files.find(x => /\.pdf$/i.test(x.name)); if (f) open(f, t, start); };
  state.cleanup = () => { if (E) { E.pdf?.destroy(); E.ro?.disconnect(); document.removeEventListener('keydown', E.onKey); } E = null; };
}

async function open(f, t, start) {
  if (!f || !/\.pdf$/i.test(f.name)) return toast('Escolha um PDF');
  if (state.busy) return;
  state.cleanup?.();
  state.cleanup = () => { if (E) { E.pdf?.destroy(); E.ro?.disconnect(); document.removeEventListener('keydown', E.onKey); } E = null; };
  setStatus('Abrindo…');
  let pdf, bytes;
  try {
    await need('pdfjs', 'pdflib');
    bytes = new Uint8Array(await f.arrayBuffer());
    await loadPdf(bytes.slice());
    pdf = await pdfjsDoc(bytes);
  } catch (e) { return toast(e.message.replace(/^PDF: /, '')); }
  const vps = [];
  for (let i = 1; i <= pdf.numPages; i++) vps.push((await pdf.getPage(i)).getViewport({ scale: 1 }));
  E = { file: f, bytes, pdf, vps, n: pdf.numPages, page: 0, items: [], sel: null, tool: 'select', hist: [], imgs: {}, pending: null };
  $('#drop').hidden = true;
  $('#results').innerHTML = '';
  const ed = $('#ed');
  ed.hidden = false; $('#edAct').hidden = false;
  ed.innerHTML = `
    <div class="ed-file"><b>${esc(f.name)}</b><span>${plural(E.n, 'página')}</span></div>
    <div class="ed-bar" role="toolbar" aria-label="Ferramentas de edição">
      ${TOOLSET.map(([k, l, p]) => `<button class="tb" data-tool="${k}" title="${l}" aria-label="${l}" aria-pressed="false">${svgI(p)}<span>${l.replace(' (cobrir de branco)', '')}</span></button>`).join('')}
      <span class="sep"></span>
      <button class="tb" id="edUndo" title="Desfazer (Ctrl+Z)" aria-label="Desfazer">${svgI('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>')}<span>Desfazer</span></button>
    </div>
    <div class="ed-props" id="edProps"></div>
    <div class="ed-main">
      <div class="ed-thumbs" id="edThumbs" aria-label="Páginas"></div>
      <div class="ed-stage" id="edStage">
        <div class="ed-page" id="edPage"><canvas id="edCanvas"></canvas><div class="ed-ov" id="edOv"></div></div>
      </div>
    </div>
    <div class="ed-nav">
      <button class="icon" id="edPrev" aria-label="Página anterior">&#8249;</button>
      <span id="edPn"></span>
      <button class="icon" id="edNext" aria-label="Próxima página">&#8250;</button>
    </div>
    <label class="chk" id="edRedactOpt" hidden><input type="checkbox" id="edRedactReal" checked> <span>Apagar o texto sob as tarjas</span></label>`;
  ed.querySelector('.ed-bar').addEventListener('click', e => {
    const b = e.target.closest('[data-tool]');
    if (b) pickTool(b.dataset.tool);
  });
  $('#edUndo').onclick = undo;
  $('#edPrev').onclick = () => go(E.page - 1);
  $('#edNext').onclick = () => go(E.page + 1);
  $('#edSave').onclick = () => saveEdits();
  $('#edOther').onclick = () => { state.cleanup(); OF.selectTool(t.id); };
  bindOverlay();
  E.onKey = onKey;
  document.addEventListener('keydown', E.onKey);
  E.ro = new ResizeObserver(() => { clearTimeout(E.rt); E.rt = setTimeout(() => E && drawPage(), 120); });
  E.ro.observe($('#edStage'));
  await drawPage();
  thumbsAll();
  setStatus('');
  pickTool(start === 'sign' ? 'sign' : 'text');
}

/* ---------- páginas ---------- */
let drawTok = 0;
async function drawPage() {
  if (!E) return;
  const tok = ++drawTok, vp = E.vps[E.page];
  const stage = $('#edStage'), W = Math.min(stage.clientWidth - 2, 980);
  const s = W / vp.width, dpr = Math.min(2, devicePixelRatio || 1);
  const page = await E.pdf.getPage(E.page + 1);
  const c = await renderPage(page, s * dpr, { forms: true });
  if (tok !== drawTok || !E) return;
  const cv = $('#edCanvas');
  cv.width = c.width; cv.height = c.height;
  cv.getContext('2d').drawImage(c, 0, 0);
  c.width = c.height = 0;
  const pg = $('#edPage');
  pg.style.width = W + 'px'; pg.style.height = vp.height * s + 'px';
  E.s = s;
  $('#edPn').textContent = `Página ${E.page + 1} de ${E.n}`;
  $('#edPrev').disabled = E.page === 0; $('#edNext').disabled = E.page === E.n - 1;
  document.querySelectorAll('.ed-thumbs button').forEach((b, i) => b.setAttribute('aria-current', i === E.page ? 'true' : 'false'));
  renderItems();
}
function go(i) {
  if (!E || i < 0 || i >= E.n || i === E.page) return;
  commitText();
  E.page = i; E.sel = null;
  drawPage(); renderProps();
  const top = $('#edStage').getBoundingClientRect().top;
  if (top < 0 || top > innerHeight * 0.6) $('#edStage').scrollIntoView({ block: 'start', behavior: 'smooth' });
  $(`.ed-thumbs button[data-p="${i}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
async function thumbsAll() {
  const box = $('#edThumbs');
  box.innerHTML = E.vps.map((_, i) => `<button data-p="${i}" aria-label="Página ${i + 1}" aria-current="${i === E.page}"><span class="ph"></span><span class="n">${i + 1}</span><span class="cnt" hidden></span></button>`).join('');
  box.onclick = e => { const b = e.target.closest('[data-p]'); if (b) go(+b.dataset.p); };
  const my = E;
  for (let i = 0; i < E.n && i < 400; i++) {
    if (E !== my) return;
    try {
      const page = await E.pdf.getPage(i + 1), v = E.vps[i];
      const c = await renderPage(page, 110 / Math.max(v.width, v.height));
      const img = new Image(); img.src = c.toDataURL('image/jpeg', 0.7); img.alt = '';
      box.querySelector(`[data-p="${i}"] .ph`)?.replaceWith(img);
    } catch { /* */ }
  }
}
function counts() {
  if (!E) return;
  const m = {};
  E.items.forEach(it => m[it.page] = (m[it.page] || 0) + 1);
  document.querySelectorAll('.ed-thumbs [data-p]').forEach(b => { const n = m[b.dataset.p] || 0, c = b.querySelector('.cnt'); c.hidden = !n; c.textContent = n; });
}

/* ---------- itens ---------- */
function snapshot() { E.hist.push(JSON.stringify(E.items)); if (E.hist.length > 80) E.hist.shift(); }
function undo() {
  if (!E?.hist.length) return toast('Nada para desfazer.');
  E.items = JSON.parse(E.hist.pop());
  E.sel = null; renderItems(); renderProps();
}
function addItem(it) {
  snapshot();
  it.id = uid(); it.page = it.page ?? E.page;
  E.items.push(it); E.sel = it.id;
  renderItems(); renderProps();
  return it;
}
const cur = () => E?.items.find(i => i.id === E.sel);

function renderItems() {
  const ov = $('#edOv'); if (!ov || !E) return;
  const vp = E.vps[E.page], s = E.s;
  ov.className = 'ed-ov tool-' + E.tool;
  ov.innerHTML = '';
  for (const it of E.items.filter(i => i.page === E.page)) {
    const d = document.createElement('div');
    d.className = 'it it-' + it.type + (it.id === E.sel ? ' on' : '');
    d.dataset.id = it.id;
    Object.assign(d.style, { left: it.x * s + 'px', top: it.y * s + 'px' });
    if (it.type === 'text') {
      const t = document.createElement('div');
      t.className = 'txt';
      t.textContent = it.text;
      Object.assign(t.style, { fontFamily: FONTS[it.font].css, fontSize: it.size * s + 'px', color: it.color, fontWeight: it.bold ? '700' : '400' });
      if (it.id === E.sel) { t.contentEditable = 'plaintext-only'; if (t.contentEditable !== 'plaintext-only') t.contentEditable = 'true'; t.spellcheck = false; }
      t.addEventListener('input', () => { it.text = t.innerText.replace(/\n$/, ''); });
      t.addEventListener('focus', () => { if (!it._snap) { snapshot(); it._snap = 1; } });
      t.addEventListener('blur', () => { delete it._snap; });
      d.appendChild(t);
    } else {
      Object.assign(d.style, { width: it.w * s + 'px', height: it.h * s + 'px' });
      if (it.type === 'image') { const img = new Image(); img.src = E.imgs[it.img]; img.alt = ''; img.draggable = false; d.appendChild(img); d.style.opacity = it.opacity ?? 1; }
      else if (it.type === 'mark') d.innerHTML = markSvg(it.mark, it.color);
      else if (it.type === 'line') { d.innerHTML = `<svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100"><line x1="${it.flip ? 0 : 0}" y1="${it.flip ? 0 : 100}" x2="100" y2="${it.flip ? 100 : 0}" stroke="${it.color}" stroke-width="${it.width * s}" vector-effect="non-scaling-stroke"/></svg>`; }
      else {
        d.style.background = it.type === 'white' ? '#fff' : it.type === 'redact' ? '#000' : it.type === 'highlight' ? hexA(it.color, 0.4) : 'transparent';
        if (it.type === 'rect') d.style.border = `${Math.max(1, it.width * s)}px solid ${it.color}`;
        if (it.type === 'rect' && it.fill) d.style.background = hexA(it.color, 0.25);
      }
    }
    if (it.id === E.sel) {
      const h = document.createElement('span'); h.className = 'hd'; h.dataset.h = 'se'; d.appendChild(h);
      const x = document.createElement('button'); x.className = 'del'; x.type = 'button'; x.setAttribute('aria-label', 'Excluir'); x.innerHTML = '&#215;'; d.appendChild(x);
    }
    ov.appendChild(d);
  }
  counts();
  $('#edRedactOpt').hidden = !E.items.some(i => i.type === 'redact');
  void vp;
}
function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; }
function markSvg(m, color) {
  return `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${m === 'check' ? '<path d="M4 12.5l5 5L20 6"/>' : m === 'cross' ? '<path d="M5 5l14 14M19 5L5 19"/>' : '<circle cx="12" cy="12" r="6" fill="' + color + '"/>'}</svg>`;
}

function pickTool(k) {
  if (!E) return;
  commitText();
  if (k === 'sign') return signDialog(url => placeImage(url, true));
  if (k === 'image') return pickImage();
  E.tool = k;
  document.querySelectorAll('.ed-bar [data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === k));
  const tips = { text: 'Clique na página', date: 'Clique na página', check: 'Clique na página', cross: 'Clique na página',
    highlight: 'Arraste na página', white: 'Arraste na página', redact: 'Arraste na página', rect: 'Arraste na página', line: 'Arraste na página' };
  setStatus(tips[k] || '');
  renderItems();
}

function placeImage(url, isSign) {
  const img = new Image();
  img.onload = () => {
    const key = uid(); E.imgs[key] = url;
    const vp = E.vps[E.page];
    let w = isSign ? Math.min(180, vp.width * 0.35) : Math.min(220, vp.width * 0.5);
    let h = w * img.height / img.width;
    if (h > vp.height * 0.5) { h = vp.height * 0.5; w = h * img.width / img.height; }
    /* no centro da parte visível da página */
    const st = $('#edStage'), pg = $('#edPage').getBoundingClientRect(), sr = st.getBoundingClientRect();
    const midY = clamp(((Math.max(sr.top, 0) + Math.min(sr.bottom, innerHeight)) / 2 - pg.top) / E.s, h / 2, vp.height - h / 2);
    addItem({ type: 'image', img: key, x: (vp.width - w) / 2, y: midY - h / 2, w, h, ratio: img.width / img.height, sign: isSign });
    pickTool('select');
    setStatus('Arraste para posicionar');
  };
  img.src = url;
}
function pickImage() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp,image/gif';
  inp.onchange = () => {
    const f = inp.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => normalizeImage(r.result).then(u => placeImage(u, false)).catch(() => toast('Não consegui abrir esta imagem.'));
    r.readAsDataURL(f);
  };
  inp.click();
}
/* reduz e converte para PNG/JPG que o PDF aceita */
function normalizeImage(url) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 2000 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      res(/^data:image\/jpe?g/.test(url) ? c.toDataURL('image/jpeg', 0.92) : c.toDataURL('image/png'));
    };
    img.onerror = rej; img.src = url;
  });
}

function commitText() {
  const a = document.activeElement;
  if (a?.classList?.contains('txt')) a.blur();
  if (!E) return;
  const before = E.items.length;
  E.items = E.items.filter(i => i.type !== 'text' || i.text.trim() || i.id === E.sel && document.activeElement?.closest?.('.it'));
  if (E.items.length !== before) renderItems();
}

/* ---------- interação na página ---------- */
function toPage(e) {
  const r = $('#edPage').getBoundingClientRect();
  return [(e.clientX - r.left) / E.s, (e.clientY - r.top) / E.s];
}
function bindOverlay() {
  const ov = $('#edOv');
  ov.addEventListener('pointerdown', e => {
    if (!E || e.button > 0) return;
    const del = e.target.closest('.del');
    if (del) { e.preventDefault(); removeSel(); return; }
    const el = e.target.closest('.it');
    const [px, py] = toPage(e), vp = E.vps[E.page];
    if (el) {
      const it = E.items.find(i => i.id === el.dataset.id);
      if (!it) return;
      const handle = e.target.closest('.hd');
      if (it.type === 'text' && it.id === E.sel && e.target.closest('.txt') && !handle) return; // editando o texto
      e.preventDefault();
      if (E.sel !== it.id) { commitText(); E.sel = it.id; renderItems(); renderProps(); }
      const o = { ...it }, sx = px, sy = py;
      let moved = false;
      ov.setPointerCapture(e.pointerId);
      const mv = ev => {
        const [qx, qy] = toPage(ev), dx = qx - sx, dy = qy - sy;
        if (!moved && Math.hypot(dx, dy) * E.s < 3) return;
        if (!moved) { snapshot(); moved = true; }
        if (handle) {
          if (it.type === 'text') { it.size = clamp(o.size * (1 + dy / Math.max(8, o.size * 1.2 * Math.max(1, o.text.split('\n').length))), 4, 200); }
          else {
            let w = Math.max(6, o.w + dx), h = Math.max(4, o.h + dy);
            if (it.type === 'image' || it.type === 'mark') { if (!ev.shiftKey) { h = w / (it.ratio || 1); } }
            it.w = Math.min(w, vp.width - it.x); it.h = Math.min(h, vp.height - it.y);
          }
        } else {
          it.x = clamp(o.x + dx, -((it.w || 20) * 0.8), vp.width - 10);
          it.y = clamp(o.y + dy, -((it.h || 10) * 0.8), vp.height - 10);
        }
        renderItems();
      };
      const up = () => {
        ov.removeEventListener('pointermove', mv); ov.removeEventListener('pointerup', up); ov.removeEventListener('pointercancel', up);
        renderProps();
        if (!moved && it.type === 'text') { const t = $(`.it[data-id="${it.id}"] .txt`); t?.focus(); placeCaretEnd(t); }
      };
      ov.addEventListener('pointermove', mv); ov.addEventListener('pointerup', up); ov.addEventListener('pointercancel', up);
      return;
    }
    /* clique em área vazia */
    commitText();
    const tool = E.tool;
    if (tool === 'select') { if (E.sel) { E.sel = null; renderItems(); renderProps(); } return; }
    e.preventDefault();
    if (tool === 'text' || tool === 'date') {
      const it = addItem({ type: 'text', text: tool === 'date' ? today() : '', x: px, y: py - 7, size: E.lastSize || 12, font: E.lastFont || 'helv', color: E.lastColor || '#111111', bold: false });
      if (tool === 'date') { pickTool('select'); E.sel = it.id; renderItems(); renderProps(); }
      else { const t = $(`.it[data-id="${it.id}"] .txt`); t?.focus(); }
      return;
    }
    if (tool === 'check' || tool === 'cross') {
      const sz = 16;
      addItem({ type: 'mark', mark: tool, x: px - sz / 2, y: py - sz / 2, w: sz, h: sz, ratio: 1, color: '#111111' });
      E.sel = null; renderItems(); renderProps();
      return;
    }
    if (AREA.includes(tool)) {
      const sx = px, sy = py;
      const color = { highlight: '#ffe14d', rect: '#c8371e', line: '#c8371e' }[tool] || '#000000';
      const it = addItem({ type: tool, x: px, y: py, w: 1, h: 1, color, width: 2, flip: false });
      ov.setPointerCapture(e.pointerId);
      const mv = ev => {
        const [qx, qy] = toPage(ev);
        it.x = Math.min(sx, qx); it.y = Math.min(sy, qy); it.w = Math.abs(qx - sx); it.h = Math.abs(qy - sy);
        if (tool === 'line') it.flip = (qx - sx) * (qy - sy) > 0;
        renderItems();
      };
      const up = () => {
        ov.removeEventListener('pointermove', mv); ov.removeEventListener('pointerup', up); ov.removeEventListener('pointercancel', up);
        if (tool !== 'line' && (it.w < 4 || it.h < 4)) { it.w = tool === 'highlight' ? 120 : 140; it.h = tool === 'highlight' ? 14 : 24; it.x = sx; it.y = sy - it.h / 2; }
        if (tool === 'line' && it.w < 4 && it.h < 4) { it.w = 120; it.h = 1; }
        renderItems(); renderProps();
      };
      ov.addEventListener('pointermove', mv); ov.addEventListener('pointerup', up); ov.addEventListener('pointercancel', up);
    }
  });
}
function placeCaretEnd(el) {
  if (!el) return;
  const r = document.createRange(); r.selectNodeContents(el); r.collapse(false);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}
function removeSel() {
  const it = cur(); if (!it) return;
  snapshot();
  E.items = E.items.filter(i => i !== it); E.sel = null;
  renderItems(); renderProps();
}
function onKey(e) {
  if (!E || !document.body.contains($('#ed'))) return;
  const editing = document.activeElement?.closest?.('.txt, input, textarea, select, dialog');
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !editing) { e.preventDefault(); undo(); return; }
  if (editing) { if (e.key === 'Escape') { document.activeElement.blur(); } return; }
  const it = cur();
  if (!it) {
    if (e.key === 'PageDown') go(E.page + 1); if (e.key === 'PageUp') go(E.page - 1);
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSel(); }
  else if (e.key === 'Escape') { E.sel = null; renderItems(); renderProps(); }
  else if (e.key.startsWith('Arrow')) {
    e.preventDefault();
    const d = e.shiftKey ? 10 : 1;
    if (!E._nudge) { snapshot(); E._nudge = setTimeout(() => E && (E._nudge = null), 600); }
    if (e.key === 'ArrowLeft') it.x -= d; if (e.key === 'ArrowRight') it.x += d;
    if (e.key === 'ArrowUp') it.y -= d; if (e.key === 'ArrowDown') it.y += d;
    renderItems();
  }
}

/* ---------- barra de propriedades ---------- */
function renderProps() {
  const box = $('#edProps'); if (!box || !E) return;
  const it = cur();
  if (!it) { box.innerHTML = ''; box.hidden = true; return; }
  box.hidden = false;
  let h = '';
  if (it.type === 'text') {
    h += `<label>Fonte<select id="pFont">${Object.entries(FONTS).map(([k, f]) => `<option value="${k}"${k === it.font ? ' selected' : ''}>${f.label}</option>`).join('')}</select></label>
      <label>Tamanho<input id="pSize" type="number" min="4" max="200" step="1" value="${Math.round(it.size)}"></label>
      <label class="tg"><input id="pBold" type="checkbox"${it.bold ? ' checked' : ''}> Negrito</label>`;
  }
  if (['text', 'mark', 'rect', 'line', 'highlight'].includes(it.type)) h += `<label>Cor<input id="pColor" type="color" value="${it.color}"></label>`;
  if (it.type === 'rect' || it.type === 'line') h += `<label>Espessura<input id="pWidth" type="number" min="0.5" max="20" step="0.5" value="${it.width}"></label>`;
  if (it.type === 'rect') h += `<label class="tg"><input id="pFill" type="checkbox"${it.fill ? ' checked' : ''}> Preenchido</label>`;
  if (it.type === 'image') h += `<label>Opacidade<select id="pOp">${[[1, '100%'], [0.75, '75%'], [0.5, '50%'], [0.25, '25%']].map(([v, l]) => `<option value="${v}"${(it.opacity ?? 1) == v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
  h += `<span class="sp"></span>
    <button class="ghost sm" id="pDup">Duplicar</button>
    ${E.n > 1 ? '<button class="ghost sm" id="pAll">Todas as páginas</button>' : ''}
    <button class="ghost sm danger" id="pDel">Excluir</button>`;
  box.innerHTML = h;
  const bind = (id, fn, ev = 'input') => { const el = $('#' + id); if (el) el.addEventListener(ev, () => { if (!E._ps) { snapshot(); E._ps = 1; setTimeout(() => E && (E._ps = 0), 800); } fn(el); renderItems(); }); };
  bind('pFont', el => { it.font = E.lastFont = el.value; }, 'change');
  bind('pSize', el => { it.size = E.lastSize = clamp(+el.value || 12, 4, 200); });
  bind('pBold', el => { it.bold = el.checked; }, 'change');
  bind('pColor', el => { it.color = el.value; if (it.type === 'text') E.lastColor = el.value; });
  bind('pWidth', el => { it.width = clamp(+el.value || 1, 0.5, 20); });
  bind('pFill', el => { it.fill = el.checked; }, 'change');
  bind('pOp', el => { it.opacity = +el.value; }, 'change');
  $('#pDel').onclick = removeSel;
  $('#pDup').onclick = () => { const c = { ...it, x: it.x + 12, y: it.y + 12 }; delete c.id; addItem(c); };
  const all = $('#pAll');
  if (all) all.onclick = () => {
    snapshot();
    let n = 0;
    for (let p = 0; p < E.n; p++) {
      if (p === it.page) continue;
      const v = E.vps[p];
      if (it.x > v.width - 5 || it.y > v.height - 5) continue;
      E.items.push({ ...it, id: uid(), page: p }); n++;
    }
    renderItems(); toast(`+${plural(n, 'página')}`);
  };
}

/* ---------- salvar ---------- */
async function itemPng(it) {
  /* marcas ✓ ✗ viram imagem PNG nítida */
  const c = document.createElement('canvas'); c.width = c.height = 96;
  const ctx = c.getContext('2d');
  ctx.strokeStyle = it.color; ctx.fillStyle = it.color; ctx.lineWidth = 12; ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  if (it.mark === 'check') { ctx.moveTo(16, 50); ctx.lineTo(36, 70); ctx.lineTo(80, 24); ctx.stroke(); }
  else { ctx.moveTo(20, 20); ctx.lineTo(76, 76); ctx.moveTo(76, 20); ctx.lineTo(20, 76); ctx.stroke(); }
  return canvasBytes(c, 'image/png');
}
const rgbOf = hex => { const n = parseInt(hex.slice(1), 16); return PDFLib.rgb((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255); };
function dataBytes(url) { const b = atob(url.split(',')[1]); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
function safeText(font, s) {
  let out = '';
  for (const ch of s) { try { font.encodeText(ch); out += ch; } catch { const d = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); try { font.encodeText(d); out += d; } catch { out += '?'; } } }
  return out;
}

async function saveEdits() {
  if (!E || state.busy) return;
  commitText();
  const items = E.items.filter(i => i.type !== 'text' || i.text.trim());
  if (!items.length) return toast('Nada adicionado');
  state.busy = true; $('#edSave').disabled = true;
  setStatus('Gerando…'); progress(0.1);
  try {
    const doc = await loadPdf(E.bytes.slice());
    const fonts = {}, embedded = {};
    const font = async (f, b) => { const k = FONTS[f].pdf[b ? 1 : 0]; return fonts[k] || (fonts[k] = await doc.embedFont(PDFLib.StandardFonts[k])); };
    let warn = false;
    for (const it of items) {
      const page = doc.getPage(it.page), vp = E.vps[it.page];
      const P = (x, y) => vp.convertToPdfPoint(x, y);
      const [ox, oy] = P(0, 0), [rx, ry] = P(1, 0);
      const ang = Math.atan2(ry - oy, rx - ox), rotate = PDFLib.radians(ang);
      if (it.type === 'text') {
        const fnt = await font(it.font, it.bold), F = FONTS[it.font];
        it.text.split('\n').forEach((ln, i) => {
          const s = safeText(fnt, ln); if (s !== ln) warn = true;
          if (!s.trim()) return;
          const [bx, by] = P(it.x, it.y + it.size * (1.2 * i + F.base));
          page.drawText(s, { x: bx, y: by, size: it.size, font: fnt, color: rgbOf(it.color), rotate });
        });
      } else if (it.type === 'image' || it.type === 'mark') {
        let img;
        if (it.type === 'mark') img = embedded['m' + it.mark + it.color] || (embedded['m' + it.mark + it.color] = await doc.embedPng(await itemPng(it)));
        else { const url = E.imgs[it.img]; img = embedded[it.img] || (embedded[it.img] = /^data:image\/jpe?g/.test(url) ? await doc.embedJpg(dataBytes(url)) : await doc.embedPng(dataBytes(url))); }
        const [bx, by] = P(it.x, it.y + it.h);
        page.drawImage(img, { x: bx, y: by, width: it.w, height: it.h, rotate, opacity: it.opacity ?? 1 });
      } else if (it.type === 'line') {
        const [ax, ay] = P(it.x, it.flip ? it.y : it.y + it.h), [bx, by] = P(it.x + it.w, it.flip ? it.y + it.h : it.y);
        page.drawLine({ start: { x: ax, y: ay }, end: { x: bx, y: by }, thickness: it.width, color: rgbOf(it.color), lineCap: PDFLib.LineCapStyle.Round });
      } else {
        const [bx, by] = P(it.x, it.y + it.h);
        const o = { x: bx, y: by, width: it.w, height: it.h, rotate };
        if (it.type === 'white') page.drawRectangle({ ...o, color: PDFLib.rgb(1, 1, 1) });
        else if (it.type === 'redact') page.drawRectangle({ ...o, color: PDFLib.rgb(0, 0, 0) });
        else if (it.type === 'highlight') page.drawRectangle({ ...o, color: rgbOf(it.color), opacity: 0.4, blendMode: PDFLib.BlendMode.Multiply });
        else page.drawRectangle({ ...o, borderColor: rgbOf(it.color), borderWidth: it.width, color: it.fill ? rgbOf(it.color) : undefined, opacity: it.fill ? 0.25 : undefined, borderOpacity: 1 });
      }
    }
    progress(0.5);
    let bytes = await doc.save();
    /* tarja definitiva: a página vira imagem, sem o texto escondido */
    const redPages = [...new Set(items.filter(i => i.type === 'redact').map(i => i.page))];
    if (redPages.length && $('#edRedactReal')?.checked) {
      
      const pdf = await pdfjsDoc(bytes), d2 = await PDFLib.PDFDocument.load(bytes);
      for (const p of redPages.sort((a, b) => a - b)) {
        const page = await pdf.getPage(p + 1), v = page.getViewport({ scale: 1 });
        const c = await renderPage(page, 2.5, { forms: true });
        const img = await d2.embedJpg(await canvasBytes(c, 'image/jpeg', 0.9));
        c.width = c.height = 0;
        const np = d2.insertPage(p, [v.width, v.height]);
        np.drawImage(img, { x: 0, y: 0, width: v.width, height: v.height });
        d2.removePage(p + 1);
      }
      pdf.destroy();
      bytes = await d2.save();
    }
    progress(1);
    state.results = [{ name: base(E.file.name) + (items.some(i => i.sign) ? '-assinado' : '-editado') + '.pdf', blob: new Blob([bytes], { type: 'application/pdf' }), info: plural(E.n, 'página') }];
    renderResults(warn ? ['Alguns símbolos (como emoji) foram trocados.'] : []);
    setStatus('Pronto');
  } catch (e) { console.error(e); toast('Não consegui salvar: ' + (e.message || e)); setStatus(''); }
  state.busy = false; $('#edSave').disabled = false; progress(null);
}

/* ---------- assinatura ---------- */
const SIG_FONTS = ['Dancing Script', 'Great Vibes', 'Caveat', 'Satisfy'];
const SIG_KEY = 'oficina-pdf-assinaturas';
const savedSigs = () => { try { return JSON.parse(localStorage.getItem(SIG_KEY) || '[]'); } catch { return []; } };
const storeSigs = l => { try { localStorage.setItem(SIG_KEY, JSON.stringify(l.slice(0, 6))); } catch { /* sem armazenamento */ } };
let fontsLinked = false;
function linkFonts() {
  if (fontsLinked) return; fontsLinked = true;
  const l = document.createElement('link'); l.rel = 'stylesheet';
  l.href = 'https://fonts.googleapis.com/css2?family=Caveat:wght@600&family=Dancing+Script:wght@600&family=Great+Vibes&family=Satisfy&display=swap';
  document.head.appendChild(l);
}
function trimCanvas(c) {
  const ctx = c.getContext('2d'), { width: W, height: H } = c, d = ctx.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const p = 8, o = document.createElement('canvas');
  o.width = x1 - x0 + 1 + 2 * p; o.height = y1 - y0 + 1 + 2 * p;
  o.getContext('2d').drawImage(c, x0 - p, y0 - p, o.width, o.height, 0, 0, o.width, o.height);
  return o.toDataURL('image/png');
}
function signDialog(done) {
  linkFonts();
  let dlg = $('#sigDlg');
  dlg?.remove();
  dlg = document.createElement('dialog');
  dlg.id = 'sigDlg'; dlg.className = 'dlg';
  const saved = savedSigs();
  dlg.innerHTML = `<form method="dialog" class="dlg-in">
    <h3>Sua assinatura</h3>
    <div class="tabs" role="tablist">
      ${saved.length ? '<button type="button" role="tab" data-tab="saved">Salvas</button>' : ''}
      <button type="button" role="tab" data-tab="draw">Desenhar</button>
      <button type="button" role="tab" data-tab="type">Digitar</button>
      <button type="button" role="tab" data-tab="upload">Imagem</button>
    </div>
    <div class="tabp" data-p="saved"><div class="saved">${saved.map((u, i) => `<div class="sv"><button type="button" class="svpick" data-i="${i}" aria-label="Usar esta assinatura"><img src="${esc(u)}" alt=""></button><button type="button" class="icon svdel" data-i="${i}" aria-label="Apagar">&#215;</button></div>`).join('')}</div></div>
    <div class="tabp" data-p="draw">
      <canvas id="sigPad" width="1120" height="380" aria-label="Área para desenhar a assinatura"></canvas>
      <div class="row"><span class="sp"></span>
        <label class="sw"><input type="radio" name="sigc" value="#111111" checked><i style="background:#111"></i><span class="sr">Preto</span></label>
        <label class="sw"><input type="radio" name="sigc" value="#1a3f9c"><i style="background:#1a3f9c"></i><span class="sr">Azul</span></label>
        <button type="button" class="ghost sm" id="sigClear">Limpar</button></div>
    </div>
    <div class="tabp" data-p="type">
      <input id="sigName" type="text" placeholder="Digite seu nome" autocomplete="name">
      <div class="fonts" id="sigFonts"></div>
    </div>
    <div class="tabp" data-p="upload">
      <input id="sigFile" type="file" accept="image/png,image/jpeg,image/webp">
      <label class="chk"><input id="sigBg" type="checkbox" checked> <span>Tirar fundo branco</span></label>
      <div class="upv"><img id="sigUp" alt=""></div>
    </div>
    <label class="chk keep"><input id="sigKeep" type="checkbox" checked> <span>Lembrar</span></label>
    <div class="row end"><button type="button" class="ghost" id="sigCancel">Cancelar</button><button type="button" class="primary" id="sigOk">Usar</button></div>
  </form>`;
  document.body.appendChild(dlg);
  let tab = saved.length ? 'saved' : 'draw', typed = SIG_FONTS[0], upUrl = null, drawn = false;
  const setTab = k => {
    tab = k;
    dlg.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === k));
    dlg.querySelectorAll('.tabp').forEach(p => p.hidden = p.dataset.p !== k);
    $('#sigOk').hidden = k === 'saved';
    dlg.querySelector('.keep').hidden = k === 'saved';
    if (k === 'type') setTimeout(() => $('#sigName').focus(), 0);
  };
  dlg.querySelector('.tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); };
  /* desenhar */
  const pad = $('#sigPad'), pc = pad.getContext('2d');
  pc.lineCap = pc.lineJoin = 'round';
  let pts = null;
  const pos = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; };
  pad.addEventListener('pointerdown', e => { e.preventDefault(); pad.setPointerCapture(e.pointerId); pts = [pos(e)]; pc.strokeStyle = dlg.querySelector('[name=sigc]:checked').value; });
  pad.addEventListener('pointermove', e => {
    if (!pts) return;
    const p = pos(e), q = pts[pts.length - 1];
    const v = Math.hypot(p[0] - q[0], p[1] - q[1]);
    pc.lineWidth = clamp(7 - v * 0.08, 3, 7);
    if (pts.length > 1) {
      const m0 = [(pts[pts.length - 2][0] + q[0]) / 2, (pts[pts.length - 2][1] + q[1]) / 2], m1 = [(q[0] + p[0]) / 2, (q[1] + p[1]) / 2];
      pc.beginPath(); pc.moveTo(...m0); pc.quadraticCurveTo(q[0], q[1], ...m1); pc.stroke();
    }
    pts.push(p); drawn = true;
  });
  const end = () => { if (pts?.length === 1) { pc.beginPath(); pc.arc(pts[0][0], pts[0][1], 3, 0, 7); pc.fill(); drawn = true; } pts = null; };
  pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
  $('#sigClear').onclick = () => { pc.clearRect(0, 0, pad.width, pad.height); drawn = false; };
  /* digitar */
  const typeCanvas = (font, name, color = '#111111') => {
    const c = document.createElement('canvas'); c.width = 1400; c.height = 300;
    const x = c.getContext('2d'); x.fillStyle = color; x.textBaseline = 'middle';
    let fs = 150; x.font = `${fs}px "${font}"`;
    while (x.measureText(name).width > 1340 && fs > 40) { fs -= 8; x.font = `${fs}px "${font}"`; }
    x.fillText(name, 30, 150);
    return c;
  };
  const drawFonts = async () => {
    const name = $('#sigName').value.trim() || 'Sua assinatura';
    await Promise.all(SIG_FONTS.map(f => document.fonts?.load?.(`48px "${f}"`, name).catch(() => 0)));
    $('#sigFonts').innerHTML = SIG_FONTS.map(f => `<button type="button" data-f="${esc(f)}" aria-pressed="${f === typed}" style="font-family:'${esc(f)}',cursive">${esc(name)}</button>`).join('');
  };
  $('#sigName').addEventListener('input', drawFonts);
  $('#sigFonts').onclick = e => { const b = e.target.closest('[data-f]'); if (b) { typed = b.dataset.f; drawFonts(); } };
  drawFonts();
  /* imagem */
  const loadUp = () => {
    const f = $('#sigFile').files[0]; if (!f) return;
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1400 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
      if ($('#sigBg').checked) {
        const d = x.getImageData(0, 0, c.width, c.height), a = d.data;
        for (let i = 0; i < a.length; i += 4) { const l = 0.3 * a[i] + 0.59 * a[i + 1] + 0.11 * a[i + 2]; a[i + 3] = l > 200 ? 0 : l > 150 ? Math.round(a[i + 3] * (200 - l) / 50) : a[i + 3]; }
        x.putImageData(d, 0, 0);
      }
      upUrl = trimCanvas(c) || c.toDataURL('image/png');
      $('#sigUp').src = upUrl;
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => toast('Não consegui abrir esta imagem.');
    img.src = URL.createObjectURL(f);
  };
  $('#sigFile').onchange = loadUp; $('#sigBg').onchange = loadUp;
  /* salvas */
  dlg.querySelector('.saved').onclick = e => {
    const p = e.target.closest('.svpick'), d = e.target.closest('.svdel');
    if (p) { finish(saved[+p.dataset.i], false); }
    if (d) { saved.splice(+d.dataset.i, 1); storeSigs(saved); d.closest('.sv').remove(); if (!saved.length) setTab('draw'); }
  };
  const finish = (url, keep) => {
    if (keep && $('#sigKeep').checked) { const l = savedSigs().filter(u => u !== url); l.unshift(url); storeSigs(l); }
    dlg.close(); dlg.remove(); done(url);
  };
  $('#sigCancel').onclick = () => { dlg.close(); dlg.remove(); };
  $('#sigOk').onclick = async () => {
    let url = null;
    if (tab === 'draw') { if (!drawn) return toast('Desenhe a assinatura'); url = trimCanvas(pad); }
    else if (tab === 'type') {
      const name = $('#sigName').value.trim(); if (!name) return toast('Digite o nome');
      await document.fonts?.load?.(`150px "${typed}"`, name).catch(() => 0);
      url = trimCanvas(typeCanvas(typed, name));
    } else if (tab === 'upload') { if (!upUrl) return toast('Escolha a imagem'); url = upUrl; }
    if (url) finish(url, true);
  };
  dlg.addEventListener('cancel', () => dlg.remove());
  setTab(tab);
  dlg.showModal();
}

/* ---------- registros ---------- */
const PDFT = { accept: '.pdf', exts: ['pdf'], group: 'Editar e assinar' };
register({ ...PDFT, id: 'editar', name: 'Editar PDF', keys: 'escrever texto adicionar imagem desenhar apagar tarja destacar anotar',
  desc: 'Escreva por cima, ponha imagens, marque ✓ ou ✗, destaque, cubra com branco ou esconda com tarja preta.',
  mount: (root, t) => mount(root, t, 'text') });
register({ ...PDFT, id: 'assinar', name: 'Assinar PDF', keys: 'assinatura rubrica assinar contrato',
  desc: 'Desenhe, digite ou envie uma foto da sua assinatura e coloque no PDF. Dá para repetir a rubrica em todas as páginas.',
  note: '<p>Assinatura visual, sem certificado digital (para isso, use o gov.br).</p>',
  mount: (root, t) => mount(root, t, 'sign') });

/* ---------- formulários ---------- */
register({ ...PDFT, id: 'formulario', name: 'Preencher formulário', keys: 'campos preencher formulário ficha',
  desc: 'Preencha os campos de um PDF de formulário (fichas, requerimentos) e, se quiser, trave as respostas.',
  mount(root, t) {
    root.innerHTML = `${dropHTML(t, false)}<div id="fm" hidden></div>
      <div class="act" id="fmAct" hidden><button id="fmSave" class="primary">Salvar</button><button id="fmOther" class="ghost">Outro PDF</button>
      <label class="chk"><input id="fmFlat" type="checkbox"> <span>Travar respostas</span></label><span id="status" class="status"></span></div>
      <div class="bar" id="bar"><i id="prog"></i></div><div id="results" class="results"></div>`;
    bindDrop(files => openForm(files[0], t));
    t.onDropAnywhere = files => openForm(files.find(x => /\.pdf$/i.test(x.name)), t);
  } });

let FM = null;
const pretty = n => (n.split('.').pop() || n).replace(/\[\d+\]/g, '').replace(/[_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim() || n;
async function openForm(f, t) {
  if (!f || !/\.pdf$/i.test(f.name)) return toast('Escolha um PDF');
  try { await need('pdflib', 'pdfjs'); } catch (e) { return toast(e.message); }
  let doc, pdf;
  try { doc = await loadPdf(f); pdf = await pdfjsDoc(f); } catch (e) { return toast(e.message); }
  const form = doc.getForm(), fields = form.getFields();
  const box = $('#fm');
  $('#drop').hidden = true; box.hidden = false;
  if (!fields.length) {
    box.innerHTML = `<div class="note"><p>Sem campos. Use <a href="#editar">Editar PDF</a>.</p></div>
      <div class="act"><button class="ghost" id="fmOther2">Outro PDF</button></div>`;
    $('#fmOther2').onclick = () => OF.selectTool(t.id);
    pdf.destroy();
    return;
  }
  /* página e retângulo de cada campo, para mostrar onde ele fica */
  const pages = doc.getPages(), where = new Map();
  pages.forEach((p, i) => {
    const annots = p.node.Annots();
    if (!annots) return;
    for (let k = 0; k < annots.size(); k++) where.set(doc.context.lookup(annots.get(k)), i);
  });
  const L = PDFLib;
  const rows = fields.map((fd, n) => {
    const w = fd.acroField.getWidgets()[0];
    const pg = w ? (where.get(w.dict) ?? 0) : 0, r = w?.getRectangle();
    let type = 'other';
    if (fd instanceof L.PDFTextField) type = 'text'; else if (fd instanceof L.PDFCheckBox) type = 'check';
    else if (fd instanceof L.PDFDropdown) type = 'drop'; else if (fd instanceof L.PDFOptionList) type = 'list';
    else if (fd instanceof L.PDFRadioGroup) type = 'radio'; else if (fd instanceof L.PDFSignature) type = 'sig';
    return { fd, n: n + 1, pg, r, type, name: pretty(fd.getName()) };
  }).sort((a, b) => a.pg - b.pg || (b.r?.y ?? 0) - (a.r?.y ?? 0) || (a.r?.x ?? 0) - (b.r?.x ?? 0));
  rows.forEach((r, i) => r.n = i + 1);
  FM = { file: f, rows, doc };
  const input = r => {
    const id = 'fm-' + r.n, ro = r.fd.isReadOnly?.() ? ' disabled' : '';
    if (r.type === 'text') {
      const v = esc(r.fd.getText() ?? ''), max = r.fd.getMaxLength?.();
      return r.fd.isMultiline() ? `<textarea id="${id}" rows="3"${max ? ` maxlength="${max}"` : ''}${ro}>${v}</textarea>` : `<input id="${id}" type="text" value="${v}"${max ? ` maxlength="${max}"` : ''}${ro}>`;
    }
    if (r.type === 'check') return `<label class="chk"><input id="${id}" type="checkbox"${r.fd.isChecked() ? ' checked' : ''}${ro}> <span>Marcado</span></label>`;
    if (r.type === 'drop' || r.type === 'radio') {
      const sel = r.fd.getSelected(), cur = Array.isArray(sel) ? sel[0] : sel;
      return `<select id="${id}"${ro}><option value="">(vazio)</option>${r.fd.getOptions().map(o => `<option${o === cur ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    }
    if (r.type === 'list') { const sel = r.fd.getSelected(); return `<select id="${id}" multiple size="4"${ro}>${r.fd.getOptions().map(o => `<option${sel.includes(o) ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`; }
    if (r.type === 'sig') return `<span class="muted">Campo de assinatura digital: use Assinar PDF para uma assinatura visual.</span>`;
    return `<span class="muted">Campo não editável aqui.</span>`;
  };
  box.innerHTML = `<div class="ed-file"><b>${esc(f.name)}</b><span>${plural(rows.length, 'campo')} · ${plural(pages.length, 'página')}</span></div>
    <div class="fm-grid"><div class="fm-pages" id="fmPages"></div>
    <div class="fm-fields">${rows.map(r => `<label class="fm-f" data-n="${r.n}" for="fm-${r.n}"><span class="fm-l"><i>${r.n}</i>${esc(r.name)}<small>pág. ${r.pg + 1}</small></span>${input(r)}</label>`).join('')}</div></div>`;
  $('#fmAct').hidden = false;
  $('#fmOther').onclick = () => OF.selectTool(t.id);
  $('#fmSave').onclick = saveForm;
  /* prévias com os campos numerados */
  const pv = $('#fmPages');
  for (let i = 0; i < pdf.numPages && i < 60; i++) {
    const page = await pdf.getPage(i + 1), v = page.getViewport({ scale: 1 }), s = 340 / v.width;
    const c = await renderPage(page, s * 1.5);
    const wrap = document.createElement('div'); wrap.className = 'fm-pg';
    const img = new Image(); img.src = c.toDataURL('image/jpeg', 0.8); img.alt = `Página ${i + 1}`;
    wrap.appendChild(img);
    for (const r of rows.filter(x => x.pg === i && x.r)) {
      const [x1, y1] = v.convertToViewportPoint(r.r.x, r.r.y), [x2, y2] = v.convertToViewportPoint(r.r.x + r.r.width, r.r.y + r.r.height);
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'fm-box'; b.textContent = r.n; b.setAttribute('aria-label', `Ir para o campo ${r.n}`);
      Object.assign(b.style, { left: Math.min(x1, x2) / v.width * 100 + '%', top: Math.min(y1, y2) / v.height * 100 + '%', width: Math.abs(x2 - x1) / v.width * 100 + '%', height: Math.abs(y2 - y1) / v.height * 100 + '%' });
      b.onclick = () => { const el = $('#fm-' + r.n); el?.scrollIntoView({ block: 'center', behavior: 'smooth' }); el?.focus({ preventScroll: true }); };
      wrap.appendChild(b);
    }
    pv.appendChild(wrap);
    c.width = c.height = 0;
  }
  pdf.destroy();
  box.addEventListener('focusin', e => {
    const f = e.target.closest('.fm-f'); if (!f) return;
    document.querySelectorAll('.fm-box.on').forEach(b => b.classList.remove('on'));
    const b = [...document.querySelectorAll('.fm-box')].find(x => x.textContent === f.dataset.n);
    if (b) { b.classList.add('on'); b.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  });
}
async function saveForm() {
  if (!FM || state.busy) return;
  state.busy = true; $('#fmSave').disabled = true; setStatus('Gerando…');
  const errs = [];
  try {
    const doc = await loadPdf(FM.file), form = doc.getForm();
    const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
    for (const r of FM.rows) {
      const el = $('#fm-' + r.n); if (!el || el.disabled) continue;
      const fd = form.getField(r.fd.getName());
      try {
        if (r.type === 'text') { const v = el.value; let s = v; try { font.encodeText(v); } catch { s = safeText(font, v); errs.push(`Campo ${r.n}: símbolos trocados`); } fd.setText(s || undefined); }
        else if (r.type === 'check') el.checked ? fd.check() : fd.uncheck();
        else if (r.type === 'drop' || r.type === 'radio') { if (el.value) fd.select(el.value); else if (fd.clear) fd.clear(); }
        else if (r.type === 'list') { const v = [...el.selectedOptions].map(o => o.value); if (v.length) fd.select(v); else fd.clear(); }
      } catch (e) { errs.push(`Campo ${r.n} (${r.name}): ${e.message}`); }
    }
    form.updateFieldAppearances(font);
    if ($('#fmFlat').checked) form.flatten();
    state.results = [{ name: base(FM.file.name) + '-preenchido.pdf', blob: await pdfBlob(doc), info: plural(FM.rows.length, 'campo') }];
    renderResults(errs);
    setStatus('Pronto');
  } catch (e) { console.error(e); toast('Não consegui salvar: ' + (e.message || e)); setStatus(''); }
  state.busy = false; $('#fmSave').disabled = false;
}
}
