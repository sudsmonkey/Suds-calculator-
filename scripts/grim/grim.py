# Grim & Sudsy story video (1080x1920, 60fps): the game's squeegee already in
# motion under the company name, then the quote on the clean glass,
# then the tagline (and emoji) under it, smaller and grey.
#
#   python3 scripts/grim/grim.py '{"quote": "...", "author": "Nietzsche",
#                                  "tagline": "...", "emoji": "🤷"}' out.mp4
#
# Needs ffmpeg, Pillow and Playwright (text.js renders the words with the
# Nunito web font and Noto Color Emoji). squeegee.mp4 is the game played
# automatically (S method), cut to the glass: play-game.js records it (needs the
# site served on localhost:8765; frames → ffmpeg -vf scale=1000:939 -crf 12 -pix_fmt yuv444p).
import json, math, os, subprocess, sys, tempfile
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
W, H, FPS = 1080, 1920, 60
CORAL, FRAME = (245, 110, 100), (166, 56, 46)
GW, GH = 1000, 939                      # glass on the canvas
GY = (H - GH) // 2 - 60                 # glass top (430); bottom is GY + GH
SKIP = 90                               # start 1.5 s in, squeegee already moving
HOLD = 6.3                              # still glass after the game's frames; the quote lands right after the squeegee stops (5.1 s in)
# (file, seconds before the end it fades in)
TIMES = {'quote': 7.9, 'tag': 4.6, 'emo': 3.5}

def smooth(u):
    u = max(0.0, min(1.0, u)); return 0.5 - 0.5 * math.cos(math.pi * u)

def game_frames():
    p = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', os.path.join(HERE, 'squeegee.mp4'),
                          '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
    n = GW * GH * 3
    while True:
        b = p.stdout.read(n)
        if len(b) < n: break
        yield Image.frombytes('RGB', (GW, GH), b)
    p.wait()

def main():
    J = json.loads(sys.argv[1]); out = os.path.abspath(sys.argv[2])
    tmp = tempfile.mkdtemp()
    subprocess.run(['node', os.path.join(HERE, 'text.js'), sys.argv[1], tmp], check=True)
    layers = {}
    for k in ('quote', 'tag', 'emo'):
        f = os.path.join(tmp, k + '.png')
        if os.path.exists(f): layers[k] = Image.open(f).convert('RGBA')
    bottom = max(im.getbbox()[3] for im in layers.values())
    y_text = GY + GH - 150 - bottom             # last line sits in the lower part of the glass, not on its edge
    place = {k: y_text for k in layers}
    brand = Image.open(os.path.join(tmp, 'brand.png')).convert('RGBA')
    series = Image.open(os.path.join(tmp, 'grim.png')).convert('RGBA')

    frames = list(game_frames())[SKIP:]
    total = len(frames) + int(HOLD * FPS)
    gmask = Image.new('L', (GW, GH), 0)
    ImageDraw.Draw(gmask).rounded_rectangle([0, 0, GW - 1, GH - 1], radius=26, fill=255)
    fmask = Image.new('L', (GW + 36, GH + 36), 0)
    ImageDraw.Draw(fmask).rounded_rectangle([0, 0, GW + 35, GH + 35], radius=40, fill=255)

    ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
        '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
        '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], stdin=subprocess.PIPE)
    g = None
    for i in range(total):
        if i < len(frames): g = frames[i]
        can = Image.new('RGB', (W, H), CORAL)
        fr = Image.new('RGB', (GW + 36, GH + 36), FRAME); fr.paste(g, (18, 18), gmask)
        can.paste(fr, ((W - GW - 36) // 2, GY - 18), fmask)
        can.paste(brand, (0, 150), brand); can.paste(series, (0, GY + 34), series)
        left = (total - i) / FPS
        for k, im in layers.items():
            when = TIMES[k]
            if left < when:
                a = smooth((when - left) / 0.5)
                l = im.copy(); l.putalpha(im.getchannel('A').point(lambda v: int(v * a)))
                can.paste(l, (0, place[k]), l)
        ff.stdin.write(can.tobytes())
    ff.stdin.close(); ff.wait()
    subprocess.run(['ffmpeg', '-v', 'error', '-i', out, '-f', 'null', '-'], check=True)
    print('ok', out)

if __name__ == "__main__":
    main()
