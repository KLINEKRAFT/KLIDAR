// The report page for one scan or survey. One page, two modes:
// - file: a self-contained snapshot saved as report.html. Its data sits in a JSON block in the page,
//   and the meta policy stops it loading anything at all from anywhere.
// - served: the same page from the page server on this Mac. It carries only the scan id and token
//   and loads its data from its own server: the data on load, a pick's detail when it is selected, and
//   the coordinates only when Show coordinates is pressed. Its pictures are route addresses, never data URLs.
// It never loads anything from the internet. The page script is plain script with no template strings.
import { STRONG_SCORE } from '../live/snapshot.js';
import { POINT_VIEW_CSS, POINT_VIEW_JS } from './view3d.js';
import type { PickDetail, ReportData } from './data.js';
import { esc, safeJson } from './html.js';
import { CLASS_RULE, FORM_NAMES, KLSS_FOOTER, KLSS_VERSION } from '../klss.js';

export type ReportPageInput = { mode: 'file'; data: ReportData } | { mode: 'served'; id: string; token: string; name: string; kind?: ReportData['kind'] };

const POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'";
const OPENING = 'Every item here is an anomaly picked out of 1 m lidar by shape and measured against the KLSS diagnostic criteria. None is a known or recorded site, and most turn out to be natural rises or modern earthwork.';

// The small figures before the data comes; the page script fills them in (a survey's are drawn again by renderSurveyTop).
const SCAN_FIGS = `      <div class="fig cand"><b id="f-strong">-</b><span class="cap">SCORE ${STRONG_SCORE}+</span></div>
      <div class="fig"><b id="f-top">-</b><span class="cap">TOP SCORE</span></div>
      <div class="fig"><b id="f-large">-</b><span class="cap">TOO LARGE TO JUDGE</span></div>`;
const SURVEY_FIGS = `      <div class="fig"><b id="s-poss">-</b><span class="cap">POSSIBILITIES</span></div>
      <div class="fig cand"><b id="s-strong">-</b><span class="cap">SCORE ${STRONG_SCORE}+</span></div>
      <div class="fig"><b id="s-rev">-</b><span class="cap">REVIEWED</span></div>`;

/**
 * With coordinates off they are taken out of the data, not hidden by styling. So is the points' dataset name,
 * which often names a county or a place; the page then shows only the year, as showcase.html does.
 */
function withoutCoords(d: ReportData): ReportData {
  if (d.coordinates) return d;
  const details: Record<string, PickDetail> = {};
  for (const [k, v] of Object.entries(d.details)) {
    const { coords: _gone, points, ...rest } = v;
    if (points) {
      const { dataset: _name, ...p } = points;
      details[k] = { ...rest, points: p };
    } else details[k] = rest;
  }
  return { ...d, details };
}

export function reportPage(o: ReportPageInput): string {
  const file = o.mode === 'file';
  const name = file ? o.data.facts.name : o.name;
  // On a survey the big figure is the tiles scanned and the small ones differ too; label them so from the start,
  // not only once the data has come.
  const survey = (file ? o.data.kind : o.kind) === 'survey';
  const bigCap = survey ? 'TILES SCANNED' : 'POSSIBILITIES';
  const attrs = file ? 'data-mode="file"' : `data-mode="served" data-id="${esc(o.id)}" data-token="${esc(o.token)}"`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
${file ? `<meta http-equiv="Content-Security-Policy" content="${POLICY}">\n` : ''}<title>KLIDAR report: ${esc(name)}</title>
<style>${CSS}${POINT_VIEW_CSS}</style>
</head>
<body ${attrs}>
<main>
  <header class="bar">
    <span class="brand">KLSS ${KLSS_VERSION}</span><span id="klss" class="klss">${survey ? 'SURVEY REPORT' : 'SCAN REPORT'}</span><span class="sep"></span><span id="name">${esc(name)}</span>
    <span id="meta" class="meta"></span>${file ? '' : '\n    <button type="button" id="build" class="build">BUILD SHOWCASE</button>'}
  </header>${file ? '' : '\n  <p id="built" class="status" role="status" hidden></p>'}
  <p class="lede">${OPENING}</p>
  <p id="status" class="status" role="status" hidden></p>
  <section class="hero" aria-label="What turned up">
    <div class="big"><b id="f-poss">-</b><span id="big-cap" class="cap">${bigCap}</span></div>
    <div id="figs" class="figs">
${survey ? SURVEY_FIGS : SCAN_FIGS}
    </div>
  </section>
  <div class="rule"></div>
  <section id="areas" class="areas" aria-label="Areas" hidden></section>
  <section class="work">
    <div class="mapcol">
      <div id="map" class="map"><img id="ov" alt="Hillshade of the scanned ground" hidden><img id="ov-aerial" class="aerial" alt="" aria-hidden="true" hidden><div id="rings" class="rings"></div></div>
      <div id="fadebar" class="fade" hidden><span class="cap">LIDAR</span><input id="fade" type="range" min="0" max="100" step="1" value="0" aria-label="Fade the aerial photo over the lidar"><span class="cap">AERIAL</span></div>
    </div>
    <div class="listcol">
      <div class="lhead"><h2 class="cap">RANKED</h2><span id="count" class="cap count"></span></div>
      <p id="tally" class="cap tally"></p>
      <div class="controls">
        <div class="fl"><span class="cap">ORDER</span><div id="sort" class="seg" role="group" aria-label="Order">
          <button type="button" data-sort="score" aria-pressed="true">SCORE</button><button type="button" data-sort="size" aria-pressed="false">SIZE</button><button type="button" data-sort="height" aria-pressed="false">HEIGHT</button>
        </div></div>
        <label class="fl"><span class="cap">LOWEST SCORE</span><input id="min" type="number" min="0" max="100" step="1" value="0" inputmode="numeric"></label>
        <label class="fl"><span class="cap">LOOK-ALIKE</span><select id="alt"><option value="">All</option></select></label>
        <label class="fl"><span class="cap">KIND</span><select id="kind"><option value="">All</option></select></label>
        <label class="fl"><span class="cap">DECISION</span><select id="dec"><option value="">All</option><option value="review">To review</option><option value="keep">Kept</option><option value="unsure">Not sure</option><option value="reject">Rejected</option></select></label>
      </div>
      <div id="rows" class="rows" tabindex="-1"><div id="pad-top" class="pad"></div><div id="list" role="list"></div><div id="pad-bot" class="pad"></div></div>
    </div>
  </section>
  <section id="pick" class="pick" aria-label="Selected pick" hidden></section>
  <footer class="kfoot"><span>${KLSS_FOOTER}</span><span id="kfoot-r">KLSS ${KLSS_VERSION}</span></footer>
</main>
${file ? `<script id="data" type="application/json">${safeJson(withoutCoords(o.data))}</script>\n` : ''}<script>${POINT_VIEW_JS}${JS}</script>
</body>
</html>
`;
}

// Gunmetal, hairlines, chamfered cuts, Geist and Geist Mono with system fallbacks: the live view's family.
const CSS = `
:root{--bg:#0B0F14;--panel:rgba(14,19,26,.9);--text:#E6ECF3;--dim:#93A1B3;--line:rgba(214,226,240,0.13);--accent:#D9E8FF;--cand:#FF8C3C;--hot:#FF8C3C;--ice:#D9E8FF;--panel2:#111823;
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
.klss{font:11px var(--mono);letter-spacing:.16em;color:var(--dim);text-transform:uppercase;white-space:nowrap}
.eb{display:block;margin:0;font:11px var(--mono);letter-spacing:.18em;text-transform:uppercase;color:var(--hot)}
.eb.ice{color:var(--ice)}
.kfoot{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px 24px;margin-top:40px;padding-top:16px;border-top:1px solid var(--line);font:11px var(--mono);letter-spacing:.1em;color:var(--dim)}
.sep{width:1px;height:14px;background:var(--line);flex:none}
#name{font-size:15px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.meta{margin-left:auto;font:12px var(--mono);color:var(--dim);font-variant-numeric:tabular-nums;letter-spacing:.04em}
.lede{color:var(--dim);max-width:72ch;margin:18px 0 0;font-size:13px}
.status{margin:14px 0 0;font:12px var(--mono);color:var(--dim);letter-spacing:.06em}
.build{flex:none;height:32px;padding:0 14px;font:500 11px/1 var(--mono);letter-spacing:.16em;color:var(--text);background:transparent;border:1px solid var(--line);clip-path:var(--cut9);cursor:pointer}
.build:hover,.build:focus-visible{border-color:var(--accent);outline:none}
.build:disabled{color:var(--dim);cursor:default;border-color:var(--line)}
.hero{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin:32px 0 28px}
.figs{display:contents}
.big,.fig{display:flex;flex-direction:column-reverse;justify-content:flex-end;gap:16px;background:var(--panel2);border-top:6px solid var(--ice);padding:16px 18px 20px;clip-path:polygon(0 0,100% 0,100% calc(100% - 9px),calc(100% - 9px) 100%,0 100%);min-width:0}
.big b,.fig b{display:block;font:500 56px/1 var(--mono);letter-spacing:-.02em;font-variant-numeric:tabular-nums;color:#fff}
.big .cap,.fig .cap{display:block}
.fig.cand{border-top-color:var(--hot)}
.rule{height:1px;background:var(--line);margin:0 0 28px}
.areas{margin:-12px 0 34px}
.area{display:grid;grid-template-columns:minmax(0,240px) 150px minmax(0,1fr);gap:0 22px;align-items:center;min-height:34px;border-bottom:1px solid var(--line)}
.area .an{font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.area .at{font:12px var(--mono);color:var(--dim);font-variant-numeric:tabular-nums;white-space:nowrap}
.abar{position:relative;height:1px;background:var(--line)}
.abar i{position:absolute;left:0;top:0;height:1px;background:rgba(230,236,243,.6)}
.pick .fade{margin:0}
.work{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:32px;align-items:start}
.map{position:relative;line-height:0;border:1px solid var(--line);background:#06090d;overflow:hidden}
.map .aerial{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:0}
.map img{display:block;width:100%;height:auto}
.rings{position:absolute;inset:0}
.ring{position:absolute;transform:translate(-50%,-50%);width:12px;height:12px;padding:0;margin:0;border:1.5px solid var(--cand);border-radius:50%;background:transparent;cursor:pointer;opacity:.85;transition:width .2s,height .2s}
.ring::after{content:"";position:absolute;inset:-9px}
.ring.strong{width:20px;height:20px;opacity:1}
.ring:hover,.ring:focus-visible{border-color:var(--accent);outline:none;opacity:1}
.ring.on{width:34px;height:34px;border:2px solid var(--text);opacity:1;z-index:2;box-shadow:0 0 0 1px rgba(11,15,20,.7)}
.ring.kept{border-color:var(--accent);opacity:1;box-shadow:0 0 0 2px rgba(11,15,20,.75),0 0 0 3.5px var(--accent)}
.ring.unsure{border-style:dashed}
.ring.rejected{border-color:var(--dim);opacity:.32}
.ring.rejected.on{opacity:.75}
.listcol{background:var(--panel);border:1px solid var(--line);padding:16px 0 0;clip-path:var(--cut9);min-width:0}
.lhead{display:flex;align-items:baseline;justify-content:space-between;padding:0 16px}
.count{font-variant-numeric:tabular-nums}
.tally{padding:8px 16px 0;font-variant-numeric:tabular-nums;letter-spacing:.1em}
.controls{display:flex;flex-wrap:wrap;gap:12px 14px;align-items:flex-end;padding:14px 16px 14px;border-bottom:1px solid var(--line)}
.seg{display:flex;gap:6px}
.seg button,.controls select,#min,.chip{font:11px/1 var(--mono);letter-spacing:.1em;color:var(--dim);background:transparent;border:1px solid var(--line);height:30px;padding:0 10px;clip-path:var(--cut5);cursor:pointer}
.seg button[aria-pressed=true],.chip[aria-pressed=true]{color:var(--text);border-color:rgba(217,232,255,.55)}
.seg button:hover,.controls select:hover,#min:hover,.chip:hover,.seg button:focus-visible,.controls select:focus-visible,#min:focus-visible,.chip:focus-visible{color:var(--text);border-color:var(--accent);outline:none}
.fl{display:flex;flex-direction:column;gap:6px}
#min{width:64px;color:var(--text);cursor:text;font-variant-numeric:tabular-nums}

.controls select{color:var(--text);max-width:180px;-webkit-appearance:none;appearance:none;padding-right:10px}
select option{background:#0E131A;color:var(--text)}
.rows{height:560px;overflow:auto;position:relative;outline:none}
.row{position:relative;display:grid;grid-template-columns:52px minmax(0,1fr) 56px;gap:0 12px;align-items:center;width:100%;height:48px;padding:0 16px;margin:0;border:0;border-bottom:1px solid var(--line);background:transparent;color:var(--text);text-align:left;font:inherit;cursor:pointer}
.row:hover{background:rgba(217,232,255,.035)}
.row:focus-visible{outline:1px solid var(--accent);outline-offset:-1px}
.row[aria-pressed=true]{background:rgba(217,232,255,.07)}
.row[aria-pressed=true]::before{content:"";position:absolute;left:0;top:0;bottom:0;width:2px;background:var(--cand)}
.rk{font:12px var(--mono);color:var(--dim);font-variant-numeric:tabular-nums}
.mid{min-width:0;line-height:1.25}
.sz{display:block;font:12px var(--mono);font-variant-numeric:tabular-nums}
.al{display:block;color:var(--dim);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sc{font:300 20px/1 var(--mono);text-align:right;font-variant-numeric:tabular-nums}
.row.strong .sc{color:var(--cand)}
.sz{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dm{margin-left:10px;font:10px var(--mono);letter-spacing:.12em;color:var(--dim);white-space:nowrap}
.row.kept .rk,.row.kept .dm{color:var(--accent)}
.row.rejected{opacity:.42}
.row.rejected[aria-pressed=true]{opacity:.7}
.sbar{position:absolute;left:16px;bottom:-1px;height:1px;background:rgba(230,236,243,.45)}
.li{display:block}
.empty{margin:0;padding:22px 16px;color:var(--dim);font-size:13px}
.pick{margin-top:34px;padding-top:24px;border-top:1px solid var(--line)}
.fade{display:flex;align-items:center;gap:14px;margin-top:12px}
.fade input{flex:1;min-width:0;height:24px;margin:0;background:transparent;-webkit-appearance:none;appearance:none;cursor:pointer}
.fade input:focus-visible{outline:1px solid var(--accent);outline-offset:4px}
.fade input::-webkit-slider-runnable-track{height:1px;background:rgba(214,226,240,.35)}
.fade input::-moz-range-track{height:1px;background:rgba(214,226,240,.35)}
.fade input::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:12px;height:18px;margin-top:-9px;background:var(--text);border:0;clip-path:polygon(3px 0,100% 0,100% calc(100% - 3px),calc(100% - 3px) 100%,0 100%,0 3px)}
.fade input::-moz-range-thumb{width:12px;height:18px;background:var(--text);border:0;border-radius:0}
.ptop{display:grid;grid-template-columns:minmax(0,1fr) minmax(280px,360px);gap:22px 40px;align-items:start;margin:0 0 24px}
.pmain{min-width:0;display:flex;flex-direction:column;gap:20px}
.phead{display:flex;align-items:baseline;gap:10px 22px;flex-wrap:wrap;margin:0}
.review{display:flex;flex-direction:column;gap:10px;min-width:0}
.review .dec{display:block;width:100%;height:44px;margin:0;padding:0 12px;font:500 12px/1 var(--mono);letter-spacing:.16em;color:var(--dim);background:transparent;border:1px solid var(--line);clip-path:var(--cut9);cursor:pointer}
.review .keep{height:52px;color:#0B0F14;background:var(--accent);border-color:var(--accent);font-size:13px;font-weight:600;letter-spacing:.2em}
.review .dec:not(.keep):hover,.review .dec:not(.keep):focus-visible{color:var(--text);border-color:var(--accent);outline:none}
.review .keep:hover{filter:brightness(1.05)}
.review .keep:focus-visible{outline:none;box-shadow:inset 0 0 0 2px #0B0F14}
.review .keep[aria-pressed=true]{box-shadow:inset 0 0 0 3px #0B0F14,inset 0 0 0 4px var(--accent)}
.review .dec:not(.keep)[aria-pressed=true]{color:var(--text);border-color:rgba(217,232,255,.55)}
.review .two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px}
.reasons{display:flex;flex-wrap:wrap;gap:6px;margin-top:2px}
.reasons .chip{color:var(--dim);font-size:10px;letter-spacing:.08em;height:28px;padding:0 9px}
.reasons .chip[aria-pressed=true]{color:var(--text)}
.nf{display:flex;flex-direction:column;gap:6px;margin-top:4px}
.notefield{width:100%;height:36px;padding:0 10px;font:13px var(--sans);color:var(--text);background:transparent;border:1px solid var(--line);clip-path:var(--cut5)}
.notefield:focus{border-color:var(--accent);outline:none}
.notefield:disabled{opacity:.45;cursor:not-allowed}
.keys{opacity:.8}
.stood{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 12px;margin:0}
.stood .dmark{color:var(--text)}
.stood .dmark.kept{color:var(--accent)}
.stood .why{font-size:13px;color:var(--dim)}
.pnote{margin:0;font-size:13px}
.saveerr{margin:0;font:12px var(--mono);color:var(--cand);letter-spacing:.04em}
.phead{flex-direction:column;align-items:flex-start;gap:12px}
.phead .kla{margin:0;font:500 clamp(30px,5vw,60px)/1 var(--mono);letter-spacing:-.02em;color:#fff;overflow-wrap:anywhere}
.chips{display:flex;flex-wrap:wrap;gap:8px}
.chips .k{font:12px/1 var(--mono);letter-spacing:.08em;padding:7px 10px;border:1px solid rgba(214,226,240,.25);color:var(--ice);clip-path:var(--cut5)}
.chips .k.on{background:var(--ice);color:#0B0F14;border-color:var(--ice);font-weight:600}
.phead .pal{color:var(--dim);font-size:13px}
.crule{margin:0;color:var(--dim);font-size:13px;max-width:60ch}
.ptiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.ptile{background:var(--panel2);border-top:6px solid var(--ice);padding:12px 14px 14px;display:flex;flex-direction:column;gap:12px;clip-path:polygon(0 0,100% 0,100% calc(100% - 9px),calc(100% - 9px) 100%,0 100%)}
.ptile.hot{border-top-color:var(--hot)}
.ptile b{font:500 40px/1 var(--mono);color:#fff;font-variant-numeric:tabular-nums}
.ptile b small{font-size:16px;color:var(--dim);font-weight:400}
.crit{width:100%;border-collapse:collapse;font-size:13px}
.crit th{font:10px var(--mono);letter-spacing:.1em;color:var(--dim);font-weight:400;text-align:left;padding:6px 0;border-bottom:1px solid rgba(214,226,240,.25)}
.crit td{padding:8px 0;border-bottom:1px solid var(--line)}
.crit .n{font-family:var(--mono);text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;padding-left:10px}
.crit th.n{text-align:right}
.crit .code{font-family:var(--mono);color:var(--ice);width:34px}
.crit .need{color:var(--dim)}
.pass{color:var(--ice)}.fail{color:var(--hot)}
.alts{list-style:none;margin:0;padding:0}
.alts li{display:grid;grid-template-columns:34px minmax(0,1fr) auto;gap:12px;align-items:baseline;padding:8px 0;border-bottom:1px solid var(--line);font-size:13px}
.alts .code{font-family:var(--mono);color:var(--hot)}
.alts .w{font:11px var(--mono);color:var(--dim);letter-spacing:.06em}
.pcols h3,.pcols .eb{margin:0 0 12px}
.pcols .eb.next{margin-top:26px}
.panels{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.panel{margin:0;min-width:0}
.frame{position:relative;line-height:0;border:1px solid var(--line);background:#06090d;overflow:hidden}
.frame img{display:block;width:100%;height:auto}
.frame .aerial{position:absolute;inset:0;height:100%;object-fit:fill;pointer-events:none;opacity:0}
.pring{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);aspect-ratio:1/1;border:1.5px solid var(--cand);border-radius:50%;pointer-events:none;z-index:2;box-shadow:0 0 0 1px rgba(11,15,20,.45)}
.panel figcaption{margin-top:8px}
.panels.four{grid-template-columns:repeat(4,minmax(0,1fr))}
.frame canvas.relief{display:block;width:100%;height:auto;image-rendering:pixelated}
.rkey{display:flex;align-items:center;gap:6px;font:11px var(--mono);color:var(--dim);margin-top:4px}
.rkey span{white-space:nowrap}
.rkey i{display:block;flex:1;max-width:90px;min-width:10px;height:8px;background:linear-gradient(90deg,#4A90D9,#1A222D,#FF8C3C)}
.pcols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:40px;margin-top:28px}
.pcols h3{margin:0 0 12px}
.part{display:grid;grid-template-columns:minmax(0,150px) minmax(0,1fr) 44px;gap:14px;align-items:center;min-height:28px;font-size:13px}
.part .v{font:12px var(--mono);text-align:right;font-variant-numeric:tabular-nums}
.track{position:relative;height:1px;background:var(--line)}
.track i{position:absolute;left:0;top:-1px;height:2px;background:var(--text)}
.part.off .track i{background:var(--dim)}
.part.off .v,.part.off .k{color:var(--dim)}
.note{color:var(--dim);font-size:13px;margin:0}
.pick .pending{margin:14px 0 0}
.ev{list-style:none;margin:0;padding:0}
.ev li{padding:7px 0;border-bottom:1px solid var(--line);font-size:13px}
.ev li:first-child{border-top:1px solid var(--line)}
.coords{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:18px}
.coords .ll{font:13px var(--mono);font-variant-numeric:tabular-nums;margin-right:4px}
.chip{color:var(--text)}
.opennote{margin:0;color:var(--dim);font-size:14px}
.pick .pv3{max-width:1180px}
@media (max-width:760px){.ptiles{grid-template-columns:repeat(2,minmax(0,1fr))}.ptile b{font-size:30px}.ptop{grid-template-columns:1fr}.panels{gap:6px}.panels.four{grid-template-columns:repeat(2,minmax(0,1fr))}.pcols{grid-template-columns:1fr;gap:26px}}
@media (max-width:760px){.bar .sep{display:none}.bar #name{flex:1 1 100%;order:2}.hero{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.crit .need,.crit th.need{display:none}.big b,.fig b{font-size:36px}main{padding:20px 18px 40px}.bar{column-gap:12px}#name{flex:1 1 0}.meta{margin-left:0;width:100%;order:3}.build{padding:0 10px;letter-spacing:.12em}.work{grid-template-columns:1fr;gap:22px}.rows{height:420px}.area{grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;padding:8px 0}.abar{grid-column:1/-1}}
@media (prefers-reduced-motion: reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`;

// Plain script with no template strings. Everything drawn comes from one state object through small
// render functions, so later steps (the selected pick, review, served loading) add to it in place.
// Text from the data is only ever set as text, never as markup.
const JS = `
(function () {
  'use strict';
  var STRONG = ${STRONG_SCORE}, ROW = 48, SPARE = 8, VIEW = 600;
  var KLSS = ${JSON.stringify(KLSS_VERSION)}, CLASS_RULE = ${JSON.stringify(CLASS_RULE)}, FORM = 'MD', FORM_NAME = ${JSON.stringify(FORM_NAMES.MD.toUpperCase())};
  // Served: a pick's points and aerial photo may still be on their way when its detail first arrives. It is
  // asked for again every POLL ms, at most POLLS times: longer than the server waits for either.
  var POLL = 3000, POLLS = 16;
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
    kind: '',
    dec: '',
    counts: null,
    notes: {},
    seq: 0,
    latest: {},
    confirmed: {},
    saveErr: '',
    sel: null,
    top: 0,
    fade: 0,
    hideCoords: false,
    loading: {},
    failed: {},
    coords: null
  };
  var ringEls = {}, views = {};
  // On a survey the slider sits with the selected pick and fades only its close-up; it waits here otherwise.
  var FADEBAR = $('fadebar'), FADEHOME = FADEBAR.parentNode;
  var STATES = { running: 'running', waiting: 'waiting', failed: 'not all read', 'no-lidar': 'no 1 m lidar', stopped: 'stopped', done: 'done' };

  function isSurvey() { return !!state.data && state.data.kind === 'survey'; }
  /** The survey area a pick belongs to, by name, or an empty string. */
  function areaName(p) {
    var a = isSurvey() && state.data.facts.areas ? state.data.facts.areas[p.area] : null;
    return a ? a.name : '';
  }

  var SORTS = {
    score: function (a, b) { return b.score - a.score || a.rank - b.rank; },
    size: function (a, b) { return b.d - a.d || a.rank - b.rank; },
    height: function (a, b) { return b.h - a.h || a.rank - b.rank; }
  };

  /** A route on this page's own server, with the token. */
  function addr(tail) { return '/report/' + encodeURIComponent(state.id) + tail + '?t=' + encodeURIComponent(state.token); }

  function getJson(tail, done, fail) {
    if (typeof window.fetch !== 'function') { fail(); return; }
    window.fetch(addr(tail), { cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error('status ' + r.status); return r.json(); })
      .then(done, fail);
  }

  function shown(p) {
    if (p.score < state.min || (state.alt && p.alt !== state.alt) || (state.kind && p.kind !== state.kind)) return false;
    if (!state.dec) return true;
    return state.dec === 'review' ? !p.decision : p.decision === state.dec;
  }

  var DMARK = { keep: 'KEPT', unsure: 'NOT SURE', reject: 'REJECTED' };
  var DCLASS = { keep: 'kept', unsure: 'unsure', reject: 'rejected' };

  function localCounts() {
    var c = { reviewed: 0, keep: 0, unsure: 0, reject: 0 };
    state.picks.forEach(function (p) { if (DMARK[p.decision]) { c.reviewed++; c[p.decision]++; } });
    return c;
  }

  function renderTally() {
    var c = state.counts || localCounts();
    $('tally').textContent = 'REVIEWED ' + fmt(c.reviewed) + ' OF ' + fmt(state.picks.length) + ' \\u00b7 KEPT ' + fmt(c.keep) + ' \\u00b7 NOT SURE ' + fmt(c.unsure);
    var rev = $('s-rev');
    if (rev) rev.textContent = fmt(c.reviewed);
  }

  function fig(id, value, cap, cand) {
    var f = h('div', 'fig' + (cand ? ' cand' : ''));
    var b = h('b', '', fmt(value));
    b.id = id;
    f.appendChild(b);
    f.appendChild(h('span', 'cap', cap));
    return f;
  }

  /** A survey opens with the tiles scanned, its three counts, and one line per area with a bar scaled to the largest. */
  function renderSurveyTop(f) {
    $('f-poss').textContent = fmt(f.read);
    $('big-cap').textContent = 'TILES SCANNED';
    var figs = $('figs');
    clear(figs);
    figs.appendChild(fig('s-poss', f.possibilities, 'POSSIBILITIES', false));
    figs.appendChild(fig('s-strong', f.strong, 'SCORE ' + STRONG + '+', true));
    figs.appendChild(fig('s-rev', state.counts ? state.counts.reviewed : (f.reviewed || 0), 'REVIEWED', false));
    var box = $('areas'), list = f.areas || [], max = 0;
    clear(box);
    list.forEach(function (a) { if (a.tiles > max) max = a.tiles; });
    list.forEach(function (a) {
      var row = h('div', 'area');
      row.appendChild(h('span', 'an', a.name));
      var mins = typeof a.seconds === 'number' ? Math.round(a.seconds / 60) : -1;
      var when = mins < 0 ? (STATES[a.state] || a.state) : mins < 1 ? 'under 1 min' : fmt(mins) + ' min';
      row.appendChild(h('span', 'at', fmt(a.tiles) + (a.tiles === 1 ? ' tile' : ' tiles') + ' \\u00b7 ' + when));
      var bar = h('span', 'abar'), line = h('i');
      line.style.width = (max > 0 ? pct(a.tiles / max) : 0) + '%';
      bar.appendChild(line);
      row.appendChild(bar);
      box.appendChild(row);
    });
    box.hidden = !list.length;
  }

  /** The opening numbers count up once from zero, unless motion is reduced; the final value is set at once. */
  function countUp() {
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still || !window.requestAnimationFrame) return;
    var els = document.querySelectorAll('.hero b'), goal = [], t0 = 0;
    for (var i = 0; i < els.length; i++) goal.push(Number(String(els[i].textContent).replace(/,/g, '')));
    function tick(now) {
      if (!t0) t0 = now;
      var e = Math.min(1, (now - t0) / 1200), f = 1 - Math.pow(1 - e, 3);
      for (var k = 0; k < els.length; k++) if (isFinite(goal[k])) els[k].textContent = fmt(Math.round(goal[k] * f));
      if (e < 1) window.requestAnimationFrame(tick);
    }
    window.requestAnimationFrame(function (now) { t0 = now; tick(now); });
  }

  function renderTop() {
    var f = state.data.facts;
    $('klss').textContent = (isSurvey() ? 'SURVEY REPORT' : 'SCAN REPORT') + (f.klss ? ' \u00b7 ' + f.klss : '');
    $('kfoot-r').textContent = 'KLSS ' + KLSS + ' \u00b7 ENGINE ' + f.engine;
    $('name').textContent = f.name;
    document.title = 'KLIDAR report: ' + f.name;
    var bits = [f.date, fmt(f.read) + ' of ' + fmt(f.tiles) + ' tiles'];
    if (f.failed) bits.push(fmt(f.failed) + ' not read');
    bits.push(f.km2, f.engine);
    $('meta').textContent = bits.join(' \\u00b7 ');
    if (isSurvey()) { renderSurveyTop(f); return; }
    $('f-poss').textContent = fmt(f.possibilities);
    $('f-strong').textContent = fmt(f.strong);
    $('f-top').textContent = fmt(f.top);
    $('f-large').textContent = fmt(f.tooLarge);
  }

  /** A ridge, ring or group carries its own name as its label: that is not a look-alike. */
  var OWN = { ridge: 1, ring: 1, group: 1 };
  var KINDS = [['mound', 'Mound'], ['platform', 'Platform'], ['large', 'Large rise'], ['ridge', 'Ridge'], ['ring', 'Ring'], ['group', 'Group']];
  /** What a row says after its size: a titled pick's title, then its look-alike when it has one and the title is not its label. */
  function altText(p) { return p.title ? (OWN[p.kind] || !p.alt || p.alt === 'Unknown' ? p.title : p.title + ' \\u00b7 ' + p.alt) : p.alt; }

  function renderKinds() {
    var sel = $('kind'), n = {};
    state.picks.forEach(function (p) { var k = p.kind || 'mound'; n[k] = (n[k] || 0) + 1; });
    while (sel.options.length > 1) sel.remove(1);
    KINDS.forEach(function (k) {
      if (!n[k[0]]) return;
      var o = h('option', '', k[1] + ' (' + fmt(n[k[0]]) + ')');
      o.value = k[0];
      sel.appendChild(o);
    });
  }

  function renderAlts() {
    var sel = $('alt'), n = {}, order = [];
    state.picks.forEach(function (p) {
      if (!p.alt || OWN[p.kind]) return;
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
    img.hidden = false;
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
      b.classList.toggle('kept', p.decision === 'keep');
      b.classList.toggle('unsure', p.decision === 'unsure');
      b.classList.toggle('rejected', p.decision === 'reject');
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function rowFor(p) {
    var on = p.id === state.sel;
    var item = h('div', 'li');
    item.setAttribute('role', 'listitem');
    var r = h('button', 'row' + (p.score >= STRONG ? ' strong' : '') + (DCLASS[p.decision] ? ' ' + DCLASS[p.decision] : ''));
    r.type = 'button';
    r.setAttribute('data-id', p.id);
    r.setAttribute('data-rank', String(p.rank));
    r.setAttribute('aria-pressed', on ? 'true' : 'false');
    var where = areaName(p);
    r.setAttribute('aria-label', ringLabel(p) + (where ? ', ' + where : '') + ', ' + altText(p) + (DMARK[p.decision] ? ', ' + DMARK[p.decision].toLowerCase() : ''));
    r.appendChild(h('span', 'rk', '#' + p.rank));
    var mid = h('span', 'mid');
    var sz = h('span', 'sz', p.d + ' m \\u00b7 ' + p.h + ' m high');
    if (p.cls) sz.appendChild(h('span', 'dm', 'CLASS ' + p.cls));
    if (DMARK[p.decision]) sz.appendChild(h('span', 'dm', DMARK[p.decision]));
    mid.appendChild(sz);
    mid.appendChild(h('span', 'al', where ? where + ' \\u00b7 ' + altText(p) : altText(p)));
    r.appendChild(mid);
    r.appendChild(h('span', 'sc', String(p.score)));
    var bar = h('i', 'sbar');
    bar.style.width = 'calc((100% - 32px) * ' + Math.max(0, Math.min(100, p.score)) / 100 + ')';
    r.appendChild(bar);
    item.appendChild(r);
    return item;
  }

  /** Marks the selected row in place, so the row with focus keeps it. */
  function markRows() {
    var all = $('list').querySelectorAll('.row');
    for (var i = 0; i < all.length; i++) all[i].setAttribute('aria-pressed', all[i].getAttribute('data-id') === state.sel ? 'true' : 'false');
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
    renderTally();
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

  function hasAerial() {
    var d = state.data;
    if (d.overviewAerial) return true;
    for (var k in d.details) if (d.details[k] && d.details[k].aerial) return true;
    return false;
  }

  /** A scan's slider shows while any aerial photo is had; a survey's is placed by renderPick. */
  function syncFade() { if (!isSurvey()) FADEBAR.hidden = !hasAerial(); }

  function renderFade() {
    var v = String(state.fade / 100), a = $('ov-aerial'), b = $('pick').querySelector('.aerial');
    a.style.opacity = v;
    if (b) b.style.opacity = v;
  }

  var PANELS = [['hillshade', 'HILLSHADE'], ['open', 'OPENNESS'], ['contours', '0.25 M CONTOURS']];

  function panelsFor(p, d) {
    var row = h('div', 'panels');
    PANELS.forEach(function (k) {
      var f = h('figure', 'panel'), fr = h('div', 'frame'), im = h('img');
      im.src = d.panels[k[0]];
      im.alt = k[1].toLowerCase() + ' of the ground around rank ' + p.rank;
      fr.appendChild(im);
      if (k[0] === 'hillshade' && d.aerial) {
        var a = h('img', 'aerial');
        a.src = d.aerial;
        a.alt = '';
        a.setAttribute('aria-hidden', 'true');
        a.style.opacity = String(state.fade / 100);
        fr.appendChild(a);
      }
      if (d.ringFrac > 0) {
        var ring = h('i', 'pring');
        ring.style.width = pct(d.ringFrac) + '%';
        fr.appendChild(ring);
      }
      f.appendChild(fr);
      f.appendChild(h('figcaption', 'cap', k[1]));
      row.appendChild(f);
    });
    // Local relief from the pick's surface: what stands above or sinks below the ground around it.
    if (d.surface && typeof PV !== 'undefined') {
      var rf = h('figure', 'panel'), rfr = h('div', 'frame');
      rfr.appendChild(PV.reliefCanvas(d, 'Local relief of the ground around rank ' + p.rank + ': orange higher, blue lower than the ground within 15 m'));
      if (d.ringFrac > 0) {
        var rr = h('i', 'pring');
        rr.style.width = pct(d.ringFrac) + '%';
        rfr.appendChild(rr);
      }
      rf.appendChild(rfr);
      rf.appendChild(h('figcaption', 'cap', 'LOCAL RELIEF · 15 M'));
      var key = h('div', 'rkey');
      key.appendChild(h('span', '', '-0.5 m'));
      key.appendChild(h('i'));
      key.appendChild(h('span', '', '+0.5 m'));
      rf.appendChild(key);
      row.appendChild(rf);
      row.className = 'panels four';
    }
    return row;
  }

  /** The diagnostic criteria as a table: code, criterion, measured, needs, result. */
  function criteriaFor(d) {
    var box = h('div');
    box.appendChild(h('p', 'eb ice', 'DIAGNOSTIC CRITERIA'));
    var list = d.criteria || [];
    if (!list.length) {
      box.appendChild(h('p', 'note', 'Too large to measure against the criteria; classed by its score. See the evidence.'));
      return box;
    }
    var t = h('table', 'crit'), head = h('tr');
    [['CODE', ''], ['CRITERION', ''], ['MEASURED', 'n'], ['NEEDS', 'n'], ['RESULT', 'n']].forEach(function (c) { head.appendChild(h('th', c[0] === 'NEEDS' ? 'n need' : c[1], c[0])); });
    var th = h('thead');
    th.appendChild(head);
    t.appendChild(th);
    var tb = h('tbody');
    list.forEach(function (c) {
      var r = h('tr');
      r.appendChild(h('td', 'code', c.code));
      r.appendChild(h('td', '', c.label));
      r.appendChild(h('td', 'n', c.measured));
      r.appendChild(h('td', 'n need', c.needs));
      r.appendChild(h('td', 'n ' + (c.pass ? 'pass' : 'fail'), c.pass ? 'PASS' : 'FAIL'));
      tb.appendChild(r);
    });
    t.appendChild(tb);
    box.appendChild(t);
    box.appendChild(h('p', 'cap keys', 'THRESHOLDS ARE PROVISIONAL'));
    return box;
  }

  /** Alternative interpretations: the look-alikes the engine flagged, with what each cost the score. */
  function altsFor(d, box) {
    box.appendChild(h('p', 'eb next', 'ALTERNATIVE INTERPRETATIONS'));
    var list = d.alts || [];
    if (!list.length) { box.appendChild(h('p', 'note', 'None flagged by the engine.')); return; }
    var ul = h('ul', 'alts');
    list.forEach(function (a) {
      var li = h('li');
      li.appendChild(h('span', 'code', a.code));
      li.appendChild(h('span', '', a.label));
      li.appendChild(h('span', 'w', a.weight));
      ul.appendChild(li);
    });
    box.appendChild(ul);
  }

  function copyText(btn, t) {
    function done() { btn.textContent = 'Copied'; }
    function nope() { btn.textContent = 'Select and copy'; }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, nope);
    else nope();
  }

  function coordsFor(c) {
    var box = h('div', 'coords'), t = c[0].toFixed(5) + ', ' + c[1].toFixed(5);
    var ll = h('span', 'll', t), cp = h('button', 'chip', 'Copy'), hide = h('button', 'chip', 'Hide coordinates');
    cp.type = 'button';
    hide.type = 'button';
    hide.id = 'hide-coords';
    function show() {
      ll.hidden = state.hideCoords;
      cp.hidden = state.hideCoords;
      hide.setAttribute('aria-pressed', state.hideCoords ? 'true' : 'false');
    }
    cp.addEventListener('click', function () { copyText(cp, t); });
    hide.addEventListener('click', function () { state.hideCoords = !state.hideCoords; show(); });
    box.appendChild(ll);
    box.appendChild(cp);
    box.appendChild(hide);
    show();
    return box;
  }

  /** Served: the coordinates are asked for only when Show coordinates is pressed. */
  function askCoords(p) {
    if (state.coords && state.coords[p.id]) return coordsFor(state.coords[p.id]);
    var box = h('div', 'coords'), b = h('button', 'chip', 'Show coordinates');
    b.type = 'button';
    b.id = 'show-coords';
    b.addEventListener('click', function () {
      b.disabled = true;
      getJson('/coords', function (m) {
        state.coords = m || {};
        state.hideCoords = false;
        renderPick();
      }, function () {
        b.disabled = false;
        b.textContent = 'Coordinates could not be loaded';
      });
    });
    box.appendChild(b);
    return box;
  }

  function evidenceFor(p, d) {
    var box = h('div');
    altsFor(d, box);
    box.appendChild(h('p', 'eb ice next', 'ENGINE EVIDENCE'));
    var ul = h('ul', 'ev'), lines = d.evidence && d.evidence.length ? d.evidence : ['None listed'];
    lines.forEach(function (t) { ul.appendChild(h('li', '', t)); });
    box.appendChild(ul);
    if (state.data.coordinates && d.coords) box.appendChild(coordsFor(d.coords));
    else if (state.mode === 'served') box.appendChild(askCoords(p));
    return box;
  }

  /** The 3D view of a pick, made once and kept, so going back to a pick does not start a new drawing context. */
  function viewFor(p, d) {
    // Made again only when what it shows changes: points arriving, or the wait for them ending.
    var waiting = !!(d.pending && d.pending.indexOf('points') >= 0);
    var key = (d.surface ? 's' : '') + (d.points ? 'p' : '') + (waiting ? 'w' : '');
    var had = views[p.id];
    if (!had || had.key !== key) views[p.id] = had = { key: key, node: PV.view({ rank: p.rank, surface: d.surface, points: d.points, ringFrac: d.ringFrac, pointsPending: waiting }) };
    return had.node;
  }

  function reasonLabel(k) {
    var all = state.data.reasons || [];
    for (var i = 0; i < all.length; i++) if (all[i].key === k) return all[i].label;
    return k;
  }

  function noteOf(id) {
    if (state.notes[id] !== undefined) return state.notes[id];
    var d = state.data.details[id];
    return d && d.note ? d.note : '';
  }

  /** File mode: the decision as it stood when the file was written, and the line that says where to review. */
  function stoodFor(p) {
    var box = h('div', 'review');
    if (DMARK[p.decision]) {
      var s = h('p', 'stood');
      s.appendChild(h('span', 'cap dmark ' + DCLASS[p.decision], DMARK[p.decision]));
      if (p.decision === 'reject' && p.reason) s.appendChild(h('span', 'why', reasonLabel(p.reason)));
      box.appendChild(s);
    }
    var n = noteOf(p.id);
    if (n) box.appendChild(h('p', 'pnote', n));
    box.appendChild(h('p', 'opennote', 'Open through Claude to review'));
    return box;
  }

  function decButton(p, kind, label) {
    var b = h('button', 'dec' + (kind === 'keep' ? ' keep' : ''), label);
    b.type = 'button';
    b.setAttribute('data-decision', kind);
    b.setAttribute('aria-pressed', p.decision === kind ? 'true' : 'false');
    b.addEventListener('click', function () { press(p, kind); });
    return b;
  }

  /** Served: KEEP, then NOT SURE and REJECT, the reasons once rejected, and a one-line note. */
  function reviewFor(p) {
    var box = h('div', 'review');
    box.appendChild(decButton(p, 'keep', 'KEEP'));
    var two = h('div', 'two');
    two.appendChild(decButton(p, 'unsure', 'NOT SURE'));
    two.appendChild(decButton(p, 'reject', 'REJECT'));
    box.appendChild(two);
    if (p.decision === 'reject') {
      var rs = h('div', 'reasons');
      rs.setAttribute('role', 'group');
      rs.setAttribute('aria-label', 'Why it was rejected');
      (state.data.reasons || []).forEach(function (r) {
        var c = h('button', 'chip', r.label);
        c.type = 'button';
        c.setAttribute('data-reason', r.key);
        c.setAttribute('aria-pressed', p.reason === r.key ? 'true' : 'false');
        c.addEventListener('click', function () {
          if (p.reason === r.key) decide(p, 'reject', '', false);
          else decide(p, 'reject', r.key, true);
        });
        rs.appendChild(c);
      });
      box.appendChild(rs);
    }
    var nf = h('label', 'nf');
    nf.appendChild(h('span', 'cap', 'NOTE'));
    var f = h('input', 'notefield');
    f.type = 'text';
    f.maxLength = 500;
    f.value = noteOf(p.id);
    f.disabled = !p.decision;
    f.placeholder = p.decision ? 'A short note' : 'Choose a decision first';
    f.setAttribute('autocomplete', 'off');
    f.addEventListener('blur', function () {
      if (!p.decision || f.value === noteOf(p.id)) return;
      var before = snap(p);
      state.notes[p.id] = f.value;
      send(p, before);
    });
    f.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === 'Escape') f.blur(); });
    nf.appendChild(f);
    box.appendChild(nf);
    if (state.saveErr) box.appendChild(h('p', 'saveerr', state.saveErr));
    box.appendChild(h('p', 'cap keys', 'K KEEP \\u00b7 N NOT SURE \\u00b7 R REJECT \\u00b7 ARROWS MOVE'));
    return box;
  }

  /** The next pick with no decision after this one in the list as it is shown, going round once; null if none. */
  function nextUndecided(id) {
    var v = state.view, n = v.length, i = -1;
    for (var k = 0; k < n; k++) if (v[k].id === id) { i = k; break; }
    for (var s = 1; s <= n; s++) {
      var q = v[(i + s) % n];
      if (q.id !== id && !q.decision) return q.id;
    }
    return null;
  }

  /** A pick's decision, reason and note as shown. */
  function snap(p) { return { decision: p.decision, reason: p.reason, note: state.notes[p.id] }; }
  function restore(p, v) {
    if (v.decision) p.decision = v.decision; else delete p.decision;
    if (v.reason) p.reason = v.reason; else delete p.reason;
    if (v.note === undefined) delete state.notes[p.id]; else state.notes[p.id] = v.note;
  }

  /**
   * Posts one pick's decision as it now stands, with its reason and note. The before value is how the pick was shown
   * before this change. Each pick keeps what the server last confirmed and its latest request: a failure puts
   * the pick back to what was confirmed unless a newer request for it is out, and always says so. The shared
   * counter only decides whose counts the header shows.
   */
  function send(p, before) {
    var id = p.id, now = snap(p);
    var body = { pick: id, decision: now.decision || null };
    if (now.decision === 'reject' && now.reason) body.reason = now.reason;
    var note = now.decision ? noteOf(id) : '';
    if (note) body.note = note;
    if (!state.latest[id]) state.confirmed[id] = before;
    var my = ++state.seq;
    state.latest[id] = my;
    function failed() {
      if (state.latest[id] === my) {
        restore(p, state.confirmed[id]);
        delete state.latest[id];
      }
      state.saveErr = 'That decision could not be saved. Try again.';
      state.counts = localCounts();
      apply();
      renderPick();
    }
    if (typeof window.fetch !== 'function') { failed(); return; }
    window.fetch(addr('/decide'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error('status ' + r.status); return r.json(); })
      .then(function (a) {
        state.confirmed[id] = now;
        if (state.latest[id] === my) delete state.latest[id];
        if (my === state.seq && a && a.counts) state.counts = a.counts;
        renderTally();
        if (state.saveErr) { state.saveErr = ''; renderPick(); }
      }, failed);
  }

  /** Saves a decision (null clears it) and, when asked, moves to the next pick with no decision. */
  function decide(p, kind, reason, move) {
    var before = snap(p);
    var next = move ? nextUndecided(p.id) : null;
    if (kind) p.decision = kind; else delete p.decision;
    if (kind === 'reject' && reason) p.reason = reason; else delete p.reason;
    if (!kind) state.notes[p.id] = '';
    state.counts = localCounts();
    send(p, before);
    apply();
    if (next) select(next, 'ring');
    else renderPick();
  }

  /** A review button or key: pressing the decision a pick already has clears it. REJECT stays for a reason. */
  function press(p, kind) {
    if (state.mode !== 'served' || !p) return;
    if (p.decision === kind) decide(p, null, '', false);
    else decide(p, kind, '', kind !== 'reject');
  }

  /** The arrows: the next or previous pick in the list as it is shown. */
  function step(dir) {
    var v = state.view;
    if (!v.length) return;
    var i = -1;
    for (var k = 0; k < v.length; k++) if (v[k].id === state.sel) { i = k; break; }
    var j = i < 0 ? (dir > 0 ? 0 : v.length - 1) : Math.max(0, Math.min(v.length - 1, i + dir));
    if (j === i) return;
    var a = document.activeElement, onRow = !!(a && a.classList && a.classList.contains('row'));
    select(v[j].id, 'ring');
    if (onRow) {
      var r = $('list').querySelector('.row[data-id="' + v[j].id + '"]');
      if (r) r.focus();
    }
  }

  function renderPick() {
    var sec = $('pick'), p = state.byId[state.sel];
    // A note being typed survives a redraw (a pick's points arriving, say).
    var nf = sec.querySelector('.notefield'), typing = nf && document.activeElement === nf && nf.getAttribute('data-id') === state.sel ? nf.value : null;
    if (isSurvey()) { FADEHOME.appendChild(FADEBAR); FADEBAR.hidden = true; }
    clear(sec);
    if (!p) { sec.hidden = true; return; }
    sec.hidden = false;
    var d = (state.data.details || {})[p.id];
    var head = h('div', 'phead');
    var where = areaName(p);
    head.appendChild(h('p', 'eb', 'ANOMALY ' + p.rank + ' OF ' + fmt(state.picks.length) + (where ? ' \u00b7 ' + where : '')));
    head.appendChild(h('h2', 'kla', p.kla || ('#' + p.rank)));
    var chips = h('p', 'chips');
    chips.appendChild(h('span', 'k', 'FORM ' + FORM + ' \u00b7 ' + FORM_NAME));
    if (p.cls) chips.appendChild(h('span', 'k on', 'CLASS ' + p.cls));
    chips.appendChild(h('span', 'k', 'SCORE ' + p.score + ' / 100'));
    head.appendChild(chips);
    if (p.cls && CLASS_RULE[p.cls]) head.appendChild(h('p', 'crule', CLASS_RULE[p.cls] + ' Unverified until seen on the ground.'));
    var tiles = h('div', 'ptiles');
    function tile(cap, v, unit, hot) {
      var t = h('div', 'ptile' + (hot ? ' hot' : ''));
      t.appendChild(h('span', 'cap', cap));
      var b = h('b', '', v);
      if (unit) b.appendChild(h('small', '', ' ' + unit));
      t.appendChild(b);
      return t;
    }
    tiles.appendChild(tile('ACROSS', String(p.d), 'm'));
    tiles.appendChild(tile('HIGH', String(p.h), 'm'));
    tiles.appendChild(tile('SCORE', String(p.score), '', p.score >= STRONG));
    tiles.appendChild(tile('CLASS', p.cls || '-', ''));
    head.appendChild(tiles);
    head.appendChild(h('span', 'pal', OWN[p.kind] ? p.title : (p.title ? p.title + ' \\u00b7 ' : '') + 'Engine look-alike: ' + p.alt));
    // The head and the pictures on the left, the review beside them.
    var top = h('div', 'ptop'), main = h('div', 'pmain');
    main.appendChild(head);
    top.appendChild(main);
    top.appendChild(state.mode === 'served' ? reviewFor(p) : stoodFor(p));
    sec.appendChild(top);
    var field = sec.querySelector('.notefield');
    if (field) {
      field.setAttribute('data-id', p.id);
      if (typing !== null && !field.disabled) { field.value = typing; field.focus(); }
    }
    if (!d) {
      var why = 'Open through Claude to see this pick.';
      if (state.mode === 'served') why = state.failed[p.id] ? 'This pick could not be loaded. Select it again to try once more.' : 'Loading this pick.';
      main.appendChild(h('p', 'opennote', why));
      return;
    }
    if (d.panels) main.appendChild(panelsFor(p, d));
    if (isSurvey() && d.panels && d.aerial) { main.appendChild(FADEBAR); FADEBAR.hidden = false; }
    var cols = h('div', 'pcols');
    cols.appendChild(criteriaFor(d));
    if (d.pending && d.pending.length) {
      var what = d.pending.map(function (k) { return k === 'points' ? 'lidar points' : 'aerial photo'; });
      sec.appendChild(h('p', 'note pending', 'Still loading the ' + what.join(' and the ') + '.'));
    }
    cols.appendChild(evidenceFor(p, d));
    sec.appendChild(cols);
    var v = viewFor(p, d);
    if (v) sec.appendChild(v);
  }

  /** Served: a pick's detail is loaded when it is first selected, and kept. */
  function loadPick(id) {
    if (state.loading[id] || state.data.details[id]) return;
    state.loading[id] = true;
    delete state.failed[id];
    fetchPick(id, 0);
  }

  function fetchPick(id, tries) {
    getJson('/pick/' + id, function (d) {
      delete state.loading[id];
      var had = state.data.details[id];
      if (d.pending && d.pending.length) {
        if (tries + 1 < POLLS) setTimeout(function () { fetchPick(id, tries + 1); }, POLL);
        else delete d.pending;
      }
      state.data.details[id] = d;
      syncFade();
      if (state.sel === id) renderPick();
    }, function () {
      if (state.data.details[id]) {
        // A later try failed: keep what arrived and stop saying the rest is coming.
        delete state.data.details[id].pending;
        if (state.sel === id) renderPick();
        return;
      }
      delete state.loading[id];
      state.failed[id] = true;
      if (state.sel === id) renderPick();
    });
  }

  function select(id, from) {
    if (!state.byId[id]) return;
    state.sel = id;
    if (state.mode === 'served') loadPick(id);
    if (from === 'ring') { reveal(); renderList(); }
    else markRows();
    renderRings();
    renderPick();
  }

  function init(d) {
    state.data = d;
    state.picks = d.picks || [];
    state.byId = {};
    state.picks.forEach(function (p) { state.byId[p.id] = p; });
    state.counts = d.counts || null;
    $('status').hidden = true;
    renderTop();
    countUp();
    renderAlts();
    renderKinds();
    renderMap();
    var oa = $('ov-aerial');
    // A served photo may not be had after all: the slider goes with it unless a pick has one.
    oa.onerror = function () {
      oa.hidden = true;
      delete state.data.overviewAerial;
      syncFade();
    };
    if (d.overviewAerial) { oa.src = d.overviewAerial; oa.hidden = false; }
    else oa.hidden = true;
    if (isSurvey()) FADEBAR.hidden = true;
    syncFade();
    renderFade();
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
  $('kind').addEventListener('change', function () {
    state.kind = $('kind').value;
    if (state.data) apply();
  });
  $('dec').addEventListener('change', function () {
    state.dec = $('dec').value;
    if (state.data) apply();
  });
  document.addEventListener('keydown', function (e) {
    if (!state.data || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    var t = e.target, tag = t && t.tagName ? t.tagName : '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || (t && t.isContentEditable)) return;
    var k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowRight') { e.preventDefault(); step(1); return; }
    if (k === 'ArrowUp' || k === 'ArrowLeft') { e.preventDefault(); step(-1); return; }
    if (state.mode !== 'served' || !state.sel) return;
    var kind = k === 'k' || k === 'K' ? 'keep' : k === 'n' || k === 'N' ? 'unsure' : k === 'r' || k === 'R' ? 'reject' : '';
    if (!kind) return;
    e.preventDefault();
    press(state.byId[state.sel], kind);
  });
  $('fade').addEventListener('input', function () {
    var v = parseInt($('fade').value, 10);
    state.fade = isFinite(v) ? Math.max(0, Math.min(100, v)) : 0;
    renderFade();
  });
  $('rows').addEventListener('scroll', function () {
    state.top = $('rows').scrollTop;
    if (state.data) renderList();
  });

  // Build showcase: the server writes showcase.html from the kept picks and opens it; the answer is the count.
  var build = $('build');
  if (build) build.addEventListener('click', function () {
    if (build.disabled) return;
    var said = $('built');
    var nope = 'The showcase could not be built. Try again.';
    function done(t) {
      build.disabled = false;
      build.textContent = 'BUILD SHOWCASE';
      said.textContent = t;
    }
    build.disabled = true;
    build.textContent = 'BUILDING';
    said.textContent = 'Building the showcase. The pictures can take a little while.';
    said.hidden = false;
    if (typeof window.fetch !== 'function') { done(nope); return; }
    window.fetch(addr('/showcase'), { method: 'POST', cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) {
        return r.json().then(function (a) { return { ok: r.ok, a: a }; }, function () { return { ok: r.ok, a: null }; });
      })
      .then(function (x) {
        var a = x.a || {};
        if (x.ok && a.ok && typeof a.chapters === 'number') {
          var n = a.chapters;
          done('Showcase built with ' + n + (n === 1 ? ' chapter' : ' chapters')
            + (a.reviewed ? ' from the kept picks.' : '. Nothing is kept yet, so these are the top picks by score, not reviewed.')
            + ' It is showcase.html in the folder of the ' + (isSurvey() ? 'survey.' : 'scan.'));
        } else done(typeof a.error === 'string' ? a.error : nope);
      }, function () { done(nope); });
  });

  var block = $('data');
  if (block) init(JSON.parse(block.textContent));
  else {
    $('status').textContent = 'Loading the report.';
    $('status').hidden = false;
    if (state.mode === 'served') {
      getJson('/data', function (d) {
        d.details = d.details || {};
        init(d);
      }, function () {
        $('status').textContent = 'The report could not be loaded. Ask Claude to open it again.';
      });
    }
  }
})();
`;

export { POINT_VIEW_CSS, POINT_VIEW_JS } from './view3d.js';
