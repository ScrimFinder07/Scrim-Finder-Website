# Turn the normalised reference photos into renderer part masks (silhouette from the photo, parts by shape).
import numpy as np, cv2, json, os, sys
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from skimage.segmentation import watershed
from skimage.morphology import h_maxima, disk
W,H,MX,MY,CY=1200,540,48,42,276
EDGES={"shotgun":(60,150,30),"mac":(60,150,30),"smg":(60,150,30),"fal":(60,150,30),"m4":(60,150,30),"sniper":(40,120,20)}
PISTOL={"deagle","p350","usp"}
KNIFE={"bayo","bfly","kara","dag","tanto","kunai"}

def canvas(n):
    im=np.asarray(Image.open(f"/tmp/ref2/n_{n}.png").convert("RGB")).astype(np.float32)
    m=np.asarray(Image.open(f"/tmp/ref2/n_{n}_m.png")).astype(np.float32)/255
    h,w=m.shape;sc=min((W-2*MX)/w,(H-2*MY)/h);ox=(W-w*sc)/2;oy=CY-h*sc/2
    M=np.float32([[sc,0,ox],[0,sc,oy]])
    I=cv2.warpAffine(im,M,(W,H),flags=cv2.INTER_AREA,borderValue=(255,255,255))
    mm=cv2.warpAffine(ndi.gaussian_filter(m,1.0/max(sc,0.3)),M,(W,H),flags=cv2.INTER_LINEAR)
    return I,mm

def grooves(I,M,n):
    lo,hi,ml=EDGES[n]
    g=cv2.cvtColor(I.astype(np.uint8),cv2.COLOR_RGB2GRAY);g=cv2.bilateralFilter(g,7,40,7)
    e=cv2.Canny(g,lo,hi)>0
    e&=ndi.binary_erosion(M,iterations=4)
    lab,k=ndi.label(e,structure=np.ones((3,3)))
    if k:
        s=ndi.sum(e,lab,range(1,k+1));keep=np.zeros(k+1,bool);keep[1:]=s>=ml;e=keep[lab]
    return ndi.binary_dilation(e,iterations=1)

def ws_split(body,h=7,minarea=1800):
    D=ndi.distance_transform_edt(body)
    mk=h_maxima(ndi.gaussian_filter(D,2),h)
    mk,_=ndi.label(mk)
    L=watershed(-D,mk,mask=body)
    # merge small segments into their largest neighbour
    for _ in range(3):
        ids,cnt=np.unique(L[L>0],return_counts=True)
        for i,c in zip(ids,cnt):
            if c<minarea:
                seg=L==i;ring=ndi.binary_dilation(seg,iterations=2)&~seg&(L>0)
                if ring.any():
                    v,cc=np.unique(L[ring],return_counts=True);L[seg]=v[np.argmax(cc)]
    return L

def gun_parts(n,I,M):
    thin=M&~ndi.binary_opening(M,structure=disk(9))
    lab,k=ndi.label(thin)
    if k:
        s=ndi.sum(thin,lab,range(1,k+1));small=np.zeros(k+1,bool);small[1:]=s<40;thin&=~small[lab]
    body=M&~thin
    extra=[]
    if n=="sniper":
        green=(I[...,1]>I[...,0]+18)&(I[...,1]>I[...,2]+10)
        green=ndi.binary_opening(green,iterations=2)
        extra=[('n',body&~green)];body=body&green
    if n=="sniper2":
        pass
    parts=[]
    if n in PISTOL:
        rows=body.sum(1);mx=rows.max();top=np.where(rows>0.78*mx)[0]
        ys=top.min();ye=ys
        while ye+1<H and rows[ye+1]>0.78*mx:ye+=1
        slide=body.copy();slide[ye+1:]=False;rest=body&~slide
        L=ws_split(rest)
        for i in np.unique(L[L>0]):parts.append(('b',L==i))
        parts.append(('b',slide))
    else:
        L=ws_split(body)
        ids,cnt=np.unique(L[L>0],return_counts=True)
        for i in ids[np.argsort(cnt)]:parts.append(('b',L==i))
    return [('n',thin)]+extra+parts

def knife_parts(n,I,M):
    cols=M.sum(0);xs=np.where(cols>0)[0];x0,x1=xs.min(),xs.max();Wd=x1-x0
    X=np.arange(W)[None,:].repeat(H,0)
    if n=="bayo":
        rng=(X>=x0+0.22*Wd)&(X<=x0+0.5*Wd)
        sub=cols.copy();sub[(np.arange(W)<x0+0.22*Wd)|(np.arange(W)>x0+0.5*Wd)]=0;xg=int(np.argmax(sub));wg=int(0.018*Wd)
        return [('d',M&(X<xg-wg)),('n',M&(abs(X-xg)<=wg)),('b',M&(X>xg+wg))],None,None
    if n=="bfly":
        from skimage.morphology import convex_hull_image
        xs_=x0+0.555*Wd
        blade=convex_hull_image(M&(X>=xs_+6))
        return [('m',M&(X<xs_)),('b',blade&(X>=xs_))],None,None
    Y=np.arange(H)[:,None].repeat(W,1)
    if n=="dag":
        sub=cols.astype(np.float32).copy();sub[(np.arange(W)<x0+0.3*Wd)|(np.arange(W)>x0+0.62*Wd)]=0
        xg=int(np.argmax(sub));wg=int(0.012*Wd)
        handle=M&(X<xg-wg)
        r=np.random.default_rng(9);nz=ndi.gaussian_filter(r.random((H,W)).astype(np.float32),0.9);nz=(nz-nz.mean())/nz.std()
        det=np.where(ndi.binary_erosion(handle,iterations=6),nz*0.8,0)
        return [('d',handle),('n',M&(abs(X-xg)<=wg)),('b',M&(X>xg+wg))],None,det
    if n in ("tanto","kunai"):
        dark=ndi.gaussian_filter(I.mean(-1),2)<95
        dc=(dark&M).sum(0)/np.maximum(cols,1)
        hx=np.where((dc>0.6)&(cols>0))[0]
        if n=="kunai":
            hx=hx[hx<x0+0.6*Wd]
        h0,h1=hx.min(),hx.max()
        if n=="tanto":
            from skimage.morphology import convex_hull_image
            g1=h1+int(0.03*Wd)
            blade=convex_hull_image(M&(X>g1+3))&(X>g1)
            parts=[('m',M&(X<h0)),('d',M&(X>=h0)&(X<=h1)),('m',M&(X>h1)&(X<=g1)),('b',blade)]
        else:
            s_=(x1-h0)/(640-118.0)
            ys_=np.where(M[:,h0+5:h1-5].any(1))[0];cy=(ys_.min()+ys_.max())/2
            cx=h0-33*s_;Ro=40*s_;Ri=26*s_
            rr=np.sqrt((X-cx)**2+(Y-cy)**2);ring=(rr<=Ro)&(rr>=Ri)
            parts=[('m',(M&(X<h0))|ring),('d',M&(X>=h0)&(X<=h1)),('b',M&(X>h1))]
        hm=M&(X>=h0+4)&(X<=h1-4)
        k=np.zeros((H,W),bool)
        for c in range(-H,W+H,22):
            k|=(np.abs((X-Y)-c)<=1.2)|(np.abs((X+Y)-c)<=1.2)
        return parts,ndi.binary_erosion(hm,iterations=4)&k,None
    if n=="kara":
        xr=x0+0.14*Wd;xb=x0+0.53*Wd
        Y=np.arange(H)[:,None].repeat(W,1)
        ring=M&(X<xr)
        blade=M&(X>=xb)
        handle=M&~ring&~blade
        return [('m',ring),('d',handle),('b',blade)],None,None

def build(n):
    I,mf=canvas(n);M=mf>0.5
    if n in ("bfly","kara","bayo","deagle","p350","dag","tanto","kunai"):
        r=6 if n=="bfly" else 3
        M=ndi.binary_closing(M,structure=disk(r));M=ndi.binary_opening(M,structure=disk(2))
        mf=ndi.gaussian_filter(M.astype(np.float32),1.2)
        M=mf>0.5
    xg=None;det=None
    if n in KNIFE:parts,xg,det=knife_parts(n,I,M)
    else:parts=gun_parts(n,I,M)
    G=grooves(I,M,n) if n in EDGES else np.zeros((H,W),bool)
    if xg is not None:G=G|xg
    # refit everything so the whole item (including added parts) sits inside the margins
    U_=np.zeros((H,W),bool)
    for t,pm in parts:U_|=pm
    ys,xs=np.where(U_);bx0,by0,bx1,by1=xs.min(),ys.min(),xs.max()+1,ys.max()+1
    s2=min((W-2*MX)/(bx1-bx0),(H-2*MY)/(by1-by0));ox2=(W-(bx1-bx0)*s2)/2-bx0*s2;oy2=CY-(by1-by0)*s2/2-by0*s2
    A2=np.float32([[s2,0,ox2],[0,s2,oy2]])
    def rf(x,interp=cv2.INTER_LINEAR):return cv2.warpAffine(x.astype(np.float32),A2,(W,H),flags=interp)
    if abs(s2-1)>0.01 or abs(ox2)>1 or abs(oy2)>1:
        parts=[(t,rf(pm)>0.5) for t,pm in parts];G=rf(G)>0.5;mf=rf(mf)
        if det is not None:det=rf(det)
    d=f"/tmp/r/masks/{n}";os.makedirs(d,exist_ok=True)
    for f in os.listdir(d):os.remove(os.path.join(d,f))
    meta=[];prev=np.zeros((H,W),bool)
    for i,(t,pm) in enumerate(parts):
        pm=pm&~prev
        if pm.sum()<20:continue
        prev|=pm
        a=ndi.gaussian_filter(pm.astype(np.float32),0.7)
        a=np.clip((a-0.5)*3+0.5,0,1)*((mf>0.35)|pm)
        im=Image.new('RGBA',(W,H));im.putalpha(Image.fromarray((a*255).astype(np.uint8)));fn="%02d_%s.png"%(i,t);im.save(os.path.join(d,fn));meta.append([t,fn])
    gi=Image.new('RGBA',(W,H));gi.putalpha(Image.fromarray((ndi.gaussian_filter(G.astype(np.float32),0.6)*255).astype(np.uint8)));gi.save(os.path.join(d,"90_k.png"));meta.append(['k','90_k.png'])
    if det is not None:np.save(os.path.join(d,"detail.npy"),det.astype(np.float32))
    json.dump({"parts":meta},open(os.path.join(d,"meta.json"),"w"))
    # debug view
    dbg=np.zeros((H,W,3),np.uint8);r=np.random.default_rng(3)
    for t,fn in meta[:-1]:
        a=np.asarray(Image.open(os.path.join(d,fn)))[...,3]>127
        col={'b':r.integers(80,255,3),'n':np.array([90,90,100]),'d':np.array([40,40,50]),'m':np.array([180,180,190])}[t]
        dbg[a]=col
    dbg[G]=(255,255,255)
    Image.fromarray(dbg).save(f"/tmp/ref2/dbg_{n}.png")
    return len(meta)
if __name__=="__main__":
    names=sys.argv[1].split(",") if len(sys.argv)>1 else ["bayo","bfly","kara","dag","tanto","kunai","shotgun","deagle","p350","usp","mac","mp7","smg","sniper","fal","m4"]
    for n in names:print(n,build(n))
