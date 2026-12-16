// The live survey page: one self-contained HTML document served by the live server on this Mac.
// It loads nothing from the internet (no fonts, scripts or images from elsewhere). It reads only
// the event feed and tile images of its own survey, by token, and every position it is given is
// already projected into page units: it never holds latitude or longitude.

import { GROUP_ALT, RING_ALT } from '../../src/scan/kinds.js';
import { RIDGE_ALT } from '../../src/scan/ridges.js';

/** Labels that name what a pick is, not a look-alike. Saved rows from before kinds carry only the label. Plain words, safe in the script. */
const OWN_NAMES = [RIDGE_ALT, RING_ALT, GROUP_ALT];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Slow contour rings for the background, the same every time. */
function contours(seed: number, centres: [number, number][], rings: number, spacing: number): string {
  let s = seed;
  const rand = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const paths: string[] = [];
  for (const [cx, cy] of centres) {
    const a = rand() * 6.28, b = rand() * 6.28, base = 40 + rand() * 60;
    for (let k = 0; k < rings; k++) {
      const r = base + k * spacing;
      const pts: string[] = [];
      for (let i = 0; i < 64; i++) {
        const t = (i / 64) * Math.PI * 2;
        const rr = r * (1 + 0.13 * Math.sin(3 * t + a + k * 0.21) + 0.07 * Math.sin(5 * t + b - k * 0.17));
        pts.push(`${(cx + rr * Math.cos(t)).toFixed(1)} ${(cy + rr * 0.78 * Math.sin(t)).toFixed(1)}`);
      }
      paths.push(`<path d="M${pts.join('L')}Z"/>`);
    }
  }
  return paths.join('');
}

const LAYER_ONE = contours(7, [[260, 220], [1180, 700], [820, 120]], 9, 34);
const LAYER_TWO = contours(19, [[1240, 180], [420, 760]], 10, 40);

export function livePage(o: { id: string; token: string; name: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>KLIDAR live: ${esc(o.name)}</title>
<style>${CSS}</style>
</head>
<body data-id="${esc(o.id)}" data-token="${esc(o.token)}" data-state="">
<svg class="bg" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g class="l1">${LAYER_ONE}</g><g class="l2">${LAYER_TWO}</g></svg>
<main>
  <div id="stopped" role="status" hidden>Connector stopped. Finds so far are kept. <span class="dim">Trying again every 10 s. It reconnects by itself when Claude Desktop is back with the scan running. If it does not, ask Claude to open the live view.</span></div>
  <header>
    <span class="brand">KLIDAR</span><span class="sep"></span><span id="name">${esc(o.name)}</span>
    <div class="right"><span id="clock" class="clock" hidden><span class="cap">Time running</span><b id="clock-v"></b></span><span id="state" class="cap"></span><button id="ctl" type="button" hidden></button></div>
  </header>
  <p id="note" class="note" hidden></p>
  <section class="hero" aria-label="Progress">
    <div>
      <div class="pctline"><span id="pct">0</span><small>%</small></div>
      <div id="sub" class="sub"></div>
    </div>
    <div class="figs">
      <div class="fig cand"><b id="f-cands">0</b><span class="cap">Candidates</span></div>
      <div class="fig cand"><b id="f-strong">0</b><span class="cap">Score 60+</span></div>
      <div class="fig"><b id="f-pace">-</b><span class="cap">Tiles per minute</span></div>
    </div>
  </section>
  <div class="track"><i id="bar"></i></div>
  <svg id="map" viewBox="0 0 1000 500" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Survey tiles"><g id="tiles"></g><g id="cands"></g></svg>
  <section class="below">
    <div><h2 class="cap">Areas</h2><ul id="areas" class="areas"></ul></div>
    <div><h2 class="cap">Best so far</h2><ol id="best" class="best"></ol></div>
    <div><h2 class="cap">Legend</h2>
      <ul class="legend">
        <li><svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="1.2" class="dot"/></svg>Waiting</li>
        <li><svg viewBox="0 0 14 14"><rect x="1.5" y="1.5" width="11" height="11" class="scan"/></svg>Scanning</li>
        <li><svg viewBox="0 0 14 14"><rect x="1" y="1" width="12" height="12" class="sw-done"/></svg>Done, with its hillshade</li>
        <li><svg viewBox="0 0 14 14"><rect x="1.5" y="1.5" width="11" height="11" class="nolidar"/></svg>No lidar</li>
        <li><svg viewBox="0 0 14 14"><rect x="1.5" y="1.5" width="11" height="11" class="unread"/></svg>Not read</li>
        <li><svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="2.6" class="cdot"/></svg>Candidate</li>
        <li><svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="4.6" class="cdot"/></svg>Score 60+</li>
      </ul>
      <p class="gaps">Gaps are lakes and towns that were skipped.</p>
    </div>
  </section>
</main>
<script>${JS}</script>
</body>
</html>
`;
}

// Gunmetal; chamfered corners; the accent fills the one primary action only; system font stacks.
const CSS = `
:root{--bg:#0B0F14;--panel:#0E131A;--text:#E6ECF3;--dim:#93A1B3;--line:rgba(214,226,240,0.13);--accent:#D9E8FF;--cand:#FFDC78;--unread:#FF8C3C;
--sans:Geist,-apple-system,"Helvetica Neue",Arial,sans-serif;--mono:"Geist Mono",ui-monospace,Menlo,monospace}
*{box-sizing:border-box}[hidden]{display:none!important}
html,body{margin:0;background:var(--bg);color:var(--text)}
body{font:14px/1.45 var(--sans);min-height:100vh;-webkit-font-smoothing:antialiased}
.bg{position:fixed;left:-80px;top:-80px;width:calc(100% + 160px);height:calc(100% + 160px);z-index:0;pointer-events:none}
.bg path{fill:none;stroke:rgba(214,226,240,.045);stroke-width:1}
.bg .l1{animation:drift1 38s ease-in-out infinite alternate}
.bg .l2{animation:drift2 52s ease-in-out infinite alternate}
@keyframes drift1{from{transform:translate(0,0)}to{transform:translate(54px,-30px)}}
@keyframes drift2{from{transform:translate(0,0)}to{transform:translate(-46px,34px)}}
main{position:relative;z-index:1;max-width:1180px;margin:0 auto;padding:28px 40px 56px}
.cap{font-family:var(--mono);font-size:11px;font-weight:400;letter-spacing:.12em;text-transform:uppercase;color:var(--dim);margin:0}
.dim{color:var(--dim)}
header{display:flex;align-items:center;gap:16px;min-height:38px}
.brand{font-family:var(--mono);font-size:12px;letter-spacing:.24em}
.sep{width:1px;height:14px;background:var(--line);flex:none}
#name{font-size:15px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.right{margin-left:auto;display:flex;align-items:center;gap:20px;flex:none}
.clock[hidden]{display:none}
.clock b{font:400 15px var(--mono);font-variant-numeric:tabular-nums;margin-left:12px}
#state:not(:empty)::before{content:"";display:inline-block;width:6px;height:6px;margin-right:9px;vertical-align:1px;background:var(--dim)}
[data-state=running] #state::before{background:var(--accent)}
#ctl{font:500 13px/1 var(--sans);color:var(--bg);background:var(--accent);border:0;padding:0 22px;height:36px;cursor:pointer;
clip-path:polygon(9px 0,100% 0,100% calc(100% - 9px),calc(100% - 9px) 100%,0 100%,0 9px)}
#ctl:hover,#ctl:focus-visible{background:#fff;outline:none}
#ctl:disabled{opacity:.45;cursor:default;background:var(--accent)}
.note{margin:10px 0 0;color:var(--unread);font-size:13px;text-align:right}
.note.calm{color:var(--dim)}
.hero{display:flex;align-items:flex-end;justify-content:space-between;gap:40px;margin:40px 0 26px}
.pctline{font:300 128px/.86 var(--mono);letter-spacing:-.05em;font-variant-numeric:tabular-nums;white-space:nowrap}
.pctline small{font-size:40px;letter-spacing:0;color:var(--dim);margin-left:10px;vertical-align:top;line-height:1.3}
.sub{margin-top:18px;color:var(--dim);font:13px/1.4 var(--mono);font-variant-numeric:tabular-nums}
.figs{display:flex;gap:52px;padding-bottom:4px}
.fig b{display:block;font:300 36px/1 var(--mono);font-variant-numeric:tabular-nums}
.fig .cap{display:block;margin-top:10px}
.fig.cand b{color:var(--cand)}
.track{height:1px;background:var(--line);position:relative;margin:0 0 28px}
.track i{position:absolute;left:0;top:0;bottom:0;width:0;background:var(--accent);transition:width .6s ease}
#map{display:block;width:100%;height:auto;max-height:66vh;overflow:visible}
.dot{fill:var(--dim);opacity:.5}
.scan{fill:rgba(217,232,255,.07);stroke:var(--accent);stroke-width:1;vector-effect:non-scaling-stroke}
.breathe{animation:breathe 2.4s ease-in-out infinite}
@keyframes breathe{0%,100%{opacity:.4}50%{opacity:1}}
.scanline{stroke:var(--accent);stroke-width:1;vector-effect:non-scaling-stroke;opacity:.85;animation:scanline 1.8s linear infinite}
@keyframes scanline{from{transform:translateY(0)}to{transform:translateY(var(--h))}}
.land{transform-box:fill-box;transform-origin:center;animation:land .7s cubic-bezier(.2,.8,.2,1) both}
@keyframes land{from{transform:scale(.4);opacity:0}to{transform:scale(1);opacity:1}}
.nolidar{fill:none;stroke:rgba(214,226,240,.13);stroke-width:1;vector-effect:non-scaling-stroke}
.unread{fill:rgba(255,140,60,.05);stroke:var(--unread);stroke-opacity:.85;stroke-width:1;vector-effect:non-scaling-stroke}
.sw-done{fill:#5b6470}
.cdot{fill:var(--cand);stroke:var(--bg);stroke-width:1;vector-effect:non-scaling-stroke}
.pop{transform-box:fill-box;transform-origin:center;animation:pop .5s cubic-bezier(.3,1.6,.5,1) .35s both}
@keyframes pop{from{transform:scale(0)}to{transform:scale(1)}}
.ping{fill:none;stroke:var(--cand);stroke-width:1;vector-effect:non-scaling-stroke;opacity:0;transform-box:fill-box;transform-origin:center;animation:ping 3.4s ease-out 1s infinite}
@keyframes ping{0%{transform:scale(1);opacity:.75}100%{transform:scale(3.4);opacity:0}}
body:not([data-state=running]) .ping,body:not([data-state=running]) .breathe,body:not([data-state=running]) .scanline{animation:none}
.below{display:grid;grid-template-columns:1.3fr 1fr 1fr;gap:56px;margin-top:34px;padding-top:24px;border-top:1px solid var(--line)}
.below h2{margin:0 0 14px}
.areas,.best,.legend{list-style:none;margin:0;padding:0}
.areas{max-height:340px;overflow:auto;padding-right:6px}
.area{display:grid;grid-template-columns:minmax(0,1fr) auto 72px;gap:0 16px;align-items:baseline;padding:0 0 12px}
.area .an{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.area .ar{font:12px var(--mono);color:var(--dim);font-variant-numeric:tabular-nums}
.area .as{font:11px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--dim);text-align:right}
.area.running .as{color:var(--accent)}.area.failed .as{color:var(--unread)}
.area .track{grid-column:1/-1;margin:7px 0 0}
.best li{display:grid;grid-template-columns:52px minmax(0,1fr);gap:0 14px;align-items:baseline;padding:0 0 14px}
.best .bs{font:300 24px/1 var(--mono);color:var(--cand);font-variant-numeric:tabular-nums}
.best .bd{font:12px var(--mono);color:var(--text)}
.best .ba{color:var(--dim);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.best .none{display:block;color:var(--dim);font-size:13px}
.legend li{display:flex;align-items:center;gap:10px;font-size:13px;color:var(--dim);padding:0 0 7px}
.legend svg{width:14px;height:14px;flex:none;overflow:visible}
.gaps{margin:10px 0 0;font-size:13px;color:var(--dim)}
#stopped{margin:0 0 18px;padding:10px 14px;background:rgba(14,19,26,.9);border-left:2px solid var(--unread);font-size:13px}
@media (max-width:860px){main{padding:20px 18px 40px}header{flex-wrap:wrap;row-gap:12px}.right{width:100%;margin-left:0;gap:14px}.clock{margin-right:auto}.hero{flex-direction:column;align-items:flex-start;gap:24px}.pctline{font-size:96px}.below{grid-template-columns:1fr;gap:30px}}
@media (prefers-reduced-motion: reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;

// Plain script with no template strings, so nothing here is interpolated by the TypeScript literal around it.
// Names are only ever set as text, never as markup.
const JS = `
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var STRONG = 60, RETRY_MS = 10000;
  var body = document.body;
  var base = '/live/' + encodeURIComponent(body.getAttribute('data-id') || '');
  var q = '?t=' + encodeURIComponent(body.getAttribute('data-token') || '');
  function $(id) { return document.getElementById(id); }
  var map = $('map'), tilesLayer = $('tiles'), candLayer = $('cands'), btn = $('ctl');
  var tiles = new Map();
  var found = new Map();
  var areaNames = [];
  var state = '';
  var busy = false;
  var source = null, retry = null;

  function el(name, attrs, cls) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) e.setAttribute(k, String(attrs[k]));
    if (cls) e.setAttribute('class', cls);
    return e;
  }
  function html(name, cls, text) {
    var e = document.createElement(name);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function u(v) { return Math.round(v * 1000 * 100) / 100; }
  function fmt(n) { return Number(n).toLocaleString('en-US'); }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); }
  function key(area, idx) { return area + '-' + idx; }

  function outline(g, t, cls) {
    var pad = Math.min(t.w, t.h) * 0.06;
    g.appendChild(el('rect', { x: u(t.x + pad), y: u(t.y + pad), width: u(t.w - 2 * pad), height: u(t.h - 2 * pad) }, cls));
  }

  /** Draws one tile into its own group, replacing whatever was there. Only a tile event lands its image. */
  function drawTile(g, t, animate) {
    clear(g);
    if (t.state === 'waiting') {
      g.appendChild(el('circle', { cx: u(t.x + t.w / 2), cy: u(t.y + t.h / 2), r: 1 }, 'dot'));
    } else if (t.state === 'scanning') {
      outline(g, t, 'scan breathe');
      var line = el('line', { x1: u(t.x), x2: u(t.x + t.w), y1: u(t.y), y2: u(t.y) }, 'scanline');
      line.setAttribute('style', '--h:' + u(t.h) + 'px');
      g.appendChild(line);
    } else if (t.state === 'done') {
      var img = el('image', { href: base + '/tile/' + t.area + '/' + t.idx + '.png' + q, x: u(t.x), y: u(t.y), width: u(t.w), height: u(t.h), preserveAspectRatio: 'none' }, animate ? 'land' : '');
      img.addEventListener('error', function () { clear(g); outline(g, t, 'nolidar'); });
      g.appendChild(img);
    } else if (t.state === 'unread') {
      outline(g, t, 'unread');
    } else {
      outline(g, t, 'nolidar');
    }
  }

  /** Dot radius: a share of the tile width, capped so a scan of a few big tiles does not get huge dots. */
  function radius(c) {
    var t = tiles.get(key(c.area, c.tile));
    var w = t ? u(t.w) : 10;
    return c.score >= STRONG ? Math.min(0.62 * w, 9) : Math.min(0.34 * w, 5);
  }

  /** A tile event pops its finds in and rings the strong ones; a snapshot draws them still. */
  function drawCandidates(area, idx, list, animate) {
    var k = key(area, idx);
    var old = candLayer.querySelectorAll('g[data-k="' + k + '"]');
    for (var i = 0; i < old.length; i++) candLayer.removeChild(old[i]);
    if (list.length) found.set(k, list); else found.delete(k);
    list.forEach(function (c) {
      var g = el('g', { 'data-k': k });
      var r = radius(c), at = { cx: u(c.x), cy: u(c.y), r: r };
      if (animate && c.score >= STRONG) g.appendChild(el('circle', at, 'ping'));
      g.appendChild(el('circle', at, 'cdot' + (animate ? ' pop' : '') + (c.score >= STRONG ? ' strong' : '')));
      candLayer.appendChild(g);
    });
  }

  function minutes(m) {
    if (m < 60) return m + ' min left';
    var h = Math.floor(m / 60), r = m % 60;
    return h + ' h' + (r ? ' ' + r + ' min' : '') + ' left';
  }

  var STATE_WORD = { running: 'Scanning', done: 'Finished', cancelled: 'Paused', offline: 'Stopped' };
  var AREA_WORD = { waiting: 'Waiting', running: 'Scanning', done: 'Done', stopped: 'Paused', failed: 'Failed', 'no-lidar': 'No lidar' };

  function setState(s) {
    if (s === state) return;
    state = s;
    body.setAttribute('data-state', s);
    $('state').textContent = STATE_WORD[s] || '';
    btn.hidden = s !== 'running' && s !== 'cancelled';
    btn.textContent = s === 'running' ? 'Pause' : 'Resume';
    busy = false;
    btn.disabled = false;
    // The pausing note stays until the state it was waiting for arrives.
    if ($('note').classList.contains('calm')) note('');
  }

  /** The labels a ridge, ring or group carries as its own name: they are not look-alikes. */
  var OWN = ${JSON.stringify(OWN_NAMES)};
  function ownName(c) { return c.kind === 'ridge' || c.kind === 'ring' || c.kind === 'group' || OWN.indexOf(c.alt) >= 0; }
  /** The look-alike, worded as the report words it; nothing for 'Unknown' (no look-alike flagged) or a label that is the pick's own name. */
  function lookAlike(c) { return c.alt && c.alt !== 'Unknown' && !ownName(c) ? 'or ' + String(c.alt).toLowerCase() : ''; }

  function best() {
    var all = [];
    found.forEach(function (list) { all = all.concat(list); });
    all.sort(function (a, b) { return b.score - a.score; });
    var ol = $('best');
    clear(ol);
    if (!all.length) { ol.appendChild(html('li', 'none', 'None yet.')); return; }
    all.slice(0, 3).forEach(function (c) {
      var li = html('li');
      li.appendChild(html('span', 'bs', String(Math.round(c.score))));
      var d = html('div');
      d.appendChild(html('div', 'bd', ownName(c) ? c.alt + ', ' + Math.round(c.diameter_m) + ' m across' : Math.round(c.diameter_m) + ' m across, ' + (Math.round(c.height_m * 10) / 10).toFixed(1) + ' m high'));
      var where = areaNames[c.area] || '', like = lookAlike(c);
      d.appendChild(html('div', 'ba', where + (where && like ? ' \\u00b7 ' : '') + like));
      li.appendChild(d);
      ol.appendChild(li);
    });
  }

  /** Time running: the connector says how long the run has lasted, and the page counts on from there. The page never holds a clock time. */
  var clockBase = null, clockTimer = null;
  function two(n) { return n < 10 ? '0' + n : String(n); }
  function clockText(ms) {
    var s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? h + ':' + two(m) + ':' + two(s % 60) : m + ':' + two(s % 60);
  }
  function drawClock() {
    if (!clockBase) return;
    $('clock').hidden = false;
    $('clock-v').textContent = clockText(clockBase.ms + (clockBase.live ? Date.now() - clockBase.at : 0));
  }
  /** Keep the time shown as it is now, and stop counting. */
  function freezeClock() {
    if (clockBase && clockBase.live) clockBase = { ms: clockBase.ms + Date.now() - clockBase.at, at: 0, live: false };
    if (clockTimer !== null) { clearInterval(clockTimer); clockTimer = null; }
    drawClock();
  }
  function setClock(p) {
    if (p.state === 'running' && p.runMs !== null && p.runMs !== undefined) {
      clockBase = { ms: p.runMs, at: Date.now(), live: true };
      if (clockTimer === null) clockTimer = setInterval(drawClock, 1000);
      drawClock();
    } else freezeClock();
  }

  var last = null;
  function subLine(p, tail) { $('sub').textContent = fmt(p.done) + ' of ' + fmt(p.total) + ' tiles' + tail; }

  function onProgress(p) {
    last = p;
    var pct = p.total > 0 ? Math.floor((p.done / p.total) * 100) : 0;
    $('pct').textContent = String(pct);
    var tail = p.state === 'done' ? ' \\u00b7 finished' : p.state === 'cancelled' ? ' \\u00b7 paused'
      : p.minLeft !== null && p.minLeft !== undefined ? ' \\u00b7 ' + minutes(p.minLeft) : '';
    subLine(p, tail);
    $('f-cands').textContent = fmt(p.candidates);
    $('f-strong').textContent = fmt(p.strong);
    $('f-pace').textContent = p.perMin === null || p.perMin === undefined ? '-' : (p.perMin < 10 ? p.perMin.toFixed(1) : fmt(Math.round(p.perMin)));
    setClock(p);
    $('bar').style.width = (p.total > 0 ? (p.done / p.total) * 100 : 0) + '%';
    areaNames = p.areas.map(function (a) { return a.name; });
    var ul = $('areas');
    clear(ul);
    p.areas.forEach(function (a) {
      var li = html('li', 'area ' + a.state);
      li.appendChild(html('span', 'an', a.name)).title = a.name;
      li.appendChild(html('span', 'ar', fmt(a.read) + ' / ' + fmt(a.tiles)));
      li.appendChild(html('span', 'as', AREA_WORD[a.state] || a.state));
      var track = html('div', 'track'), fill = html('i');
      fill.style.width = (a.tiles > 0 ? (a.read / a.tiles) * 100 : 0) + '%';
      track.appendChild(fill);
      li.appendChild(track);
      ul.appendChild(li);
    });
    setState(p.state);
    best();
  }

  function onSnapshot(s) {
    $('stopped').hidden = true;
    $('name').textContent = s.name;
    document.title = 'KLIDAR live: ' + s.name;
    map.setAttribute('viewBox', '0 0 1000 ' + u(s.aspect));
    // Snapshots also arrive mid-survey (a new area starts), so a tile that has not changed keeps
    // its element: no image is fetched again and nothing that already landed lands again.
    var before = tiles;
    tiles = new Map();
    s.tiles.forEach(function (t) { tiles.set(key(t.area, t.idx), t); });
    var groups = tilesLayer.children;
    for (var i = groups.length - 1; i >= 0; i--) {
      if (!tiles.has(groups[i].id.slice(2))) tilesLayer.removeChild(groups[i]);
    }
    var added = document.createDocumentFragment();
    tiles.forEach(function (t, k) {
      var g = $('t-' + k), old = before.get(k);
      if (g && old && old.state === t.state && old.x === t.x && old.y === t.y && old.w === t.w && old.h === t.h) return;
      if (!g) { g = el('g', { id: 't-' + k }); added.appendChild(g); }
      drawTile(g, t, false);
    });
    tilesLayer.appendChild(added);
    clear(candLayer);
    found.clear();
    var byTile = new Map();
    s.candidates.forEach(function (c) {
      var k = key(c.area, c.tile);
      if (!byTile.has(k)) byTile.set(k, []);
      byTile.get(k).push(c);
    });
    byTile.forEach(function (list) { drawCandidates(list[0].area, list[0].tile, list, false); });
    onProgress(s.progress);
  }

  function onTile(e) {
    var k = key(e.area, e.idx);
    var t = tiles.get(k), g = $('t-' + k);
    if (!t || !g) return;
    t.state = e.state;
    drawTile(g, t, true);
    // A tile being picked up means the scan is running, even before the next progress arrives.
    if (e.state === 'scanning') setState('running');
    else drawCandidates(e.area, e.idx, e.candidates || [], true);
    best();
  }

  function on(src, type, fn) {
    src.addEventListener(type, function (m) {
      if (src !== source) return;
      var data;
      try { data = JSON.parse(m.data); } catch (err) { return; }
      fn(data);
    });
  }

  function connect() {
    retry = null;
    var src = new EventSource(base + '/events' + q);
    source = src;
    on(src, 'snapshot', onSnapshot);
    on(src, 'tile', onTile);
    on(src, 'progress', onProgress);
    src.addEventListener('error', function () {
      if (src !== source) return;
      src.close();
      source = null;
      $('stopped').hidden = false;
      // Nothing is running that this page can see or control until the connector is back.
      setState('offline');
      freezeClock();
      if (last) subLine(last, ' \\u00b7 connector stopped');
      if (retry === null) retry = setTimeout(connect, RETRY_MS);
    });
  }

  /** A short line under the header: an error, or (calm) word that a pause is on its way. */
  function note(text, calm) { var n = $('note'); n.textContent = text; n.hidden = !text; n.classList.toggle('calm', !!calm); }

  function post(what) {
    busy = true;
    btn.disabled = true;
    // A pause lands after the tiles in hand finish, which can take a minute; say so until the state changes.
    note(what === 'pause' ? 'Pausing after the tiles in hand.' : '', true);
    var failed = function (text) { note(text); busy = false; btn.disabled = false; };
    fetch(base + '/' + what + q, { method: 'POST' }).then(function (r) {
      if (r.ok) return;
      return r.json().then(function (b) { failed(b && b.error ? String(b.error) : 'That did not work.'); }, function () { failed('That did not work.'); });
    }, function () { failed('The connector did not answer.'); });
  }

  btn.addEventListener('click', function () {
    if (busy) return;
    if (state === 'running') {
      if (!window.confirm('Pause this survey? Finds so far are kept, and Resume carries on from here.')) return;
      post('pause');
    } else if (state === 'cancelled') {
      post('resume');
    }
  });

  connect();
})();
`;
