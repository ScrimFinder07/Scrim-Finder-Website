# Glove pair silhouette from the reference photo; the five glove models differ by their overlays.
import numpy as np, cv2, json, os, math
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
W,H,MX,MY,CY=1200,540,48,42,276
a=np.asarray(Image.open('/tmp/ref3/gloves.jpg').convert('RGB')).astype(np.float32)
sat=a.max(-1)-a.min(-1);m=((765-a.sum(-1))>40)|(sat>28)
m=ndi.binary_closing(m,iterations=2);m=ndi.binary_opening(m,iterations=1);m=ndi.binary_fill_holes(m)
lab,k=ndi.label(m);s=ndi.sum(m,lab,range(1,k+1));m=lab==(np.argmax(s)+1)
ys,xs=np.where(m);bx0,by0,bx1,by1=xs.min(),ys.min(),xs.max()+1,ys.max()+1
sc=min((W-2*MX)/(bx1-bx0),(H-2*MY)/(by1-by0));ox=(W-(bx1-bx0)*sc)/2-bx0*sc;oy=CY-(by1-by0)*sc/2-by0*sc
A=np.float32([[sc,0,ox],[0,sc,oy]])
def P(p):return (p[0]*sc+ox,p[1]*sc+oy)
def warp(x):return cv2.warpAffine(ndi.gaussian_filter(x.astype(np.float32),0.8),A,(W,H),flags=cv2.INTER_LINEAR)
M=warp(m)>0.5
def poly(pts):
    im=Image.new('L',(W,H),0);ImageDraw.Draw(im).polygon([P(p) for p in pts],fill=255);return np.asarray(im)>0
def lines(segs,w,dash=None):
    im=Image.new('L',(W,H),0);d=ImageDraw.Draw(im)
    for sg in segs:
        q=[P(p) for p in sg]
        if dash:
            for i in range(len(q)-1):
                (x0,y0),(x1,y1)=q[i],q[i+1];L=math.hypot(x1-x0,y1-y0);n=int(L/dash)
                for j in range(0,n,2):
                    t0=j/n;t1=min(1,(j+1)/n);d.line([(x0+(x1-x0)*t0,y0+(y1-y0)*t0),(x0+(x1-x0)*t1,y0+(y1-y0)*t1)],fill=255,width=w)
        else:d.line(q,fill=255,width=w,joint='curve')
    return np.asarray(im)>0
def ellipse(c,rx,ry,ang):
    im=Image.new('L',(W,H),0);cx,cy=P(c);t=np.linspace(0,2*np.pi,40);ca,sa=math.cos(math.radians(ang)),math.sin(math.radians(ang))
    pts=[(cx+rx*sc*math.cos(v)*ca-ry*sc*math.sin(v)*sa,cy+rx*sc*math.cos(v)*sa+ry*sc*math.sin(v)*ca) for v in t]
    ImageDraw.Draw(im).polygon(pts,fill=255);return np.asarray(im)>0
X,Y=np.meshgrid(np.arange(W),np.arange(H))
# boundary between the front glove (left) and the glove behind it
def lineY(xp):return (70+0.815*(xp-200))
Xo=(X-ox)/sc;Yo=(Y-oy)/sc
back=M&(((Yo<lineY(Xo))&(Xo>205))|(Xo>418))
strap=poly([(222,42),(250,28),(296,40),(292,62),(284,80),(242,84),(226,72)])&M
buckle=poly([(237,45),(263,45),(263,73),(237,73)])&~poly([(242,51),(258,51),(258,67),(242,67)])&M
cuff=poly([(10,40),(60,20),(98,25),(80,80),(62,150),(45,170),(12,150)])&M&~back
front=M&~back&~cuff
fingers=[[(265,323),(212,258)],[(317,306),(260,232)],[(304,228),(248,184)],[(437,191),(383,158)],[(416,125),(368,108)]]
seams=[[(98,27),(80,82),(62,150),(46,168)],[(218,78),(260,112),(300,145),(340,178),(380,210),(402,228)]]
stitch=[[(104,34),(86,86),(68,152)],[(120,60),(200,98),(240,140)],[(70,196),(150,236),(220,300)]]
KN=[(205,281),(236,252),(255,214),(262,176)]   # finger bases on the front glove (pinky..index)
TIPS=[(250,334),(322,348),(362,314),(410,244)]
DIR=(0.72,0.69)
def build(name,typ):
    parts=[('b',back),('d',strap),('m',buckle),('b',cuff),('b',front)]
    G=lines(fingers,4)|lines(seams,3)|lines(stitch,2,dash=5)
    det=np.zeros((H,W),np.float32)
    r=np.random.default_rng(4);grain=ndi.gaussian_filter(r.random((H,W)).astype(np.float32),1.2);grain=(grain-grain.mean())/grain.std()
    det+=grain*0.25*M
    if typ=="sport":
        dots=np.zeros((H,W),bool)
        for i in range(6):
            for j in range(4):
                cx=120+i*16+j*10;cy=120+i*12-j*14+j*28
                dots|=ellipse((cx+j*6,cy+ j*4),2.6,2.6,0)
        dots&=front
        det-=ndi.gaussian_filter(dots.astype(np.float32),1.0)*3.5
        parts.append(('d',poly([(14,96),(70,86),(64,112),(16,124)])&cuff))   # velcro tab
    if typ=="racer":
        pl=np.zeros((H,W),bool)
        for c in KN:pl|=ellipse(c,15,10,44)
        for c in KN:pl|=ellipse((c[0]+DIR[0]*42,c[1]+DIR[1]*42),11,8,44)
        parts.append(('d',pl&front))
        parts.append(('d',poly([(12,118),(66,104),(60,124),(14,138)])&cuff))
    if typ=="moto":
        shell=poly([(118,106),(196,118),(246,160),(262,226),(236,284),(178,280),(124,226),(104,160)])&front
        parts.append(('d',shell))
        pl=np.zeros((H,W),bool)
        for c in KN:pl|=ellipse((c[0]+DIR[0]*10,c[1]+DIR[1]*10),14,10,44)
        for c in KN:pl|=ellipse((c[0]+DIR[0]*48,c[1]+DIR[1]*48),11,8,44)
        parts.append(('d',pl&front))
        riv=np.zeros((H,W),bool)
        for c in [(136,140),(150,214),(226,268),(240,170)]:riv|=ellipse(c,3.2,3.2,0)
        parts.append(('m',riv&front))
        G|=lines([[(150,140),(220,180)],[(140,180),(230,236)],[(150,220),(214,262)]],2)
    if typ=="wrap":
        wl=[]
        for t in range(-6,18):
            cx=60+t*14*0.72;cy=110+t*14*0.69
            wl.append([(cx-60*0.69,cy+60*0.72),(cx+60*0.69,cy-60*0.72)])
        G|=lines(wl,3)&(front|cuff)
        parts.append(('d',poly([(10,40),(60,20),(98,25),(80,80),(62,150),(45,170),(12,150)])&cuff&~lines(wl,3)))
    if typ=="hydra":
        hx=(X*0+0).astype(np.float32)
        p0=X/16.0;p1=Y/16.0;rx,ry=1.0,1.7320508
        ax=np.mod(p0,rx)-rx/2;ay=np.mod(p1,ry)-ry/2;bx=np.mod(p0-rx/2,rx)-rx/2;by=np.mod(p1-ry/2,ry)-ry/2
        use=(ax*ax+ay*ay)<(bx*bx+by*by);gx=np.where(use,ax,bx);gy=np.where(use,ay,by)
        e=0.5-np.maximum(np.abs(gx)*0.5+np.abs(gy)*0.866,np.abs(gx))
        sca=(1-np.clip(e/0.08,0,1))*(front|cuff|back)
        det-=sca*1.6
        cl=np.zeros((H,W),bool)
        for tx,ty in TIPS:
            b0=(tx-DIR[0]*6-DIR[1]*7,ty-DIR[1]*6+DIR[0]*7);b1=(tx-DIR[0]*6+DIR[1]*7,ty-DIR[1]*6-DIR[0]*7);tp=(tx+DIR[0]*22,ty+DIR[1]*22)
            cl|=poly([b0,tp,b1])
        parts.append(('m',cl))
        parts.append(('d',poly([(20,112),(84,96),(80,116),(22,134)])&(cuff|front)))
        parts.append(('m',poly([(44,104),(58,100),(60,124),(46,128)])))
    d=f"/tmp/r/masks/{name}";os.makedirs(d,exist_ok=True)
    for f in os.listdir(d):os.remove(os.path.join(d,f))
    meta=[];prev=np.zeros((H,W),bool)
    mf=warp(m)
    for i,(t,pm) in enumerate(parts[::-1]):
        pm=pm&~prev
        if pm.sum()<15:continue
        prev|=pm
    prev=np.zeros((H,W),bool);order=[]
    # draw order: later entries on top
    cover_top=np.zeros((H,W),bool);final=[]
    for t,pm in reversed(parts):
        pm2=pm&~cover_top;cover_top|=pm;final.append((t,pm2))
    final=final[::-1]
    for i,(t,pm) in enumerate(final):
        if pm.sum()<15:continue
        a_=ndi.gaussian_filter(pm.astype(np.float32),0.7);a_=np.clip((a_-0.5)*3+0.5,0,1)
        im=Image.new('RGBA',(W,H));im.putalpha(Image.fromarray((a_*255).astype(np.uint8)));fn="%02d_%s.png"%(i,t);im.save(os.path.join(d,fn));meta.append([t,fn])
    gi=Image.new('RGBA',(W,H));gi.putalpha(Image.fromarray((ndi.gaussian_filter((G&M).astype(np.float32),0.6)*255).astype(np.uint8)));gi.save(os.path.join(d,"90_k.png"));meta.append(['k','90_k.png'])
    np.save(os.path.join(d,"detail.npy"),det.astype(np.float32))
    json.dump({"parts":meta},open(os.path.join(d,"meta.json"),"w"))
    print(name,len(meta))
for nm,tp in [("gsport","sport"),("gracer","racer"),("gmoto","moto"),("gwrap","wrap"),("ghydra","hydra")]:build(nm,tp)
