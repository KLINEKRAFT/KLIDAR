// The 3D views of a pick, shared by the saved report, the served report, the survey report and the showcase:
// the ground surface from the pick's 1 m heights, and the lidar points themselves. One large view at a time,
// opening on the surface, with a Surface / Points / Both switch on every screen (Both sets them side by side
// where there is room). Also the local relief panel: ground above or below its 15 m mean, orange higher, blue lower.
//
// All views draw through one hidden WebGL context and copy each frame onto their own canvas, so a showcase of
// twelve chapters needs one context, not twenty-four (browsers drop the oldest past about sixteen).
import { DEFAULT_PALETTE, GROUP_LABEL, LAYER_ORDER, LEVEL_HEX as POINT_LEVEL_HEX, RELIEF_FULL_M as POINT_RELIEF_FULL_M, hexToRgb } from '../../src/pointcloud/colors.js';
import { safeJson } from './html.js';

/**
 * Raised ground, in the surface's tint and the local relief panel. A data colour, never a UI accent: the accent
 * stays the one primary action on a screen.
 */
export const RISE_HEX = '#FF8C3C';
/** Lowered ground in the local relief panel, and the level ground between. */
const SINK_HEX = '#4A90D9', LEVEL_HEX = '#1A222D';
/** The local relief panel: the box mean it is read against, and the rise or dip that takes full colour. */
export const RELIEF_RADIUS_M = 15;
export const RELIEF_FULL_M = 0.5;

const PALETTE = {
  low: hexToRgb(DEFAULT_PALETTE.low), high: hexToRgb(DEFAULT_PALETTE.high),
  groups: LAYER_ORDER.map((g) => ({ label: GROUP_LABEL[g], hex: DEFAULT_PALETTE[g], rgb: hexToRgb(DEFAULT_PALETTE[g]) })),
  // The surface: bare ground, the rise inside the ring, and the ring itself.
  ground: hexToRgb('#8C99A8'), rise: hexToRgb(RISE_HEX), ring: hexToRgb('#D9E8FF'),
  relief: { rise: hexToRgb(RISE_HEX), sink: hexToRgb(SINK_HEX), level: hexToRgb(LEVEL_HEX), radiusM: RELIEF_RADIUS_M, fullM: RELIEF_FULL_M },
  // The points' Relief colour: the same rise and dip, on a level grey light enough to read on the dark ground.
  pointRelief: { level: hexToRgb(POINT_LEVEL_HEX), fullM: POINT_RELIEF_FULL_M },
  // Everything that is not ground, when the trees are ghosted.
  ghost: [0.85, 0.91, 1, 0.14],
};

/** Sun for the surface's shading, as the hillshade panels use: from the north-west, 40 degrees up. */
export const SURFACE_SUN = { azimuth: 315, elevation: 40 };

/** Styles for the 3D views. Plain colours, so any page can carry them. */
export const POINT_VIEW_CSS = `
.pv3{container-type:inline-size;margin-top:30px}
.pv3 .bar3{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}
.pv3 h4,.pv h4{margin:0;font:11px "Geist Mono",ui-monospace,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;color:#93A1B3;font-weight:400}
.pv3 .seg{display:flex}
.pv3 .seg button{font:11px/1 "Geist Mono",ui-monospace,Menlo,monospace;letter-spacing:.1em;color:#93A1B3;background:transparent;border:1px solid rgba(214,226,240,0.13);height:28px;padding:0 10px;cursor:pointer;margin-left:-1px}
.pv3 .seg button[aria-pressed=true]{color:#E6ECF3;border-color:#D9E8FF;position:relative}
.pv3 .seg button:focus-visible{outline:1px solid #D9E8FF;outline-offset:1px}
.pv3 .panes{display:grid;gap:22px}
.pv3[data-show=surface] .pane.pts,.pv3[data-show=points] .pane.surf{display:none}
@container (min-width:760px){
  .pv3[data-show=both] .panes{grid-template-columns:1fr 1fr}
}
.pv{position:relative}
.pv .stage{position:relative}
.pv canvas{width:100%;height:auto;aspect-ratio:4/3;border:1px solid rgba(214,226,240,0.13);background:#0a0e13;touch-action:none;cursor:grab;display:block}
.pv .tag{position:absolute;left:10px;top:9px;font:11px "Geist Mono",ui-monospace,Menlo,monospace;letter-spacing:.1em;color:#E6ECF3;background:rgba(11,15,20,.72);padding:3px 6px;pointer-events:none}
.pv .legend{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:#93A1B3;margin-top:8px}
.pv .legend i{display:inline-block;width:10px;height:10px;margin-right:5px;vertical-align:-1px}
.pv .ctl3{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;font-size:12px;color:#93A1B3;margin-top:10px}
.pv .ctl3 label{display:flex;gap:8px;align-items:center}
.pv .outline,.pv select{font:11px/1 "Geist Mono",ui-monospace,Menlo,monospace;letter-spacing:.1em;color:#E6ECF3;background:transparent;border:1px solid rgba(214,226,240,0.13);height:30px;padding:0 10px;cursor:pointer;clip-path:polygon(5px 0,100% 0,100% calc(100% - 5px),calc(100% - 5px) 100%,0 100%,0 5px)}
.pv select option{background:#0E131A;color:#E6ECF3}
.pv .outline:hover,.pv select:hover,.pv .outline:focus-visible,.pv select:focus-visible{border-color:#D9E8FF;outline:none}
.pv .outline:disabled{opacity:.4;cursor:default}
.pv input[type=range]{accent-color:#93A1B3;width:110px}
.pv output{font:12px "Geist Mono",ui-monospace,Menlo,monospace;color:#E6ECF3}
.pv .hint{color:#93A1B3;font-size:12px;margin:8px 0 0}
.pv .mono{font-family:"Geist Mono",ui-monospace,Menlo,monospace;font-variant-numeric:tabular-nums}
.pv .missing{display:flex;align-items:center;justify-content:center;aspect-ratio:4/3;border:1px dashed rgba(214,226,240,0.13);color:#93A1B3;font:11px "Geist Mono",ui-monospace,Menlo,monospace;letter-spacing:.1em;text-align:center;padding:16px;margin:0}
`;

/**
 * Plain script that defines PV. PV.view({ rank, surface, points, ringFrac, pointsPending, turnMs }) gives an
 * element with both views, or null when the pick has neither. turnMs, when given, is the time for one full
 * turn. One timer turns every view on screen; views off screen, hidden or in a hidden page do no work, and
 * nothing turns by itself under reduce-motion.
 */
export const POINT_VIEW_JS = `
var PV = (function () {
var PAL = ${safeJson(PALETTE)};
var SUN = ${safeJson(SURFACE_SUN)};
var still = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
var spins = [], looping = false;
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e;}
function bytes(s){var b=atob(s),u=new Uint8Array(b.length);for(var i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u;}
function u16(s){var b=bytes(s);return new Uint16Array(b.buffer,b.byteOffset,b.byteLength>>1);}

// ---- The one WebGL context every view draws through.
// uShow: 0 every point, 1 ground only, 2 everything but the ground in the ghost colour. uMode: 0 height (over the
// ground range when there is one), 1 class, 2 brightness, 3 local relief of the ground.
var VS=['attribute vec2 aXY;attribute float aZ,aCls,aInt,aLayer,aGnd,aRel;','uniform mat4 uM;uniform float uHalf,uExag,uGap,uExplode,uSize,uRise,uMode,uShow,uGlo,uGhi;uniform vec3 uLow,uHigh,uLevel,uUp,uDown;uniform vec3 uG[6];uniform vec4 uGhost;','varying vec4 vC;',
 'void main(){bool g=aGnd>0.5;if((uShow>0.5&&uShow<1.5&&!g)||(uShow>1.5&&g)){gl_Position=vec4(2.0,2.0,2.0,1.0);gl_PointSize=0.0;vC=vec4(0.0);return;}',
 'float h=aZ*0.01;vec4 c=uM*vec4(aXY.x*uHalf,h*uExag+aLayer*uGap*uExplode,-aXY.y*uHalf,1.0);gl_Position=c;gl_PointSize=clamp(uSize/c.w,1.0,7.0);',
 'if(uShow>1.5){vC=uGhost;return;}vec3 k;',
 'if(uMode<0.5){float lo=uGhi>uGlo?uGlo:0.0,hi=uGhi>uGlo?uGhi:uRise;k=mix(uLow,uHigh,clamp((h-lo)/max(0.01,hi-lo),0.0,1.0));}',
 'else if(uMode>2.5){if(!g)k=uG[2];else{float r=clamp(aRel*0.01/'+PAL.pointRelief.fullM.toFixed(2)+',-1.0,1.0);k=mix(uLevel,r>=0.0?uUp:uDown,abs(r));}}',
 'else if(uMode>1.5)k=mix(uLow,uHigh,aInt);else{k=uG[0];for(int i=1;i<6;i++)if(abs(aCls-float(i))<0.5)k=uG[i];}vC=vec4(k,1.0);}'].join('');
var FS='precision mediump float;varying vec4 vC;void main(){gl_FragColor=vC;}';
var LVS='attribute vec3 aP;uniform mat4 uM;void main(){gl_Position=uM*vec4(aP,1.0);}';
var LFS='precision mediump float;uniform vec4 uC;void main(){gl_FragColor=uC;}';
// The surface: heights in metres, the slope for the light, and how much of the rise each vertex is.
var SVS=['attribute vec2 aP;attribute float aH,aT;attribute vec2 aS;','uniform mat4 uM;uniform float uExag;uniform vec3 uL;','varying float vL,vT,vH;uniform float uTop;',
 'void main(){vec3 n=normalize(vec3(-aS.x*uExag,1.0,-aS.y*uExag));vL=max(dot(n,uL),0.0);vT=aT;vH=uTop>0.0?aH/uTop:0.0;gl_Position=uM*vec4(aP.x,aH*uExag,aP.y,1.0);}'].join('');
var SFS=['precision mediump float;varying float vL,vT,vH;uniform vec3 uGround,uRise;',
 'void main(){vec3 base=uGround*(0.82+0.28*vH);vec3 c=mix(base,uRise,vT*0.8);gl_FragColor=vec4(c*(0.2+0.86*vL),1.0);}'].join('');
var G=null;
function prog(gl,v,f){function sh(t,src){var s=gl.createShader(t);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s)||'shader');return s;}
  var p=gl.createProgram();gl.attachShader(p,sh(gl.VERTEX_SHADER,v));gl.attachShader(p,sh(gl.FRAGMENT_SHADER,f));gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error('link');return p;}
function shared(){
  if(G!==null)return G;
  var cv=document.createElement('canvas'),gl=null;
  try{gl=cv.getContext('webgl',{antialias:true,preserveDrawingBuffer:false})||cv.getContext('experimental-webgl');}catch(e){gl=null;}
  if(!gl){G=false;return G;}
  try{G={cv:cv,gl:gl,gen:1,pts:prog(gl,VS,FS),line:prog(gl,LVS,LFS),surf:prog(gl,SVS,SFS),lbuf:gl.createBuffer()};}catch(e){G=false;return G;}
  cv.addEventListener('webglcontextlost',function(ev){ev.preventDefault();});
  cv.addEventListener('webglcontextrestored',function(){try{G.pts=prog(gl,VS,FS);G.line=prog(gl,LVS,LFS);G.surf=prog(gl,SVS,SFS);G.lbuf=gl.createBuffer();G.gen++;}catch(e){}});
  return G;}
/** Sizes the shared canvas to hold w by h, draws, and copies the frame onto the view's own canvas. */
function frame(out,w,h,paint){var g=shared();if(!g)return;
  if(g.cv.width<w||g.cv.height<h){g.cv.width=Math.max(g.cv.width,w);g.cv.height=Math.max(g.cv.height,h);}
  var gl=g.gl;gl.viewport(0,0,w,h);gl.clearColor(0.043,0.059,0.078,1);gl.enable(gl.DEPTH_TEST);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  paint(gl,g);
  if(out.width!==w||out.height!==h){out.width=w;out.height=h;}
  var c2=out.getContext('2d');if(c2){c2.clearRect(0,0,w,h);c2.drawImage(g.cv,0,g.cv.height-h,w,h,0,0,w,h);}}
function lines(gl,g,M,L,from,to,rgba){gl.useProgram(g.line);gl.bindBuffer(gl.ARRAY_BUFFER,g.lbuf);gl.bufferData(gl.ARRAY_BUFFER,L,gl.DYNAMIC_DRAW);var a=gl.getAttribLocation(g.line,'aP');
  gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,3,gl.FLOAT,false,0,0);gl.uniformMatrix4fv(gl.getUniformLocation(g.line,'uM'),false,M);gl.uniform4f(gl.getUniformLocation(g.line,'uC'),rgba[0],rgba[1],rgba[2],rgba[3]);gl.drawArrays(gl.LINES,from,to-from);gl.disableVertexAttribArray(a);}
function persp(fov,asp,n,f){var t=1/Math.tan(fov/2);return [t/asp,0,0,0, 0,t,0,0, 0,0,(f+n)/(n-f),-1, 0,0,2*f*n/(n-f),0];}
function look(e,c){var z=[e[0]-c[0],e[1]-c[1],e[2]-c[2]],l=Math.hypot(z[0],z[1],z[2]);z=[z[0]/l,z[1]/l,z[2]/l];
  var x=[z[2],0,-z[0]],xl=Math.hypot(x[0],x[2])||1;x=[x[0]/xl,0,x[2]/xl];var y=[z[1]*x[2]-z[2]*x[1],z[2]*x[0]-z[0]*x[2],z[0]*x[1]-z[1]*x[0]];
  return [x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0, -(x[0]*e[0]+x[1]*e[1]+x[2]*e[2]),-(y[0]*e[0]+y[1]*e[1]+y[2]*e[2]),-(z[0]*e[0]+z[1]*e[1]+z[2]*e[2]),1];}
function mul(a,b){var o=[];for(var c=0;c<4;c++)for(var r=0;r<4;r++){var s=0;for(var k=0;k<4;k++)s+=a[k*4+r]*b[c*4+k];o[c*4+r]=s;}return o;}
/** The camera every view uses: yaw and pitch around a target, far enough back to hold a sphere of radius rad. */
function camera(w,h,yaw,pitch,zoom,rad,ty){var fov=50*Math.PI/180,asp=w/h,dist=rad/Math.sin(Math.min(fov/2,Math.atan(Math.tan(fov/2)*asp)))/zoom;
  var tg=[0,ty,0],eye=[dist*Math.cos(pitch)*Math.sin(yaw),ty+dist*Math.sin(pitch),dist*Math.cos(pitch)*Math.cos(yaw)];
  return new Float32Array(mul(persp(fov,asp,Math.max(0.5,dist/200),dist*4+rad*4),look(eye,tg)));}

// ---- What every view shares: a canvas, drag to turn and tilt, pinch or a slider to zoom, Pause and Reset.
function stage(c,label){var box=el('div','pv'),st=el('div','stage'),cv=el('canvas');cv.width=480;cv.height=360;
  cv.setAttribute('role','img');cv.setAttribute('aria-label',label);st.appendChild(cv);box.appendChild(st);
  var S={c:c,box:box,cv:cv,yaw:0.6,pitch:0.55,spin:!still,ptrs:{},pinch:0,dirty:true,seen:true};
  if(typeof IntersectionObserver==='function'){S.seen=false;new IntersectionObserver(function(es){S.seen=es[es.length-1].isIntersecting;if(S.seen)S.dirty=true;}).observe(cv);}
  S.size=function(){var dpr=Math.min(2,window.devicePixelRatio||1),w=Math.max(2,Math.round((cv.clientWidth||480)*dpr));return [w,Math.round(w*0.75)];};
  S.touch=function(){S.dirty=true;};
  function span(){var a=[];for(var k in S.ptrs)a.push(S.ptrs[k]);return a.length>1?Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y):0;}
  cv.addEventListener('pointerdown',function(ev){S.ptrs[ev.pointerId]={x:ev.clientX,y:ev.clientY};S.pinch=span();try{cv.setPointerCapture(ev.pointerId);}catch(e){}});
  cv.addEventListener('pointermove',function(ev){var p=S.ptrs[ev.pointerId];if(!p)return;var dx=ev.clientX-p.x,dy=ev.clientY-p.y;p.x=ev.clientX;p.y=ev.clientY;
    var sp=span();if(sp&&S.pinch&&S.zoom){S.zoom.value=String(Math.max(0.4,Math.min(3,Number(S.zoom.value)*sp/S.pinch)));S.pinch=sp;}
    else{S.yaw-=dx*0.008;S.pitch=Math.max(0.05,Math.min(1.5,S.pitch+dy*0.006));}S.touch();});
  function up(ev){delete S.ptrs[ev.pointerId];S.pinch=span();}cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);
  window.addEventListener('resize',S.touch);
  S.tick=function(dt){var held=false;for(var k in S.ptrs){held=true;break;}
    if(S.spin&&!held){S.yaw+=c.turnMs?Math.PI*2*dt/c.turnMs:0.004;S.dirty=true;}
    if(S.step)S.step();
    if(S.dirty){S.dirty=false;S.draw();}};
  return S;}
function controls(S){var ctl=el('div','ctl3');S.box.appendChild(ctl);return ctl;}
function range(ctl,label,lo,hi,step,v,S){var l=el('label','',label),r=el('input');r.type='range';r.min=lo;r.max=hi;r.step=step;r.value=v;l.appendChild(r);ctl.appendChild(l);r.addEventListener('input',S.touch);return r;}
function button(ctl,t){var b=el('button','outline',t);b.type='button';ctl.appendChild(b);return b;}
function turnButton(ctl,S){var b=button(ctl,S.spin?'Pause':'Turn');b.addEventListener('click',function(){S.spin=!S.spin;b.textContent=S.spin?'Pause':'Turn';});return b;}
function nogl(box,what){box.appendChild(el('p','missing','This browser cannot draw '+what+' in 3D.'));return box;}

// ---- The ground surface: every 1 m cell of the pick's window, lit, with the rise tinted and the ring on the ground.
function surfaceModel(c){var P=c.surface,w=P.w,h=P.h,cm=P.cellM,raw=u16(P.z),n=w*h,H=new Float32Array(n),top=0;
  for(var i=0;i<n;i++){H[i]=raw[i]*0.01;if(H[i]>top)top=H[i];}
  var pos=new Float32Array(n*2),sl=new Float32Array(n*2),tint=new Float32Array(n),hx=(w-1)/2,hy=(h-1)/2;
  for(var r=0;r<h;r++)for(var q=0;q<w;q++){var k=r*w+q;pos[k*2]=(q-hx)*cm;pos[k*2+1]=(r-hy)*cm;
    var e=H[r*w+Math.min(w-1,q+1)],wv=H[r*w+Math.max(0,q-1)],s=H[Math.min(h-1,r+1)*w+q],nv=H[Math.max(0,r-1)*w+q];
    sl[k*2]=(e-wv)/(cm*((q<w-1?1:0)+(q>0?1:0)||1));sl[k*2+1]=(s-nv)/(cm*((r<h-1?1:0)+(r>0?1:0)||1));}
  // The ring is the pick's diameter. The rise is what stands above the ground at its foot, inside a little past it.
  var R=c.ringFrac?c.ringFrac*w/2:0,foot=0,peak=0;
  if(R>1){var ring=[];for(var a=0;a<64;a++){var t=a/64*Math.PI*2,x=Math.round(hx+Math.cos(t)*R*1.1),y=Math.round(hy+Math.sin(t)*R*1.1);if(x>=0&&y>=0&&x<w&&y<h)ring.push(H[y*w+x]);}
    ring.sort(function(a2,b2){return a2-b2;});foot=ring.length?ring[Math.floor(ring.length/2)]:0;
    for(var r2=0;r2<h;r2++)for(var q2=0;q2<w;q2++){if(Math.hypot(q2-hx,r2-hy)<=R&&H[r2*w+q2]>peak)peak=H[r2*w+q2];}
    var lift=Math.max(0.15,peak-foot);
    for(var r3=0;r3<h;r3++)for(var q3=0;q3<w;q3++){var d=Math.hypot(q3-hx,r3-hy)/R;if(d>1.3)continue;var k3=r3*w+q3;
      tint[k3]=Math.max(0,Math.min(1,(H[k3]-foot)/lift))*(d<1?1:Math.max(0,(1.3-d)/0.3));}}
  // Triangles as an index list; a window is at most 256 a side, so every index fits in 16 bits.
  var idx=new Uint16Array((w-1)*(h-1)*6),m=0;
  for(var r4=0;r4<h-1;r4++)for(var q4=0;q4<w-1;q4++){var a4=r4*w+q4,b4=a4+1,c4=a4+w,d4=c4+1;idx[m++]=a4;idx[m++]=c4;idx[m++]=b4;idx[m++]=b4;idx[m++]=c4;idx[m++]=d4;}
  function at(x,y){var q5=Math.max(0,Math.min(w-1,Math.round(x))),r5=Math.max(0,Math.min(h-1,Math.round(y)));return H[r5*w+q5];}
  return {w:w,h:h,cm:cm,top:top,pos:pos,sl:sl,tint:tint,H:H,idx:idx,R:R,hx:hx,hy:hy,at:at,halfX:hx*cm,halfY:hy*cm,lift:R>1?peak-foot:top};}
function surface3d(c){var P=c.surface,across=Math.round(P.w*P.cellM);
  var S=stage(c,'3D surface of the 1 m lidar ground around rank '+c.rank+'. Drag to turn and tilt.'),box=S.box;
  if(!shared())return nogl(box,'the ground');
  var tag=el('span','tag');S.box.firstChild.appendChild(tag);
  var M0=surfaceModel(c),bufs=null,gen=0;
  // A low rise needs more lift to read: the start is set by the rise inside the ring, not by a slope across the
  // block. The exaggeration is always stated on the view.
  var e0=M0.lift<1.5?7:M0.lift<4?5:3;
  var ctl=controls(S),ex=range(ctl,'Height x','1','12','0.5',String(e0),S),out=el('output','mono','');ex.parentNode.appendChild(out);
  S.zoom=range(ctl,'Zoom','0.4','3','0.05','1.35',S);turnButton(ctl,S);
  var reset=button(ctl,'Reset');reset.addEventListener('click',function(){S.yaw=0.6;S.pitch=0.55;S.zoom.value='1.35';ex.value=String(e0);label();S.touch();});
  box.appendChild(el('p','hint mono','3D from 1 m lidar · '+across+' m block'+(P.cellM>1?' · '+P.cellM+' m cells':'')+(M0.R>1?' · ring '+Math.round(M0.R*2*P.cellM)+' m':'')));
  function label(){var t='HEIGHT x'+Number(ex.value);tag.textContent=t;out.textContent='x'+Number(ex.value);}
  ex.addEventListener('input',label);label();
  function upload(gl,g){var mk=function(data,target){var b=gl.createBuffer();gl.bindBuffer(target||gl.ARRAY_BUFFER,b);gl.bufferData(target||gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);return b;};
    bufs={pos:mk(M0.pos),h:mk(M0.H),sl:mk(M0.sl),t:mk(M0.tint),idx:mk(M0.idx,gl.ELEMENT_ARRAY_BUFFER)};gen=g.gen;}
  function ringLine(e){var L=[],N=96;if(M0.R<=1)return L;for(var a=0;a<N;a+=2){for(var j=0;j<2;j++){var t=(a+j)/N*Math.PI*2,x=M0.hx+Math.cos(t)*M0.R,y=M0.hy+Math.sin(t)*M0.R;
      L.push((x-M0.hx)*M0.cm,M0.at(x,y)*e+0.25*e,(y-M0.hy)*M0.cm);}}return L;}
  S.draw=function(){var sz=S.size(),w=sz[0],h=sz[1];
    frame(S.cv,w,h,function(gl,g){if(!bufs||gen!==g.gen)upload(gl,g);var e=Number(ex.value),top=M0.top*e,rad=Math.hypot(M0.halfX,M0.halfY,top/2);
      var M=camera(w,h,S.yaw,S.pitch,Number(S.zoom.value),rad,top/3);
      var p=g.surf;gl.useProgram(p);
      function at(name,b,size){var l=gl.getAttribLocation(p,name);gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,size,gl.FLOAT,false,0,0);return l;}
      var ls=[at('aP',bufs.pos,2),at('aH',bufs.h,1),at('aS',bufs.sl,2),at('aT',bufs.t,1)];
      var az=SUN.azimuth*Math.PI/180,el2=SUN.elevation*Math.PI/180;
      gl.uniformMatrix4fv(gl.getUniformLocation(p,'uM'),false,M);gl.uniform1f(gl.getUniformLocation(p,'uExag'),e);gl.uniform1f(gl.getUniformLocation(p,'uTop'),M0.top);
      gl.uniform3f(gl.getUniformLocation(p,'uL'),Math.sin(az)*Math.cos(el2),Math.sin(el2),-Math.cos(az)*Math.cos(el2));
      gl.uniform3fv(gl.getUniformLocation(p,'uGround'),PAL.ground);gl.uniform3fv(gl.getUniformLocation(p,'uRise'),PAL.rise);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,bufs.idx);gl.drawElements(gl.TRIANGLES,M0.idx.length,gl.UNSIGNED_SHORT,0);
      for(var i=0;i<ls.length;i++)gl.disableVertexAttribArray(ls[i]);
      var L=ringLine(e);if(L.length)lines(gl,g,M,new Float32Array(L),0,L.length/3,[PAL.ring[0],PAL.ring[1],PAL.ring[2],1]);});};
  spins.push(S);return box;}

// ---- The lidar points themselves, as on the phone's 3D page.
// The facts under the points. The dataset name is left out when the data has none (coordinates off).
function line(P){var t=P.n.toLocaleString()+' points · '+Math.round(P.halfM*2)+' m across';
  if(P.dataset)t+=' · '+P.dataset+(P.year?' ('+P.year+')':'');else if(P.year)t+=' · '+P.year;return t;}
function points3d(c){var P=c.points;
  var S=stage(c,'3D view of the lidar points around rank '+c.rank+'. Drag to turn and tilt, pinch to zoom.'),box=S.box;
  if(!shared())return nogl(box,'the points');
  var tag=el('span','tag');S.box.firstChild.appendChild(tag);
  var xy=new Int16Array(bytes(P.xy).buffer),z=u16(P.z),cls=bytes(P.cls),inten=bytes(P.int),layer=new Uint8Array(P.n),seen=[0,0,0,0,0,0];
  // The ground worked out after reading: which points are ground, and their local relief. Older saved points have neither.
  var gnd=P.gnd?bytes(P.gnd):null,rel=P.rel?new Int8Array(bytes(P.rel).buffer):null,hasG=!!(gnd&&rel&&gnd.length===P.n&&rel.length===P.n);
  for(var i=0;i<P.n;i++)seen[cls[i]]=1;
  // Only the classes that are here get a layer, stacked without gaps.
  var slot=[],layers=0;for(var g0=0;g0<6;g0++)slot[g0]=seen[g0]?layers++:0;for(var j=0;j<P.n;j++)layer[j]=slot[cls[j]];
  var bufs=null,gen=0,gcol=[];PAL.groups.forEach(function(q){gcol.push(q.rgb[0],q.rgb[1],q.rgb[2]);});
  var ctl=controls(S);
  var ml=el('label','','Colour'),mode=el('select');(hasG?[['Height','0'],['Relief','3'],['Class','1'],['Brightness','2']]:[['Height','0'],['Class','1'],['Brightness','2']]).forEach(function(o){var x=el('option','',o[0]);x.value=o[1];mode.appendChild(x);});ml.appendChild(mode);ctl.appendChild(ml);
  // Trees: everything that is not ground, drawn as it is, as a faint ghost, or not at all.
  var trees=null;if(hasG){var tl=el('label','','Trees');trees=el('select');['Show','Ghost','Off'].forEach(function(o,k){var x=el('option','',o);x.value=String(k);trees.appendChild(x);});tl.appendChild(trees);ctl.appendChild(tl);trees.addEventListener('change',S.touch);}
  var ex=range(ctl,'Height x','1','8','0.5','2',S);S.zoom=range(ctl,'Zoom','0.4','3','0.05','1.3',S);
  var lay=button(ctl,'Split layers');turnButton(ctl,S);var reset=button(ctl,'Reset');if(layers<2)lay.disabled=true;
  var legend=el('div','legend');PAL.groups.forEach(function(q,k){if(!seen[k])return;var s=el('span'),sw=el('i');sw.style.background=q.hex;s.appendChild(sw);s.appendChild(document.createTextNode(q.label));legend.appendChild(s);});legend.style.display='none';box.appendChild(legend);
  box.appendChild(el('p','hint mono',line(P)+(hasG&&typeof P.seen==='number'?' · ground seen in '+Math.round(P.seen*100)+'% of cells':'')));
  var half=P.halfM,rise=Math.max(2,P.riseM),explode=0,target=0;
  function label(){tag.textContent='HEIGHT x'+Number(ex.value);}ex.addEventListener('input',label);label();
  function gap(){return rise*Number(ex.value)+Math.max(8,half*0.15);}
  function top(e){return rise*Number(ex.value)+gap()*Math.max(0,layers-1)*e;}
  S.step=function(){if(Math.abs(explode-target)>0.002){explode+=(target-explode)*0.15;S.dirty=true;}else if(explode!==target){explode=target;S.dirty=true;}};
  function upload(gl,g){var mk=function(data){var b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);return b;};
    bufs={xy:mk(xy),z:mk(z),cls:mk(cls),int:mk(inten),layer:mk(layer),gnd:hasG?mk(gnd):null,rel:hasG?mk(rel):null};gen=g.gen;}
  S.draw=function(){var sz=S.size(),w=sz[0],h=sz[1];
    frame(S.cv,w,h,function(gl,g){if(!bufs||gen!==g.gen)upload(gl,g);var e=Number(ex.value),tp=top(explode),rad=Math.hypot(half*Math.SQRT2,tp/2);
      var M=camera(w,h,S.yaw,S.pitch,Number(S.zoom.value),rad,tp/2),p=g.pts;gl.useProgram(p);
      function at(name,b,size,type,norm){var l=gl.getAttribLocation(p,name);gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,size,type,norm,0,0);return l;}
      var ls=[at('aXY',bufs.xy,2,gl.SHORT,true),at('aZ',bufs.z,1,gl.UNSIGNED_SHORT,false),at('aCls',bufs.cls,1,gl.UNSIGNED_BYTE,false),at('aInt',bufs.int,1,gl.UNSIGNED_BYTE,true),at('aLayer',bufs.layer,1,gl.UNSIGNED_BYTE,false)];
      var lg=gl.getAttribLocation(p,'aGnd'),lr=gl.getAttribLocation(p,'aRel');
      if(bufs.gnd){ls.push(at('aGnd',bufs.gnd,1,gl.UNSIGNED_BYTE,false),at('aRel',bufs.rel,1,gl.BYTE,false));}else{gl.vertexAttrib1f(lg,1);gl.vertexAttrib1f(lr,0);}
      var U=function(k){return gl.getUniformLocation(p,k);};
      gl.uniformMatrix4fv(U('uM'),false,M);gl.uniform1f(U('uHalf'),half);gl.uniform1f(U('uExag'),e);gl.uniform1f(U('uGap'),gap());gl.uniform1f(U('uExplode'),explode);
      gl.uniform1f(U('uSize'),1.6*h*0.42);gl.uniform1f(U('uRise'),rise);gl.uniform1f(U('uMode'),Number(mode.value));gl.uniform3fv(U('uLow'),PAL.low);gl.uniform3fv(U('uHigh'),PAL.high);gl.uniform3fv(U('uG'),gcol);
      gl.uniform1f(U('uGlo'),hasG?P.gLoM||0:0);gl.uniform1f(U('uGhi'),hasG?P.gHiM||0:0);
      gl.uniform3fv(U('uLevel'),PAL.pointRelief.level);gl.uniform3fv(U('uUp'),PAL.relief.rise);gl.uniform3fv(U('uDown'),PAL.relief.sink);gl.uniform4fv(U('uGhost'),PAL.ghost);
      var tm=trees?Number(trees.value):0;
      gl.uniform1f(U('uShow'),tm>0?1:0);gl.drawArrays(gl.POINTS,0,P.n);
      // The ghosted canopy, drawn after the ground and blended over it without hiding it.
      if(tm===1){gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);gl.uniform1f(U('uShow'),2);gl.drawArrays(gl.POINTS,0,P.n);gl.depthMask(true);gl.disable(gl.BLEND);}
      for(var i2=0;i2<ls.length;i2++)gl.disableVertexAttribArray(ls[i2]);
      // A frame under each layer shown, and a post and ring on the spot the view is centred on.
      var L=[],nl=explode>0.01?layers:1;for(var q=0;q<nl;q++){var y=q*gap()*explode;L.push(-half,y,-half,half,y,-half, half,y,-half,half,y,half, half,y,half,-half,y,half, -half,y,half,-half,y,-half);}
      var fr=L.length/3,r=Math.max(2,half*0.03);L.push(0,0,0,0,tp+r*2,0);for(var a2=0;a2<32;a2++){var t0=a2/32*Math.PI*2,t1=(a2+1)/32*Math.PI*2;L.push(r*Math.cos(t0),0.2,r*Math.sin(t0),r*Math.cos(t1),0.2,r*Math.sin(t1));}
      var F=new Float32Array(L);lines(gl,g,M,F,0,fr,[0.85,0.91,1,0.35]);lines(gl,g,M,F,fr,L.length/3,[0.85,0.91,1,1]);});};
  mode.addEventListener('change',function(){legend.style.display=mode.value==='1'?'flex':'none';S.touch();});
  lay.addEventListener('click',function(){target=target?0:1;lay.textContent=target?'Stack layers':'Split layers';});
  reset.addEventListener('click',function(){S.yaw=0.6;S.pitch=0.55;S.zoom.value='1.3';ex.value='2';label();S.touch();});
  spins.push(S);return box;}

// ---- Local relief: each cell's height above or below the mean of the box around it, for a flat panel.
// Orange higher, blue lower, full colour at PAL.relief.fullM; the box is PAL.relief.radiusM each way.
// The block's overall slope is taken off first, or a box cut short at the edge reads a slope as a rise or a dip.
function relief(P){var w=P.w,h=P.h,raw=u16(P.z),n=w*h,W=w+1,sat=new Float64Array(W*(h+1)),R=PAL.relief,r=Math.max(1,Math.round(R.radiusM/P.cellM));
  var z=new Float64Array(n),hx=(w-1)/2,hy=(h-1)/2,sxz=0,syz=0,sxx=0,syy=0;
  for(var i0=0;i0<n;i0++){var yy=Math.floor(i0/w),xx=i0-yy*w,dx=xx-hx,dy=yy-hy;z[i0]=raw[i0]*0.01;sxz+=dx*z[i0];syz+=dy*z[i0];sxx+=dx*dx;syy+=dy*dy;}
  var bx=sxx?sxz/sxx:0,by=syy?syz/syy:0;
  for(var i1=0;i1<n;i1++){var y3=Math.floor(i1/w);z[i1]-=bx*(i1-y3*w-hx)+by*(y3-hy);}
  for(var y=0;y<h;y++){var row=0;for(var x=0;x<w;x++){row+=z[y*w+x];sat[(y+1)*W+x+1]=sat[y*W+x+1]+row;}}
  var rgba=new Uint8ClampedArray(n*4);
  function mix(a,b,t,k){return Math.round((a[k]+(b[k]-a[k])*t)*255);}
  for(var y2=0;y2<h;y2++){var y0=Math.max(0,y2-r),y1=Math.min(h,y2+r+1);for(var x2=0;x2<w;x2++){var x0=Math.max(0,x2-r),x1=Math.min(w,x2+r+1);
    var mean=(sat[y1*W+x1]-sat[y0*W+x1]-sat[y1*W+x0]+sat[y0*W+x0])/((y1-y0)*(x1-x0)),i=y2*w+x2;
    var t=Math.max(-1,Math.min(1,(z[i]-mean)/R.fullM)),to=t>=0?R.rise:R.sink,a=Math.abs(t);
    rgba[i*4]=mix(R.level,to,a,0);rgba[i*4+1]=mix(R.level,to,a,1);rgba[i*4+2]=mix(R.level,to,a,2);rgba[i*4+3]=255;}}
  return {w:w,h:h,rgba:rgba};}
// The panel's canvas; blank where the browser has no 2D drawing.
function reliefCanvas(c,label){var P=c.surface,R=relief(P),cv=el('canvas','relief');cv.width=R.w;cv.height=R.h;
  cv.setAttribute('role','img');cv.setAttribute('aria-label',label);
  var x=cv.getContext&&cv.getContext('2d');if(x&&x.createImageData){var im=x.createImageData(R.w,R.h);im.data.set(R.rgba);x.putImageData(im,0,0);}
  return cv;}

// ---- Both views of a pick, with the switch every screen uses.
var SHOW=[['surface','Surface'],['points','Points'],['both','Both']];
function missing(t){var b=el('div','pv');b.appendChild(el('p','missing',t));return b;}
function view(c){if(!c.surface&&!c.points)return null;
  var box=el('div','pv3'),bar=el('div','bar3'),seg=el('div','seg'),panes=el('div','panes');box.setAttribute('data-show','surface');
  bar.appendChild(el('h4','','3D from 1 m lidar'));
  SHOW.forEach(function(s){var b=el('button','',s[1]);b.type='button';b.setAttribute('data-show',s[0]);b.setAttribute('aria-pressed',s[0]==='surface'?'true':'false');
    b.addEventListener('click',function(){box.setAttribute('data-show',s[0]);var all=seg.querySelectorAll('button');for(var i=0;i<all.length;i++)all[i].setAttribute('aria-pressed',all[i]===b?'true':'false');for(var k=0;k<spins.length;k++)spins[k].dirty=true;});
    seg.appendChild(b);});
  seg.setAttribute('role','group');seg.setAttribute('aria-label','Which 3D view');bar.appendChild(seg);box.appendChild(bar);
  var a=el('div','pane surf'),b2=el('div','pane pts');
  a.appendChild(c.surface?surface3d(c):missing('The ground surface could not be read for this pick.'));
  b2.appendChild(c.points?points3d(c):missing(c.pointsPending?'Still loading the lidar points.':'The lidar points could not be read for this pick.'));
  panes.appendChild(a);panes.appendChild(b2);box.appendChild(panes);
  start();return box;}

// dt is the time since the last frame in ms, held to 100 so a page coming back from hiding does not jump.
// A view draws only while it is in the page, shown and on screen.
var last=0;
function loop(t){var dt=last?Math.min(100,Math.max(0,t-last)):16;last=t;
  if(!document.hidden)for(var i=0;i<spins.length;i++){var s=spins[i];if(s.seen&&s.box.isConnected&&s.cv.offsetParent!==null)s.tick(dt);}
  requestAnimationFrame(loop);}
function start(){if(!looping&&typeof requestAnimationFrame==='function'){looping=true;requestAnimationFrame(loop);}}
return {view:view,line:line,relief:relief,reliefCanvas:reliefCanvas};
})();
`;
