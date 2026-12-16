// The showcase page: one self-contained file built from ShowcaseData (mcp/report/showcase.ts).
// Two layouts in the same file: the dark screen layout (hero, numbers band, one chapter per pick with the
// lidar and aerial swipe, the 3D view turning slowly) and the light print folio (facts, plate 0 with numbered
// marks, the ledger of every pick, one plate per chapter). The Print version button switches between them by
// data-view on the body, and the print stylesheet always uses the folio.
// It loads nothing: the meta policy stops it reaching anywhere, pictures are data URLs, and the page script
// is plain script with no template strings. Coordinates and the point dataset name appear only when they are
// in the data; the data builder leaves them out when coordinates are off.
import { STRONG_SCORE } from '../live/snapshot.js';
import { CLASS_RULE, FORM_NAMES, KLSS_FOOTER, KLSS_VERSION, formFor, type Alternative, type Criterion } from '../klss.js';
import { POINT_VIEW_CSS, POINT_VIEW_JS } from './page.js';
import { esc, safeJson } from './html.js';
import { lookAlikeCell, lookAlikeWord, ownName } from '../report.js';
import type { Chapter, ShowcaseData } from './showcase.js';

const POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'";
const OPENING = 'Every item here is a possibility picked out of 1 m lidar by shape. None is a known or recorded site, and most turn out to be natural rises or modern earthwork.';
/** One full turn of the 3D view in the showcase. */
const TURN_MS = 80_000;

const size = (c: { d: number; h: number }) => `${c.d} m across, ${c.h} m high`;
/** A ridge, ring or group is named by its label; anything else gives its look-alike, or none. */
const line = (c: Chapter) => `rank ${c.rank} · score ${c.score}${c.held ? ', held' : ''} · ${ownName(c) ? lookAlikeCell(c) : `look-alike: ${lookAlikeWord(c)}`}`;
const ll = (p: [number, number]) => `${p[0].toFixed(5)}, ${p[1].toFixed(5)}`;
const img = (src: string, alt: string, cls = '') => `<img${cls ? ` class="${cls}"` : ''} src="${esc(src)}" alt="${esc(alt)}">`;

function ring(c: Chapter): string {
  return c.ringFrac ? `<span class="ring" style="width:${(c.ringFrac * 100).toFixed(2)}%" aria-hidden="true"></span>` : '';
}

/** The large picture: lidar with the aerial over it, clipped from the left at the slider's value. */
function swipe(c: Chapter): string {
  if (!c.hillshade) return `<div class="swipe none"><p class="cap">THE LIDAR FOR THIS PICK COULD NOT BE READ</p></div>`;
  if (!c.aerial) return `<div class="swipe">${img(c.hillshade, `Hillshade around rank ${c.rank}`)}${ring(c)}</div>`;
  return `<div class="swipe">${img(c.hillshade, `Hillshade around rank ${c.rank}`)}${img(c.aerial, `Aerial photo around rank ${c.rank}`, 'aerial')}${ring(c)}`
    + `<span class="handle" style="left:50%" aria-hidden="true"></span>`
    + `<span class="end l cap">LIDAR</span><span class="end r cap">AERIAL</span>`
    + `<input type="range" min="0" max="100" step="1" value="50" aria-label="Swipe between the lidar and the aerial photo of rank ${c.rank}"></div>`;
}

function square(cap: string, inner: string): string {
  return `<figure class="sq"><div class="sqf">${inner}</div><figcaption class="cap">${cap}</figcaption></figure>`;
}

const missing = '<p class="cap miss">NOT AVAILABLE</p>';

function criteriaHtml(list: Criterion[] | undefined): string {
  if (!list || !list.length) return '<p class="note">Too large to measure against the criteria; classed by score.</p>';
  return `<ul class="crit">${list.map((k) => `<li><span class="code">${esc(k.code)}</span><span class="cl">${esc(k.label)}</span>`
    + `<span class="cm">${esc(k.measured)}</span><span class="${k.pass ? 'pass' : 'fail'}">${k.pass ? 'PASS' : 'FAIL'}</span></li>`).join('')}</ul>`;
}

function altsHtml(list: Alternative[] | undefined): string {
  if (!list || !list.length) return '<p class="note">None flagged by the engine.</p>';
  return `<ul class="alts">${list.map((a) => `<li><span class="code">${esc(a.code)}</span><span class="cl">${esc(a.label)}</span><span class="cm">${esc(a.weight)}</span></li>`).join('')}</ul>`;
}

function chapterHtml(c: Chapter, i: number): string {
  const ev = c.evidence.map((e) => `<li>${esc(e)}</li>`).join('');
  const form = formFor(c.kind);
  return `<section class="chapter ${i % 2 ? 'right' : 'left'}" aria-label="Chapter ${c.n}">
  <div class="cmain">
    ${swipe(c)}
    <div class="ctext">
      <span class="eb">CHAPTER ${esc(c.n)}${c.cls ? ` · CLASS ${c.cls}` : ''}</span>
      <span class="num">${esc(c.kla ?? c.n)}</span>
      <p class="chips"><span class="chip">FORM ${form} · ${esc(FORM_NAMES[form].toUpperCase())}</span>${c.cls ? `<span class="chip on">CLASS ${c.cls}</span>` : ''}<span class="chip">SCORE ${c.score} / 100</span></p>
      <h2 class="size">${esc(size(c))}</h2>
      <p class="line">${esc(line(c))}</p>
      ${c.coords ? `<p class="ll">${esc(ll(c.coords))}</p>` : ''}
      ${ev ? `<ul class="ev">${ev}</ul>` : ''}
      ${c.cls ? `<p class="rule">${esc(CLASS_RULE[c.cls])}</p>` : ''}
      <p class="eb ice">DIAGNOSTIC CRITERIA</p>
      ${criteriaHtml(c.criteria)}
      <p class="eb">ALTERNATIVE INTERPRETATIONS</p>
      ${altsHtml(c.alts)}
      <p class="cap doubtcap">THE MAIN DOUBT</p>
      <p class="doubt">${esc(c.doubt)}</p>
    </div>
  </div>
  <div class="squares">
    ${square('OPENNESS', c.open ? img(c.open, `Openness around rank ${c.rank}`) : missing)}
    ${square('0.25 M CONTOURS', c.contours ? img(c.contours, `Contours around rank ${c.rank}`) : missing)}
    ${square('AERIAL', c.aerial ? img(c.aerial, `Aerial photo around rank ${c.rank}`) : missing)}
  </div>
  <div class="v3" data-n="${esc(c.n)}">${c.points || c.surface ? '' : `<p class="cap v3cap">3D VIEW</p>${missing}`}</div>
</section>`;
}

function rest(d: ShowcaseData): string {
  if (!d.rest.length) return '';
  const items = d.rest.map((r) => `<li class="ri">${r.thumb ? img(r.thumb, `Hillshade around rank ${r.rank}`) : '<span class="blank"></span>'}`
    + `<span class="rs${r.score >= STRONG_SCORE ? ' strong' : ''}">${r.score}</span><span class="cap">RANK ${r.rank} · ${r.d} M</span></li>`).join('');
  return `<section class="also"><h2 class="cap">ALSO ON THIS ${d.survey ? 'SURVEY' : 'SCAN'}</h2><ul class="rgrid">${items}</ul></section>`;
}

function fig(v: string | number, cap: string, cls = ''): string {
  const n = typeof v === 'number' ? ` data-count="${v}"` : '';
  return `<div class="fig${cls}"><span class="cap">${cap}</span><span class="fv"${n}>${esc(typeof v === 'number' ? v.toLocaleString('en-US') : v)}</span></div>`;
}

/** What survived each cut, as bars that grow: every rise measured, then score 60+, class A or B, and the chapters shown. */
function funnel(d: ShowcaseData): string {
  const all = Math.max(1, d.band.possibilities);
  const rows: [string, number, boolean][] = [['Rises measured', d.band.possibilities, false], [`Score ${STRONG_SCORE} or more`, d.band.strong, false]];
  if (d.band.classAB !== undefined) rows.push(['Class A or B', d.band.classAB, false]);
  rows.push([d.reviewed ? 'Kept on review' : 'Shown here, not reviewed yet', d.chapters.length, true]);
  // A square-root scale, so the last cut still shows on a long scan; never under 1%.
  const w = (n: number) => Math.max(n > 0 ? 1 : 0, Math.round(Math.sqrt(n / all) * 1000) / 10);
  return `<section class="funnel" aria-label="What survived each cut"><p class="eb ice">WHAT SURVIVED EACH CUT</p>${rows.map(([k, n, hot]) =>
    `<div class="fr"><div class="frl"><span>${esc(k)}</span><span class="frn">${n.toLocaleString('en-US')}</span></div><div class="frt"><i class="${hot ? 'hot' : ''}" style="--w:${w(n)}%"></i></div></div>`).join('')}</section>`;
}

function folio(d: ShowcaseData): string {
  const facts: [string, string][] = [
    ['Date', d.date], ['Engine', d.engine], ['Possibilities', String(d.band.possibilities)], [`Score ${STRONG_SCORE}+`, String(d.band.strong)],
    ['Top score', String(d.band.top)], ['Tallest', `${d.band.tallest} m`], ['Widest', `${d.band.widest} m`], ['Reviewed', d.reviewed ? 'Yes' : 'Not reviewed yet'],
  ];
  const marks = d.plate0.marks.map((m) => `<span class="mark" style="left:${(m.fx * 100).toFixed(2)}%;top:${(m.fy * 100).toFixed(2)}%">${m.n}</span>`).join('');
  const ledger = d.ledger.map((r) => `<tr><td>${r.rank}</td><td>${r.score}</td><td>${r.d} m</td><td>${r.h} m</td><td>${esc(r.alt)}</td></tr>`).join('');
  const plates = d.chapters.map((c, i) => {
    const insets = [c.open ? img(c.open, `Openness around rank ${c.rank}`) : '', c.aerial ? img(c.aerial, `Aerial photo around rank ${c.rank}`) : (c.contours ? img(c.contours, `Contours around rank ${c.rank}`) : '')]
      .filter(Boolean).map((x) => `<div class="inset">${x}</div>`).join('');
    return `<section class="plate pick"><h3 class="pn">Plate ${i + 1}</h3>
  <div class="pimg">${c.hillshade ? img(c.hillshade, `Hillshade around rank ${c.rank}`) : '<p class="miss">The lidar for this pick could not be read.</p>'}${insets ? `<div class="insets">${insets}</div>` : ''}</div>
  <p class="pcap"><span class="mono">${esc(size(c))}</span> · ${esc(line(c))}${c.coords ? ` · <span class="mono">${esc(ll(c.coords))}</span>` : ''}</p>
  <p class="pdoubt"><span class="fcap">MAIN DOUBT</span> ${esc(c.doubt)}</p>
</section>`;
  }).join('\n');
  return `<div class="folio">
<section class="ftitle"><p class="fcap">KLSS ${KLSS_VERSION}${d.klss ? ` · ${esc(d.klss)}` : ''} · SHOWCASE</p><h2 class="fh">${esc(d.title)}</h2><p class="fs">${esc(d.sentence)}</p><p class="fs muted">${OPENING}</p></section>
<table class="facts"><tbody>${facts.map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
<section class="plate plate0"><h3 class="pn">Plate 0</h3><div class="p0">${img(d.plate0.image, 'Overview of the scanned ground')}${marks}</div></section>
<table class="ledger"><thead><tr><th>Rank</th><th>Score</th><th>Across</th><th>High</th><th>Look-alike</th></tr></thead><tbody>${ledger}</tbody></table>
${plates}
</div>`;
}

export function showcasePage(data: ShowcaseData): string {
  const d = data;
  const views = d.chapters.filter((c) => c.points || c.surface).map((c) => ({ n: c.n, rank: c.rank, points: c.points, surface: c.surface, ringFrac: c.ringFrac }));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<title>KLIDAR showcase: ${esc(d.title)}</title>
<style>${CSS}${POINT_VIEW_CSS}</style>
</head>
<body data-view="screen">
<div class="tools"><span class="brand">KLIDAR</span><button type="button" id="view-toggle" class="outline">Print version</button></div>
<main class="screen">
  <header class="hero">
    ${img(d.hero, 'Overview of the scanned ground', 'drift')}
    <span class="sweep" aria-hidden="true"></span>
    <div class="htext">
      <p class="eb">KLSS ${KLSS_VERSION}${d.klss ? ` · ${esc(d.klss)}` : ''} · SHOWCASE</p>
      <h1>${esc(d.title)}</h1>
      <p class="lede">${d.reviewed ? 'Every rise was measured against the KLSS diagnostic criteria. These are the ones that held up and were kept on review.' : 'Every rise was measured against the KLSS diagnostic criteria. These are the top by score; none has been reviewed yet.'}</p>
    </div>
  </header>
  <section class="band" aria-label="The numbers">
    ${fig(d.band.possibilities, 'RISES MEASURED')}${fig(d.band.strong, `SCORE ${STRONG_SCORE}+`)}${d.band.classAB !== undefined ? fig(d.band.classAB, 'CLASS A OR B') : fig(d.band.top, 'TOP SCORE')}${fig(d.chapters.length, d.reviewed ? 'KEPT' : 'SHOWN', ' strong')}
    ${d.reviewed ? '' : '<p class="cap unrev">NOT REVIEWED YET</p>'}
  </section>
  ${funnel(d)}
  ${d.chapters.map(chapterHtml).join('\n')}
  ${rest(d)}
  <footer class="kfoot"><span>${KLSS_FOOTER}</span><span>KLSS ${KLSS_VERSION} · ENGINE ${esc(d.engine)}</span></footer>
</main>
${folio(d)}
<script id="views" type="application/json">${safeJson(views)}</script>
<script>${POINT_VIEW_JS}${JS}</script>
</body>
</html>
`;
}

// Gunmetal on screen; ground, ink and muted on the folio. Chamfered cuts, hairlines, Geist and Geist Mono.
const CSS = `
:root{--bg:#0B0F14;--panel:rgba(14,19,26,.9);--text:#E6ECF3;--dim:#93A1B3;--line:rgba(214,226,240,0.13);--accent:#D9E8FF;--cand:#FF8C3C;--hot:#FF8C3C;--ice:#D9E8FF;--panel2:#111823;
--ground:#EEF1F4;--ink:#10161D;--muted:#4A5563;
--sans:Geist,-apple-system,"Helvetica Neue",Arial,sans-serif;--mono:"Geist Mono",ui-monospace,Menlo,monospace;
--cut9:polygon(9px 0,100% 0,100% calc(100% - 9px),calc(100% - 9px) 100%,0 100%,0 9px);
--cut5:polygon(5px 0,100% 0,100% calc(100% - 5px),calc(100% - 5px) 100%,0 100%,0 5px)}
*{box-sizing:border-box}[hidden]{display:none!important}
html,body{margin:0;background:var(--bg);color:var(--text)}
body{font:15px/1.5 var(--sans);-webkit-font-smoothing:antialiased}
.cap{font-family:var(--mono);font-size:11px;font-weight:400;letter-spacing:.12em;text-transform:uppercase;color:var(--dim);margin:0}
.tools{position:fixed;top:0;left:0;right:0;z-index:20;display:flex;align-items:center;justify-content:space-between;padding:14px 24px;pointer-events:none}
.tools>*{pointer-events:auto}
.brand{font-family:var(--mono);font-size:12px;letter-spacing:.24em;color:var(--text)}
.outline{font:11px/1 var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--text);background:var(--panel);border:1px solid var(--line);height:34px;padding:0 14px;clip-path:var(--cut9);cursor:pointer}
.outline:hover,.outline:focus-visible{border-color:var(--accent);outline:none}
.screen{display:block}
.folio{display:none}
body[data-view=folio] .screen{display:none}
body[data-view=folio] .folio{display:block}
body[data-view=folio]{background:var(--ground);color:var(--ink)}
body[data-view=folio] .brand{color:var(--ink)}
body[data-view=folio] .outline{background:var(--ground);color:var(--ink);border-color:rgba(16,22,29,.25)}

.hero{position:relative;min-height:100vh;overflow:hidden;display:flex;align-items:flex-end;background:#06090d}
.hero .drift{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.72;animation:drift 90s ease-in-out infinite alternate;transform-origin:50% 50%}
@keyframes drift{from{transform:scale(1.04) translate(-1%,-1%)}to{transform:scale(1.14) translate(1.5%,1%)}}
.hero::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(11,15,20,0) 35%,rgba(11,15,20,.92) 100%)}
.htext{position:relative;z-index:1;padding:0 clamp(20px,5vw,72px) clamp(36px,7vh,80px);max-width:1400px}
h1{margin:0;font:200 clamp(64px,11vw,152px)/.9 var(--sans);letter-spacing:-.03em;overflow-wrap:anywhere}
.sentence{margin:22px 0 0;font-size:clamp(17px,2vw,22px);max-width:46ch}
.lede{margin:12px 0 0;color:var(--dim);font-size:13px;max-width:72ch}
.eb{display:block;margin:0;font:11px var(--mono);letter-spacing:.18em;text-transform:uppercase;color:var(--hot)}
.eb.ice{color:var(--ice)}
.sweep{position:absolute;top:0;bottom:0;left:0;width:2px;z-index:1;background:linear-gradient(rgba(217,232,255,0),rgba(217,232,255,.6),rgba(217,232,255,0));animation:sweep 7s linear infinite;pointer-events:none}
@keyframes sweep{from{left:0}to{left:100%}}
.htext .eb{margin-bottom:18px}
.band{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;padding:44px clamp(20px,5vw,72px) 0;max-width:1480px;margin:0 auto}
.fig{background:var(--panel2);border-top:6px solid var(--ice);padding:18px 20px 22px;display:flex;flex-direction:column;gap:18px;clip-path:polygon(0 0,100% 0,100% calc(100% - 9px),calc(100% - 9px) 100%,0 100%)}
.fig.strong{border-top-color:var(--hot)}
.fig .fv{display:block;font:500 clamp(40px,5vw,64px)/1 var(--mono);font-variant-numeric:tabular-nums;letter-spacing:-.02em;color:#fff}
.unrev{grid-column:1/-1;justify-self:start}
.funnel{max-width:1480px;margin:0 auto;padding:40px clamp(20px,5vw,72px) 8px;display:flex;flex-direction:column;gap:16px}
.fr{display:flex;flex-direction:column;gap:8px;max-width:820px}
.frl{display:flex;justify-content:space-between;font-size:15px}
.frn{font-family:var(--mono);color:var(--ice);font-variant-numeric:tabular-nums}
.frt{height:14px;background:var(--panel2)}
.frt i{display:block;height:14px;width:var(--w);background:var(--ice);animation:grow 1.2s cubic-bezier(.2,.7,.2,1) both}
.frt i.hot{background:var(--hot)}
@keyframes grow{from{width:0}to{width:var(--w)}}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 0}
.chip{font:12px/1 var(--mono);letter-spacing:.08em;padding:7px 10px;border:1px solid rgba(214,226,240,.25);color:var(--ice);clip-path:var(--cut5)}
.chip.on{background:var(--ice);color:#0B0F14;border-color:var(--ice);font-weight:600}
.rule{margin:14px 0 0;color:var(--dim);font-size:13px;max-width:52ch}
.ctext>.eb{margin-top:24px}
.ctext>.eb:first-child{margin-top:0}
.crit,.alts{list-style:none;margin:10px 0 0;padding:0}
.crit li,.alts li{display:grid;grid-template-columns:34px minmax(0,1fr) auto auto;gap:12px;align-items:baseline;padding:8px 0;border-bottom:1px solid var(--line);font-size:14px}
.alts li{grid-template-columns:34px minmax(0,1fr) auto}
.code{font-family:var(--mono);color:var(--ice)}
.alts .code{color:var(--hot)}
.cm{font:12px var(--mono);color:var(--dim);font-variant-numeric:tabular-nums;text-align:right}
.pass{font:12px var(--mono);color:var(--ice)}
.fail{font:12px var(--mono);color:var(--hot)}
.note{margin:8px 0 0;color:var(--dim);font-size:13px}
.kfoot{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px 24px;max-width:1480px;margin:0 auto;padding:22px clamp(20px,5vw,72px) 48px;border-top:1px solid var(--line);font:11px var(--mono);letter-spacing:.1em;color:var(--dim)}
.unrev{margin-left:auto;align-self:center;color:var(--cand);border:1px solid rgba(255,220,120,.4);padding:8px 12px;clip-path:var(--cut5)}

.chapter{padding:clamp(48px,9vh,120px) clamp(20px,5vw,72px) 0;max-width:1480px;margin:0 auto}
.cmain{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:clamp(24px,4vw,64px);align-items:center}
.chapter.right .swipe{order:2}
.swipe{position:relative;line-height:0;border:1px solid var(--line);background:#06090d;overflow:hidden;aspect-ratio:1/1;clip-path:var(--cut9)}
.swipe img{display:block;width:100%;height:100%;object-fit:cover}
.swipe .aerial{position:absolute;inset:0;clip-path:inset(0 0 0 50%);pointer-events:none}
.swipe .ring{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);aspect-ratio:1/1;border:1.5px solid var(--cand);border-radius:50%;pointer-events:none;z-index:2}
.swipe .handle{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:var(--text);z-index:3;pointer-events:none;box-shadow:0 0 0 1px rgba(11,15,20,.5)}
.swipe .handle::after{content:"";position:absolute;top:50%;left:50%;width:14px;height:34px;transform:translate(-50%,-50%);background:var(--text);clip-path:polygon(4px 0,100% 0,100% calc(100% - 4px),calc(100% - 4px) 100%,0 100%,0 4px)}
.swipe .end{position:absolute;bottom:12px;z-index:3;line-height:1;color:var(--text);background:rgba(11,15,20,.7);padding:5px 7px;pointer-events:none}
.swipe .end.l{left:12px}.swipe .end.r{right:12px}
.swipe input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:ew-resize;z-index:4;-webkit-appearance:none;appearance:none}
.swipe input:focus-visible{opacity:.001}
.swipe:focus-within{outline:1px solid var(--accent);outline-offset:3px}
.swipe.none{display:flex;align-items:center;justify-content:center;line-height:1.4;padding:24px}
.ctext{min-width:0}
.num{display:block;margin-top:10px;font:500 clamp(30px,3.6vw,52px)/1 var(--mono);color:#fff;letter-spacing:-.02em;overflow-wrap:anywhere}
.size{margin:18px 0 0;font:300 clamp(26px,3vw,38px)/1.1 var(--sans)}
.line{margin:12px 0 0;font:13px var(--mono);color:var(--dim);font-variant-numeric:tabular-nums}
.ll{margin:8px 0 0;font:13px var(--mono);font-variant-numeric:tabular-nums}
.ev{list-style:none;margin:20px 0 0;padding:0}
.ev li{padding:8px 0;border-bottom:1px solid var(--line);font-size:14px}
.ev li:first-child{border-top:1px solid var(--line)}
.doubtcap{margin-top:26px;color:var(--cand)}
.doubt{margin:8px 0 0;font-size:17px;max-width:42ch}
.squares{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-top:28px}
.sq{margin:0;min-width:0}
.sqf{position:relative;aspect-ratio:1/1;line-height:0;border:1px solid var(--line);background:#06090d;overflow:hidden;display:flex;align-items:center;justify-content:center}
.sqf img{width:100%;height:100%;object-fit:cover;display:block}
.sq figcaption{margin-top:8px}
.miss{line-height:1.4;text-align:center;padding:10px}
.v3{margin-top:28px}
.v3 .pv3{margin-top:0}
.v3cap{margin:0 0 8px}
.also{padding:clamp(56px,10vh,120px) clamp(20px,5vw,72px) 72px;max-width:1480px;margin:0 auto}
.rgrid{list-style:none;margin:18px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:14px}
.ri img,.ri .blank{display:block;width:100%;aspect-ratio:1/1;object-fit:cover;border:1px solid var(--line);background:#06090d}
.rs{display:block;margin-top:8px;font:300 22px/1 var(--mono);font-variant-numeric:tabular-nums}
.rs.strong{color:var(--cand)}
.ri .cap{display:block;margin-top:6px}
@media (max-width:760px){.band{grid-template-columns:repeat(2,minmax(0,1fr))}.cmain{grid-template-columns:1fr}.chapter.right .swipe{order:0}.squares{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.unrev{margin-left:0}.hero{min-height:88vh}}

.folio{max-width:960px;margin:0 auto;padding:72px 40px 56px;color:var(--ink);font:13px/1.45 var(--sans)}
.folio .fcap{font:10px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--muted);margin:0}
.folio .fh{margin:10px 0 0;font:300 44px/1.05 var(--sans);letter-spacing:-.02em}
.folio .fs{margin:10px 0 0;max-width:70ch}
.folio .muted{color:var(--muted)}
.folio table{border-collapse:collapse;width:100%;margin-top:28px;font-variant-numeric:tabular-nums}
.folio th,.folio td{text-align:left;padding:5px 10px 5px 0;border-bottom:1px solid rgba(16,22,29,.16);vertical-align:top}
.folio thead th,.folio .facts th{font:10px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--muted);font-weight:400}
.folio .facts{width:auto;min-width:50%}
.folio .ledger td{font-family:var(--mono);font-size:12px}
.folio .ledger td:last-child{font-family:var(--sans)}
.folio .plate{margin-top:36px;break-inside:avoid;page-break-inside:avoid}
.folio .pn{margin:0 0 10px;font:10px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--muted);font-weight:400}
.folio .p0{position:relative;line-height:0;border:1px solid rgba(16,22,29,.3)}
.folio .p0 img{width:100%;height:auto;display:block}
.folio .mark{position:absolute;transform:translate(-50%,-50%);min-width:20px;height:20px;padding:0 4px;line-height:18px;text-align:center;font:600 11px var(--mono);color:var(--ink);background:var(--ground);border:1px solid var(--ink)}
.folio .pimg{position:relative;line-height:0;border:1px solid rgba(16,22,29,.3)}
.folio .pimg>img{width:100%;height:auto;display:block}
.folio .insets{position:absolute;right:10px;bottom:10px;display:flex;gap:8px}
.folio .inset{width:22%;min-width:96px;max-width:170px;border:1px solid var(--ground);line-height:0}
.folio .inset img{width:100%;height:auto;display:block}
.folio .pcap{margin:10px 0 0}
.folio .pdoubt{margin:4px 0 0;color:var(--muted)}
.folio .mono{font-family:var(--mono);font-variant-numeric:tabular-nums}
.folio .miss{line-height:1.4;padding:24px;color:var(--muted)}
@media print{
  html,body{background:#EEF1F4!important;color:#10161D}
  .tools,.screen{display:none!important}
  .folio{display:block!important;padding:0;max-width:none}
  .folio .plate.pick{break-before:page;page-break-before:always}
  .folio .ledger{break-before:page;page-break-before:always}
  @page{margin:14mm}
}
@media (prefers-reduced-motion: reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;

// Plain script with no template strings: the swipe, the layout switch and the 3D views.
const JS = `
(function () {
  'use strict';
  var TURN = ${TURN_MS};
  var swipes = document.querySelectorAll('.swipe input[type=range]');
  for (var i = 0; i < swipes.length; i++) (function (r) {
    var box = r.parentNode, aerial = box.querySelector('img.aerial'), handle = box.querySelector('.handle');
    function set() { var v = Math.max(0, Math.min(100, Number(r.value) || 0)); aerial.style.clipPath = 'inset(0px 0px 0px ' + v + '%)'; handle.style.left = v + '%'; }
    r.addEventListener('input', set); r.addEventListener('change', set); set();
  })(swipes[i]);

  // The numbers count up once, unless motion is reduced.
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var counts = document.querySelectorAll('[data-count]');
  if (!still && counts.length && window.requestAnimationFrame) {
    var t0 = 0;
    var tick = function (now) {
      if (!t0) t0 = now;
      var e = Math.min(1, (now - t0) / 1400), f = 1 - Math.pow(1 - e, 3);
      for (var c = 0; c < counts.length; c++) counts[c].textContent = Math.round(Number(counts[c].getAttribute('data-count')) * f).toLocaleString('en-US');
      if (e < 1) window.requestAnimationFrame(tick);
    };
    window.requestAnimationFrame(tick);
  }

  var body = document.body, toggle = document.getElementById('view-toggle');
  toggle.addEventListener('click', function () {
    var folio = body.getAttribute('data-view') !== 'folio';
    body.setAttribute('data-view', folio ? 'folio' : 'screen');
    toggle.textContent = folio ? 'Screen version' : 'Print version';
    document.documentElement.scrollTop = 0; body.scrollTop = 0;
  });

  var views = [];
  try { views = JSON.parse(document.getElementById('views').textContent || '[]'); } catch (e) { views = []; }
  for (var k = 0; k < views.length; k++) {
    var v = views[k], slot = document.querySelector('.v3[data-n="' + v.n + '"]');
    if (!slot) continue;
    var node = null;
    try { node = PV.view({ rank: v.rank, surface: v.surface, points: v.points, ringFrac: v.ringFrac, turnMs: TURN }); } catch (e) { node = null; }
    if (node) slot.appendChild(node); else { var p = document.createElement('p'); p.className = 'cap miss'; p.textContent = 'NOT AVAILABLE'; slot.appendChild(p); }
  }
})();
`;
