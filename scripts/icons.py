# Draws the CRM tile icons (icons/*.svg) and the preview sheet (icons/index.html).
# Drawn after the third ChatGPT set Levi liked. One rule for every icon:
# 48x48, thin deep-coral outline (W) with round ends, small coral / mint
# accents, sand for quiet details. Edit here, re-run:
#   python3 scripts/icons.py
import math, os
C, F, M, K = '#A6382E', '#F56E64', '#9ED9C0', '#FFFFFF'   # line, coral, mint, white
T = '#D9C6B8'   # sand: calendar dots, folded corner
W = 1.8         # line weight on the 48 grid
S = f'fill="none" stroke="{C}" stroke-width="{W}" stroke-linecap="round" stroke-linejoin="round"'
SO = S[len('fill="none" '):]  # the outline without its fill="none"
def fs(color):  # filled shape with the outline
    return f'fill="{color}" stroke="{C}" stroke-width="{W}" stroke-linecap="round" stroke-linejoin="round"'
def ml(w=None):
    w = w or W  # mint line
    return f'fill="none" stroke="{M}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"'

def gear(cx, cy, r_out, r_in, teeth):
    pts = []
    for i in range(teeth * 4):
        a = 2 * math.pi * i / (teeth * 4) - math.pi / 2
        r = r_out if i % 4 in (0, 1) else r_in
        pts.append(f'{cx + r * math.cos(a):.2f},{cy + r * math.sin(a):.2f}')
    return 'M' + ' L'.join(pts) + ' Z'

def arc_pt(cx, cy, r, deg):
    a = math.radians(deg)
    return cx + r * math.cos(a), cy - r * math.sin(a)

ICONS = {}
def cl(color, w=None):  # a line in an accent color
    return f'fill="none" stroke="{color}" stroke-width="{w or W}" stroke-linecap="round" stroke-linejoin="round"'

ICONS['schedule'] = f'''
<rect x="5" y="10" width="38" height="31" rx="4" {S}/>
<path d="M5 18h38M15 6v8M33 6v8" {S}/>
<g fill="{T}"><circle cx="13" cy="25" r="1.7"/><circle cx="20" cy="25" r="1.7"/><circle cx="27" cy="25" r="1.7"/><circle cx="34" cy="25" r="1.7"/>
<circle cx="13" cy="33" r="1.7"/><circle cx="20" cy="33" r="1.7"/><circle cx="27" cy="33" r="1.7"/></g>
<rect x="32" y="30.5" width="5" height="5" rx="1" fill="{F}"/>'''

ICONS['customers'] = f'''
<path d="M4 35v-1.5a7 7 0 0 1 7-7h1.5a6 6 0 0 1 3 .8" fill="none"/>
<path d="M4.5 35a7.5 7.5 0 0 1 9-7.3L13 35z" fill="{M}"/>
<path d="M43.5 35a7.5 7.5 0 0 0-9-7.3L35 35z" fill="{M}"/>
<circle cx="11.5" cy="20" r="4.2" {S}/><path d="M4 35a7.5 7.5 0 0 1 11-6.6" {S}/>
<circle cx="36.5" cy="20" r="4.2" {S}/><path d="M44 35a7.5 7.5 0 0 0-11-6.6" {S}/>
<circle cx="24" cy="15" r="5.5" fill="{K}" {SO}/>
<path d="M13.5 38v-2a10.5 10.5 0 0 1 21 0v2z" fill="{K}" {SO}/>'''

DOLLAR = 'M23.5 11.5c-.8-1.1-2-1.7-3.3-1.7-1.9 0-3.3 1-3.3 2.6 0 3.4 6.7 1.9 6.7 5.4 0 1.6-1.5 2.7-3.4 2.7-1.5 0-2.8-.7-3.5-1.8M20.2 7.8v2M20.2 20.5v2'
ICONS['quotes'] = f'''
<path d="M10 5h20l8 8v30H10z" {S}/>
<path d="M30 5v8h8z" fill="{T}" {SO}/>
<path d="{DOLLAR}" {cl(F, W + .4)}/>
<path d="M16 30h16M16 35h16" {S}/>'''

ICONS['invoices'] = f'''
<path d="M11 5h26v38l-4.3-3-4.4 3-4.3-3-4.3 3-4.4-3-4.3 3z" {S}/>
<path d="{DOLLAR}" transform="translate(3.8 3)" {cl(F, W + .4)}/>
<path d="M17 31h14" {S}/><path d="M17 35.5h9" {ml()}/>'''

ICONS['jobs'] = f'''
<rect x="8" y="9" width="32" height="34" rx="3.5" {S}/>
<path d="M18 9V7.5a2 2 0 0 1 2-2h2a2 2 0 0 1 4 0h2a2 2 0 0 1 2 2V9v2.5H18z" fill="{K}" {SO}/>
<path d="M13.5 20l2.3 2.3 4-4.3M13.5 28l2.3 2.3 4-4.3M13.5 36l2.3 2.3 4-4.3" {ml(W + .3)}/>
<path d="M24 20.5h10M24 28.5h10M24 36.5h10" {S}/>'''

ICONS['payments'] = f'''
<rect x="4" y="11" width="40" height="26" rx="3.5" {S}/>
<path d="M4.9 16h38.2v4.5H4.9z" fill="{F}"/>
<path d="M10 28.5h8" {cl(F, W + .6)}/>
<path d="M34.5 26.5a3 3 0 0 1 0 4.5M37.3 25a5.5 5.5 0 0 1 0 7.5" {S}/>'''

ICONS['reports'] = f'''
<rect x="7" y="31" width="7" height="11" rx="1" fill="{K}" {SO}/>
<rect x="19" y="25" width="7" height="17" rx="1" fill="{K}" {SO}/>
<rect x="31" y="18" width="7" height="24" rx="1" {fs(F)}/>
<path d="M6 25c9-1.5 18-6.5 28-16M28.5 8.5h5.5V14" {ml(W + .4)}/>'''

ICONS['routes'] = f'''
<path d="M5 12l12-4 14 4 12-4v28l-12 4-14-4-12 4z" fill="{K}" {SO}/>
<path d="M31 12v28l12-4V8z" fill="{M}" opacity=".7"/>
<path d="M17 8v28M31 12v28" {S}/>
<path d="M5 12l12-4 14 4 12-4v28l-12 4-14-4-12 4z" {S}/>
<path d="M10 31c3-4 6-4 9-2s6 1 8-4 5-9 10-9" fill="none" stroke="{F}" stroke-width="{W + .4}" stroke-linecap="round" stroke-dasharray="0.1 4"/>'''

ICONS['marketing'] = f'''
<path d="M12 29l3 10.5a1.8 1.8 0 0 0 3.4-1L16.5 29" fill="{F}" fill-opacity=".35" {SO}/>
<path d="M12 18l20-9v29l-20-9z" fill="{K}" {SO}/>
<path d="M12 18H8.5A3.5 3.5 0 0 0 5 21.5v4A3.5 3.5 0 0 0 8.5 29H12z" {S}/>
<path d="M37 16l4-3.5M38.5 23.5h5M37 31l4 3.5" {ml(W + .3)}/>'''

# Referrals is drawn small and scaled up 1.22, so its lines are thinned to match.
Sr = S.replace(f'stroke-width="{W}"', f'stroke-width="{W/1.22:.2f}"')
SOr = Sr[len('fill="none" '):]
ICONS['referrals'] = f'''
<g transform="translate(24 27) scale(1.22) translate(-24 -27.5)">
<path d="M4 25l6-7 5 4.5-6 7z" fill="{M}" {SOr}/>
<path d="M44 25l-6-7-5 4.5 6 7z" fill="{M}" {SOr}/>
<path d="M14.5 22.5l10.5 11c1.6 1.6 4 1.6 5.5 0l6.5-6.5" fill="{K}" {SOr}/>
<path d="M33.5 22.5l-5.5-5h-6.5l-7.5 6.8c-1.1 1-.9 2.8.5 3.4 1.8.8 3.6.3 5-1l3-2.7 9 8.5" fill="{K}" {SOr}/>
<path d="M14.5 22.5l4-4h3" {Sr}/>
<circle cx="17.5" cy="30" r="2.6" fill="{K}" {SOr}/><circle cx="21" cy="33.5" r="2.6" fill="{K}" {SOr}/>
<circle cx="24.8" cy="36.6" r="2.6" fill="{K}" {SOr}/>
</g>'''

ICONS['services'] = f'''
<path d="M24 24l19 8.5-19 8.5-19-8.5z" fill="{M}" {SO}/>
<path d="M24 16.5l19 8.5-19 8.5-19-8.5z" fill="{K}" {SO}/>
<path d="M24 7l19 8.5-19 8.5-19-8.5z" fill="{K}" {SO}/>'''

ICONS['settings'] = f'''
<path d="{gear(24, 24, 18, 13.5, 8)}" fill="{K}" {SO}/>
<circle cx="24" cy="24" r="6.5" {fs(M)}/>'''

ICONS['equipment'] = f'''
<g transform="rotate(-18 24 22)">
<rect x="4" y="13" width="40" height="7" rx="1.5" fill="{K}" {SO}/>
<path d="M5.2 17.8h37.6" {cl(M, 2.6)}/>
<path d="M22 20l-.5 22a2.5 2.5 0 0 0 5 0L26 20" fill="{K}" {SO}/>
</g>
<path d="M38 28s-2.6 3.2-2.6 4.9a2.6 2.6 0 0 0 5.2 0c0-1.7-2.6-4.9-2.6-4.9z" fill="{M}"/>'''

ICONS['team'] = f'''
<path d="M8.5 42v-2a10 10 0 0 1 10-10h11a10 10 0 0 1 10 10v2z" fill="{K}" {SO}/>
<circle cx="24" cy="19" r="7.8" fill="{K}" {SO}/>
<path d="M15.2 17a8.8 8.8 0 0 1 17.6 0z" fill="{M}" {SO}/>
<path d="M13 17h22" {S}/>'''

ICONS['goals'] = f'''
<circle cx="22" cy="27" r="16" {S}/>
<circle cx="22" cy="27" r="9.5" {cl(F, W + .9)}/>
<circle cx="22" cy="27" r="3" fill="{C}"/>
<path d="M22 27l16-16" {S}/>
<path d="M36 13l.5-6.5L40 3l-.5 6.5zM36 13l6.5-.5L46 9l-6.5.5z" fill="{M}" {SO}/>'''

cx, cy = 24, 36
a1, a2 = arc_pt(cx, cy, 13.5, 160), arc_pt(cx, cy, 13.5, 75)
t1, t2 = arc_pt(cx, cy, 14.5, 32), arc_pt(cx, cy, 11.5, 32)
ICONS['expenses'] = f'''
<path d="M8 15h30a3.5 3.5 0 0 1 3.5 3.5V38a3.5 3.5 0 0 1-3.5 3.5H10A3.5 3.5 0 0 1 6.5 38V12.5A3.5 3.5 0 0 1 10 9h22v6" {S}/>
<path d="M31 24.5h10.5v8H31a4 4 0 0 1 0-8z" fill="{K}" {SO}/>
<circle cx="31.5" cy="28.5" r="1.6" fill="{F}"/>
<path d="M12 9.2l17-3.7 1.6 3.5" {ml(W + .2)}/>'''

ICONS['dashboard'] = f'''
<path d="M5 36a19 19 0 0 1 38 0M2.5 36H8M40 36h5.5" {S}/>
<path d="M{a1[0]:.2f} {a1[1]:.2f}A13.5 13.5 0 0 1 {a2[0]:.2f} {a2[1]:.2f}" {cl(M, 3.4)}/>
<path d="M{t1[0]:.2f} {t1[1]:.2f}L{t2[0]:.2f} {t2[1]:.2f}" {cl(F, 3)}/>
<path d="M{cx} {cy}l9-10" {cl(C, W + .7)}/>
<circle cx="{cx}" cy="{cy}" r="3.2" fill="{F}" {SO}/>'''

LABELS = {'schedule': 'Schedule', 'customers': 'Customers', 'invoices': 'Invoices', 'quotes': 'Quotes',
          'jobs': 'Jobs', 'payments': 'Payments', 'reports': 'Reports', 'routes': 'Routes',
          'marketing': 'Marketing', 'referrals': 'Referrals', 'services': 'Services', 'settings': 'Settings',
          'equipment': 'Equipment', 'team': 'Team', 'goals': 'Goals', 'dashboard': 'Dashboard', 'expenses': 'Expenses'}

def svg(name, size=48):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="{size}" height="{size}">{ICONS[name].strip()}</svg>'

root = os.path.join(os.path.dirname(__file__), '..', 'icons')
for n in ICONS:
    open(os.path.join(root, n + '.svg'), 'w').write(svg(n) + '\n')
tiles = '\n'.join(f'<div class="t"><img src="{n}.svg" alt=""><div>{LABELS[n]}</div></div>' for n in ICONS)
open(os.path.join(root, 'index.html'), 'w').write(f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex, nofollow"><title>Suds Monkey — CRM icons</title>
<link href="https://fonts.googleapis.com/css2?family=Nunito:wght@800;900&display=swap" rel="stylesheet">
<style>
body {{ margin: 0; background: #FDF9F5; font-family: 'Nunito', sans-serif; color: #3d3530; padding: 24px 16px; }}
h1 {{ font-size: 18px; font-weight: 900; color: #A6382E; text-align: center; margin: 0 0 18px; }}
.g {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 14px; max-width: 820px; margin: 0 auto; }}
.t {{ background: #fff; border: 1.5px solid #E8DDD6; border-radius: 18px; padding: 22px 8px 16px; text-align: center; font-weight: 900; font-size: 15px; }}
.t img {{ width: 72px; height: 72px; display: block; margin: 0 auto 10px; }}
</style></head><body><h1>Suds Monkey CRM icons</h1><div class="g">
{tiles}
</div></body></html>
''')
print('wrote', len(ICONS), 'icons')
