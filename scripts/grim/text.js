// Renders the quote block and the tagline (and emoji) as matching transparent PNGs.
const {chromium}=require('playwright');
const [,,jsonArg,outDir]=process.argv; const J=JSON.parse(jsonArg);
const esc=s=>String(s||'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const qs=J.quote.length>72?50:58;
(async()=>{const b=await chromium.launch();const pg=await b.newPage({viewport:{width:1080,height:520}});
await pg.setContent(`<html><head><link href="https://fonts.googleapis.com/css2?family=Nunito:ital,wght@0,900;1,800&display=block" rel="stylesheet"><style>
body{margin:0;background:transparent;text-align:center;color:#A6382E}
.q{font:italic 800 ${qs}px/1.18 Nunito;padding:0 90px;text-wrap:balance}.cr{font:900 32px Nunito;letter-spacing:2px;margin-top:10px;text-transform:uppercase}
.t{font:italic 800 38px/1.25 Nunito;color:#7C7268;margin-top:20px;padding:0 110px;text-wrap:balance}.e{font-family:'Noto Color Emoji';font-style:normal}
.hide{visibility:hidden}</style></head><body><div class="q">&ldquo;${esc(J.quote)}&rdquo;</div><div class="cr">&mdash; ${esc(J.author)}</div><div class="t"><span class="tt">${esc(J.tagline)}</span>${J.emoji?` <span class="e">${esc(J.emoji)}</span>`:''}</div></body></html>`);
await pg.evaluate(()=>Promise.all([document.fonts.load('900 40px Nunito'),document.fonts.load('italic 800 40px Nunito')]));await pg.waitForTimeout(300);
// largest size (58 down to 44) that keeps the quote to two lines inside the glass
await pg.evaluate(()=>{const q=document.querySelector('.q');for(const z of [58,54,50,46,44]){q.style.fontSize=z+'px';if(q.getBoundingClientRect().height<=z*1.18*2+4)break}});
const shot=async(f,hide)=>{await pg.evaluate(h=>document.querySelectorAll('.q,.cr,.tt,.e').forEach(x=>x.classList.toggle('hide',h.some(s=>x.matches(s)))),hide);await pg.screenshot({path:outDir+'/'+f,omitBackground:true});};
await shot('quote.png',['.tt','.e']); await shot('tag.png',['.q','.cr','.e']); if(J.emoji) await shot('emo.png',['.q','.cr','.tt']);
// the company name over the glass, white on the coral
const p2=await b.newPage({viewport:{width:1080,height:240}});
await p2.setContent(`<html><head><link href="https://fonts.googleapis.com/css2?family=Anton&family=Nunito:ital,wght@0,900;1,800&family=Pacifico&display=block" rel="stylesheet"><style>
body{margin:0;background:transparent;text-align:center;color:#fff}.n{font:italic 96px/1 Anton;letter-spacing:.04em;margin-top:30px}.s{font:900 34px Nunito;letter-spacing:.22em;margin-top:14px;position:relative;left:.11em}.g{font:60px/1.3 Pacifico;margin-top:10px}.w{font:italic 800 30px Nunito;margin-top:12px;opacity:.9}</style></head>
<body><div class="n">SUDS MONKEY</div><div class="s">WINDOW CLEANING</div><div class="w">When service evolves</div></body></html>`);
await p2.evaluate(()=>Promise.all([document.fonts.load('96px Anton'),document.fonts.load('900 34px Nunito'),document.fonts.load('60px Pacifico'),document.fonts.load('italic 800 30px Nunito')]));await p2.waitForTimeout(300);
await p2.screenshot({path:outDir+'/brand.png',omitBackground:true});
// the series name, written on the glass itself
await p2.setViewportSize({width:1080,height:130});
await p2.evaluate(()=>{document.body.innerHTML='<div class="g" style="color:#A6382E;opacity:.85;margin-top:8px">Grim &amp; Sudsy</div>'});await p2.waitForTimeout(200);
await p2.screenshot({path:outDir+'/grim.png',omitBackground:true});
await b.close();})();
