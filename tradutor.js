/* Traduzir PDF: leitor com o mecanismo de tradução do TraduzAi.
   Parar o mouse sobre uma palavra (ou tocar nela) mostra o sentido dela NAQUELA frase;
   selecionar um trecho mostra a tradução dele dentro da frase.
   Como o contexto é garantido: a frase inteira vai para o tradutor com a palavra marcada,
   "we sat on the <b>bank</b> of the river" → "sentamos na <b>margem</b> do rio";
   o que volta entre as marcas é o sentido certo. */
{
'use strict';
const { $, esc, plural, need, register, state, setStatus, toast, loadPdf, pdfjsDoc, dropHTML, bindDrop } = window.OF;

const LANGS = [['pt', 'Português'], ['en', 'Inglês'], ['es', 'Espanhol'], ['fr', 'Francês'], ['de', 'Alemão'], ['it', 'Italiano']];
const POS = {
  noun: 'substantivo', verb: 'verbo', adjective: 'adjetivo', adverb: 'advérbio', pronoun: 'pronome',
  preposition: 'preposição', conjunction: 'conjunção', interjection: 'interjeição', article: 'artigo',
  abbreviation: 'abreviação', phrase: 'expressão', 'auxiliary verb': 'verbo auxiliar', prefix: 'prefixo', suffix: 'sufixo',
};
const store = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* */ } } };
const settings = { tl: store.get('of-tl', 'pt'), hover: store.get('of-tr-hover', '1') === '1', delay: 550 };

/* ---------- Tradutores: Google público → MyMemory → Claude (quando aberto no claude.ai) ---------- */
async function google(text, tl) {
  const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&dt=t&dt=bd&sl=auto' +
    `&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(text)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Google HTTP ' + res.status);
  const data = await res.json();
  const dict = Array.isArray(data[1]) ? data[1].map(e => ({ pos: e[0], terms: (e[1] || []).slice(0, 5) })).slice(0, 3) : [];
  return { text: (data[0] || []).map(s => s[0] || '').join('').replace(/\u200b/g, ''), detected: data[2] || 'auto', dict };
}
async function myMemory(text, tl) {
  const res = await fetch('https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text.slice(0, 500)) +
    `&langpair=en|${encodeURIComponent(tl)}`);
  if (!res.ok) throw new Error('MyMemory HTTP ' + res.status);
  const data = await res.json();
  if (data.responseStatus && data.responseStatus != 200) throw new Error('MyMemory ' + data.responseStatus);
  return { text: data.responseData?.translatedText || text, detected: 'en', dict: [] };
}
let sampleP = null;
function claudeSample() {
  if (!self.claude?.use) return Promise.resolve(null);
  return sampleP || (sampleP = Promise.race([self.claude.use('sample').catch(() => null), new Promise(r => setTimeout(() => r(null), 15000))]));
}
async function viaClaude(text, tl) {
  const sample = await claudeSample();
  if (!sample) throw new Error('sem tradutor');
  const lang = (LANGS.find(l => l[0] === tl) || [tl, tl])[1];
  const v = await sample.json(
    `Traduza o texto abaixo para ${lang} (código ${tl}). Se houver as marcas <b> e </b>, mantenha-as em volta do trecho traduzido que corresponde ao trecho marcado.\n` +
    'Responda só com JSON: {"text": "tradução", "detected": "código ISO 639-1 do idioma original", ' +
    '"dict": [{"pos": "noun|verb|adjective|adverb|…", "terms": ["até 5 sentidos possíveis"]}]}. ' +
    'Preencha "dict" (até 3 classes) apenas se o texto for uma palavra solta; senão use [].\n\nTexto:\n' + text,
    { modelTier: 'quick' });
  return { text: String(v?.text ?? ''), detected: String(v?.detected || 'auto'), dict: Array.isArray(v?.dict) ? v.dict.slice(0, 3).map(d => ({ pos: String(d.pos || ''), terms: (d.terms || []).slice(0, 5).map(String) })) : [] };
}
const cache = new Map(), inflight = new Map();
function translate(text, tl = settings.tl) {
  const key = tl + '|' + text;
  if (cache.has(key)) return Promise.resolve(cache.get(key));
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    let out = null;
    for (const fn of [google, myMemory, viaClaude]) {
      try { out = await fn(text, tl); break; } catch (e) { console.warn('Tradutor falhou:', e.message || e); }
    }
    if (out) { if (cache.size > 3000) cache.clear(); cache.set(key, out); }
    return out;
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/* ---------- Contexto (igual ao TraduzAi, para a camada de texto do PDF) ---------- */
const escM = s => s.replace(/</g, '‹').replace(/>/g, '›');
const unesc = s => s.replace(/‹/g, '<').replace(/›/g, '>');
const squash = s => s.replace(/\s+/g, ' ');
const norm = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function contextFor(range) {
  const start0 = range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer;
  const block = start0?.closest?.('.textLayer');
  if (!block) return null;
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let text = '', start = -1, end = -1, prevLine = null;
  // Sem <p> no PDF: parágrafo novo = mudança de tamanho da fonte ou espaço vertical maior
  const pdfBreak = n => {
    const r = n.parentElement.getBoundingClientRect();
    const brk = prevLine && r.height > 0 &&
      (Math.abs(r.height - prevLine.height) / prevLine.height > 0.2 || r.top - prevLine.bottom > 0.6 * r.height);
    if (r.height > 0) prevLine = r;
    return brk;
  };
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (text.length > 60000) break;
    // palavra hifenizada na quebra de linha ("trans-" + "lation") volta a ser uma só
    if (start < 0 && /\p{L}-$/u.test(text) && /^\p{Ll}/u.test(n.nodeValue)) text = text.slice(0, -1) + '\u0000';
    if (pdfBreak(n) && text) text = text.replace(/\u0000$/, '-') + '\n\n';
    else if (text.endsWith('\u0000')) text = text.slice(0, -1);
    else if (text && !/\s$/.test(text) && !/^\s/.test(n.nodeValue)) text += ' ';
    if (n === range.startContainer) start = text.length + range.startOffset;
    if (n === range.endContainer) end = text.length + range.endOffset;
    text += n.nodeValue;
  }
  if (start < 0 || end <= start) return null;
  const END = /[.!?…]+["'”’»)\]]*(?=\s|$)|\n\s*\n/g;
  const sentenceStart = pos => { let s = 0, m; END.lastIndex = 0; while ((m = END.exec(text)) && m.index + m[0].length <= pos) s = m.index + m[0].length; return s; };
  const sentenceEnd = pos => { END.lastIndex = pos; const m = END.exec(text); return m ? m.index + m[0].length : text.length; };
  let s = sentenceStart(start), e = sentenceEnd(Math.max(end - 1, start));
  // frase curta ("Yes."): junta a seguinte e, se preciso, a anterior, sem atravessar parágrafo
  const para = (a, b) => /\n\s*\n/.test(text.slice(a, b));
  if (e - s < 60 && e < text.length) { const e2 = sentenceEnd(e + 1); if (!para(e, e2 - 1)) e = e2; }
  if (e - s < 60 && s > 0) { const s2 = sentenceStart(s - 1); if (!para(s2 + 1, s)) s = s2; }
  if (start - s > 300) s = text.lastIndexOf(' ', start - 300) + 1;
  if (e - end > 300) { const k = text.indexOf(' ', end + 300); e = k < 0 ? text.length : k; }
  const before = text.slice(s, start), target = text.slice(start, end), after = text.slice(end, e);
  return {
    marked: squash(escM(before) + '<b>' + escM(target) + '</b>' + escM(after)).trim(),
    whole: squash(target).trim().length >= 0.85 * squash(text.slice(s, e)).trim().length,
  };
}
function parseMarked(out) {
  const m = /<\s*b\s*>([\s\S]*?)<\s*\/\s*b\s*>/i.exec(out);
  const sentence = unesc(out.replace(/<\s*\/?\s*b\s*>/gi, '')).replace(/\s+([,.;:!?])/g, '$1').trim();
  return { piece: m ? unesc(m[1]).trim() : null, sentence };
}
// Plano B: o tradutor perdeu a marcação → qual sentido do dicionário aparece na frase traduzida?
function senseInSentence(dict, sentence) {
  const words = norm(sentence).split(/[^\p{L}\p{N}]+/u);
  for (const d of dict || []) for (const term of d.terms) {
    const t = norm(term);
    if (t.includes(' ') ? norm(sentence).includes(t) : words.some(w => w.startsWith(t.slice(0, Math.max(4, t.length - 3))))) return term;
  }
  return null;
}

/* ---------- Leitor ---------- */
let R = null;

function mount(root, t) {
  root.innerHTML = `${dropHTML(t, false)}
    <div id="tr" class="tr" hidden></div>
    <span id="status" class="status"></span>`;
  bindDrop(files => open(files[0], t));
  t.onDropAnywhere = files => { const f = files.find(x => /\.pdf$/i.test(x.name)); if (f) open(f, t); };
  state.cleanup = close;
}
function close() {
  if (!R) return;
  R.io?.disconnect(); R.ro?.disconnect(); R.pdf?.destroy(); R.tip?.remove();
  for (const [ev, fn, o] of R.docEv) document.removeEventListener(ev, fn, o);
  window.removeEventListener('scroll', R.onScroll, true);
  R = null;
}

async function open(f, t) {
  if (!f || !/\.pdf$/i.test(f.name)) return toast('Escolha um PDF');
  close();
  setStatus('Abrindo…');
  let pdf;
  try {
    await need('pdfjs', 'pdflib');
    const bytes = new Uint8Array(await f.arrayBuffer());
    await loadPdf(bytes.slice());
    pdf = await pdfjsDoc(bytes);
  } catch (e) { setStatus(''); return toast(e.message.replace(/^PDF: /, '')); }
  setStatus('');
  $('#drop').hidden = true;
  const box = $('#tr');
  box.hidden = false;
  box.innerHTML = `
    <div class="tr-bar">
      <div class="tr-file"><b>${esc(f.name)}</b><span>${plural(pdf.numPages, 'página')}</span></div>
      <label class="tr-lang"><span>Para</span><select id="trLang">${LANGS.map(([c, n]) => `<option value="${c}"${c === settings.tl ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="chk"><input id="trHover" type="checkbox"${settings.hover ? ' checked' : ''}> <span>Mouse</span></label>
      <button id="trOther" class="ghost">Outro PDF</button>
    </div>
    <div class="tr-stage" id="trStage"></div>`;
  R = { pdf, pages: [], docEv: [], mode: null, anchor: null, range: null, reqId: 0, shownKey: '', timer: 0 };
  $('#trLang').addEventListener('change', e => { settings.tl = e.target.value; store.set('of-tl', settings.tl); hide(); });
  $('#trHover').addEventListener('change', e => { settings.hover = e.target.checked; store.set('of-tr-hover', settings.hover ? '1' : '0'); hide(); });
  $('#trOther').addEventListener('click', () => { close(); box.hidden = true; box.innerHTML = ''; $('#drop').hidden = false; });
  buildTip();
  await layout();
  bindEvents();
  R.ro = new ResizeObserver(() => { clearTimeout(R.rz); R.rz = setTimeout(() => R && Math.abs($('#trStage').clientWidth - R.w) > 30 && layout(), 250); });
  R.ro.observe($('#trStage'));
}

async function layout() {
  const stage = $('#trStage');
  R.io?.disconnect();
  stage.innerHTML = '';
  R.w = stage.clientWidth;
  const avail = Math.max(200, R.w - 24);
  R.pages = [];
  R.io = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && drawPage(e.target)), { root: null, rootMargin: '800px 0px' });
  for (let i = 1; i <= R.pdf.numPages; i++) {
    const page = await R.pdf.getPage(i);
    const vp1 = page.getViewport({ scale: 1 });
    const scale = Math.min(avail / vp1.width, 1.6);
    const vp = page.getViewport({ scale });
    const el = document.createElement('div');
    el.className = 'tr-page';
    el.style.width = vp.width + 'px'; el.style.height = vp.height + 'px';
    el.style.setProperty('--scale-factor', scale);
    el.dataset.i = i;
    stage.appendChild(el);
    R.pages.push({ page, vp, el, drawn: false });
    R.io.observe(el);
  }
}

async function drawPage(el) {
  const p = R?.pages[el.dataset.i - 1];
  if (!p || p.drawn) return;
  p.drawn = true;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const c = document.createElement('canvas');
  c.width = Math.round(p.vp.width * dpr); c.height = Math.round(p.vp.height * dpr);
  el.appendChild(c);
  const tl = document.createElement('div');
  tl.className = 'textLayer';
  el.appendChild(tl);
  try {
    await p.page.render({ canvasContext: c.getContext('2d'), viewport: p.vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
    await pdfjsLib.renderTextLayer({ textContentSource: p.page.streamTextContent(), container: tl, viewport: p.vp, textDivs: [] }).promise;
    const end = document.createElement('div'); end.className = 'endOfContent'; tl.appendChild(end);
    if (!tl.textContent.trim()) el.classList.add('no-text');
  } catch (e) { console.warn(e); }
}

/* ---------- Balão ---------- */
function buildTip() {
  const tip = document.createElement('div');
  tip.className = 'tr-tip';
  tip.hidden = true;
  tip.innerHTML = `<div class="tr-src"></div><div class="tr-main"></div><div class="tr-sent" hidden></div><div class="tr-dict" hidden></div>
    <div class="tr-act"><button data-a="copy">Copiar</button><button data-a="close" aria-label="Fechar">✕</button></div>`;
  tip.addEventListener('click', e => {
    const a = e.target.closest('button')?.dataset.a;
    if (a === 'copy') navigator.clipboard?.writeText(tip.querySelector('.tr-main').textContent).then(() => toast('Copiado'), () => {});
    if (a === 'close') hide();
  });
  for (const ev of ['mousedown', 'mouseup', 'pointerup', 'pointerdown']) tip.addEventListener(ev, e => e.stopPropagation());
  document.body.appendChild(tip);
  R.tip = tip;
}
const q = s => R.tip.querySelector(s);

function place() {
  if (!R?.anchor) return;
  const tip = R.tip, rect = R.anchor;
  tip.hidden = false;
  tip.style.left = '0px'; tip.style.top = '0px';   // mede sem a borda da tela apertar a largura
  const w = tip.offsetWidth, h = tip.offsetHeight, vw = document.documentElement.clientWidth;
  let left = Math.min(rect.left, vw - w - 8), top = rect.bottom + 6;
  if (top + h + 8 > window.innerHeight && rect.top - h - 6 > 0) top = rect.top - h - 6;
  tip.style.left = Math.max(4, left) + 'px';
  tip.style.top = Math.max(4, top) + 'px';
}
function hide() {
  if (!R) return;
  R.tip.hidden = true;
  R.shownKey = ''; R.mode = null; R.anchor = null; R.range = null; R.reqId++;
}

function renderSentence(sentence, piece) {
  const el = q('.tr-sent');
  el.textContent = '';
  const i = piece ? norm(sentence).indexOf(norm(piece)) : -1;
  if (i < 0) el.append(`“${sentence}”`);
  else {
    const mark = document.createElement('mark');
    mark.textContent = sentence.slice(i, i + piece.length);
    el.append('“' + sentence.slice(0, i), mark, sentence.slice(i + piece.length) + '”');
  }
  el.hidden = false;
}
function renderDict(dict, chosen) {
  const el = q('.tr-dict');
  el.textContent = '';
  if (!dict?.length) return;
  const label = document.createElement('div');
  label.className = 'tr-dl';
  label.textContent = 'Outros sentidos';
  el.append(label);
  for (const d of dict) {
    const line = document.createElement('div');
    const b = document.createElement('b');
    b.textContent = (POS[d.pos] || d.pos) + ': ';
    line.append(b);
    d.terms.forEach((t, i) => {
      if (i) line.append(', ');
      if (chosen && norm(t) === norm(chosen)) { const s = document.createElement('span'); s.className = 'hit'; s.textContent = t; line.append(s); }
      else line.append(t);
    });
    el.append(line);
  }
  el.hidden = false;
}

// m: "hover" (mouse parado), "tap" (toque/clique na palavra) ou "select" (trecho selecionado)
async function show(text, range, m) {
  const key = m + '|' + text;
  if (key === R.shownKey && R.mode === m) return;
  R.shownKey = key;
  const id = ++R.reqId;
  R.mode = m; R.range = range; R.anchor = range.getBoundingClientRect();
  const tip = R.tip;
  tip.className = 'tr-tip ' + m;
  q('.tr-src').textContent = '';
  q('.tr-main').textContent = 'Traduzindo…';
  q('.tr-sent').hidden = q('.tr-dict').hidden = true;
  place();

  const ctx = contextFor(range);
  const isWord = m !== 'select' || !/\s/.test(text);
  const useCtx = ctx && !ctx.whole;
  const tl = settings.tl;
  const [rCtx, rAlone] = await Promise.all([
    useCtx ? translate(ctx.marked, tl) : null,
    isWord || !useCtx ? translate(text, tl) : null,
  ]);
  if (!R || id !== R.reqId) return;

  let piece = null, sentence = null;
  if (rCtx) ({ piece, sentence } = parseMarked(rCtx.text));
  const dict = rAlone?.dict || [];
  if (!piece && sentence) piece = senseInSentence(dict, sentence);
  const detected = rCtx?.detected || rAlone?.detected;
  let main, label = '', showSentence = useCtx && !!sentence;
  if (piece) { main = piece; label = 'neste contexto'; }
  else if (rAlone?.text) { main = rAlone.text; label = useCtx ? 'confira na frase' : ''; }
  else if (sentence) { main = sentence; label = 'frase'; showSentence = false; }

  if (!main) {
    if (m === 'hover') return hide();
    q('.tr-main').textContent = 'Sem conexão com o tradutor.';
    return place();
  }
  // mouse parado: não incomoda com palavra que já está no idioma escolhido
  if (m === 'hover' && (detected === tl || norm(main) === norm(text))) return hide();
  tip.classList.toggle('long', main.length > 60);
  q('.tr-src').textContent = `${(detected && detected !== 'auto' ? detected : '?').toUpperCase()} → ${tl.toUpperCase()}` + (label ? ` · ${label}` : '');
  q('.tr-main').textContent = main;
  if (showSentence) renderSentence(sentence, piece);
  if (isWord) renderDict(dict, piece);
  place();
}

const inRect = (x, y, r, pad = 4) => r && x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
function wordAt(x, y) {
  const pos = document.caretPositionFromPoint ? document.caretPositionFromPoint(x, y) : document.caretRangeFromPoint?.(x, y);
  if (!pos) return null;
  const node = pos.offsetNode || pos.startContainer, offset = pos.offset ?? pos.startOffset;
  if (!node || node.nodeType !== 3 || !node.parentElement?.closest('.tr-page .textLayer')) return null;
  const t = node.nodeValue, isW = c => /[\p{L}\p{N}'’-]/u.test(c);
  let s = offset, e = offset;
  while (s > 0 && isW(t[s - 1])) s--;
  while (e < t.length && isW(t[e])) e++;
  while (s < e && /['’-]/.test(t[s])) s++;
  while (e > s && /['’-]/.test(t[e - 1])) e--;
  const word = t.slice(s, e);
  if (word.length < 2 || !/\p{L}/u.test(word)) return null;
  const range = document.createRange();
  range.setStart(node, s); range.setEnd(node, e);
  return inRect(x, y, range.getBoundingClientRect(), 1) ? { word, range } : null;
}
function selectionInReader() {
  const sel = window.getSelection();
  const text = squash(sel?.toString() || '').trim();
  if (!text || text.length > 3000 || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  const n = range.commonAncestorContainer;
  const el = n.nodeType === 3 ? n.parentElement : n;
  if (!el?.closest?.('#trStage')) return null;
  const r = range.getBoundingClientRect();
  return r.width || r.height ? { text, range: range.cloneRange() } : null;
}

function bindEvents() {
  const stage = $('#trStage');
  const on = (ev, fn, o) => { document.addEventListener(ev, fn, o); R.docEv.push([ev, fn, o]); };
  let down = null, touch = false;
  stage.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; touch = e.pointerType !== 'mouse'; });
  stage.addEventListener('pointerup', e => {
    if (e.button !== 0) return;
    const moved = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6;
    setTimeout(() => {
      if (!R) return;
      const s = selectionInReader();
      if (s) return show(s.text, s.range, 'select');
      if (moved) return;
      const w = wordAt(e.clientX, e.clientY);   // toque ou clique numa palavra
      if (w) show(w.word, w.range, 'tap');
    }, 10);
  });
  // seleção pelo toque longo no celular
  let selT = 0;
  on('selectionchange', () => {
    if (!touch) return;
    clearTimeout(selT);
    selT = setTimeout(() => { const s = R && selectionInReader(); if (s) show(s.text, s.range, 'select'); }, 600);
  });
  on('mousedown', e => { clearTimeout(R?.timer); if (R?.mode && !R.tip.contains(e.target)) hide(); });
  on('keydown', e => e.key === 'Escape' && hide());
  stage.addEventListener('mousemove', e => {
    if (!R) return;
    clearTimeout(R.timer);
    if (R.mode === 'hover' && !inRect(e.clientX, e.clientY, R.anchor) && !R.tip.matches(':hover')) hide();
    if (!settings.hover || R.mode === 'select' || R.mode === 'tap' || e.buttons) return;
    if (window.getSelection()?.toString().trim()) return;
    const x = e.clientX, y = e.clientY;
    R.timer = setTimeout(() => {
      if (!R || R.mode === 'select' || R.mode === 'tap' || window.getSelection()?.toString().trim()) return;
      const w = wordAt(x, y);
      if (!w || (R.mode === 'hover' && inRect(x, y, R.anchor))) return;
      show(w.word, w.range, 'hover');
    }, settings.delay);
  }, { passive: true });
  stage.addEventListener('mouseleave', e => { if (R?.mode === 'hover' && !R.tip.contains(e.relatedTarget)) hide(); });
  R.tip.addEventListener('mouseleave', e => { if (R?.mode === 'hover' && !inRect(e.clientX, e.clientY, R.anchor)) hide(); });
  R.onScroll = () => {
    if (!R?.mode) return;
    if (R.mode === 'hover') return hide();
    R.anchor = R.range.getBoundingClientRect();
    if (R.anchor.bottom < 0 || R.anchor.top > window.innerHeight) R.tip.hidden = true; else place();
  };
  window.addEventListener('scroll', R.onScroll, { passive: true, capture: true });
}

register({
  group: 'Traduzir', id: 'traduzir', name: 'Traduzir PDF', keys: 'tradução tradutor inglês idioma ler leitor significado palavra',
  accept: '.pdf', exts: ['pdf'],
  note: '<p>As frases que você traduz vão para o Google Tradutor.</p>',
  mount,
});
}
