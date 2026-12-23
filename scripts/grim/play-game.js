// Plays one window of Squeege Master 3000 on a virtual clock and saves every frame (60fps).
// The tool is driven by synthetic pointer events on the MOVE pad (relative, like a thumb).
const {chromium}=require('playwright');
const OUT=process.argv[2], SHOTS=process.argv[3]==='shots';
const FPS=60, DT=1000/FPS;
// From game.html (mobile portrait): glass 440x310, pad travel 118 x 89.6 client px.
const GW=660, GH=620, KX=113/640, KY=89.6/600;   // client px per glass px
(async()=>{
const b=await chromium.launch();
const ctx=await b.newContext({viewport:{width:1000,height:1800},deviceScaleFactor:2});
const pg=await ctx.newPage();
await pg.addInitScript(()=>{try{localStorage.setItem('suds_admin','1')}catch(e){}});
await pg.route(/supabase\.co/,r=>r.fulfill({status:200,contentType:'application/json',body:'[]'}));
await pg.clock.install({time:new Date('2027-01-11T15:00:00Z')});
await pg.clock.pauseAt(new Date('2027-01-11T15:00:01Z'));
await pg.goto('http://localhost:8765/game.html');
await pg.clock.runFor(1500);
await pg.addStyleTag({content:'#toast{display:none!important}'});
let REC=false; let clip=null;
await pg.evaluate(()=>{
  const m=document.createElement('div');m.id='__thumb';
  m.style.cssText='position:fixed;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;background:rgba(255,255,255,.55);border:2px solid rgba(166,56,46,.45);pointer-events:none;z-index:99999;opacity:0;transition:none';
  document.body.appendChild(m);
  const c=document.getElementById('toggleCanvas');
  window.__pad=(type,x,y)=>{const r=c.getBoundingClientRect();const X=r.left+x,Y=r.top+y;
    c.dispatchEvent(new PointerEvent(type,{pointerId:7,pointerType:'touch',isPrimary:true,clientX:X,clientY:Y,bubbles:false,cancelable:true}));
    m.style.left=X+'px';m.style.top=Y+'px';m.style.opacity=0;};
  window.__apad=(type,x,y)=>{const r=c.getBoundingClientRect();
    c.dispatchEvent(new PointerEvent(type,{pointerId:8,pointerType:'touch',isPrimary:false,clientX:r.left+x,clientY:r.top+y,bubbles:false,cancelable:true}));};
  window.__tapAt=(sel,on)=>{const r=document.querySelector(sel).getBoundingClientRect();m.style.left=(r.left+r.width/2)+'px';m.style.top=(r.top+r.height/2)+'px';m.style.opacity=on?1:0;};
});
let n=0;
async function frame(){ await pg.clock.runFor(DT); if(!REC) return; if(!SHOTS||n%20===0) await pg.screenshot({path:OUT+'f'+String(n).padStart(5,'0')+'.png',clip}); n++; }
async function hold(s){ for(let i=0;i<Math.round(s*FPS);i++) await frame(); }
// Thumb position on the pad (client px inside the canvas) and the tool's glass position.
let fx=245, fy=105, gx=GW/2, gy=GH/2;
const ease=u=>0.5-0.5*Math.cos(Math.PI*u);
async function down(){ await pg.evaluate(([x,y])=>__pad('pointerdown',x,y),[fx,fy]); }
async function up(){ await pg.evaluate(([x,y])=>__pad('pointerup',x,y),[fx,fy]); }
// Move the tool to glass point (tx,ty) over secs, eased, one pointermove per frame.
async function to(tx,ty,secs){
  const x0=gx,y0=gy,f0x=fx,f0y=fy,k=Math.max(1,Math.round(secs*FPS));
  for(let i=1;i<=k;i++){const u=ease(i/k);
    fx=f0x+(tx-x0)*KX*u; fy=f0y+(ty-y0)*KY*u;
    await pg.evaluate(([x,y])=>__pad('pointermove',x,y),[fx,fy]); await frame();}
  gx=tx;gy=ty;
}
// Lift the thumb and put it back at the pad's middle (the tool stays where it is).
async function regrip(){ await up(); await hold(0.08); fx=245; fy=105; await down(); }
async function tap(sel){ await pg.evaluate(s=>__tapAt(s,1),sel); await hold(0.25); await pg.evaluate(s=>document.querySelector(s).click(),sel); await hold(0.2); await pg.evaluate(s=>__tapAt(s,0),sel); }

const XL=102, XR=558, YT=10, YB=610, COLS=[102,254,406,558];
await hold(0.8);
await tap('#applicatorBtn');
await down();
// Suds on: up and down each column, then back across.
await to(XL,YT,0.45);
let dir=1;
for(const pass of [0,1]){
  for(const cx of (pass?[...COLS].reverse():COLS)){
    await to(cx, dir>0?YB+8:YT, 0.4); dir=-dir;
    await regrip();
  }
}
await to(558,10,0.4);
await up(); await hold(0.4);
await tap('#squeegeeBtn');
clip=await pg.evaluate(()=>{const r=document.getElementById('glassCanvas').getBoundingClientRect();return {x:r.left,y:r.top,width:r.width,height:r.height}});
// Squeegee, S method: tilt the blade, pull across, pivot at the edge and fan back,
// working down the glass; finish with a straight pull off the bottom edge.
let ax=82, ay=105, ang=0;                       // angle thumb (left half of the pad canvas)
const DEG=0.9;                                  // degrees of blade per client px on the wheel
async function adown(){ await pg.evaluate(([x,y])=>__apad('pointerdown',x,y),[ax,ay]); }
// Move the tool to (tx,ty) and the blade to angle ta together, over secs.
async function sto(tx,ty,ta,secs){
  const x0=gx,y0=gy,f0x=fx,f0y=fy,a0x=ax,ang0=ang,k=Math.max(1,Math.round(secs*FPS));
  for(let i=1;i<=k;i++){const u=ease(i/k);
    ax=a0x+(ta-ang0)/DEG*u;
    await pg.evaluate(([x,y])=>__apad('pointermove',x,y),[ax,ay]);
    fx=f0x+(tx-x0)*KX*u; fy=f0y+(ty-y0)*KY*u;
    await pg.evaluate(([x,y])=>__pad('pointermove',x,y),[fx,fy]); await frame();}
  gx=tx;gy=ty;ang=ta;
}
async function regrip2(){ await up(); await pg.evaluate(([x,y])=>__apad('pointerup',x,y),[ax,ay]);
  await hold(0.03); fx=245; fy=105; ax=82; await down(); await adown(); }
await down(); await adown();
const A=38, L=83, R=577, ROWS=[67,168,269,370,471,563];
REC=true; await hold(0.35);
await sto(102,10,0,0.25);                         // cut along the top edge, right to left
await sto(L,ROWS[0],-A,0.16);                      // tilt into the first pull
await regrip2();
for(let r=0;r<ROWS.length;r++){
  const right = r%2===0;
  await sto(right?R:L, ROWS[r], right?-A:A, r===ROWS.length-1?0.62:0.48);          // the pull across
  await regrip2();
  if(r<ROWS.length-1){
    // the turn at the edge: the blade swings over as it drops a row
    await sto(right?R:L, (ROWS[r]+ROWS[r+1])/2, 0, 0.11);
    await sto(right?R:L, ROWS[r+1], right?A:-A, 0.11);
    await regrip2();
  }
}
// finish low: straighten the blade while it drops to the bottom edge (never rising),
// then a slow, easing pull off the glass right there on the left
await sto(L+30, GH-22, 0, 0.45); await regrip2();
await sto(L+30, GH+6, 0, 0.9);                   // and straight off the bottom, on the left
await up();
await hold(1.6);
console.log('game frames',n,(n/FPS).toFixed(1)+'s');
await b.close();})();
