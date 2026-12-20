# Build part masks for the renderer from a reference photo: segment the gun, split it into parts with
# region rules, add groove lines from real edges and a micro-detail height map (stipple, serrations).
import numpy as np, json, os, sys, cv2
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
W,H,MX,MY,CY=1200,540,48,42,276

def poly(shape,pts):
    im=Image.new('L',(shape[1],shape[0]),0);ImageDraw.Draw(im).polygon(pts,fill=255);return np.asarray(im)>0

def gunmask(a,kind,openings=()):
    r,g,b=a[...,0],a[...,1],a[...,2]
    if kind=='white':
        m=(255*3-a.sum(-1))>45;bg=a.sum(-1)>705
    else:
        m=a.mean(-1)<105;bg=(a.mean(-1)>140)|((r>135)&(r-b>40)&(a.mean(-1)>105))
    m=ndi.binary_closing(m,iterations=3);m=ndi.binary_opening(m,iterations=2)
    lab,k=ndi.label(m);sizes=ndi.sum(m,lab,range(1,k+1));m=lab==(np.argmax(sizes)+1)
    m=ndi.binary_fill_holes(m)
    # re-open the real openings (trigger guard) where the background shows through
    for pts in openings:
        o=poly(m.shape,pts)&bg
        o=ndi.binary_opening(o,iterations=1);o=ndi.binary_closing(o,iterations=2)
        m&=~o
    return m

def edges(a,region,minlen=14,lo=40,hi=110):
    g=cv2.cvtColor(a.astype(np.uint8),cv2.COLOR_RGB2GRAY)
    g=cv2.resize(g,None,fx=2,fy=2,interpolation=cv2.INTER_CUBIC);g=cv2.bilateralFilter(g,7,40,7)
    e=cv2.Canny(g,lo,hi)>0
    e=cv2.resize(e.astype(np.uint8),(a.shape[1],a.shape[0]),interpolation=cv2.INTER_AREA)>0
    e&=ndi.binary_erosion(region,iterations=3)
    lab,k=ndi.label(e,structure=np.ones((3,3)))
    if k:
        s=ndi.sum(e,lab,range(1,k+1));keep=np.zeros(k+1,bool);keep[1:]=s>=minlen;e=keep[lab]
    return e

def to_canvas(arr,bb,sc,ox,oy,blur=1.0):
    x0,y0,x1,y1=bb
    M=np.float32([[sc,0,ox-x0*sc],[0,sc,oy-y0*sc]])
    f=ndi.gaussian_filter(arr.astype(np.float32),blur) if blur else arr.astype(np.float32)
    return cv2.warpAffine(f,M,(W,H),flags=cv2.INTER_CUBIC)

def build(name,photo,kind,partfn,detailfn,openings=()):
    a=np.asarray(Image.open(photo).convert('RGB').transpose(Image.FLIP_LEFT_RIGHT)).astype(np.float32)
    m=gunmask(a,kind,openings)
    ys,xs=np.where(m);bb=(xs.min(),ys.min(),xs.max()+1,ys.max()+1)
    sc=min((W-2*MX)/(bb[2]-bb[0]),(H-2*MY)/(bb[3]-bb[1]))
    ox=(W-(bb[2]-bb[0])*sc)/2;oy=CY-(bb[3]-bb[1])*sc/2
    parts=partfn(a,m)            # list of (type, mask) in draw order
    grooves,detail=detailfn(a,m,parts)
    d=os.path.join(os.path.dirname(os.path.abspath(__file__)),"traced",name);os.makedirs(d,exist_ok=True)
    for f in os.listdir(d):os.remove(os.path.join(d,f))
    meta=[]
    for i,(t,pm) in enumerate(parts):
        c=np.clip(to_canvas(pm,bb,sc,ox,oy),0,1)
        c=np.clip((c-0.5)*6+0.5,0,1)  # crisp but anti-aliased edge
        fn="%02d_%s.png"%(i,t);Image.fromarray((c*255).astype(np.uint8)).convert('RGBA').save(os.path.join(d,fn))
        im=Image.open(os.path.join(d,fn));al=Image.fromarray((c*255).astype(np.uint8));im.putalpha(al);im.save(os.path.join(d,fn))
        meta.append([t,fn])
    g=np.clip(to_canvas(grooves,bb,sc,ox,oy,0.5)*1.6,0,1)
    gi=Image.new('RGBA',(W,H));gi.putalpha(Image.fromarray((g*255).astype(np.uint8)));gi.save(os.path.join(d,"90_k.png"));meta.append(['k',"90_k.png"])
    if detail is not None:
        dt=to_canvas(detail,bb,sc,ox,oy,0)
        np.save(os.path.join(d,"detail.npy"),dt.astype(np.float32))
    json.dump({"parts":meta,"sc":sc},open(os.path.join(d,"meta.json"),"w"))
    print(name,"bb",bb,"scale",round(sc,3),"parts",len(parts))

# ---------------- AK (white background) ----------------
def ak_parts(a,m):
    r,g,b=a[...,0],a[...,1],a[...,2]
    wood=m&(r>g+18)&(r>b+35)
    wood=ndi.binary_opening(wood,iterations=1);wood=ndi.binary_closing(wood,iterations=2)&m
    metal=m&~wood
    Y,X=np.mgrid[0:m.shape[0],0:m.shape[1]]
    P=[]
    P.append(('b',wood&(X<190)))                                  # stock
    P.append(('b',metal&(X>=268)&(X<380)&(Y>=214)))              # magazine
    P.append(('n',metal&(X>=210)&(X<282)&(Y>=214)))              # trigger guard + trigger
    P.append(('b',wood&(X>=170)&(X<235)&(Y>=212)))               # pistol grip
    P.append(('b',metal&(X>=176)&(X<366)&(Y<214)&(Y>=187)))      # lower receiver
    P.append(('b',metal&(X>=176)&(X<350)&(Y<187)))               # dust cover
    P.append(('n',metal&(X>=350)&(X<390)&(Y<187)))               # rear sight block
    P.append(('b',wood&(X>=340)))                                 # handguard
    P.append(('n',metal&(X>=366)&(Y>=187)|(metal&(X>=390)&(Y>=176))))   # barrel, slots, front
    P.append(('n',metal&(X>=390)&(Y<176)))                       # gas tube, front sight
    used=np.zeros_like(m);out=[]
    for t,pm in P:
        pm=pm&~used;used|=pm;out.append((t,pm))
    rest=m&~used
    if rest.sum()>0:out.append(('n',rest))
    return out
def ak_detail(a,m,parts):
    reg=np.zeros_like(m)
    for i in (1,4,5):reg|=parts[i][1]
    e=edges(a,reg,28,70,170)
    return e,None

# ---------------- Glock (wood table) ----------------
def gl_parts(a,m):
    Y,X=np.mgrid[0:m.shape[0],0:m.shape[1]]
    sh=m.shape
    guard_open=poly(sh,[(236,126),(345,126),(345,194),(236,194)])
    P=[]
    P.append(('d',m&(Y>=318)&(X<190)))                            # magazine base plate
    P.append(('b',m&(Y>=78)&~guard_open))                         # frame
    P.append(('n',m&guard_open))                                  # trigger
    P.append(('b',m&(Y<78)&(Y>=22)))                             # slide
    P.append(('n',m&(Y<22)))                                      # sights
    used=np.zeros_like(m);out=[]
    for t,pm in P:
        pm=pm&~used;used|=pm;out.append((t,pm))
    return out
def gl_detail(a,m,parts):
    sh=m.shape
    text=poly(sh,[(250,34),(485,34),(485,68),(250,68)])
    stip=poly(sh,[(100,168),(182,168),(182,300),(52,300)])
    reg=(parts[1][1]|parts[3][1])&~text&~stip
    e=edges(a,reg,34,70,170)
    dl=Image.new('L',(sh[1],sh[0]),0);dd=ImageDraw.Draw(dl)
    dd.line([(400,104),(505,104)],fill=255,width=2);dd.line([(400,112),(505,112)],fill=255,width=2)   # accessory rail
    dd.rounded_rectangle([(168,82),(206,92)],radius=4,outline=255,width=2)                       # slide stop
    dd.line([(292,86),(304,112)],fill=255,width=2)                                                # takedown lever
    dd.ellipse([(262,102),(274,114)],outline=255,width=2);dd.ellipse([(250,82),(260,92)],outline=255,width=2)  # pins
    dd.line([(56,79),(515,79)],fill=255,width=2)                                                  # slide / frame line
    dd.line([(60,314),(176,314)],fill=255,width=2)                                                # magazine seam
    e=e|(np.asarray(dl)>0)&m
    # rear slide serrations (clean vertical grooves)
    Y,X=np.mgrid[0:sh[0],0:sh[1]]
    ser=np.zeros(sh,bool)
    for x in range(78,166,12):ser|=(np.abs(X-x)<=1)&(Y>=27)&(Y<=73)
    e=(e&~poly(sh,[(70,24),(170,24),(170,76),(70,76)]))|(ser&m)
    # stipple texture as a height detail map
    r=np.random.default_rng(5);n=r.random(sh).astype(np.float32)
    n=ndi.gaussian_filter(n,0.7);n=(n-n.mean())/n.std()
    det=np.where(ndi.binary_erosion(stip&m,iterations=2),n*0.9,0)
    return e,det

build("akr","/tmp/ref/ak.jpg","white",ak_parts,ak_detail,[[(226,210),(272,210),(272,238),(226,238)]])
build("g22","/tmp/ref/glock.jpg","dark",gl_parts,gl_detail,[[(236,124),(346,124),(346,196),(236,196)]])
