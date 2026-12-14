// The interactive report: one self-contained page saved beside report.md. It loads nothing from
// the network (no fonts, scripts, images or links out), so opening it sends nothing anywhere.
// Every candidate is a possibility, and the page says so.
import { areaKm2 } from '../src/hunt/tiles.js';
import type { Job, JobCandidate } from './jobs.js';
import { lawsFor, stateFor, STATE_NAME } from './laws.js';

/** A small square of ground heights around a candidate, for the turning 3D view. */
export interface ReliefPatch {
  /** Cells per side. */
  n: number;
  /** Metres per cell. */
  cellM: number;
  /** Heights above the lowest cell, in centimetres, row by row from the north-west. */
  z: number[];
}

export interface HtmlParts {
  /** PNG bytes of the overview map. */
  overview: Uint8Array;
  /** PNG bytes of each candidate sheet, by rank. */
  sheets: Map<number, Uint8Array>;
  relief: Map<number, ReliefPatch>;
}

const dataUrl = (png: Uint8Array) => `data:image/png;base64,${Buffer.from(png).toString('base64')}`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** JSON that cannot close its script block or start a comment. */
const safeJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16)}`);

export function buildReportHtml(job: Job, cands: JobCandidate[], parts: HtmlParts): string {
  const a = job.area;
  const state = stateFor([a.west, a.south, a.east, a.north]);
  const data = {
    job: {
      name: job.name, area: a, km2: Math.round(areaKm2([[a.west, a.south], [a.east, a.south], [a.east, a.north], [a.west, a.north]])),
      state: state ? STATE_NAME[state] : null, tiles: job.tiles, done: job.done.length, failed: job.failed.length,
      sources: job.sources, engine: job.engine, minScore: job.minScore, created: job.created, finished: job.finished ?? null, running: job.state === 'running',
    },
    overview: dataUrl(parts.overview),
    laws: lawsFor(state),
    candidates: cands.map((c) => ({
      rank: c.rank, score: c.score, lat: c.lat, lng: c.lng, d: Math.round(c.diameter_m), h: Math.round(c.height_m * 10) / 10,
      alt: c.alt, evidence: c.evidence, parts: c.components ?? undefined,
      fx: (c.lng - a.west) / (a.east - a.west), fy: (a.north - c.lat) / (a.north - a.south),
      sheet: parts.sheets.has(c.rank) ? dataUrl(parts.sheets.get(c.rank)!) : undefined,
      relief: parts.relief.get(c.rank),
    })),
  };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>KLIDAR area scan: ${esc(job.name)}</title>
<style>${CSS}</style>
</head>
<body>
<header class="top">
  <p class="cap">KLIDAR area scan · saved on this Mac only</p>
  <h1>${esc(job.name)}</h1>
  <p class="lede">Every item here is a possibility picked out of 1 m lidar by shape. None is a known or recorded site, and most turn out to be natural rises or modern earthwork.</p>
</header>
<main>
  <section class="panel" aria-label="The scan"><h2>The scan</h2><div id="facts" class="facts"></div></section>
  <section class="panel" aria-label="What turned up"><h2>What turned up</h2><div id="bands" class="bands"></div><h3>Most likely look-alikes</h3><div id="alts"></div></section>
  <section class="panel" aria-label="Overview map"><h2>Overview</h2><p class="hint">Hillshade of the area. Numbers are ranks; select one to open it in the list.</p><div id="map" class="map"></div></section>
  <section class="panel" aria-label="Ranked possibilities">
    <h2>Ranked possibilities <span id="count" class="mono hint"></span></h2>
    <div class="controls">
      <label>Lowest score <input id="min" type="range" min="0" max="100" step="1"><output id="minOut" class="mono"></output></label>
      <label>Look-alike <select id="alt"></select></label>
      <label>Order <select id="sort"><option value="score">Score</option><option value="d">Width</option><option value="h">Height</option></select></label>
      <button id="replay" type="button" class="outline">Replay</button>
    </div>
    <ol id="list" class="list"></ol>
  </section>
  <section class="panel" aria-label="Laws and reporting"><h2>Laws and reporting</h2><ul id="laws"></ul></section>
  <section class="panel" aria-label="Privacy"><h2>Privacy</h2><p>This page is a file in the scan's folder on this Mac. It loads nothing from the internet, and KLIDAR did not upload it or share it anywhere. Keep the coordinates private: do not post them or send them to anyone except the state archaeology office.</p></section>
</main>
<script id="data" type="application/json">${safeJson(data)}</script>
<script>${JS}</script>
</body>
</html>
`;
}

// Gunmetal, chamfered corners, a solid accent for one action only; system fonts, since nothing is fetched.
const CSS = `
:root{--bg:#0B0F14;--panel:#0E131A;--line:#263242;--text:#E6ECF3;--dim:#93A1B3;--accent:#D9E8FF;--warm:#FF8C3C;--neg:#E0705F}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 Geist,-apple-system,"Helvetica Neue",Arial,sans-serif}
.mono,output,.num{font-family:"Geist Mono",ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums}
.cap{font-family:"Geist Mono",ui-monospace,Menlo,monospace;text-transform:uppercase;letter-spacing:.08em;font-size:11px;color:var(--dim);margin:0}
.top,main{max-width:1040px;margin:0 auto;padding:20px 16px}
.top{padding-bottom:4px}
h1{font-size:28px;margin:6px 0 8px}h2{font-size:17px;margin:0 0 12px}h3{font-size:13px;margin:16px 0 8px;color:var(--dim);font-weight:500}
.lede{color:var(--dim);max-width:70ch;margin:0}.hint{color:var(--dim);font-size:13px}
.panel{background:var(--panel);border:1px solid var(--line);padding:16px;margin:0 0 14px;clip-path:polygon(9px 0,100% 0,100% calc(100% - 9px),calc(100% - 9px) 100%,0 100%,0 9px)}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px 18px}
.facts div span{display:block}
.bands{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.band{border:1px solid var(--line);padding:10px 12px}.band b{display:block;font-size:26px;font-weight:600}
.bar{display:grid;grid-template-columns:minmax(120px,220px) 1fr 64px;gap:10px;align-items:center;margin:5px 0;font-size:13px}
.track{height:8px;background:#161d27;border:1px solid var(--line);overflow:hidden}
.fill{height:100%;width:0;background:var(--accent);transition:width .7s cubic-bezier(.2,.7,.2,1)}
.neg .fill{background:var(--neg)}
.map{position:relative;line-height:0;border:1px solid var(--line)}.map img{width:100%;height:auto;display:block}
.pin{position:absolute;transform:translate(-50%,-50%);width:26px;height:26px;border:1px solid transparent;background:transparent;color:transparent;cursor:pointer;padding:0;font-size:0}
.pin:hover,.pin:focus-visible,.pin.on{border-color:var(--accent);background:rgba(217,232,255,.18);outline:none}
.controls{display:flex;flex-wrap:wrap;gap:12px 18px;align-items:center;margin:0 0 12px;font-size:13px;color:var(--dim)}
.controls label{display:flex;gap:8px;align-items:center}
select,button,input{font:inherit;color:var(--text)}input[type=range]{accent-color:var(--accent)}
select,button.outline{background:transparent;border:1px solid var(--line);padding:6px 10px;min-height:34px;cursor:pointer}
button.outline:hover,select:hover{border-color:var(--accent)}
.list{list-style:none;margin:0;padding:0}
.row{border-top:1px solid var(--line);opacity:0;transform:translateY(6px);transition:opacity .35s,transform .35s}
.row.in{opacity:1;transform:none}.row.hit{background:rgba(217,232,255,.06)}
.head{display:grid;grid-template-columns:44px 1fr 150px 70px;gap:12px;align-items:center;width:100%;background:none;border:0;padding:10px 4px;text-align:left;cursor:pointer;min-height:44px}
.head:hover{background:rgba(255,255,255,.03)}.head:focus-visible{outline:1px solid var(--accent)}
.rank{font-size:15px;color:var(--warm)}.what{display:block}.sub{display:block;color:var(--dim);font-size:12px}
.score{font-size:20px;text-align:right}
.body{display:none;padding:4px 4px 16px;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}
.row.open .body{display:grid}
.body h4{margin:0 0 6px;font-size:12px;color:var(--dim);font-weight:500;text-transform:uppercase;letter-spacing:.06em}
.body ul{margin:0;padding-left:18px;font-size:13px}.wide{grid-column:1/-1}
.sheet{width:100%;height:auto;border:1px solid var(--line);display:block}
canvas{width:100%;height:auto;border:1px solid var(--line);background:#0a0e13;touch-action:none;cursor:grab;display:block}
.coord{display:flex;gap:10px;align-items:center;font-size:13px;margin-top:8px}
@media (max-width:640px){.pin{width:20px;height:20px}.head{grid-template-columns:36px 1fr 60px}.head .track{display:none}.body{grid-template-columns:1fr}.bands{grid-template-columns:1fr}.bar{grid-template-columns:110px 1fr 52px}}
@media (prefers-reduced-motion:reduce){.fill,.row{transition:none}}
@media print{.controls,.pin{display:none}.row{opacity:1;transform:none}.row .body{display:grid}}
`;

// Plain script, no template literals, so it can sit inside the page string above.
const JS = `
(function(){
var D=JSON.parse(document.getElementById('data').textContent),C=D.candidates,J=D.job;
var still=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e;}
function pct(v){return Math.round(Math.max(0,Math.min(1,v))*100);}
function bar(label,v,right,neg){var r=el('div','bar'+(neg?' neg':''));r.appendChild(el('span','',label));var t=el('div','track'),f=el('div','fill');t.appendChild(f);r.appendChild(t);r.appendChild(el('span','mono',right));f.setAttribute('data-w',pct(v));return r;}
function grow(root){var fs=root.querySelectorAll('.fill');for(var i=0;i<fs.length;i++){(function(f){f.style.width='0';requestAnimationFrame(function(){requestAnimationFrame(function(){f.style.width=f.getAttribute('data-w')+'%';});});})(fs[i]);}}

// The scan.
var facts=document.getElementById('facts');
function fact(k,v){var d=el('div');d.appendChild(el('span','cap',k));d.appendChild(el('span','mono',v));facts.appendChild(d);}
var a=J.area;
fact('Area','W '+a.west.toFixed(5)+'  S '+a.south.toFixed(5)+'  E '+a.east.toFixed(5)+'  N '+a.north.toFixed(5));
fact('Size','about '+J.km2+' km2'+(J.state?' · '+J.state:''));
fact('Tiles',J.done+' of '+J.tiles+' scanned'+(J.failed?' · '+J.failed+' could not be read':''));
fact('Lidar',(J.sources.length?J.sources.join(', '):'none found')+' (USGS 3DEP 1 m)');
fact('Engine',J.engine+' · lowest score kept '+J.minScore);
fact('When',J.created.slice(0,16).replace('T',' ')+' UTC'+(J.running?' · still running, so this is partial':''));

// What turned up.
var n=C.length||1,bands=document.getElementById('bands');
[['80 or more',function(c){return c.score>=80;}],['60 to 79',function(c){return c.score>=60&&c.score<80;}],['Below 60',function(c){return c.score<60;}]].forEach(function(b){
  var k=C.filter(b[1]).length,d=el('div','band');d.appendChild(el('span','cap','Score '+b[0]));d.appendChild(el('b','mono',String(k)));d.appendChild(el('span','hint mono',Math.round(100*k/n)+'% of '+C.length));bands.appendChild(d);});
var alts={};C.forEach(function(c){alts[c.alt]=(alts[c.alt]||0)+1;});
var altKeys=Object.keys(alts).sort(function(x,y){return alts[y]-alts[x];}),altBox=document.getElementById('alts');
altKeys.forEach(function(k){altBox.appendChild(bar(k==='Unknown'?'No look-alike flagged':k,alts[k]/n,alts[k]+' · '+Math.round(100*alts[k]/n)+'%'));});
if(!altKeys.length)altBox.appendChild(el('p','hint','None scored high enough to list.'));

// Overview with a pin on each numbered rank.
var map=document.getElementById('map'),img=el('img');img.src=D.overview;img.alt='Hillshade of the scanned area with ranked possibilities numbered';map.appendChild(img);
C.filter(function(c){return c.rank<=30;}).forEach(function(c){var p=el('button','pin','Rank '+c.rank);p.type='button';p.style.left=(c.fx*100)+'%';p.style.top=(c.fy*100)+'%';p.setAttribute('aria-label','Open rank '+c.rank+', score '+c.score);p.setAttribute('data-rank',c.rank);p.style.zIndex=String(100-c.rank);
  p.addEventListener('click',function(){show(c.rank);});map.appendChild(p);});

// Controls.
var min=document.getElementById('min'),minOut=document.getElementById('minOut'),altSel=document.getElementById('alt'),sortSel=document.getElementById('sort'),list=document.getElementById('list'),count=document.getElementById('count');
min.value=String(J.minScore);
var o=el('option','','All');o.value='';altSel.appendChild(o);altKeys.forEach(function(k){var x=el('option','',k==='Unknown'?'No look-alike flagged':k);x.value=k;altSel.appendChild(x);});
var rows={},spins=[];

function parts(c){var box=el('div');box.appendChild(el('h4','','Score parts'));
  if(c.parts){var p=c.parts;box.appendChild(bar('Seen across scales',p.persistence,pct(p.persistence)+'%'));box.appendChild(bar('Dome match',p.match,pct(p.match)+'%'));box.appendChild(bar('Roundness',p.roundness,pct(p.roundness)+'%'));box.appendChild(bar('Height in range',p.height,pct(p.height)+'%'));
    (p.penalties||[]).forEach(function(q){box.appendChild(bar(q.label,q.weight,'-'+Math.round(q.weight*100),true));});}
  else box.appendChild(el('p','hint','Scored as a large rise: on steep sides, height, compact shape and dome match. See the evidence.'));
  return box;}

function relief3d(c){var R=c.relief,box=el('div');box.appendChild(el('h4','','Relief in 3D'));
  var cv=el('canvas');cv.width=560;cv.height=360;cv.setAttribute('role','img');cv.setAttribute('aria-label','Turning 3D relief of the ground around rank '+c.rank+'. Drag to turn.');box.appendChild(cv);
  var ctl=el('div','coord');var lab=el('label','','Height x');var ex=el('input');ex.type='range';ex.min='1';ex.max='8';ex.step='0.5';ex.value='3';var out=el('output','','3');lab.appendChild(ex);ctl.appendChild(lab);ctl.appendChild(out);
  var tog=el('button','outline',still?'Turn':'Pause');tog.type='button';ctl.appendChild(tog);box.appendChild(ctl);
  var g=cv.getContext('2d'),N=R.n,z=R.z,zmax=0;for(var i=0;i<z.length;i++)if(z[i]>zmax)zmax=z[i];
  var ang=0.6,spin=!still,drag=null,S={c:c,alive:true};
  function draw(){var W=cv.width,H=cv.height,tilt=0.62,ca=Math.cos(ang),sa=Math.sin(ang),e=Number(ex.value),half=(N-1)/2,s=W*0.62/(N-1),k=e*0.01/R.cellM;
    g.clearRect(0,0,W,H);
    function P(x,y){var X=x-half,Y=y-half,rx=X*ca-Y*sa,ry=X*sa+Y*ca,zz=z[y*N+x]*k;return [W/2+rx*s,H*0.56+ry*s*Math.sin(tilt)-zz*s*Math.cos(tilt),ry];}
    var q=[];for(var y=0;y<N-1;y++)for(var x=0;x<N-1;x++){var X=x+0.5-half,Y=y+0.5-half;q.push([X*sa+Y*ca,x,y]);}
    q.sort(function(m,n2){return m[0]-n2[0];});
    for(var i2=0;i2<q.length;i2++){var x2=q[i2][1],y2=q[i2][2],p0=P(x2,y2),p1=P(x2+1,y2),p2=P(x2+1,y2+1),p3=P(x2,y2+1);
      var dzx=(z[y2*N+x2+1]-z[y2*N+x2])*k,dzy=(z[(y2+1)*N+x2]-z[y2*N+x2])*k;
      // Light from the north-west, fixed to the ground so shading turns with it.
      var sh=0.62+(dzx*-0.7+dzy*-0.7)*1.6;sh=Math.max(0.12,Math.min(1,sh));
      var hi=zmax?z[y2*N+x2]/zmax:0,v=Math.round(40+sh*150);
      g.fillStyle='rgb('+Math.round(v*(0.86+0.14*hi))+','+Math.round(v*(0.92+0.04*hi))+','+v+')';
      g.beginPath();g.moveTo(p0[0],p0[1]);g.lineTo(p1[0],p1[1]);g.lineTo(p2[0],p2[1]);g.lineTo(p3[0],p3[1]);g.closePath();g.fill();}
    g.fillStyle='#93A1B3';g.font='12px ui-monospace,Menlo,monospace';g.fillText(Math.round((N-1)*R.cellM)+' m across · rises '+(zmax/100).toFixed(1)+' m in view',10,H-10);}
  S.tick=function(){if(spin&&!drag){ang+=0.006;draw();}};
  ex.addEventListener('input',function(){out.textContent=ex.value;draw();});
  tog.addEventListener('click',function(){spin=!spin;tog.textContent=spin?'Pause':'Turn';});
  cv.addEventListener('pointerdown',function(ev){drag={x:ev.clientX,a:ang};cv.setPointerCapture(ev.pointerId);});
  cv.addEventListener('pointermove',function(ev){if(drag){ang=drag.a+(ev.clientX-drag.x)*0.01;draw();}});
  cv.addEventListener('pointerup',function(){drag=null;});cv.addEventListener('pointercancel',function(){drag=null;});
  draw();spins.push(S);return box;}

function fill(row,c){var b=row.querySelector('.body');if(b.getAttribute('data-done'))return;b.setAttribute('data-done','1');
  b.appendChild(parts(c));
  var ev=el('div');ev.appendChild(el('h4','','Evidence'));var ul=el('ul');(c.evidence.length?c.evidence:['None listed']).forEach(function(t){ul.appendChild(el('li','',t));});ev.appendChild(ul);
  var co=el('div','coord');co.appendChild(el('span','mono',c.lat.toFixed(5)+', '+c.lng.toFixed(5)));var cp=el('button','outline','Copy');cp.type='button';
  cp.addEventListener('click',function(){var t=c.lat.toFixed(5)+', '+c.lng.toFixed(5);if(navigator.clipboard)navigator.clipboard.writeText(t).then(function(){cp.textContent='Copied';},function(){cp.textContent='Select and copy';});else cp.textContent='Select and copy';});
  co.appendChild(cp);ev.appendChild(co);ev.appendChild(el('p','hint','A possibility only. Keep this position private.'));b.appendChild(ev);
  if(c.relief)b.appendChild(relief3d(c));
  if(c.sheet){var sh=el('div',c.relief?'':'wide');sh.appendChild(el('h4','','Hillshade · openness · 0.25 m contours'));var im=el('img','sheet');im.src=c.sheet;im.alt='Three views of the ground around rank '+c.rank+': hillshade, openness and contours';sh.appendChild(im);b.appendChild(sh);}
  if(!c.relief&&!c.sheet)b.appendChild(el('p','hint wide','No pictures were drawn for this rank. Ask for the report again with more sheets to add them.'));
  grow(b);}

function makeRow(c){var li=el('li','row');li.id='r'+c.rank;
  var h=el('button','head');h.type='button';h.setAttribute('aria-expanded','false');
  h.appendChild(el('span','rank mono','#'+c.rank));
  var w=el('span');w.appendChild(el('span','what',c.alt==='Unknown'?'Possible mound':'Possible mound · or '+c.alt.toLowerCase()));w.appendChild(el('span','sub mono',c.h.toFixed(1)+' m rise · '+c.d+' m across'));h.appendChild(w);
  var t=el('span','track'),f=el('span','fill');f.style.display='block';f.setAttribute('data-w',c.score);t.appendChild(f);h.appendChild(t);
  h.appendChild(el('span','score mono',String(c.score)));
  li.appendChild(h);li.appendChild(el('div','body'));
  h.addEventListener('click',function(){var open=!li.classList.contains('open');li.classList.toggle('open',open);h.setAttribute('aria-expanded',String(open));if(open)fill(li,c);});
  rows[c.rank]=li;return li;}

function render(anim){var m=Number(min.value),al=altSel.value,key=sortSel.value;minOut.textContent=String(m);
  var v=C.filter(function(c){return c.score>=m&&(!al||c.alt===al);}).sort(function(x,y){return (y[key]-x[key])||(x.rank-y.rank);});
  count.textContent='· '+v.length+' of '+C.length;list.textContent='';
  if(!v.length)list.appendChild(el('p','hint','Nothing at this score and look-alike. Lower the score to see more.'));
  v.forEach(function(c,i){var r=rows[c.rank]||makeRow(c);list.appendChild(r);
    if(anim&&!still){r.classList.remove('in');setTimeout(function(){r.classList.add('in');},Math.min(i,40)*28);}else r.classList.add('in');});
  if(anim)setTimeout(function(){grow(list);},60);else{var fs=list.querySelectorAll('.head .fill');for(var i=0;i<fs.length;i++)fs[i].style.width=fs[i].getAttribute('data-w')+'%';}
  var pins=map.querySelectorAll('.pin');for(var j=0;j<pins.length;j++){var rk=Number(pins[j].getAttribute('data-rank'));pins[j].style.display=v.some(function(c){return c.rank===rk;})?'':'none';}}

function show(rank){var c=C.filter(function(x){return x.rank===rank;})[0];if(!c)return;
  if(c.score<Number(min.value)||(altSel.value&&altSel.value!==c.alt)){min.value=String(Math.min(Number(min.value),c.score));altSel.value='';render(false);}
  var r=rows[rank];if(!r)return;r.classList.add('open');r.querySelector('.head').setAttribute('aria-expanded','true');fill(r,c);
  r.classList.add('hit');setTimeout(function(){r.classList.remove('hit');},1600);r.scrollIntoView({behavior:still?'auto':'smooth',block:'start'});r.querySelector('.head').focus({preventScroll:true});}

min.addEventListener('input',function(){render(false);});altSel.addEventListener('change',function(){render(false);});sortSel.addEventListener('change',function(){render(true);});
document.getElementById('replay').addEventListener('click',function(){render(true);grow(document.body);});
var laws=document.getElementById('laws');D.laws.forEach(function(t){laws.appendChild(el('li','',t));});
render(true);grow(document.body);
// One timer turns every open 3D view; hidden pages do no work.
(function loop(){if(!document.hidden)for(var i=0;i<spins.length;i++){var s=spins[i],r=rows[s.c.rank];if(r&&r.classList.contains('open')&&r.isConnected)s.tick();}requestAnimationFrame(loop);})();
})();
`;
