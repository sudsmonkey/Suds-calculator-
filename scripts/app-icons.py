# Draws the home screen icons in app-icons/ (run from the repo root: python3 scripts/app-icons.py).
# Writes app-icons/src-*.png (512px) and preview.png; the pages use the -180/-512 copies.
from PIL import Image, ImageDraw, ImageFont
import math
S=4  # supersample
N=512*S
CORAL=(245,110,100); DEEP=(166,56,46); MINT=(158,217,192); CREAM=(253,249,245); WHITE=(255,255,255); INK=(58,42,38)
logo=Image.open('logo.png').convert('RGBA')
face=logo.crop((280,90,905,640))
# mask = darkness of pixel vs white
px=face.load(); m=Image.new('L',face.size,0); mp=m.load()
for y in range(face.size[1]):
  for x in range(face.size[0]):
    r,g,b,a=px[x,y]
    v=int((255-min(g,b))*a/255*255/ (255-100)) if a else 0
    mp[x,y]=max(0,min(255,v))
def tile(bg,fg,badge=None,scale=0.70,dy=0):
  im=Image.new('RGB',(N,N),bg)
  if badge: badge(im); return im.resize((512,512),Image.LANCZOS)
  w=int(N*scale); h=int(w*m.size[1]/m.size[0])
  mm=m.resize((w,h),Image.LANCZOS)
  im.paste(Image.new('RGB',(w,h),fg),((N-w)//2,(N-h)//2+dy),mm)
  if badge: badge(im)
  return im.resize((512,512),Image.LANCZOS)
def circle(d,cx,cy,r,fill,outline=None,w=0):
  d.ellipse((cx-r,cy-r,cx+r,cy+r),fill=fill,outline=outline,width=w)
BX,BY,BR=N//2,N//2,int(N*.40)
def badge_base(im,col,ring):
  return ImageDraw.Draw(im)
def gear(bgc,col,ring):
  def f(im):
    d=badge_base(im,bgc,ring); r1,r2=BR*.62,BR*.80
    for k in range(8):
      a=k*math.pi/4; ca,sa=math.cos(a),math.sin(a); t=BR*.16
      pts=[(BX+ca*r1-sa*t,BY+sa*r1+ca*t),(BX+ca*r2-sa*t,BY+sa*r2+ca*t),(BX+ca*r2+sa*t,BY+sa*r2-ca*t),(BX+ca*r1+sa*t,BY+sa*r1-ca*t)]
      d.polygon(pts,fill=col)
    circle(d,BX,BY,r1,col); circle(d,BX,BY,BR*.28,bgc)
  return f
def squeegee(bgc,col,ring):
  def f(im):
    d=ImageDraw.Draw(im); u=BR
    # handle, angled up-right from blade centre
    hx,hy=BX+u*.05,BY-u*.12
    ang=math.radians(-58); L=u*.95; t=u*.11
    ex,ey=hx+math.cos(ang)*L,hy+math.sin(ang)*L
    nx,ny=-math.sin(ang)*t,math.cos(ang)*t
    d.polygon([(hx+nx,hy+ny),(ex+nx,ey+ny),(ex-nx,ey-ny),(hx-nx,hy-ny)],fill=col)
    circle(d,ex,ey,t,col)
    # channel
    d.rounded_rectangle((BX-u*.80,BY-u*.22,BX+u*.80,BY+u*.02),radius=int(u*.07),fill=col)
    # rubber blade
    d.rounded_rectangle((BX-u*.86,BY+u*.08,BX+u*.86,BY+u*.17),radius=int(u*.045),fill=col)
    # water drips
    for x0,y0 in [(-.5,.42),(.1,.52),(.55,.40)]:
      cx,cy=BX+u*x0,BY+u*y0; r=u*.07
      circle(d,cx,cy,r,col); d.polygon([(cx-r*.95,cy-r*.3),(cx+r*.95,cy-r*.3),(cx,cy-r*2.2)],fill=col)
  return f
def bars(bgc,col,ring):
  def f(im):
    d=badge_base(im,bgc,ring); u=BR
    for i,hh in enumerate([.45,.75,1.05]):
      x=BX-u*.55+i*u*.40
      d.rounded_rectangle((x,BY+u*.52-u*hh,x+u*.28,BY+u*.52),radius=int(u*.06),fill=col)
  return f
def pad(bgc,col,ring):
  def f(im):
    d=badge_base(im,bgc,ring); u=BR
    d.rounded_rectangle((BX-u*.70,BY-u*.36,BX+u*.70,BY+u*.40),radius=int(u*.36),fill=col)
    d.rectangle((BX-u*.45,BY-u*.06,BX-u*.15,BY+u*.06),fill=bgc); d.rectangle((BX-u*.36,BY-u*.15,BX-u*.24,BY+u*.15),fill=bgc)
    circle(d,BX+u*.30,BY-u*.08,u*.09,bgc); circle(d,BX+u*.46,BY+u*.08,u*.09,bgc)
  return f
icons=[
 ('Home','home',tile(CORAL,WHITE)),
 ('Admin','admin',tile(DEEP,WHITE,gear(DEEP,WHITE,DEEP))),
 ('Pro Portal','portal',tile(MINT,DEEP,squeegee(MINT,DEEP,MINT))),
 ('CRM','crm',tile(CREAM,CORAL,bars(CREAM,CORAL,CREAM))),
 ('Squeege Master','game',tile(INK,MINT,pad(CORAL,MINT,INK))),
]
for _,k,im in icons: im.save(f'app-icons/src-{k}.png')
# preview sheet: iPhone-like rounded tiles on a wallpaper
W,H=1180,520; sheet=Image.new('RGB',(W,H),(36,38,46)); d=ImageDraw.Draw(sheet)
f=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',22)
t=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',30)
d.text((W//2,50),'Home screen icon ideas',font=t,fill=WHITE,anchor='mm')
sz=180; gap=(W-5*sz)//6
for i,(lab,k,im) in enumerate(icons):
  x=gap+i*(sz+gap); y=130
  mask=Image.new('L',(sz*4,sz*4),0); ImageDraw.Draw(mask).rounded_rectangle((0,0,sz*4-1,sz*4-1),radius=int(sz*4*.225),fill=255)
  sheet.paste(im.resize((sz,sz),Image.LANCZOS),(x,y),mask.resize((sz,sz),Image.LANCZOS))
  d.text((x+sz//2,y+sz+30),lab,font=f,fill=WHITE,anchor='mm')
  # small real-size version
  s2=60; sheet.paste(im.resize((s2,s2),Image.LANCZOS),(x+(sz-s2)//2,y+sz+70),mask.resize((s2,s2),Image.LANCZOS))
sheet.save('app-icons/src-preview.png')
# Android "maskable" copy of the pro portal icon (portal.webmanifest): Android crops
# icons to a circle or squircle, so the symbol is shrunk into the middle 70%.
def maskable(im,bg,k):
  out=Image.new('RGB',(512,512),bg); s=int(512*.70)
  out.paste(im.resize((s,s),Image.LANCZOS),((512-s)//2,(512-s)//2))
  out.save(f'app-icons/{k}-maskable-512.png')
maskable(icons[2][2],MINT,'portal')

# Browser-tab icon (favicon): just the monkey face, coral, on a clear background.
# favicon.ico at the root (16/32/48) plus app-icons/favicon-32.png and -192.png.
def face_only():
  # every shape inside the face outline (eyes, nose, smile) stays; the bubbles outside go
  w,h=m.size; mp=m.load(); seen=[[False]*w for _ in range(h)]; comps=[]
  for y0 in range(h):
    for x0 in range(w):
      if seen[y0][x0] or mp[x0,y0]<60: continue
      st=[(x0,y0)]; seen[y0][x0]=True; comp=[]
      while st:
        x,y=st.pop(); comp.append((x,y))
        for nx,ny in ((x+1,y),(x-1,y),(x,y+1),(x,y-1)):
          if 0<=nx<w and 0<=ny<h and not seen[ny][nx] and mp[nx,ny]>=60: seen[ny][nx]=True; st.append((nx,ny))
      comps.append(comp)
  big=max(comps,key=len); bx=[p[0] for p in big]; by=[p[1] for p in big]
  x1,x2,y1,y2=min(bx),max(bx),min(by),max(by)
  rows={}
  for x,y in big: lo,hi=rows.get(y,(x,x)); rows[y]=(min(lo,x),max(hi,x))
  keep=Image.new('L',m.size,0); kp=keep.load()
  for c in comps:
    cx=sum(p[0] for p in c)/len(c); cy=int(sum(p[1] for p in c)/len(c))
    if c is big or (cy in rows and rows[cy][0]<cx<rows[cy][1]):
      for x,y in c: kp[x,y]=255
  from PIL import ImageFilter
  keep=keep.filter(ImageFilter.MaxFilter(5))   # keep each shape's soft edge
  out=Image.composite(m,Image.new('L',m.size,0),keep)
  return out.crop((x1-3,y1-3,x2+4,y2+4))
FACE=face_only()
def favicon(size):
  fm=FACE; side=max(fm.size); pad=int(side*.04)
  sq=Image.new('L',(side+2*pad,side+2*pad),0); sq.paste(fm,((side+2*pad-fm.size[0])//2,(side+2*pad-fm.size[1])//2))
  out=Image.new('RGBA',sq.size,CORAL+(0,)); out.putalpha(sq)
  return out.resize((size,size),Image.LANCZOS)
favicon(32).save('app-icons/favicon-32.png'); favicon(192).save('app-icons/favicon-192.png')
favicon(48).save('favicon.ico',sizes=[(16,16),(32,32),(48,48)])
