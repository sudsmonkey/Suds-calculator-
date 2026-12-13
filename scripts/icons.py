# Draws the CRM tile icons (icons/*.svg) and the preview sheet (icons/index.html).
# One rule for every icon: 48x48, deep-coral outline at 2.5px with round ends,
# plus flat coral and/or mint fills behind the outline. Edit here, re-run:
#   python3 scripts/icons.py
import math, os
C, F, M, K = '#A6382E', '#F56E64', '#9ED9C0', '#FDF9F5'   # line, coral, mint, cream
S = f'fill="none" stroke="{C}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"'
SO = S[len('fill="none" '):]  # the outline without its fill="none"
def fs(color):  # filled shape with the outline
    return f'fill="{color}" stroke="{C}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"'
def ml(w=2.5):  # mint line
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
ICONS['schedule'] = f'''
<path d="M8 20V15a4 4 0 0 1 4-4h24a4 4 0 0 1 4 4v5z" fill="{F}"/>
<rect x="8" y="11" width="32" height="30" rx="4" {S}/>
<path d="M8 20h32M16 7v7M32 7v7" {S}/>
<g fill="{C}"><circle cx="16" cy="27" r="1.6"/><circle cx="24" cy="27" r="1.6"/><circle cx="32" cy="27" r="1.6"/>
<circle cx="16" cy="34" r="1.6"/><circle cx="24" cy="34" r="1.6"/></g>
<rect x="29" y="31" width="6" height="6" rx="1.5" fill="{M}"/>'''

ICONS['customers'] = f'''
<circle cx="12" cy="19" r="4" fill="{M}"/><path d="M4 36a8 8 0 0 1 14-5.3V36z" fill="{M}"/>
<circle cx="36" cy="19" r="4" fill="{M}"/><path d="M44 36a8 8 0 0 0-14-5.3V36z" fill="{M}"/>
<circle cx="24" cy="16" r="5.5" {S}/>
<path d="M13 39v-1a11 11 0 0 1 22 0v1z" {fs(F)}/>'''

DOLLAR = 'M27.5 14.5c-.9-1.3-2.3-2-3.8-2-2.1 0-3.7 1.2-3.7 2.9 0 3.9 7.6 2.2 7.6 6.2 0 1.8-1.7 3.1-3.9 3.1-1.7 0-3.1-.8-3.9-2.1M23.8 10v2.5M23.8 24.7v2.5'
ICONS['invoices'] = f'''
<path d="M12 6h24v36l-4-3-4 3-4-3-4 3-4-3-4 3z" {S}/>
<path d="{DOLLAR}" fill="none" stroke="{F}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M17 32h14" {ml()}/>'''

ICONS['quotes'] = f'''
<path d="M12 6h17l7 7v29H12z" {S}/><path d="M29 6v7h7" {S}/>
<path d="M17 20h12M17 26h8" {S}/><path d="M17 32h6" {ml()}/>
<path d="M28.5 40.5l1-4.5 9-9 3.5 3.5-9 9z" {fs(F)}/>'''

ICONS['jobs'] = f'''
<rect x="10" y="9" width="28" height="33" rx="4" {S}/>
<rect x="18" y="6" width="12" height="6" rx="2" {fs(F)}/>
<path d="M15.5 21l2.5 2.5 4-4.5M15.5 29l2.5 2.5 4-4.5M15.5 37l2.5 2.5 4-4.5" {ml()}/>
<path d="M26 21.5h7M26 29.5h7M26 37.5h7" {S}/>'''

ICONS['payments'] = f'''
<path d="M6 17h36v6H6z" fill="{F}"/>
<rect x="6" y="12" width="36" height="25" rx="4" {S}/>
<path d="M6 17.5h36M6 22.5h36" {S}/>
<rect x="11" y="27.5" width="8" height="5" rx="1.5" fill="{M}"/>
<path d="M27 30h10" {S}/>'''

ICONS['reports'] = f'''
<rect x="9" y="30" width="7" height="11" rx="1.5" {fs(F)}/>
<rect x="20.5" y="24" width="7" height="17" rx="1.5" {fs(F)}/>
<rect x="32" y="18" width="7" height="23" rx="1.5" {fs(F)}/>
<path d="M7 22l9-7 7 3 14-10M31 8h6v6" {ml()}/>'''

ICONS['routes'] = f'''
<path d="M6 16l11-4 14 4 11-4v24l-11 4-14-4-11 4z" fill="{K}" stroke="{C}" stroke-width="2.5" stroke-linejoin="round"/>
<path d="M17 12v24M31 16v24" {S}/>
<path d="M10 31c4 0 5-5 9-5s4 3 8 1 4-5 4-7" fill="none" stroke="{M}" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="0.1 4.5"/>
<path d="M31 4a6 6 0 0 1 6 6c0 4.5-6 10-6 10s-6-5.5-6-10a6 6 0 0 1 6-6z" {fs(F)}/>
<circle cx="31" cy="10" r="2" fill="{K}"/>'''

ICONS['marketing'] = f'''
<path d="M14 19l16-9v28l-16-9z" {fs(F)}/>
<path d="M14 19H9a3 3 0 0 0-3 3v4a3 3 0 0 0 3 3h5z" {S}/>
<path d="M11 29l2.5 9h4.5l-1.5-9" {S}/>
<path d="M36 17l4-2.5M37 24h5M36 31l4 2.5" {ml()}/>'''

ICONS['referrals'] = f'''
<path d="M26 30a8 8 0 0 0 8 8l6 3-1-5a8 8 0 0 0-5-11" fill="{M}"/>
<path d="M24 8c8.8 0 16 5.8 16 13s-7.2 13-16 13c-1.6 0-3.1-.2-4.6-.5L11 37l1.5-6.5C9.1 28.2 8 24.8 8 21 8 13.8 15.2 8 24 8z" fill="{K}" {SO}/>
<path d="M24 28s-7-4.2-7-8.6a3.6 3.6 0 0 1 7-1.4 3.6 3.6 0 0 1 7 1.4C31 23.8 24 28 24 28z" {fs(F)}/>'''

ICONS['services'] = f'''
<path d="M24 22l16 8-16 8-16-8z" {fs(M)}/>
<path d="M24 15l16 8-16 8-16-8z" {fs(F)}/>
<path d="M24 8l16 8-16 8-16-8z" {fs(K)}/>'''

ICONS['settings'] = f'''
<path d="{gear(24, 24, 17, 12.5, 8)}" fill="{K}" {SO}/>
<circle cx="24" cy="24" r="5.5" {fs(M)}/>'''

ICONS['equipment'] = f'''
<g transform="rotate(-25 24 24)">
<rect x="7" y="10" width="34" height="7" rx="2" {fs(M)}/>
<path d="M9 17h30" fill="none" stroke="{C}" stroke-width="2.5" stroke-linecap="round"/>
<rect x="21.5" y="17" width="5" height="24" rx="2.5" {fs(F)}/>
</g>
<path d="M11 31s-3.5 4.3-3.5 6.5a3.5 3.5 0 0 0 7 0C14.5 35.3 11 31 11 31z" {fs(M)}/>'''

ICONS['team'] = f'''
<path d="M11 41v-2a13 13 0 0 1 26 0v2z" {fs(M)}/>
<circle cx="24" cy="21" r="6.5" fill="{K}" {SO}/>
<path d="M17.5 18.5a6.5 6.5 0 0 1 13 0z" {fs(F)}/>
<path d="M16.5 18.5h18" {S}/>'''

ICONS['goals'] = f'''
<circle cx="22" cy="26" r="15" {S}/>
<circle cx="22" cy="26" r="9" {fs(F)}/>
<circle cx="22" cy="26" r="3.5" fill="{K}" {SO}/>
<path d="M22 26l15-15" {S}/>
<path d="M37 11l1.2-5.2 4-.6-.6 4-5.2 1.2z" {fs(M)}/>'''

# Dashboard / runway gauge: mint band on the "good" end, coral needle.
a1, a2 = arc_pt(24, 33, 12, 60), arc_pt(24, 33, 12, 15)
ticks = ''.join(f'M{arc_pt(24,33,17,d)[0]:.2f} {arc_pt(24,33,17,d)[1]:.2f}L{arc_pt(24,33,14.5,d)[0]:.2f} {arc_pt(24,33,14.5,d)[1]:.2f}' for d in (150, 120, 90))
ICONS['dashboard'] = f'''
<path d="M6 33a18 18 0 0 1 36 0" {S}/>
<path d="M{a1[0]:.2f} {a1[1]:.2f}A12 12 0 0 1 {a2[0]:.2f} {a2[1]:.2f}" fill="none" stroke="{M}" stroke-width="4" stroke-linecap="round"/>
<path d="{ticks}" {S}/>
<path d="M24 33l8-11" fill="none" stroke="{C}" stroke-width="3" stroke-linecap="round"/>
<circle cx="24" cy="33" r="3.5" {fs(F)}/>
<path d="M6 40h36" {S}/>'''

LABELS = {'schedule': 'Schedule', 'customers': 'Customers', 'invoices': 'Invoices', 'quotes': 'Quotes',
          'jobs': 'Jobs', 'payments': 'Payments', 'reports': 'Reports', 'routes': 'Routes',
          'marketing': 'Marketing', 'referrals': 'Referrals', 'services': 'Services', 'settings': 'Settings',
          'equipment': 'Equipment', 'team': 'Team', 'goals': 'Goals', 'dashboard': 'Dashboard'}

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
.t img {{ width: 64px; height: 64px; display: block; margin: 0 auto 10px; }}
</style></head><body><h1>Suds Monkey CRM icons</h1><div class="g">
{tiles}
</div></body></html>
''')
print('wrote', len(ICONS), 'icons')
