import numpy as np, cv2, json, sys, math
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
CFG={
 "bayo":dict(m="white"),
 "bfly":dict(m="grab",rect=(90,40,400,450)),
 "kara":dict(m="white"),
 "shotgun":dict(m="white"),
 "deagle":dict(m="grab",rect=(25,40,575,330)),
 "p350":dict(m="grab",rect=(18,8,200,160)),
 "usp":dict(m="white"),
 "mac":dict(m="dark"),
 "mp7":dict(m="white"),
 "smg":dict(m="white"),
 "sniper2":dict(m="grab",rect=(4,8,326,140)),
 "sniper":dict(m="white"),
 "fal":dict(m="white"),
 "m4":dict(m="white"),
}
def largest(m):
    lab,k=ndi.label(m)
    if k==0:return m
    s=ndi.sum(m,lab,range(1,k+1));return lab==(np.argmax(s)+1)
def seg(name,a):
    c=CFG[name];h,w=a.shape[:2]
    if c["m"]=="white":
        sat=a.max(-1)-a.min(-1)
        m=((765-a.sum(-1))>48)|(sat>28)
        bg=(a.sum(-1)>700)&(sat<25)
    elif c["m"]=="dark":
        m=(a.mean(-1)<150)
        bg=a.mean(-1)>190
    else:
        gm=np.zeros((h,w),np.uint8);x0,y0,x1,y1=c["rect"]
        bgd=np.zeros((1,65),np.float64);fgd=np.zeros((1,65),np.float64)
        cv2.grabCut(a.astype(np.uint8)[:,:,::-1].copy(),gm,(x0,y0,x1-x0,y1-y0),bgd,fgd,8,cv2.GC_INIT_WITH_RECT)
        m=(gm==1)|(gm==3);bg=~m
    m=ndi.binary_closing(m,iterations=2);m=ndi.binary_opening(m,iterations=1);m=largest(m)
    full=ndi.binary_fill_holes(m);holes=full&~m;hl,hk=ndi.label(holes)
    for i in range(1,hk+1):
        hh=hl==i
        if hh.sum()>max(30,0.002*m.sum()) and bg[hh].mean()>0.6:continue
        m|=hh
    return m
def angle(m):
    e=cv2.Canny((m*255).astype(np.uint8),50,150)
    L=max(m.shape)
    ls=cv2.HoughLinesP(e,1,np.pi/360,40,minLineLength=int(L*0.22),maxLineGap=6)
    if ls is None:return 0.0
    ls=np.asarray(ls).reshape(-1,4)
    best=max(ls,key=lambda l:math.hypot(l[2]-l[0],l[3]-l[1]))
    x0,y0,x1,y1=best;return math.degrees(math.atan2(y1-y0,x1-x0))
if __name__=="__main__":
    out={}
    for n in CFG:
        a=np.asarray(Image.open(f"/tmp/ref2/{n}.jpg").convert("RGB")).astype(np.float32)
        m=seg(n,a);ang=angle(m)
        if ang>90:ang-=180
        if ang<-90:ang+=180
        out[n]=ang
        Image.fromarray((m*255).astype(np.uint8)).save(f"/tmp/ref2/{n}_mask.png")
        print(n,round(ang,1),m.sum())
    json.dump(out,open("/tmp/ref2/angles.json","w"))
