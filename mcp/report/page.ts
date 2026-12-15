// The report page for one scan or survey. One page, two modes:
// - file: a self-contained snapshot saved as report.html. Its data sits in a JSON block in the page,
//   and the meta policy stops it loading anything at all from anywhere.
// - served: the same page from the page server on this Mac. It carries only the scan id and token
//   and loads its data from its own server (the fetch arrives in a later step).
// It never loads anything from the internet. The page script is plain script with no template strings.
import { STRONG_SCORE } from '../live/snapshot.js';
import type { ReportData } from './data.js';
import { esc, safeJson } from './html.js';

export type ReportPageInput = { mode: 'file'; data: ReportData } | { mode: 'served'; id: string; token: string; name: string };

const POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'";
const OPENING = 'Every item here is a possibility picked out of 1 m lidar by shape. None is a known or recorded site, and most turn out to be natural rises or modern earthwork.';

export function reportPage(o: ReportPageInput): string {
  const file = o.mode === 'file';
  const name = file ? o.data.facts.name : o.name;
  const attrs = file ? 'data-mode="file"' : `data-mode="served" data-id="${esc(o.id)}" data-token="${esc(o.token)}"`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
${file ? `<meta http-equiv="Content-Security-Policy" content="${POLICY}">\n` : ''}<title>KLIDAR report: ${esc(name)}</title>
<style>${CSS}</style>
</head>
<body ${attrs}>
<main>
  <header class="bar">
    <span class="brand">KLIDAR</span><span class="sep"></span><span id="name">${esc(name)}</span>
    <span id="meta" class="meta"></span>
  </header>
  <p class="lede">${OPENING}</p>
  <p id="status" class="status" role="status" hidden></p>
  <section class="hero" aria-label="What turned up">
    <div class="big"><b id="f-poss">-</b><span class="cap">POSSIBILITIES</span></div>
    <div class="figs">
      <div class="fig cand"><b id="f-strong">-</b><span class="cap">SCORE 60+</span></div>
      <div class="fig"><b id="f-top">-</b><span class="cap">TOP SCORE</span></div>
      <div class="fig"><b id="f-large">-</b><span class="cap">TOO LARGE TO JUDGE</span></div>
    </div>
  </section>
  <div class="rule"></div>
  <section class="work">
    <div class="mapcol">
      <div id="map" class="map"><img id="ov" alt="Hillshade of the scanned ground"><div id="rings" class="rings"></div></div>
    </div>
    <div class="listcol">
      <div class="lhead"><h2 class="cap">RANKED</h2><span id="count" class="cap count"></span></div>
      <div class="controls">
        <div class="fl"><span class="cap">ORDER</span><div id="sort" class="seg" role="group" aria-label="Order">
          <button type="button" data-sort="score" aria-pressed="true">SCORE</button><button type="button" data-sort="size" aria-pressed="false">SIZE</button><button type="button" data-sort="height" aria-pressed="false">HEIGHT</button>
        </div></div>
        <label class="fl"><span class="cap">LOWEST SCORE</span><input id="min" type="number" min="0" max="100" step="1" value="0" inputmode="numeric"></label>
        <label class="fl"><span class="cap">LOOK-ALIKE</span><select id="alt"><option value="">All</option></select></label>
      </div>
      <div id="rows" class="rows" tabindex="-1"><div id="pad-top" class="pad"></div><div id="list" role="list"></div><div id="pad-bot" class="pad"></div></div>
    </div>
  </section>
  <section id="pick" class="pick" aria-label="Selected pick" hidden></section>
</main>
${file ? `<script id="data" type="application/json">${safeJson(o.data)}</script>\n` : ''}<script>${JS}</script>
</body>
</html>
`;
}

// Gunmetal, hairlines, chamfered cuts, Geist and Geist Mono with system fallbacks: the live view's family.
const CSS = `
:root{--bg:#0B0F14;--panel:rgba(14,19,26,.9);--text:#E6ECF3;--dim:#93A1B3;--line:rgba(214,226,240,0.13);--accent:#D9E8FF;--cand:#FFDC78;
--sans:Geist,-apple-system,"Helvetica Neue",Arial,sans-serif;--mono:"Geist Mono",ui-monospace,Menlo,monospace;
--cut9:polygon(9px 0,100% 0,100% calc(100% - 9px),calc(100% - 9px) 100%,0 100%,0 9px);
--cut5:polygon(5px 0,100% 0,100% calc(100% - 5px),calc(100% - 5px) 100%,0 100%,0 5px)}
*{box-sizing:border-box}[hidden]{display:none!important}
html,body{margin:0;background:var(--bg);color:var(--text)}
body{font:14px/1.45 var(--sans);min-height:100vh;-webkit-font-smoothing:antialiased}
main{max-width:1240px;margin:0 auto;padding:28px 40px 56px}
.cap{font-family:var(--mono);font-size:11px;font-weight:400;letter-spacing:.12em;text-transform:uppercase;color:var(--dim);margin:0}
.bar{display:flex;align-items:center;gap:16px;min-height:38px;flex-wrap:wrap;row-gap:6px}
.brand{font-family:var(--mono);font-size:12px;letter-spacing:.24em}
.sep{width:1px;height:14px;background:var(--line);flex:none}
#name{font-size:15px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.meta{margin-left:auto;font:12px var(--mono);color:var(--dim);font-variant-numeric:tabular-nums;letter-spacing:.04em}
.lede{color:var(--dim);max-width:72ch;margin:18px 0 0;font-size:13px}
.status{margin:14px 0 0;font:12px var(--mono);color:var(--dim);letter-spacing:.06em}
.hero{display:flex;align-items:flex-end;justify-content:space-between;gap:40px;margin:36px 0 26px}
.big b{display:block;font:300 112px/.86 var(--mono);letter-spacing:-.05em;font-variant-numeric:tabular-nums;color:var(--cand)}
.big .cap{display:block;margin-top:16px}
.figs{display:flex;gap:52px;padding-bottom:2px}
.fig b{display:block;font:300 36px/1 var(--mono);font-variant-numeric:tabular-nums}
.fig .cap{display:block;margin-top:10px}
.fig.cand b{color:var(--cand)}
.rule{height:1px;background:var(--line);margin:0 0 28px}
.work{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:32px;align-items:start}
.map{position:relative;line-height:0;border:1px solid var(--line);background:#06090d}
.map img{display:block;width:100%;height:auto}
.rings{position:absolute;inset:0}
.ring{position:absolute;transform:translate(-50%,-50%);width:12px;height:12px;padding:0;margin:0;border:1.5px solid var(--cand);border-radius:50%;background:transparent;cursor:pointer;opacity:.85;transition:width .2s,height .2s}
.ring::after{content:"";position:absolute;inset:-9px}
.ring.strong{width:20px;height:20px;opacity:1}
.ring:hover,.ring:focus-visible{border-color:var(--accent);outline:none;opacity:1}
.ring.on{width:34px;height:34px;border:2px solid var(--accent);opacity:1;z-index:2;box-shadow:0 0 0 1px rgba(11,15,20,.7)}
.listcol{background:var(--panel);border:1px solid var(--line);padding:16px 0 0;clip-path:var(--cut9);min-width:0}
.lhead{display:flex;align-items:baseline;justify-content:space-between;padding:0 16px}
.count{font-variant-numeric:tabular-nums}
.controls{display:flex;flex-wrap:wrap;gap:12px 14px;align-items:flex-end;padding:14px 16px 14px;border-bottom:1px solid var(--line)}
.seg{display:flex;gap:6px}
.seg button,select,input{font:11px/1 var(--mono);letter-spacing:.1em;color:var(--dim);background:transparent;border:1px solid var(--line);height:30px;padding:0 10px;clip-path:var(--cut5);cursor:pointer}
.seg button[aria-pressed=true]{color:var(--text);border-color:rgba(217,232,255,.55)}
.seg button:hover,select:hover,input:hover,.seg button:focus-visible,select:focus-visible,input:focus-visible{color:var(--text);border-color:var(--accent);outline:none}
.fl{display:flex;flex-direction:column;gap:6px}
input{width:64px;color:var(--text);cursor:text;font-variant-numeric:tabular-nums}
select{color:var(--text);max-width:180px;-webkit-appearance:none;appearance:none;padding-right:10px}
select option{background:#0E131A;color:var(--text)}
.rows{height:560px;overflow:auto;position:relative;outline:none}
.row{position:relative;display:grid;grid-template-columns:52px minmax(0,1fr) 56px;gap:0 12px;align-items:center;width:100%;height:48px;padding:0 16px;margin:0;border:0;border-bottom:1px solid var(--line);background:transparent;color:var(--text);text-align:left;font:inherit;cursor:pointer}
.row:hover{background:rgba(217,232,255,.035)}
.row:focus-visible{outline:1px solid var(--accent);outline-offset:-1px}
.row[aria-pressed=true]{background:rgba(217,232,255,.07)}
.row[aria-pressed=true]::before{content:"";position:absolute;left:0;top:0;bottom:0;width:2px;background:var(--accent)}
.rk{font:12px var(--mono);color:var(--dim);font-variant-numeric:tabular-nums}
.mid{min-width:0;line-height:1.25}
.sz{display:block;font:12px var(--mono);font-variant-numeric:tabular-nums}
.al{display:block;color:var(--dim);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sc{font:300 20px/1 var(--mono);text-align:right;font-variant-numeric:tabular-nums}
.row.strong .sc{color:var(--cand)}
.sbar{position:absolute;left:16px;bottom:-1px;height:1px;background:rgba(217,232,255,.5)}
.empty{margin:0;padding:22px 16px;color:var(--dim);font-size:13px}
.pick{margin-top:34px;padding-top:24px;border-top:1px solid var(--line)}
@media (max-width:760px){main{padding:20px 18px 40px}.meta{margin-left:0;width:100%}.hero{flex-direction:column;align-items:flex-start;gap:24px;margin:28px 0 22px}.big b{font-size:88px}.figs{gap:28px;flex-wrap:wrap}.fig b{font-size:28px}.work{grid-template-columns:1fr;gap:22px}.rows{height:420px}}
@media (prefers-reduced-motion: reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;

// Plain script with no template strings. Everything drawn comes from one state object through small
// render functions, so later steps (the selected pick, review, served loading) add to it in place.
// Text from the data is only ever set as text, never as markup.
const JS = `
(function () {
  'use strict';
  var STRONG = ${STRONG_SCORE}, ROW = 48, SPARE = 8, VIEW = 600;
  var body = document.body;
  function $(id) { return document.getElementById(id); }
  function h(name, cls, text) {
    var e = document.createElement(name);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); }
  function fmt(n) { return Number(n).toLocaleString('en-US'); }
  function pct(v) { return Math.round(Math.max(0, Math.min(1, v)) * 10000) / 100; }

  var state = {
    mode: body.getAttribute('data-mode') || 'file',
    id: body.getAttribute('data-id') || '',
    token: body.getAttribute('data-token') || '',
    data: null,
    picks: [],
    byId: {},
    view: [],
    sort: 'score',
    min: 0,
    alt: '',
    sel: null,
    top: 0
  };
  var ringEls = {};

  var SORTS = {
    score: function (a, b) { return b.score - a.score || a.rank - b.rank; },
    size: function (a, b) { return b.d - a.d || a.rank - b.rank; },
    height: function (a, b) { return b.h - a.h || a.rank - b.rank; }
  };

  function shown(p) { return p.score >= state.min && (!state.alt || p.alt === state.alt); }

  function renderTop() {
    var f = state.data.facts;
    $('name').textContent = f.name;
    document.title = 'KLIDAR report: ' + f.name;
    var bits = [f.date, fmt(f.read) + ' of ' + fmt(f.tiles) + ' tiles'];
    if (f.failed) bits.push(fmt(f.failed) + ' not read');
    bits.push(f.km2, f.engine);
    $('meta').textContent = bits.join(' \\u00b7 ');
    $('f-poss').textContent = fmt(f.possibilities);
    $('f-strong').textContent = fmt(f.strong);
    $('f-top').textContent = fmt(f.top);
    $('f-large').textContent = fmt(f.tooLarge);
  }

  function renderAlts() {
    var sel = $('alt'), n = {}, order = [];
    state.picks.forEach(function (p) {
      if (!p.alt) return;
      if (!n[p.alt]) { n[p.alt] = 0; order.push(p.alt); }
      n[p.alt]++;
    });
    order.sort(function (a, b) { return n[b] - n[a]; });
    while (sel.options.length > 1) sel.remove(1);
    order.forEach(function (a) {
      var o = h('option', '', a + ' (' + fmt(n[a]) + ')');
      o.value = a;
      sel.appendChild(o);
    });
  }

  function ringLabel(p) { return 'Rank ' + p.rank + ', score ' + p.score + ', ' + p.d + ' m across'; }

  function renderMap() {
    var d = state.data, img = $('ov'), layer = $('rings');
    img.src = d.overview;
    if (d.aspect > 0) $('map').style.aspectRatio = String(1 / d.aspect);
    clear(layer);
    ringEls = {};
    state.picks.forEach(function (p) {
      var b = h('button', 'ring');
      b.type = 'button';
      b.setAttribute('data-id', p.id);
      b.setAttribute('aria-label', ringLabel(p));
      b.setAttribute('aria-pressed', 'false');
      b.style.left = pct(p.fx) + '%';
      b.style.top = pct(p.fy) + '%';
      if (p.score >= STRONG) b.classList.add('strong');
      layer.appendChild(b);
      ringEls[p.id] = b;
    });
  }

  function renderRings() {
    state.picks.forEach(function (p) {
      var b = ringEls[p.id];
      if (!b) return;
      var on = p.id === state.sel;
      b.hidden = !shown(p);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function rowFor(p) {
    var on = p.id === state.sel;
    var r = h('button', 'row' + (p.score >= STRONG ? ' strong' : ''));
    r.type = 'button';
    r.setAttribute('role', 'listitem');
    r.setAttribute('data-id', p.id);
    r.setAttribute('data-rank', String(p.rank));
    r.setAttribute('aria-pressed', on ? 'true' : 'false');
    r.setAttribute('aria-label', ringLabel(p) + ', ' + p.alt);
    r.appendChild(h('span', 'rk', '#' + p.rank));
    var mid = h('span', 'mid');
    mid.appendChild(h('span', 'sz', p.d + ' m \\u00b7 ' + p.h + ' m high'));
    mid.appendChild(h('span', 'al', p.alt));
    r.appendChild(mid);
    r.appendChild(h('span', 'sc', String(p.score)));
    var bar = h('i', 'sbar');
    bar.style.width = 'calc((100% - 32px) * ' + Math.max(0, Math.min(100, p.score)) / 100 + ')';
    r.appendChild(bar);
    return r;
  }

  function renderList() {
    var box = $('rows'), list = $('list'), top = $('pad-top'), bot = $('pad-bot');
    clear(list);
    var v = state.view;
    if (!v.length) {
      top.style.height = '0px';
      bot.style.height = '0px';
      list.appendChild(h('p', 'empty', state.picks.length ? 'Nothing matches these filters.' : 'Nothing scored high enough to list.'));
      return;
    }
    var height = box.clientHeight || VIEW;
    var first = Math.max(0, Math.floor(state.top / ROW) - SPARE);
    var last = Math.min(v.length, Math.ceil((state.top + height) / ROW) + SPARE);
    top.style.height = first * ROW + 'px';
    bot.style.height = (v.length - last) * ROW + 'px';
    for (var i = first; i < last; i++) list.appendChild(rowFor(v[i]));
  }

  function renderCount() {
    var n = state.view.length, all = state.picks.length;
    $('count').textContent = n === all ? fmt(all) : fmt(n) + ' OF ' + fmt(all);
  }

  /** Re-filters and re-sorts, then redraws the rings, the list and the count. */
  function apply() {
    state.view = state.picks.filter(shown).sort(SORTS[state.sort]);
    var box = $('rows'), max = Math.max(0, state.view.length * ROW - (box.clientHeight || VIEW));
    if (state.top > max) { state.top = max; box.scrollTop = max; }
    renderRings();
    renderList();
    renderCount();
  }

  /** Brings the selected row into the list's view when it is outside it. */
  function reveal() {
    var box = $('rows'), i = -1;
    for (var k = 0; k < state.view.length; k++) if (state.view[k].id === state.sel) { i = k; break; }
    if (i < 0) return;
    var height = box.clientHeight || VIEW, y = i * ROW;
    if (y < state.top || y + ROW > state.top + height) {
      state.top = Math.max(0, y - Math.floor(height / 2) + ROW / 2);
      box.scrollTop = state.top;
    }
  }

  function renderPick() {
    // The selected pick's section arrives in the next step; it stays hidden until then.
  }

  function select(id, from) {
    if (!state.byId[id]) return;
    state.sel = id;
    if (from === 'ring') reveal();
    renderRings();
    renderList();
    renderPick();
  }

  function init(d) {
    state.data = d;
    state.picks = d.picks || [];
    state.byId = {};
    state.picks.forEach(function (p) { state.byId[p.id] = p; });
    $('status').hidden = true;
    renderTop();
    renderAlts();
    renderMap();
    apply();
  }

  $('rings').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('.ring') : null;
    if (b) select(b.getAttribute('data-id'), 'ring');
  });
  $('list').addEventListener('click', function (e) {
    var r = e.target.closest ? e.target.closest('.row') : null;
    if (r) select(r.getAttribute('data-id'), 'row');
  });
  $('sort').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('button') : null;
    if (!b || !SORTS[b.getAttribute('data-sort')]) return;
    state.sort = b.getAttribute('data-sort');
    var all = $('sort').querySelectorAll('button');
    for (var i = 0; i < all.length; i++) all[i].setAttribute('aria-pressed', all[i] === b ? 'true' : 'false');
    if (state.data) apply();
  });
  $('min').addEventListener('input', function () {
    var v = parseInt($('min').value, 10);
    state.min = isFinite(v) ? Math.max(0, Math.min(100, v)) : 0;
    if (state.data) apply();
  });
  $('alt').addEventListener('change', function () {
    state.alt = $('alt').value;
    if (state.data) apply();
  });
  $('rows').addEventListener('scroll', function () {
    state.top = $('rows').scrollTop;
    if (state.data) renderList();
  });

  var block = $('data');
  if (block) init(JSON.parse(block.textContent));
  else {
    $('status').textContent = 'Loading the report.';
    $('status').hidden = false;
  }
})();
`;
