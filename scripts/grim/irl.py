# Add IRL: a finished Grim & Sudsy video, then a real-life clip straight after
# it, as one new video (1080x1920, 60fps, H.264 + AAC, under 31 MB).
#
#   python3 scripts/grim/irl.py teaser.mp4 clip.mp4 out.mp4
#
# The clip keeps its own sound; the teaser part is silent. A near-9:16 clip
# fills the frame, any other shape sits whole over a blurred copy of itself.
# HDR phone clips are brought back to normal colour.
import json, subprocess, sys

W, H, FPS, LIMIT = 1080, 1920, 60, 31e6

def probe(f):
    p = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', f],
                                  check=True, capture_output=True, text=True).stdout)
    v = next(s for s in p['streams'] if s['codec_type'] == 'video')
    rot = next((abs(int(d['rotation'])) for d in v.get('side_data_list', []) if 'rotation' in d), 0)
    w, h = (v['height'], v['width']) if rot % 180 == 90 else (v['width'], v['height'])
    return {'w': w, 'h': h, 'secs': float(p['format']['duration']), 'trc': v.get('color_transfer', ''),
            'audio': any(s['codec_type'] == 'audio' for s in p['streams'])}

def main():
    teaser, clip, out = sys.argv[1:4]
    t, c = probe(teaser), probe(clip)
    sdr = ('zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,'
           'zscale=t=bt709:m=bt709:r=tv,format=yuv420p,') if c['trc'] in ('arib-std-b67', 'smpte2084') else ''
    base = f'[1:v:0]{sdr}setpts=PTS-STARTPTS'
    end = f'setsar=1,fps={FPS},format=yuv420p,settb=AVTB'
    if abs(c['w'] / c['h'] - W / H) < 0.04:
        v = f'{base},scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},{end}[b];'
    else:
        v = (f'{base},split[p][q];[p]scale={W//4}:{H//4}:force_original_aspect_ratio=increase,crop={W//4}:{H//4},'
             f'gblur=sigma=12,eq=brightness=-0.08,scale={W}:{H}[bg];'
             f'[q]scale={W}:{H}:force_original_aspect_ratio=decrease:force_divisible_by=2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,{end}[b];')
    quiet = 'anullsrc=r=48000:cl=stereo'
    a = f'{quiet},atrim=0:{t["secs"]},asetpts=PTS-STARTPTS[sa];'
    a += (f'[1:a:0]aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,apad,atrim=0:{c["secs"]},asetpts=PTS-STARTPTS[sb];'
          if c['audio'] else f'{quiet},atrim=0:{c["secs"]},asetpts=PTS-STARTPTS[sb];')
    rate = int(min(12e6, LIMIT * 8 * 0.9 / (t['secs'] + c['secs']) - 160e3))
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', teaser, '-i', clip, '-filter_complex',
        f'[0:v:0]setpts=PTS-STARTPTS,scale={W}:{H},{end}[a];' + v + a + '[a][sa][b][sb]concat=n=2:v=1:a=1[v][s]',
        '-map', '[v]', '-map', '[s]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19',
        '-maxrate', str(rate), '-bufsize', str(rate), '-pix_fmt', 'yuv420p',
        '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
        '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out], check=True)
    r = probe(out)
    assert abs(r['secs'] - t['secs'] - c['secs']) < 0.5, (r, t, c)
    print('ok', out, r)

if __name__ == '__main__':
    main()
