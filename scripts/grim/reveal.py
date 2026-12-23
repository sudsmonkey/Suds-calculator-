# Squeegee-reveal teaser (1080x1920, 60fps): same frame as the Grim & Sudsy
# videos, but the words sit under the dirt and show only where the squeegee
# has cleaned, so the squeegee itself uncovers them.
#
#   python3 scripts/grim/reveal.py '{"big": ["HAPPY", "NEW YEAR"],
#       "line1": "No monkey business in 2027.", "line2": "But it\'s all monkey business.",
#       "line3": "Let\'s go 🎉🥳"}' out.mp4
# The big words stand upright (only the logo above slants). The squeegee
# uncovers them and line1 (coral) together; line2 (grey) comes in word by word
# after it stops, then line3 (coral) under it.
#
# No "Grim & Sudsy" on the glass: teasers aren't part of that series.
# Uses text.js for the brand, and squeegee.mp4 for the cleaning.
import json, os, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageChops, ImageDraw, ImageFilter
import grim  # noqa: E402  (constants and helpers; grim.main() is not run on import)

HERE = grim.HERE
W, H, FPS, GW, GH, GY = grim.W, grim.H, grim.FPS, grim.GW, grim.GH, grim.GY
START = 30           # nearly all dirty at the start, so the whole reveal is seen
LINE2 = 6.5          # seconds in: line2's first word (the squeegee stops at 5.8)
STEP, FADE = 0.11, 0.32  # line2's words flow in left to right, each starting before the last is done
LINE3 = 0.55         # line3 lands this long after line2's last word
END = 3.0            # everything stays up this long

WORDS_JS = r"""
const {chromium}=require('playwright');const [,,a,outDir]=process.argv;const J=JSON.parse(a);
const esc=s=>String(s||'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1000,height:939}});
await p.setContent(`<html><head><link href="https://fonts.googleapis.com/css2?family=Anton&family=Nunito:ital,wght@1,800&display=block" rel="stylesheet"><style>
body{margin:0;height:939px;position:relative;background:transparent;text-align:center;color:#A6382E}
.big{position:absolute;left:0;right:0;top:${J.bigTop||232}px;font:140px/1 Anton;letter-spacing:.02em}
.l1{position:absolute;left:0;right:0;top:${J.l1Top||540}px;font:italic 800 40px/1.2 Nunito;padding:0 180px}
.l2{position:absolute;left:0;right:0;top:${J.l2Top||604}px;font:italic 800 34px/1.25 Nunito;color:#7C7268;padding:0 200px}
.l3{position:absolute;left:0;right:0;top:${J.l3Top||664}px;font:italic 800 46px/1.2 Nunito;padding:0 180px}
.e{font-family:'Noto Color Emoji';font-style:normal;font-size:.92em;letter-spacing:.06em}.hide{visibility:hidden}</style></head>
<body><div class="big">${J.big.map(esc).join('<br>')}</div><div class="l1">${esc(J.line1)}</div><div class="l2">${String(J.line2||'').split(/\s+/).filter(Boolean).map((w,i)=>`<span class="w" id="w${i}">${esc(w)}</span>`).join(' ')}</div><div class="l3">${esc(J.line3).replace(/(?:\p{Extended_Pictographic}|\uFE0F|\u200D)+/gu,m=>`<span class="e">${m}</span>`)}</div></body></html>`);
await p.evaluate(()=>Promise.all([document.fonts.load('170px Anton'),document.fonts.load('italic 800 40px Nunito')]));await p.waitForTimeout(300);
for(const k of ['big','l1','l3',...await p.evaluate(()=>[...document.querySelectorAll('.w')].map(x=>x.id))]){await p.evaluate(k=>document.querySelectorAll('.big,.l1,.l3,.w').forEach(x=>x.classList.toggle('hide',x.id!==k&&!x.classList.contains(k))),k);
 await p.screenshot({path:outDir+'/'+k+'.png',omitBackground:true});}
await b.close();})();
"""

def main():
    J = json.loads(sys.argv[1]); out = os.path.abspath(sys.argv[2])
    tmp = tempfile.mkdtemp()
    js = os.path.join(tmp, 'words.js'); open(js, 'w').write(WORDS_JS)
    subprocess.run(['node', js, sys.argv[1], tmp], check=True, cwd=HERE)
    subprocess.run(['node', os.path.join(HERE, 'text.js'),
                    json.dumps({'quote': 'x', 'author': 'x', 'tagline': 'x'}), tmp], check=True)
    words = Image.open(os.path.join(tmp, 'big.png')).convert('RGBA')
    words.alpha_composite(Image.open(os.path.join(tmp, 'l1.png')).convert('RGBA'))   # line1 is under the dirt too
    n = len(J.get('line2', '').split())
    at = [(f'w{k}', LINE2 + k * STEP) for k in range(n)]
    if J.get('line3'): at.append(('l3', (at[-1][1] if at else LINE2) + LINE3))
    lines = [(Image.open(os.path.join(tmp, k + '.png')).convert('RGBA'), t) for k, t in at]
    brand = Image.open(os.path.join(tmp, 'brand.png')).convert('RGBA')

    frames = list(grim.game_frames())[START:]
    clean = frames[-1]
    total = max(len(frames), int(((at[-1][1] if at else LINE2) + END) * FPS))
    gmask = Image.new('L', (GW, GH), 0)
    ImageDraw.Draw(gmask).rounded_rectangle([0, 0, GW - 1, GH - 1], radius=26, fill=255)
    fmask = Image.new('L', (GW + 36, GH + 36), 0)
    ImageDraw.Draw(fmask).rounded_rectangle([0, 0, GW + 35, GH + 35], radius=40, fill=255)

    # the clean glass with the monkey face painted out of the mint circle (centre 500,468, r 374)
    blank = clean.copy()
    big = Image.new('L', (GW * 4, GH * 4), 0)
    ImageDraw.Draw(big).ellipse([(500 - 372) * 4, (468 - 372) * 4, (500 + 372) * 4, (468 + 372) * 4], fill=255)
    blank.paste(Image.new('RGB', (GW, GH), (215, 225, 217)), (0, 0), big.resize((GW, GH), Image.LANCZOS))
    target = blank.copy(); target.paste(words, (0, 0), words)

    ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
        '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
        '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], stdin=subprocess.PIPE)
    def dirt(f):
        d = ImageChops.difference(f, clean).convert('L').filter(ImageFilter.BoxBlur(6))
        return (d.point(lambda v: 255 if v < 3 else 0).filter(ImageFilter.MinFilter(9)),
                d.point(lambda v: 255 if v < 12 else 0))
    pool = ThreadPoolExecutor(os.cpu_count())
    g = seen = None
    settled = max([len(frames)] + [int((t + FADE) * FPS) + 2 for _, t in lines])   # nothing moves after this
    for i in range(total):
        if i > settled:
            ff.stdin.write(raw); continue
        if i < len(frames): g = frames[i]
        # cleaned = this frame already matches the clean glass (dirt is a faint tint, so average first)
        if i < len(frames):
            if i % 32 == 0: batch = list(pool.map(dirt, frames[i:i + 32]))
            m, near = batch[i % 32]
            seen = m if seen is None else ImageChops.lighter(seen, m)      # once cleaned, it stays clean
            m = ImageChops.multiply(seen, near)                            # the squeegee itself stays on top
            still = Image.composite(target, g, m.filter(ImageFilter.GaussianBlur(3)))
        glass = still.copy()
        for im, t in lines:
            if i / FPS > t:
                a = grim.smooth((i / FPS - t) / FADE)
                l = im.copy(); l.putalpha(im.getchannel('A').point(lambda v: int(v * a)))
                glass.paste(l, (0, 0), l)
        can = Image.new('RGB', (W, H), grim.CORAL)
        fr = Image.new('RGB', (GW + 36, GH + 36), grim.FRAME); fr.paste(glass, (18, 18), gmask)
        can.paste(fr, ((W - GW - 36) // 2, GY - 18), fmask)
        can.paste(brand, (0, 150), brand)
        raw = can.tobytes(); ff.stdin.write(raw)
    ff.stdin.close(); ff.wait()
    subprocess.run(['ffmpeg', '-v', 'error', '-i', out, '-f', 'null', '-'], check=True)
    print('ok', out)

if __name__ == '__main__':
    main()
