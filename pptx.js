/* Desenha slides de um .pptx como HTML, para depois virar imagem no PDF.
   Cobre o comum: fundos, formas, caixas de texto, marcadores, imagens, tabelas e grupos.
   Gráficos e SmartArt aparecem como uma caixa indicando que não foram desenhados. */
{
'use strict';

const NSR = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const EMU_PT = 12700;
const kid = (e, n) => e ? [...e.children].find(c => c.localName === n) || null : null;
const kids = (e, n) => e ? [...e.children].filter(c => c.localName === n) : [];
const path = (e, ...ns) => ns.reduce((a, n) => kid(a, n), e);
const desc = (e, n) => e ? e.getElementsByTagNameNS('*', n)[0] || null : null;
const num = (e, a, d = null) => { const v = e?.getAttribute(a); return v == null || v === '' ? d : +v; };
const dirOf = p => p.slice(0, p.lastIndexOf('/'));
function joinPath(d, t) {
  if (t.startsWith('/')) return t.slice(1);
  const parts = d ? d.split('/') : [];
  for (const s of t.split('/')) { if (s === '..') parts.pop(); else if (s && s !== '.') parts.push(s); }
  return parts.join('/');
}
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp' };
const PRST = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080', darkGray: 'A9A9A9', lightGray: 'D3D3D3', orange: 'FFA500' };

/* ----- cores ----- */
function hexRgb(h) { h = (h || '000000').padStart(6, '0'); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) || 0); }
function rgbHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hslRgb([h, s, l]) {
  if (!s) return [l, l, l].map(v => Math.round(v * 255));
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map(v => Math.round(v * 255));
}

async function load(buf) {
  const zip = await JSZip.loadAsync(buf);
  const cache = new Map(), urls = [];
  const xml = async p => {
    const f = zip.file(p);
    return f ? new DOMParser().parseFromString(await f.async('text'), 'application/xml') : null;
  };
  async function part(p) {
    if (cache.has(p)) return cache.get(p);
    const pr = (async () => {
      const doc = await xml(p);
      const rd = await xml(dirOf(p) + '/_rels/' + p.slice(p.lastIndexOf('/') + 1) + '.rels');
      const rels = {};
      if (rd) for (const r of rd.getElementsByTagNameNS('*', 'Relationship')) {
        if (r.getAttribute('TargetMode') === 'External') continue;
        rels[r.getAttribute('Id')] = { t: joinPath(dirOf(p), r.getAttribute('Target')), type: r.getAttribute('Type') || '' };
      }
      return { p, doc, root: doc?.documentElement, rels };
    })();
    cache.set(p, pr);
    return pr;
  }
  const relOfType = (pt, s) => Object.values(pt.rels).find(r => r.type.endsWith('/' + s));
  const media = new Map();
  async function mediaUrl(pt, rid) {
    const r = pt.rels[rid];
    if (!r) return null;
    if (media.has(r.t)) return media.get(r.t);
    const f = zip.file(r.t), mime = MIME[(r.t.split('.').pop() || '').toLowerCase()];
    let url = null;
    if (f && mime) { url = URL.createObjectURL(new Blob([await f.async('uint8array')], { type: mime })); urls.push(url); }
    media.set(r.t, url);
    return url;
  }

  const pres = await part('ppt/presentation.xml');
  if (!pres.root) throw new Error('presentation.xml ausente');
  const sz = desc(pres.root, 'sldSz');
  const cx = num(sz, 'cx', 9144000), cy = num(sz, 'cy', 6858000);
  const defaultTextStyle = kid(pres.root, 'defaultTextStyle');
  const slidePaths = kids(kid(pres.root, 'sldIdLst'), 'sldId')
    .map(s => pres.rels[s.getAttributeNS(NSR, 'id')]?.t).filter(Boolean);

  const W = 1280, k = W / cx, H = Math.round(cy * k);
  const px = emu => emu * k;

  async function render(index) {
    const slide = await part(slidePaths[index]);
    const layout = await part(relOfType(slide, 'slideLayout').t);
    const master = await part(relOfType(layout, 'slideMaster').t);
    const themeRel = relOfType(master, 'theme');
    const theme = themeRel ? await part(themeRel.t) : null;

    /* tema */
    const tc = {};
    for (const c of desc(theme?.root, 'clrScheme')?.children || []) {
      const v = c.firstElementChild;
      tc[c.localName] = v?.getAttribute('lastClr') || v?.getAttribute('val') || '000000';
    }
    const fontOf = n => desc(desc(theme?.root, n), 'latin')?.getAttribute('typeface') || 'Calibri';
    const majF = fontOf('majorFont'), minF = fontOf('minorFont');
    const cmapEl = kid(master.root, 'clrMap'), cmap = {};
    for (const a of cmapEl?.attributes || []) cmap[a.name] = a.value;
    const ovr = desc(kid(layout.root, 'clrMapOvr'), 'overrideClrMapping');
    if (ovr) for (const a of ovr.attributes) cmap[a.name] = a.value;

    function color(el, phClr) {
      if (!el) return null;
      const c = [...el.children].find(x => /^(srgbClr|schemeClr|sysClr|prstClr|scrgbClr)$/.test(x.localName));
      if (!c) return null;
      const v = c.getAttribute('val');
      let rgb;
      if (c.localName === 'srgbClr') rgb = hexRgb(v);
      else if (c.localName === 'sysClr') rgb = hexRgb(c.getAttribute('lastClr') || (v === 'window' ? 'FFFFFF' : '000000'));
      else if (c.localName === 'prstClr') rgb = hexRgb(PRST[v] || '000000');
      else if (c.localName === 'scrgbClr') rgb = ['r', 'g', 'b'].map(a => Math.round(num(c, a, 0) / 100000 * 255));
      else if (v === 'phClr') { if (!phClr) return null; rgb = phClr.rgb; }
      else rgb = hexRgb(tc[cmap[v] || v] || tc[v] || '000000');
      let a = 1;
      for (const m of c.children) {
        const val = num(m, 'val', 0) / 100000;
        if (m.localName === 'lumMod' || m.localName === 'lumOff') {
          const h = rgbHsl(rgb);
          h[2] = m.localName === 'lumMod' ? h[2] * val : h[2] + val;
          h[2] = Math.min(1, Math.max(0, h[2]));
          rgb = hslRgb(h);
        } else if (m.localName === 'tint') rgb = rgb.map(x => Math.round(x + (255 - x) * (1 - val)));
        else if (m.localName === 'shade') rgb = rgb.map(x => Math.round(x * val));
        else if (m.localName === 'alpha') a = val;
      }
      return { rgb, a, css: `rgba(${rgb.join(',')},${a})` };
    }

    async function fillCss(spPr, pt, styleEl) {
      if (spPr) {
        if (kid(spPr, 'noFill')) return 'transparent';
        const sf = kid(spPr, 'solidFill');
        if (sf) return color(sf)?.css || null;
        const gf = kid(spPr, 'gradFill');
        if (gf) return gradient(gf);
        const bf = kid(spPr, 'blipFill');
        if (bf) {
          const url = await mediaUrl(pt, desc(bf, 'blip')?.getAttributeNS(NSR, 'embed'));
          return url ? `url("${url}") center/cover no-repeat` : null;
        }
      }
      const fr = kid(styleEl, 'fillRef');
      if (fr && num(fr, 'idx', 0) > 0) return color(fr)?.css || null;
      return null;
    }
    function gradient(gf) {
      const stops = kids(kid(gf, 'gsLst'), 'gs').map(g => `${color(g)?.css || '#fff'} ${num(g, 'pos', 0) / 1000}%`);
      if (!stops.length) return null;
      if (stops.length === 1) stops.push(stops[0]);
      const ang = num(kid(gf, 'lin'), 'ang', 5400000) / 60000;
      return `linear-gradient(${ang + 90}deg, ${stops.join(', ')})`;
    }
    function line(spPr, styleEl) {
      const ln = kid(spPr, 'ln');
      if (ln && kid(ln, 'noFill')) return null;
      const w = Math.max(1, px(num(ln, 'w', 9525)));
      const c = color(kid(ln, 'solidFill'));
      if (c) return `${w}px solid ${c.css}`;
      const lr = kid(styleEl, 'lnRef');
      if (lr && num(lr, 'idx', 0) > 0 && !ln?.children.length) { const cc = color(lr); if (cc) return `${w}px solid ${cc.css}`; }
      return null;
    }

    /* placeholders */
    const phInfo = sp => {
      const nv = kid(sp, 'nvSpPr') || kid(sp, 'nvPicPr') || kid(sp, 'nvGraphicFramePr') || kid(sp, 'nvGrpSpPr');
      const ph = desc(nv, 'ph');
      return ph ? { type: ph.getAttribute('type') || 'body', idx: ph.getAttribute('idx') } : null;
    };
    const norm = t => t === 'ctrTitle' ? 'title' : (t === 'subTitle' || t === 'obj') ? 'body' : t;
    const phList = pt => [...(path(pt.root, 'cSld', 'spTree')?.children || [])].filter(e => phInfo(e)).map(e => ({ e, ph: phInfo(e) }));
    const layPh = phList(layout), masPh = phList(master);
    function findPh(list, ph, byIdx) {
      if (!ph) return null;
      if (byIdx && ph.idx != null) { const m = list.find(x => x.ph.idx === ph.idx); if (m) return m.e; }
      return list.find(x => x.ph.type === ph.type)?.e || list.find(x => norm(x.ph.type) === norm(ph.type))?.e || null;
    }
    function chainOf(sp, level) {
      const ph = phInfo(sp);
      if (!ph) return { ph: null, chain: [sp] };
      if (level === 'master') return { ph, chain: [sp] };
      if (level === 'layout') return { ph, chain: [sp, findPh(masPh, ph, false)].filter(Boolean) };
      const l = findPh(layPh, ph, true);
      const m = findPh(masPh, l ? phInfo(l) : ph, false);
      return { ph, chain: [sp, l, m].filter(Boolean) };
    }
    const txStyles = kid(master.root, 'txStyles');

    function xfrmOf(chain) {
      for (const e of chain) {
        const x = kid(kid(e, 'spPr'), 'xfrm') || kid(e, 'xfrm') || kid(kid(e, 'grpSpPr'), 'xfrm');
        if (x && kid(x, 'off')) return x;
      }
      return null;
    }

    /* texto */
    function lvlStyles(chain, ph, lvl) {
      const name = `lvl${lvl + 1}pPr`, out = [];
      for (const e of chain) { const s = kid(path(e, 'txBody', 'lstStyle'), name); if (s) out.push(s); }
      const master = ph ? (['title', 'ctrTitle'].includes(ph.type) ? 'titleStyle' : ['body', 'subTitle', 'obj'].includes(ph.type) ? 'bodyStyle' : 'otherStyle') : 'otherStyle';
      const ms = kid(kid(txStyles, master), name); if (ms) out.push(ms);
      const ds = kid(defaultTextStyle, name); if (ds) out.push(ds);
      return out;
    }
    const firstAttr = (els, a) => { for (const e of els) { const v = e?.getAttribute(a); if (v != null) return v; } return null; };
    const firstKid = (els, n) => { for (const e of els) { const v = kid(e, n); if (v) return v; } return null; };
    function bodyProp(chain, a) { for (const e of chain) { const v = path(e, 'txBody', 'bodyPr')?.getAttribute(a); if (v != null) return v; } return null; }

    function textBox(chain, ph, styleEl, box) {
      const tb = kid(chain[0], 'txBody');
      if (!tb) return null;
      const paras = kids(tb, 'p');
      if (!paras.some(p => p.textContent.trim()) ) return null;
      const anchor = bodyProp(chain, 'anchor') || (ph && ['title', 'ctrTitle'].includes(ph.type) ? 'ctr' : 't');
      const ins = a => px(num({ getAttribute: x => bodyProp(chain, x) }, a, a[0] === 'l' || a[0] === 'r' ? 91440 : 45720));
      const bp = kid(tb, 'bodyPr');
      const fit = kid(bp, 'normAutofit');
      const fscale = fit ? num(fit, 'fontScale', 100000) / 100000 : 1;
      const lnRed = fit ? num(fit, 'lnSpcReduction', 0) / 100000 : 0;
      const noWrap = bodyProp(chain, 'wrap') === 'none';
      const fontRefColor = color(kid(styleEl, 'fontRef'));
      const isTitle = ph && ['title', 'ctrTitle'].includes(ph.type);

      const t = document.createElement('div');
      Object.assign(t.style, {
        position: 'absolute', inset: '0', display: 'flex', flexDirection: 'column',
        justifyContent: anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start',
        padding: `${ins('tIns')}px ${ins('rIns')}px ${ins('bIns')}px ${ins('lIns')}px`,
        whiteSpace: noWrap ? 'nowrap' : 'normal', overflowWrap: 'break-word'
      });
      const counters = [];
      for (const p of paras) {
        const pPr = kid(p, 'pPr'), lvl = num(pPr, 'lvl', 0);
        const ls = lvlStyles(chain, ph, lvl), all = [pPr, ...ls].filter(Boolean);
        const defR = ls.map(s => kid(s, 'defRPr')).filter(Boolean);
        const algn = firstAttr(all, 'algn') || 'l';
        const marL = px(+(firstAttr(all, 'marL') || 0)), indent = px(+(firstAttr(all, 'indent') || 0));
        const runs = [...p.children].filter(c => ['r', 'br', 'fld'].includes(c.localName));
        const endR = kid(p, 'endParaRPr');
        const sizeOf = r => (num(r, 'sz') ?? num(defR.find(d => d.hasAttribute('sz')), 'sz') ?? 1800) / 100 * fscale;
        const baseSize = sizeOf(kid(runs.find(r => r.localName !== 'br'), 'rPr') || endR);
        const lnPct = num(desc(firstKid(all, 'lnSpc'), 'spcPct'), 'val');
        const lh = Math.max(0.8, (lnPct ? lnPct / 100000 : 1) * 1.17 - lnRed);
        const before = desc(firstKid(all, 'spcBef'), 'spcPts'), after = desc(firstKid(all, 'spcAft'), 'spcPts');
        const pd = document.createElement('div');
        Object.assign(pd.style, {
          textAlign: { ctr: 'center', r: 'right', just: 'justify', dist: 'justify' }[algn] || 'left',
          paddingLeft: Math.max(0, marL) + 'px', textIndent: indent + 'px', lineHeight: lh,
          marginTop: before ? px(num(before, 'val', 0) / 100 * EMU_PT) * fscale + 'px' : '0',
          marginBottom: after ? px(num(after, 'val', 0) / 100 * EMU_PT) * fscale + 'px' : '0',
          fontSize: px(baseSize * EMU_PT) + 'px'
        });
        /* marcador */
        const hasText = runs.some(r => r.textContent.length);
        let bullet = null;
        if (hasText && !kid(pPr, 'buNone')) {
          for (const e of all) {
            if (kid(e, 'buNone')) break;
            const ch = kid(e, 'buChar'), an = kid(e, 'buAutoNum');
            if (ch) { bullet = ch.getAttribute('char') || '•'; break; }
            if (an) { counters[lvl] = (counters[lvl] || num(an, 'startAt', 1) - 1) + 1; bullet = counters[lvl] + '.'; break; }
          }
        }
        if (!bullet) counters.length = Math.min(counters.length, lvl);
        counters.length = Math.min(counters.length, lvl + 1);
        if (bullet) {
          if (/^[\uF000-\uF0FF]$/.test(bullet) || bullet === '' ) bullet = '•';
          const b = document.createElement('span');
          b.textContent = bullet;
          b.style.display = 'inline-block';
          b.style.minWidth = indent < 0 ? (-indent) + 'px' : '0';
          b.style.paddingRight = '0.4em';
          b.style.textIndent = '0';
          const bc = color(firstKid(all, 'buClr'));
          if (bc) b.style.color = bc.css;
          pd.appendChild(b);
          pd._bullet = b;
        }
        if (!hasText) pd.appendChild(document.createTextNode('\u00a0'));
        for (const r of runs) {
          if (r.localName === 'br') { pd.appendChild(document.createElement('br')); continue; }
          const rPr = kid(r, 'rPr');
          const s = document.createElement('span');
          s.textContent = kid(r, 't')?.textContent ?? '';
          const pick = a => rPr?.getAttribute(a) ?? firstAttr(defR, a);
          const sz = sizeOf(rPr);
          const latin = kid(rPr, 'latin')?.getAttribute('typeface') || firstKid(defR, 'latin')?.getAttribute('typeface') || (isTitle ? '+mj-lt' : '+mn-lt');
          const face = latin === '+mj-lt' ? majF : latin === '+mn-lt' ? minF : latin;
          const col = color(kid(rPr, 'solidFill')) || (!ph && fontRefColor) || color(firstKid(defR, 'solidFill')) || fontRefColor;
          const cap = pick('cap'), baseline = +(pick('baseline') || 0);
          Object.assign(s.style, {
            fontSize: px(sz * EMU_PT) + 'px', fontFamily: `"${face}", Carlito, Calibri, Arial, sans-serif`,
            fontWeight: pick('b') === '1' || pick('b') === 'true' ? '700' : '400',
            fontStyle: pick('i') === '1' || pick('i') === 'true' ? 'italic' : 'normal',
            textDecoration: [pick('u') && pick('u') !== 'none' ? 'underline' : '', pick('strike') && pick('strike') !== 'noStrike' ? 'line-through' : ''].join(' ').trim() || 'none',
            color: col ? col.css : '#000', whiteSpace: noWrap ? 'pre' : 'pre-wrap',
            textTransform: cap === 'all' ? 'uppercase' : 'none'
          });
          if (baseline) { s.style.verticalAlign = baseline > 0 ? 'super' : 'sub'; s.style.fontSize = px(sz * EMU_PT) * 0.7 + 'px'; }
          const hl = color(kid(rPr, 'highlight'));
          if (hl) s.style.background = hl.css;
          if (pd._bullet && !pd._bullet.style.color) { pd._bullet.style.color = s.style.color; pd._bullet.style.fontSize = s.style.fontSize; }
          pd.appendChild(s);
        }
        t.appendChild(pd);
      }
      return t;
    }

    /* sombra externa (effectLst/outerShdw): o html2canvas não desenha box-shadow, então
       a sombra vira camadas semitransparentes atrás do elemento */
    function shadow(spPr) {
      const sh = kid(kid(spPr, 'effectLst'), 'outerShdw');
      if (!sh) return null;
      const dist = px(num(sh, 'dist', 0)), dir = num(sh, 'dir', 0) / 60000 * Math.PI / 180, blur = px(num(sh, 'blurRad', 0));
      const c = color(sh);
      return { dx: Math.cos(dir) * dist, dy: Math.sin(dir) * dist, blur, rgb: c ? c.rgb : [0, 0, 0], a: c ? c.a ?? 1 : 0.4 };
    }
    function addShadow(parent, d, sh) {
      if (!sh) return;
      const n = Math.max(1, Math.min(6, Math.round(sh.blur / 2)));
      for (let i = n; i >= 1; i--) {
        const g = sh.blur * (i - 0.5) / n / 2;
        const sd = document.createElement('div');
        Object.assign(sd.style, {
          position: 'absolute', left: `calc(${d.style.left} + ${sh.dx - g}px)`, top: `calc(${d.style.top} + ${sh.dy - g}px)`,
          width: `calc(${d.style.width} + ${2 * g}px)`, height: `calc(${d.style.height} + ${2 * g}px)`,
          transform: d.style.transform, borderRadius: d.style.borderRadius || (g + 'px'),
          background: `rgba(${sh.rgb.join(',')},${(sh.a / (n + 1)).toFixed(3)})`
        });
        parent.appendChild(sd);
      }
    }

    /* elementos */
    async function shape(sp, pt, level, T, parent) {
      const { ph, chain } = chainOf(sp, level);
      const x = xfrmOf(chain);
      if (!x) return;
      const off = kid(x, 'off'), ex = kid(x, 'ext');
      const [l, t, w, h] = T(num(off, 'x', 0), num(off, 'y', 0), num(ex, 'cx', 0), num(ex, 'cy', 0));
      const spPr = kid(sp, 'spPr'), styleEl = kid(sp, 'style');
      const d = document.createElement('div');
      Object.assign(d.style, { position: 'absolute', left: px(l) + 'px', top: px(t) + 'px', width: px(w) + 'px', height: px(h) + 'px' });
      const rot = num(x, 'rot', 0) / 60000, fh = x.getAttribute('flipH') === '1', fv = x.getAttribute('flipV') === '1';
      if (rot || fh || fv) d.style.transform = `rotate(${rot}deg)${fh ? ' scaleX(-1)' : ''}${fv ? ' scaleY(-1)' : ''}`;
      const geom = kid(spPr, 'prstGeom')?.getAttribute('prst') || (kid(spPr, 'custGeom') ? 'cust' : 'rect');

      if (sp.localName === 'pic') {
        const url = await mediaUrl(pt, desc(kid(sp, 'blipFill'), 'blip')?.getAttributeNS(NSR, 'embed'));
        if (!url) return;
        const src = kid(kid(sp, 'blipFill'), 'srcRect');
        d.style.overflow = 'hidden';
        const img = document.createElement('img');
        img.src = url;
        const L = num(src, 'l', 0) / 1e5, R = num(src, 'r', 0) / 1e5, Tp = num(src, 't', 0) / 1e5, B = num(src, 'b', 0) / 1e5;
        const iw = 1 / Math.max(0.01, 1 - L - R), ih = 1 / Math.max(0.01, 1 - Tp - B);
        Object.assign(img.style, { position: 'absolute', width: iw * 100 + '%', height: ih * 100 + '%', left: -L * iw * 100 + '%', top: -Tp * ih * 100 + '%', maxWidth: 'none' });
        if (geom === 'ellipse') d.style.borderRadius = '50%';
        d.appendChild(img);
        const b = line(spPr, styleEl);
        if (b) { d.style.outline = b; d.style.outlineOffset = '-' + b.split('px')[0] + 'px'; }
        addShadow(parent, d, shadow(spPr));
        parent.appendChild(d);
        return;
      }
      if (!ph || level === 'slide') {
        let fill = await fillCss(spPr, pt, styleEl);
        if (!fill && ph) for (const e of chain.slice(1)) { fill = await fillCss(kid(e, 'spPr'), pt, null); if (fill) break; }
        if (fill && fill !== 'transparent' && geom !== 'line' && !geom.includes('Connector')) {
          d.style.background = fill;
          if (!geom.includes('Arrow') && !['triangle', 'diamond'].includes(geom)) addShadow(parent, d, shadow(spPr));
        }
        const b = line(spPr, styleEl);
        if (geom === 'line' || geom.includes('Connector')) {
          if (b) { if (h > w) d.style.borderLeft = b; else d.style.borderTop = b; }
        } else if (b) { d.style.border = b; d.style.boxSizing = 'border-box'; }
        if (geom === 'ellipse') d.style.borderRadius = '50%';
        else if (/^round/.test(geom)) d.style.borderRadius = Math.min(px(w), px(h)) * 0.16 + 'px';
        else if (geom === 'triangle') d.style.clipPath = 'polygon(50% 0, 100% 100%, 0 100%)';
        else if (geom === 'rightArrow') d.style.clipPath = 'polygon(0 25%, 65% 25%, 65% 0, 100% 50%, 65% 100%, 65% 75%, 0 75%)';
        else if (geom === 'leftArrow') d.style.clipPath = 'polygon(100% 25%, 35% 25%, 35% 0, 0 50%, 35% 100%, 35% 75%, 100% 75%)';
        else if (geom === 'diamond') d.style.clipPath = 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)';
        else if (geom === 'chevron' || geom === 'homePlate') d.style.clipPath = geom === 'chevron' ? 'polygon(0 0, 75% 0, 100% 50%, 75% 100%, 0 100%, 25% 50%)' : 'polygon(0 0, 80% 0, 100% 50%, 80% 100%, 0 100%)';
        const txt = textBox(chain, ph, styleEl, d);
        if (txt) d.appendChild(txt);
        if (txt || d.style.background || d.style.border || d.style.borderTop || d.style.borderLeft) parent.appendChild(d);
      }
    }

    async function table(gf, pt, T, parent) {
      const x = kid(gf, 'xfrm'), off = kid(x, 'off'), ex = kid(x, 'ext');
      const [l, t, w] = T(num(off, 'x', 0), num(off, 'y', 0), num(ex, 'cx', 0), num(ex, 'cy', 0));
      const tbl = desc(gf, 'tbl');
      const tblPr = kid(tbl, 'tblPr');
      const firstRow = tblPr?.getAttribute('firstRow') === '1', band = tblPr?.getAttribute('bandRow') === '1';
      const acc = hexRgb(tc.accent1 || '4472C4');
      const d = document.createElement('table');
      Object.assign(d.style, { position: 'absolute', left: px(l) + 'px', top: px(t) + 'px', width: px(w) + 'px', borderCollapse: 'collapse', tableLayout: 'fixed' });
      const cg = document.createElement('colgroup');
      for (const gc of kids(kid(tbl, 'tblGrid'), 'gridCol')) { const c = document.createElement('col'); c.style.width = px(num(gc, 'w', 0)) + 'px'; cg.appendChild(c); }
      d.appendChild(cg);
      kids(tbl, 'tr').forEach((tr, ri) => {
        const r = document.createElement('tr');
        r.style.height = px(num(tr, 'h', 0)) + 'px';
        for (const tc_ of kids(tr, 'tc')) {
          if (tc_.getAttribute('hMerge') === '1' || tc_.getAttribute('vMerge') === '1') continue;
          const td = document.createElement('td');
          if (tc_.hasAttribute('gridSpan')) td.colSpan = +tc_.getAttribute('gridSpan');
          if (tc_.hasAttribute('rowSpan')) td.rowSpan = +tc_.getAttribute('rowSpan');
          const tcPr = kid(tc_, 'tcPr');
          const head = firstRow && ri === 0;
          let bg = color(kid(tcPr, 'solidFill'))?.css;
          if (!bg && !kid(tcPr, 'noFill')) bg = head ? `rgb(${acc})` : band && ri % 2 === (firstRow ? 1 : 0) ? `rgba(${acc},0.22)` : `rgba(${acc},0.08)`;
          Object.assign(td.style, { background: bg || 'transparent', border: '1px solid rgba(255,255,255,0.9)', padding: `${px(num(tcPr, 'marT', 45720))}px ${px(num(tcPr, 'marR', 91440))}px ${px(num(tcPr, 'marB', 45720))}px ${px(num(tcPr, 'marL', 91440))}px`, verticalAlign: { ctr: 'middle', b: 'bottom' }[tcPr?.getAttribute('anchor')] || 'top', position: 'relative' });
          const holder = document.createElementNS(tc_.namespaceURI, 'sp');
          const txb = kid(tc_, 'txBody');
          if (txb) holder.appendChild(txb.cloneNode(true));
          const tx = textBox([holder], null, null, td);
          if (tx) {
            tx.style.position = 'static'; tx.style.padding = '0'; tx.style.display = 'block';
            tx.querySelectorAll('span').forEach(s => { if (head && s.style.color === 'rgb(0, 0, 0)') s.style.color = '#fff'; if (head) s.style.fontWeight = '700'; });
            td.appendChild(tx);
          }
          r.appendChild(td);
        }
        d.appendChild(r);
      });
      parent.appendChild(d);
    }

    function unsupported(gf, T, parent, what) {
      const x = kid(gf, 'xfrm'), off = kid(x, 'off'), ex = kid(x, 'ext');
      if (!off) return;
      const [l, t, w, h] = T(num(off, 'x', 0), num(off, 'y', 0), num(ex, 'cx', 0), num(ex, 'cy', 0));
      const d = document.createElement('div');
      Object.assign(d.style, { position: 'absolute', left: px(l) + 'px', top: px(t) + 'px', width: px(w) + 'px', height: px(h) + 'px', border: '2px dashed #b9b4ad', display: 'grid', placeItems: 'center', color: '#8a847c', font: '600 20px Arial, sans-serif', background: 'rgba(240,238,234,0.6)' });
      d.textContent = what + ' não pode ser desenhado aqui';
      parent.appendChild(d);
    }

    async function tree(container, pt, level, T, parent) {
      for (const e of container?.children || []) {
        const n = e.localName;
        if (n === 'sp' || n === 'pic' || n === 'cxnSp') {
          if (level !== 'slide' && phInfo(e)) continue;
          await shape(e, pt, level, T, parent);
        } else if (n === 'grpSp') {
          const x = kid(kid(e, 'grpSpPr'), 'xfrm');
          const off = kid(x, 'off'), ex = kid(x, 'ext'), co = kid(x, 'chOff'), ce = kid(x, 'chExt');
          const sx = num(ex, 'cx', 1) / (num(ce, 'cx', 0) || num(ex, 'cx', 1)), sy = num(ex, 'cy', 1) / (num(ce, 'cy', 0) || num(ex, 'cy', 1));
          const G = (a, b, c, d) => T(num(off, 'x', 0) + (a - num(co, 'x', 0)) * sx, num(off, 'y', 0) + (b - num(co, 'y', 0)) * sy, c * sx, d * sy);
          await tree(e, pt, level, G, parent);
        } else if (n === 'graphicFrame') {
          const uri = desc(e, 'graphicData')?.getAttribute('uri') || '';
          if (uri.endsWith('/table')) await table(e, pt, T, parent);
          else if (uri.includes('chart')) unsupported(e, T, parent, 'Gráfico');
          else if (uri.includes('diagram')) unsupported(e, T, parent, 'SmartArt');
          else unsupported(e, T, parent, 'Este objeto');
        } else if (n === 'AlternateContent') {
          const fb = kid(e, 'Fallback') || kid(e, 'Choice');
          if (fb) await tree(fb, pt, level, T, parent);
        }
      }
    }

    async function background(pt) {
      const bg = path(pt.root, 'cSld', 'bg');
      if (!bg) return null;
      const bgPr = kid(bg, 'bgPr');
      if (bgPr) return fillCss(bgPr, pt, null);
      const ref = kid(bg, 'bgRef');
      if (ref) {
        const c = color(ref);
        const idx = num(ref, 'idx', 0);
        if (idx >= 1001) {
          const list = desc(theme?.root, 'bgFillStyleLst');
          const f = list?.children[idx - 1001];
          if (f?.localName === 'solidFill') return color(f, c)?.css || c?.css;
          if (f?.localName === 'gradFill') {
            const stops = kids(kid(f, 'gsLst'), 'gs').map(g => `${color(g, c)?.css || c?.css} ${num(g, 'pos', 0) / 1000}%`);
            if (stops.length > 1) return `linear-gradient(${num(kid(f, 'lin'), 'ang', 5400000) / 60000 + 90}deg, ${stops.join(', ')})`;
          }
        }
        return c?.css || null;
      }
      return null;
    }

    const el = document.createElement('div');
    Object.assign(el.style, { position: 'relative', width: W + 'px', height: H + 'px', overflow: 'hidden', background: '#fff', color: '#000', fontFamily: 'Calibri, Carlito, Arial, sans-serif' });
    el.style.background = (await background(slide)) || (await background(layout)) || (await background(master)) || '#fff';
    const I = (a, b, c, d) => [a, b, c, d];
    const showMaster = slide.root.getAttribute('showMasterSp') !== '0';
    if (showMaster && layout.root.getAttribute('showMasterSp') !== '0') await tree(path(master.root, 'cSld', 'spTree'), master, 'master', I, el);
    if (showMaster) await tree(path(layout.root, 'cSld', 'spTree'), layout, 'layout', I, el);
    await tree(path(slide.root, 'cSld', 'spTree'), slide, 'slide', I, el);
    return el;
  }

  return {
    count: slidePaths.length,
    widthPt: cx / EMU_PT, heightPt: cy / EMU_PT,
    render,
    dispose() { urls.forEach(u => URL.revokeObjectURL(u)); }
  };
}

window.PptxRender = { load };
}
