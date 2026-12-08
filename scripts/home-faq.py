# Builds the collapsible FAQ block on index.html from faq.html's content.
# Re-runnable: replaces everything between the HOME-FAQ markers.
import re

import os
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..') + '/'
faq = open(R + 'faq.html').read()
idx = open(R + 'index.html').read()


def between(s, a, b):
    i = s.index(a) + len(a)
    return s[i:s.index(b, i)]


steps = between(faq, '<ol class="steps">', '</ol>').strip()
tiers = between(faq, '<ul class="tiers">', '</ul>').strip()
peace = between(faq, '<div class="peace">', '\n  </div>\n\n  <h2 id="faq">').strip()
assert peace.endswith('</div>'); peace = peace[:-len('</div>')].strip()

groups = re.findall(r'<section class="faq-group" id="([^"]+)"><h3>([^<]+)</h3>\n(.*?)</section>', faq, re.S)
assert len(groups) == 5, len(groups)

# 'What to expect' starts open on the home page; the rest start closed.
OPEN_BY_DEFAULT = {'expect'}

def group(title, inner, gid):
    attr = ' open' if gid in OPEN_BY_DEFAULT else ''
    return (f'      <details class="hf-group" id="home-faq-{gid}"{attr}>\n'
            f'        <summary>{title}</summary>\n'
            f'        <div class="hf-body">\n{inner}\n        </div>\n'
            f'      </details>\n')

def qas(html):
    return '\n'.join('          ' + l.replace('class="qa"', 'class="hf-qa"') for l in html.strip().split('\n'))

blocks = group('What to expect', f'          <ol class="hf-steps">\n          {steps}\n          </ol>', 'expect')
blocks += group('How you can help',
                f'          <ul class="hf-tiers">\n          {tiers}\n          </ul>\n          <div class="hf-peace">{peace}</div>', 'help')
total = 0
for gid, title, inner in groups:
    n = inner.count('<details')
    total += n
    blocks += group(f'{title} <span class="hf-count">{n}</span>', qas(inner), gid)

html = f'''<!-- HOME-FAQ:START (generated from faq.html; keep in sync) -->
<section class="home-faq" id="faq">
  <div class="wrap">
    <div class="section">
      <div class="section-tag">Questions</div>
      <div class="section-heading">FAQ</div>
      <p class="section-sub">How your clean works, start to finish. Tap a topic to open it.</p>
{blocks}      <a class="hf-more" href="faq.html">See the full FAQ &rarr;</a>
    </div>
  </div>
</section>
<!-- HOME-FAQ:END -->
'''

css = '''/* HOME-FAQ:CSS:START -- collapsible FAQ before the truck band; content from faq.html */
.home-faq { background: var(--cream); position: relative; z-index: 45; } /* rides over the pinned barrel */
.home-faq .section { max-width: 640px; margin: 0 auto; }
.hf-group { background: var(--white); border: 1.5px solid var(--border); border-radius: 16px; margin-bottom: 10px; }
.hf-group > summary { list-style: none; cursor: pointer; padding: 16px 50px 16px 18px; position: relative; font-family: 'Nunito', sans-serif; font-weight: 900; font-size: 17px; color: var(--dark); }
.hf-group > summary::-webkit-details-marker, .hf-qa > summary::-webkit-details-marker { display: none; }
.hf-group > summary::after, .hf-qa > summary::after { content: '+'; position: absolute; right: 14px; top: 50%; transform: translateY(-50%); width: 24px; height: 24px; border-radius: 50%; background: #FDF0EF; color: var(--orange); font: 900 18px/24px 'Nunito', sans-serif; text-align: center; }
.hf-group[open] > summary::after, .hf-qa[open] > summary::after { content: '\\2212'; background: var(--mint); color: #1F5C46; }
.hf-group > summary:focus-visible, .hf-qa > summary:focus-visible { outline: 2px solid var(--orange); outline-offset: 2px; border-radius: 16px; }
.hf-count { display: inline-block; margin-left: 6px; font-size: 12px; font-weight: 800; color: var(--mid); background: #F5EDE4; border-radius: 50px; padding: 1px 8px; vertical-align: 2px; }
.hf-body { padding: 0 14px 14px; font-size: 14px; color: var(--ink); line-height: 1.6; }
.hf-body a { color: var(--orange); font-weight: 700; }
.hf-qa { border-top: 1px solid #F5EDE4; }
.hf-qa > summary { list-style: none; cursor: pointer; padding: 13px 40px 13px 4px; position: relative; font-family: 'Nunito', sans-serif; font-weight: 800; font-size: 15px; color: var(--dark); line-height: 1.35; }
.hf-qa > summary::after { right: 2px; width: 22px; height: 22px; font-size: 16px; line-height: 22px; }
.hf-qa p { padding: 0 4px 14px; }
.hf-steps { list-style: none; counter-reset: hfstep; padding: 2px 0 0; }
.hf-steps li { counter-increment: hfstep; position: relative; padding: 0 0 12px 38px; }
.hf-steps li::before { content: counter(hfstep); position: absolute; left: 0; top: 0; width: 26px; height: 26px; border-radius: 50%; background: var(--mint); color: #1F5C46; font: 900 13px/26px 'Nunito', sans-serif; text-align: center; }
.hf-tiers { list-style: none; display: grid; gap: 8px; }
.hf-tiers li { padding: 10px 12px; border-radius: 12px; background: #F3FBF7; border: 1.5px solid #D3ECE1; }
.hf-tiers b { display: block; font-family: 'Nunito', sans-serif; font-weight: 900; color: #2A7A5A; }
.hf-peace { margin-top: 12px; color: var(--mid); }
.hf-peace b { color: var(--ink); }
.hf-peace ul { margin: 4px 0 0 18px; }
.hf-more { display: inline-block; margin-top: 8px; font-family: 'Nunito', sans-serif; font-weight: 900; font-size: 15px; color: var(--orange); text-decoration: none; }
/* HOME-FAQ:CSS:END */
'''

def put(s, start, end, new, anchor_before):
    if start in s:
        a = s.index(start); b = s.index(end) + len(end) + 1
        return s[:a] + new + s[b:]
    i = s.index(anchor_before)
    return s[:i] + new + s[i:]

idx = put(idx, '/* HOME-FAQ:CSS:START', '/* HOME-FAQ:CSS:END */', css, '/* ── Layout ──')
idx = put(idx, '<!-- HOME-FAQ:START', '<!-- HOME-FAQ:END -->', html + '\n', '<!-- Photo band separating the service sections')
open(R + 'index.html', 'w').write(idx)
print('ok', total, 'questions')
