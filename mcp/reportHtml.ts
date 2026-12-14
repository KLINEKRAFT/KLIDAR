// The interactive report: one self-contained page saved beside report.md. It loads nothing from
// the network (no fonts, scripts, images or links out), so opening it sends nothing anywhere.
// Every candidate is a possibility, and the page says so.
import { areaKm2 } from '../src/hunt/tiles.js';
import { fmtKm2 } from './report.js';
import type { Job, JobCandidate } from './jobs.js';
import { stateFor, STATE_NAME } from './laws.js';
import { DEFAULT_PALETTE, GROUP_LABEL, LAYER_ORDER, hexToRgb } from '../src/pointcloud/colors.js';
import type { PointPatch } from './lidarPoints.js';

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
  /** Lidar points around a candidate, by rank; a rank without them falls back to the relief. */
  points?: Map<number, PointPatch>;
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
      name: job.name, area: a, km2: fmtKm2(areaKm2([[a.west, a.south], [a.east, a.south], [a.east, a.north], [a.west, a.north]])),
      state: state ? STATE_NAME[state] : null, tiles: job.tiles, done: job.done.length, failed: job.failed.length,
      sources: job.sources, engine: job.engine, minScore: job.minScore, created: job.created, finished: job.finished ?? null, running: job.state === 'running',
    },
    overview: dataUrl(parts.overview),
    palette: { low: hexToRgb(DEFAULT_PALETTE.low), high: hexToRgb(DEFAULT_PALETTE.high), groups: LAYER_ORDER.map((g) => ({ label: GROUP_LABEL[g], hex: DEFAULT_PALETTE[g], rgb: hexToRgb(DEFAULT_PALETTE[g]) })) },
    candidates: cands.map((c) => ({
      rank: c.rank, score: c.score, lat: c.lat, lng: c.lng, d: Math.round(c.diameter_m), h: Math.round(c.height_m * 10) / 10,
      alt: c.alt, evidence: c.evidence, parts: c.components ?? undefined,
      fx: (c.lng - a.west) / (a.east - a.west), fy: (a.north - c.lat) / (a.north - a.south),
      sheet: parts.sheets.has(c.rank) ? dataUrl(parts.sheets.get(c.rank)!) : undefined,
      relief: parts.relief.get(c.rank),
      points: parts.points?.get(c.rank),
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
  <p class="hint foot">This page is a file in the scan's folder on this Mac. It loads nothing from the internet, and KLIDAR did not upload it or share it anywhere. Keep the coordinates private.</p>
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
.gl{aspect-ratio:4/3;height:auto}
.legend{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:var(--dim);margin-top:6px}.legend i{display:inline-block;width:10px;height:10px;margin-right:5px;vertical-align:-1px}
.ctl3{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;font-size:13px;color:var(--dim);margin-top:8px}.ctl3 label{display:flex;gap:8px;align-items:center}
.foot{max-width:70ch;margin:4px 0 24px}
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
  if(c.parts){var p=c.parts;box.appendChild(bar('Seen across scales',p.persistence,pct(p.persistence)+'%'));box.appendChild(bar('Dome match',p.match,pct(p.match)+'%'));box.appendChild(bar('Roundness',p.roundness,pct(p.roundness)+'%'));box.appendChild(bar('Height in range',p.height,pct(p.height)+'%'));if(p.ditch)box.appendChild(bar('Ring ditch',p.ditch,pct(p.ditch)+'%'));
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

// The lidar points themselves, as on the phone's 3D page: drag to turn and tilt, pinch or the slider to zoom.
function bytes(s){var b=atob(s),u=new Uint8Array(b.length);for(var i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u;}
var VS=['attribute vec2 aXY;attribute float aZ,aCls,aInt,aLayer;','uniform mat4 uM;uniform float uHalf,uExag,uGap,uExplode,uSize,uRise,uMode;uniform vec3 uLow,uHigh;uniform vec3 uG[6];','varying vec3 vC;',
 'void main(){float h=aZ*0.01;vec4 c=uM*vec4(aXY.x*uHalf,h*uExag+aLayer*uGap*uExplode,-aXY.y*uHalf,1.0);gl_Position=c;gl_PointSize=clamp(uSize/c.w,1.0,7.0);',
 'if(uMode<0.5)vC=mix(uLow,uHigh,clamp(h/uRise,0.0,1.0));else if(uMode>1.5)vC=mix(uLow,uHigh,aInt);else{vC=uG[0];for(int i=1;i<6;i++)if(abs(aCls-float(i))<0.5)vC=uG[i];}}'].join('');
var FS='precision mediump float;varying vec3 vC;void main(){gl_FragColor=vec4(vC,1.0);}';
var LVS='attribute vec3 aP;uniform mat4 uM;void main(){gl_Position=uM*vec4(aP,1.0);}';
var LFS='precision mediump float;uniform vec4 uC;void main(){gl_FragColor=uC;}';
function prog(gl,v,f){function sh(t,src){var s=gl.createShader(t);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s)||'shader');return s;}
  var p=gl.createProgram();gl.attachShader(p,sh(gl.VERTEX_SHADER,v));gl.attachShader(p,sh(gl.FRAGMENT_SHADER,f));gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error('link');return p;}
function persp(fov,asp,n,f){var t=1/Math.tan(fov/2);return [t/asp,0,0,0, 0,t,0,0, 0,0,(f+n)/(n-f),-1, 0,0,2*f*n/(n-f),0];}
function look(e,c){var z=[e[0]-c[0],e[1]-c[1],e[2]-c[2]],l=Math.hypot(z[0],z[1],z[2]);z=[z[0]/l,z[1]/l,z[2]/l];
  var x=[z[2],0,-z[0]],xl=Math.hypot(x[0],x[2])||1;x=[x[0]/xl,0,x[2]/xl];var y=[z[1]*x[2]-z[2]*x[1],z[2]*x[0]-z[0]*x[2],z[0]*x[1]-z[1]*x[0]];
  return [x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0, -(x[0]*e[0]+x[1]*e[1]+x[2]*e[2]),-(y[0]*e[0]+y[1]*e[1]+y[2]*e[2]),-(z[0]*e[0]+z[1]*e[1]+z[2]*e[2]),1];}
function mul(a,b){var o=[];for(var c=0;c<4;c++)for(var r=0;r<4;r++){var s=0;for(var k=0;k<4;k++)s+=a[k*4+r]*b[c*4+k];o[c*4+r]=s;}return o;}

function points3d(c){var P=c.points,box=el('div','wide');box.appendChild(el('h4','','Lidar points in 3D'));
  var cv=el('canvas','gl');cv.width=960;cv.height=720;cv.setAttribute('role','img');cv.setAttribute('aria-label','3D view of the lidar points around rank '+c.rank+'. Drag to turn and tilt, pinch to zoom.');
  var gl=null;try{gl=cv.getContext('webgl',{antialias:false})||cv.getContext('experimental-webgl');}catch(e){gl=null;}
  var pp,lp;if(gl){try{pp=prog(gl,VS,FS);lp=prog(gl,LVS,LFS);}catch(e){gl=null;}}
  if(!gl){if(c.relief)return relief3d(c);box.appendChild(el('p','hint','This browser cannot draw the 3D points.'));return box;}
  box.appendChild(cv);
  var xy=new Int16Array(bytes(P.xy).buffer),z=new Uint16Array(bytes(P.z).buffer),cls=bytes(P.cls),inten=bytes(P.int),layer=new Uint8Array(P.n),seen=[0,0,0,0,0,0];
  for(var i=0;i<P.n;i++)seen[cls[i]]=1;
  // Only the classes that are here get a layer, stacked without gaps.
  var slot=[],layers=0;for(var g=0;g<6;g++)slot[g]=seen[g]?layers++:0;for(var j=0;j<P.n;j++)layer[j]=slot[cls[j]];
  function attr(name,data,size,type,norm){var b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);var l=gl.getAttribLocation(pp,name);return function(){gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,size,type,norm,0,0);};}
  var binds=[attr('aXY',xy,2,gl.SHORT,true),attr('aZ',z,1,gl.UNSIGNED_SHORT,false),attr('aCls',cls,1,gl.UNSIGNED_BYTE,false),attr('aInt',inten,1,gl.UNSIGNED_BYTE,true),attr('aLayer',layer,1,gl.UNSIGNED_BYTE,false)];
  var U={};['uM','uHalf','uExag','uGap','uExplode','uSize','uRise','uMode','uLow','uHigh','uG'].forEach(function(k){U[k]=gl.getUniformLocation(pp,k);});
  var lbuf=gl.createBuffer(),lM=gl.getUniformLocation(lp,'uM'),lC=gl.getUniformLocation(lp,'uC'),lA=gl.getAttribLocation(lp,'aP');
  var gcol=[];D.palette.groups.forEach(function(q){gcol.push(q.rgb[0],q.rgb[1],q.rgb[2]);});

  var ctl=el('div','ctl3');
  function pick(label,opts){var l=el('label','',label),s=el('select');opts.forEach(function(o,k){var x=el('option','',o);x.value=String(k);s.appendChild(x);});l.appendChild(s);ctl.appendChild(l);return s;}
  function range(label,lo,hi,step,v){var l=el('label','',label),r=el('input');r.type='range';r.min=lo;r.max=hi;r.step=step;r.value=v;l.appendChild(r);ctl.appendChild(l);return r;}
  var mode=pick('Colour',['Height','Class','Brightness']),ex=range('Height x','1','8','0.5','2'),zoom=range('Zoom','0.4','3','0.05','1.3');
  function btn(t){var b=el('button','outline',t);b.type='button';ctl.appendChild(b);return b;}
  var lay=btn('Split layers'),tog=btn(still?'Turn':'Pause'),reset=btn('Reset');if(layers<2)lay.disabled=true;
  box.appendChild(ctl);
  var legend=el('div','legend');D.palette.groups.forEach(function(q,k){if(!seen[k])return;var s=el('span'),sw=el('i');sw.style.background=q.hex;s.appendChild(sw);s.appendChild(document.createTextNode(q.label));legend.appendChild(s);});legend.style.display='none';box.appendChild(legend);
  box.appendChild(el('p','hint mono',P.n.toLocaleString()+' points · '+Math.round(P.halfM*2)+' m across · '+P.dataset+(P.year?' ('+P.year+')':'')));
  box.appendChild(el('p','hint','Drag to turn and tilt. Pinch or use Zoom to move in. The post marks the spot.'));

  var half=P.halfM,rise=Math.max(2,P.riseM),yaw=0.6,pitch=0.5,explode=0,target=0,spin=!still,ptrs={},pinch=0,S={c:c};
  function gap(){return rise*Number(ex.value)+Math.max(8,half*0.15);}
  function top(e){return rise*Number(ex.value)+gap()*Math.max(0,layers-1)*e;}
  function draw(){var dpr=Math.min(2,window.devicePixelRatio||1),w=Math.max(2,Math.round((cv.clientWidth||480)*dpr)),h=Math.round(w*0.75);
    if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h;}
    var e=Number(ex.value),tp=top(explode),fov=50*Math.PI/180,asp=w/h,rad=Math.hypot(half*Math.SQRT2,tp/2),dist=rad/Math.sin(Math.min(fov/2,Math.atan(Math.tan(fov/2)*asp)))/Number(zoom.value);
    var tg=[0,tp/2,0],eye=[tg[0]+dist*Math.cos(pitch)*Math.sin(yaw),tg[1]+dist*Math.sin(pitch),tg[2]+dist*Math.cos(pitch)*Math.cos(yaw)];
    var M=new Float32Array(mul(persp(fov,asp,Math.max(0.5,dist/200),dist*4+rad*4),look(eye,tg)));
    gl.viewport(0,0,w,h);gl.clearColor(0.043,0.059,0.078,1);gl.enable(gl.DEPTH_TEST);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.useProgram(pp);for(var k=0;k<binds.length;k++)binds[k]();
    gl.uniformMatrix4fv(U.uM,false,M);gl.uniform1f(U.uHalf,half);gl.uniform1f(U.uExag,e);gl.uniform1f(U.uGap,gap());gl.uniform1f(U.uExplode,explode);
    gl.uniform1f(U.uSize,1.6*h*0.42);gl.uniform1f(U.uRise,rise);gl.uniform1f(U.uMode,Number(mode.value));gl.uniform3fv(U.uLow,D.palette.low);gl.uniform3fv(U.uHigh,D.palette.high);gl.uniform3fv(U.uG,gcol);
    gl.drawArrays(gl.POINTS,0,P.n);
    // A frame under each layer shown, and a post and ring on the spot the view is centred on.
    var L=[],nl=explode>0.01?layers:1;for(var q=0;q<nl;q++){var y=q*gap()*explode;L.push(-half,y,-half,half,y,-half, half,y,-half,half,y,half, half,y,half,-half,y,half, -half,y,half,-half,y,-half);}
    var fr=L.length/3,r=Math.max(2,half*0.03);L.push(0,0,0,0,tp+r*2,0);for(var a2=0;a2<32;a2++){var t0=a2/32*Math.PI*2,t1=(a2+1)/32*Math.PI*2;L.push(r*Math.cos(t0),0.2,r*Math.sin(t0),r*Math.cos(t1),0.2,r*Math.sin(t1));}
    gl.useProgram(lp);gl.bindBuffer(gl.ARRAY_BUFFER,lbuf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(L),gl.DYNAMIC_DRAW);gl.enableVertexAttribArray(lA);gl.vertexAttribPointer(lA,3,gl.FLOAT,false,0,0);gl.uniformMatrix4fv(lM,false,M);
    gl.uniform4f(lC,0.85,0.91,1,0.35);gl.drawArrays(gl.LINES,0,fr);gl.uniform4f(lC,0.85,0.91,1,1);gl.drawArrays(gl.LINES,fr,L.length/3-fr);}
  var dirty=true;function touch(){dirty=true;}
  S.tick=function(){var held=false;for(var k in ptrs){held=true;break;}if(spin&&!held){yaw+=0.004;dirty=true;}
    if(Math.abs(explode-target)>0.002){explode+=(target-explode)*0.15;dirty=true;}else if(explode!==target){explode=target;dirty=true;}
    if(dirty){dirty=false;draw();}};
  mode.addEventListener('change',function(){legend.style.display=mode.value==='1'?'flex':'none';touch();});ex.addEventListener('input',touch);zoom.addEventListener('input',touch);
  lay.addEventListener('click',function(){target=target?0:1;lay.textContent=target?'Stack layers':'Split layers';});
  tog.addEventListener('click',function(){spin=!spin;tog.textContent=spin?'Pause':'Turn';});
  reset.addEventListener('click',function(){yaw=0.6;pitch=0.5;zoom.value='1.3';ex.value='2';touch();});
  function span(){var a=[];for(var k in ptrs)a.push(ptrs[k]);return a.length>1?Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y):0;}
  cv.addEventListener('pointerdown',function(ev){ptrs[ev.pointerId]={x:ev.clientX,y:ev.clientY};pinch=span();try{cv.setPointerCapture(ev.pointerId);}catch(e){}});
  cv.addEventListener('pointermove',function(ev){var p=ptrs[ev.pointerId];if(!p)return;var dx=ev.clientX-p.x,dy=ev.clientY-p.y;p.x=ev.clientX;p.y=ev.clientY;
    var sp=span();if(sp&&pinch){zoom.value=String(Math.max(0.4,Math.min(3,Number(zoom.value)*sp/pinch)));pinch=sp;}
    else{yaw-=dx*0.008;pitch=Math.max(0.03,Math.min(1.5,pitch+dy*0.006));}touch();});
  function up(ev){delete ptrs[ev.pointerId];pinch=span();}cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);
  cv.addEventListener('webglcontextlost',function(ev){ev.preventDefault();});
  window.addEventListener('resize',touch);
  S.draw=draw;spins.push(S);return box;}

function fill(row,c){var b=row.querySelector('.body');if(b.getAttribute('data-done'))return;b.setAttribute('data-done','1');
  b.appendChild(parts(c));
  var ev=el('div');ev.appendChild(el('h4','','Evidence'));var ul=el('ul');(c.evidence.length?c.evidence:['None listed']).forEach(function(t){ul.appendChild(el('li','',t));});ev.appendChild(ul);
  var co=el('div','coord');co.appendChild(el('span','mono',c.lat.toFixed(5)+', '+c.lng.toFixed(5)));var cp=el('button','outline','Copy');cp.type='button';
  cp.addEventListener('click',function(){var t=c.lat.toFixed(5)+', '+c.lng.toFixed(5);if(navigator.clipboard)navigator.clipboard.writeText(t).then(function(){cp.textContent='Copied';},function(){cp.textContent='Select and copy';});else cp.textContent='Select and copy';});
  co.appendChild(cp);ev.appendChild(co);ev.appendChild(el('p','hint','A possibility only. Keep this position private.'));b.appendChild(ev);
  var v3=c.points?points3d(c):(c.relief?relief3d(c):null);if(v3)b.appendChild(v3);
  if(c.sheet){var sh=el('div',(c.relief&&!c.points)?'':'wide');sh.appendChild(el('h4','','Hillshade · openness · 0.25 m contours'));var im=el('img','sheet');im.src=c.sheet;im.alt='Three views of the ground around rank '+c.rank+': hillshade, openness and contours';sh.appendChild(im);b.appendChild(sh);}
  if(!v3&&!c.sheet)b.appendChild(el('p','hint wide','No pictures were drawn for this rank. Ask for the report again with more sheets to add them.'));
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
render(true);grow(document.body);
// One timer turns every open 3D view; hidden pages do no work.
(function loop(){if(!document.hidden)for(var i=0;i<spins.length;i++){var s=spins[i],r=rows[s.c.rank];if(r&&r.classList.contains('open')&&r.isConnected)s.tick();}requestAnimationFrame(loop);})();
})();
`;
