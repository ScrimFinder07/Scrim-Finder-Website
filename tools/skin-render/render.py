# 2.5D physically-inspired renderer for the skin icons: per-part height fields -> normals -> PBR-ish lighting.
import numpy as np, json, os, sys, math
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
W,H=1200,540
MASKS="/tmp/r/masks"
X,Y=np.meshgrid(np.arange(W,dtype=np.float32),np.arange(H,dtype=np.float32))

def lin(c):
    c=c.lstrip('#');v=np.array([int(c[i:i+2],16) for i in (0,2,4)],np.float32)/255
    return np.where(v<=0.04045,v/12.92,((v+0.055)/1.055)**2.4).astype(np.float32)
def to_srgb(x):
    x=np.clip(x,0,1);return np.where(x<=0.0031308,x*12.92,1.055*np.power(x,1/2.4)-0.055)
def aces(x):
    a,b,c,d,e=2.51,0.03,2.43,0.59,0.14;return np.clip((x*(a*x+b))/(x*(c*x+d)+e),0,1)
def ss(a,b,x):
    t=np.clip((x-a)/(b-a),0,1);return t*t*(3-2*t)
def mixc(a,b,t):
    t=np.asarray(t,np.float32)
    if t.ndim==2:t=t[...,None]
    return a*(1-t)+b*t
_nc={}
def noise(scale,seed,ax=1.0,ay=1.0):
    k=(scale,seed,ax,ay)
    if k in _nc:return _nc[k]
    r=np.random.default_rng(seed);sx=scale*ax;sy=scale*ay
    gh=int(H/sy)+4;gw=int(W/sx)+4
    g=r.random((gh,gw)).astype(np.float32)
    z=ndi.zoom(g,(sy,sx),order=3)[:H,:W]
    z=(z-z.min())/(z.max()-z.min()+1e-6);_nc[k]=z;return z
def fbm(scale,seed,oct=4,ax=1,ay=1):
    s=np.zeros((H,W),np.float32);a=1.0;t=0
    for i in range(oct):
        s+=noise(max(2,scale/(2**i)),seed+i*17,ax,ay)*a;t+=a;a*=0.5
    return s/t
def frac(x):return x-np.floor(x)

RMAX={'b':16.0,'d':12.0,'m':10.0,'g':8.0,'c':5.0,'n':11.0}
_geo={}
def geometry(name):
    if name in _geo:return _geo[name]
    meta=json.load(open(f"{MASKS}/{name}/meta.json"))
    parts=[]
    nrms=[]
    for q in meta['parts']:
        t,fn=q[0],q[1]
        a=np.asarray(Image.open(f"{MASKS}/{name}/{fn}").convert('RGBA'))[:,:,3].astype(np.float32)/255
        parts.append((t,a));
        if t in 'bdmgcn':nrms.append(q[2] if len(q)>2 else None)
    sol=[(t,a) for t,a in parts if t in 'bdmgcn']
    lab=np.full((H,W),-1,np.int16);cover=np.zeros((H,W),np.float32)
    for k,(t,a) in enumerate(sol):
        lab[a>0.5]=k;cover=np.maximum(cover,a)
    gx=np.zeros((H,W),np.float32);gy=np.zeros((H,W),np.float32);Hs=np.zeros((H,W),np.float32);dist=np.zeros((H,W),np.float32)
    typ=np.full((H,W),'',dtype='<U1')
    for k,(t,a) in enumerate(sol):
        m=a>0.5
        if not m.any():continue
        d=ndi.distance_transform_edt(m).astype(np.float32)
        R=min(RMAX[t],float(d.max()))
        p=np.clip(d/R,0,1);h=R*np.sqrt(np.clip(1-(1-p)**2,0,1))+0.05*np.minimum(d,50)
        h=ndi.gaussian_filter(h,0.9)
        hy,hx=np.gradient(h)
        sel=lab==k
        bx=by=0.0
        if nrms[k]:
            nn=np.array(nrms[k],np.float32);nn/=np.linalg.norm(nn);bx=-nn[0]/nn[2];by=-nn[1]/nn[2]
        gx[sel]=hx[sel]+bx;gy[sel]=hy[sel]+by;Hs[sel]=h[sel]+k*1.6;dist[sel]=d[sel];typ[sel]=t
    K=np.zeros((H,W),np.float32);E=np.zeros((H,W),np.float32)
    for t,a in parts:
        if t=='k':K=np.maximum(K,a)
        if t=='e':E=np.maximum(E,a)
    K*=(lab>=0)
    dp=f"{MASKS}/{name}/detail.npy"
    if os.path.exists(dp):
        dt=np.load(dp)*(lab>=0);dy_,dx_=np.gradient(dt);gx+=dx_;gy+=dy_
    Dk=-2.4*ndi.gaussian_filter(K,0.9)
    ky,kx=np.gradient(Dk)
    gx+=kx;gy+=ky
    ys,xs=np.where(cover>0.5);bb=(xs.min(),ys.min(),xs.max(),ys.max())
    # cast shadows from higher parts (key light from the upper left)
    ux,uy=-0.55,-0.83;tanv=0.75;sh=np.zeros((H,W),np.float32)
    big=np.where(lab>=0,Hs,-1e3)
    for s in range(2,44,3):
        dx=int(round(s*ux));dy=int(round(s*uy))
        shf=np.full((H,W),-1e3,np.float32)
        ys0=slice(max(0,-dy),H-max(0,dy));xs0=slice(max(0,-dx),W-max(0,dx))
        ys1=slice(max(0,dy),H-max(0,-dy));xs1=slice(max(0,dx),W-max(0,-dx))
        shf[ys0,xs0]=big[ys1,xs1]
        sh=np.maximum(sh,np.clip((shf-Hs-s*tanv)/4.0,0,1))
    sh=ndi.gaussian_filter(sh,1.6)*(lab>=0)
    ao=1-np.clip((ndi.gaussian_filter(np.where(lab>=0,Hs,0),9)-Hs)*0.045,0,0.5)
    ao*=1-0.45*ndi.gaussian_filter(K,1.3)
    ao=np.where(lab>=0,ao,1)
    g=dict(lab=lab,cover=cover,gx=gx,gy=gy,Hs=Hs,dist=dist,typ=typ,K=K,E=E,bb=bb,sh=sh,ao=ao)
    _geo[name]=g;return g

def hexlines(px,py,size,w=0.045):
    p0=px/size;p1=py/size;rx,ry=1.0,1.7320508
    ax=np.mod(p0,rx)-rx/2;ay=np.mod(p1,ry)-ry/2
    bx=np.mod(p0-rx/2,rx)-rx/2;by=np.mod(p1-ry/2,ry)-ry/2
    use=(ax*ax+ay*ay)<(bx*bx+by*by)
    gx=np.where(use,ax,bx);gy=np.where(use,ay,by)
    hd=np.maximum(np.abs(gx)*0.5+np.abs(gy)*0.8660254,np.abs(gx))
    e=0.5-hd
    return 1-ss(w*0.4,w,e)

def bolts(seed,n=26):
    r=np.random.default_rng(seed);im=Image.new('L',(W,H),0);d=ImageDraw.Draw(im)
    for i in range(n):
        x=r.uniform(-50,W);y=r.uniform(0,H);pts=[(x,y)]
        ang=r.uniform(-0.6,0.6)
        for j in range(9):
            x+=r.uniform(20,46)*math.cos(ang);y+=r.uniform(20,46)*math.sin(ang)+r.uniform(-22,22);pts.append((x,y))
        d.line(pts,fill=255,width=5,joint='curve')
        for j in range(2,7,2):
            bx,by=pts[j];br=[(bx,by)]
            for q in range(3):bx+=r.uniform(12,26);by+=r.uniform(-18,18);br.append((bx,by))
            d.line(br,fill=180,width=2)
    return np.asarray(im,np.float32)/255

def skin(key,g):
    x0,y0,x1,y1=g['bb'];U=np.clip((X-x0)/(x1-x0+1),0,1);V=np.clip((Y-y0)/(y1-y0+1),0,1)
    z=np.zeros((H,W),np.float32);one=np.ones((H,W),np.float32)
    o=dict(metal=z.copy(),rough=one*0.4,cc=z.copy(),emis=np.zeros((H,W,3),np.float32),hd=z.copy(),wear=0.1,acc=lin('#ffffff'))
    if key=='gr':
        br=noise(3,11,ax=40,ay=1)
        base=mixc(lin('#262b33'),lin('#58616f'),U*0.6+V*0.2)
        o['alb']=base*(0.8+0.4*br)[...,None];o['metal']=one*0.85;o['rough']=0.26+0.12*br;o['wear']=0.14;o['acc']=lin('#9aa4b2')
    elif key=='sd':
        n1=fbm(70,21,3);n2=fbm(38,33,3)
        a=np.zeros((H,W,3),np.float32)+lin('#d2b27a')
        a=np.where((n1<0.47)[...,None],lin('#93703d'),a);a=np.where((n1<0.37)[...,None],lin('#4f3820'),a)
        a=np.where(((n2>0.64)&(n1>0.5))[...,None],lin('#6b6638'),a)
        a=ndi.gaussian_filter(a,(1.2,1.2,0))
        o['alb']=a*(0.92+0.16*noise(2,5))[...,None];o['rough']=one*0.68;o['cc']=one*0.08;o['wear']=0.28;o['acc']=lin('#f0d28c')
    elif key=='fr':
        base=mixc(lin('#0b2f50'),lin('#5aa6d6'),U*0.8+0.2*V)
        t=frac((X*0.7+Y*0.7)/52.0);st=ss(0.58,0.63,t)*(1-ss(0.84,0.89,t))
        fr=ss(0.62,0.8,fbm(10,41,3))
        a=mixc(base,lin('#e3f6ff'),st*0.92);a=mixc(a,lin('#ffffff'),fr*0.35)
        o['alb']=a;o['rough']=0.32-0.1*st;o['cc']=one*0.6;o['wear']=0.08;o['acc']=lin('#bfe8ff')
    elif key=='tx':
        base=mixc(lin('#071c0b'),lin('#1d5226'),U*0.7+0.3*(1-V))
        hl=hexlines(X,Y,20.0)
        a=mixc(base,lin('#7cff6b'),hl*0.95)
        o['alb']=a;o['emis']=lin('#57ff4a')[None,None,:]*(ndi.gaussian_filter(hl,2.5)*0.5+hl*0.6)[...,None];o['rough']=0.34*one;o['cc']=one*0.55;o['hd']=-0.8*hl;o['acc']=lin('#7cff6b')
    elif key=='cr':
        w=np.sin(X*0.024+Y*0.01+fbm(60,51,3)*7.0)
        st=ss(0.45,0.75,w);dk=ss(0.4,0.8,-w)
        base=mixc(lin('#3a040c'),lin('#a8162b'),U*0.7+0.3*V)
        a=mixc(base,lin('#ff5468'),st*0.75);a=a*(1-0.45*dk)[...,None]
        fl=(noise(1.2,57)>0.86).astype(np.float32)
        o['alb']=a;o['metal']=0.3+0.5*fl;o['rough']=0.2+0.1*fl;o['cc']=one*0.9;o['wear']=0.04;o['acc']=lin('#ff4a5e')
    elif key=='nd':
        base=mixc(lin('#0f0626'),lin('#3a1388'),U)
        sp=18.0;cx=np.round(X/sp)*sp;cy=np.round(Y/sp)*sp;dd=np.sqrt((X-cx)**2+(Y-cy)**2)
        rr=1.5+5.5*U;dot=1-ss(rr-0.9,rr+0.9,dd)
        a=mixc(base,lin('#ff4fd8'),dot*0.95)
        o['alb']=a;o['emis']=lin('#ff3fd0')[None,None,:]*(dot*0.7+ndi.gaussian_filter(dot,3)*0.35)[...,None];o['rough']=one*0.3;o['cc']=one*0.7;o['wear']=0.05;o['acc']=lin('#ff4fd8')
    elif key=='vl':
        base=mixc(lin('#06142e'),lin('#163a7c'),U*0.6+0.4*V)
        b=bolts(61);gl=ndi.gaussian_filter(b,4)
        a=mixc(base,lin('#ffe14a'),np.clip(b,0,1)*0.95);a=mixc(a,lin('#fff8d0'),ss(0.7,1,b)*0.6)
        o['alb']=a;o['emis']=lin('#ffd21a')[None,None,:]*(b*0.7+gl*0.55)[...,None];o['rough']=one*0.34;o['cc']=one*0.5;o['acc']=lin('#ffe14a')
    elif key=='em':
        heat=np.clip(V*1.35-0.3+(fbm(46,71,4,1,1.6)-0.5)*1.1,0,1)
        stops=[(0,'#0d0402'),(0.35,'#5c0f00'),(0.6,'#d43f00'),(0.8,'#ff9a1f'),(1,'#ffe39a')]
        a=np.zeros((H,W,3),np.float32)
        for i in range(len(stops)-1):
            p0,c0=stops[i];p1,c1=stops[i+1];t=np.clip((heat-p0)/(p1-p0),0,1)
            m=(heat>=p0)&(heat<=p1);a=np.where(m[...,None],mixc(lin(c0),lin(c1),t),a)
        o['alb']=a;o['emis']=a*(heat**2.2*0.9)[...,None];o['rough']=one*0.5;o['cc']=one*0.3;o['wear']=0.12;o['acc']=lin('#ff9a1f')
    elif key=='au':
        t=X*0.0035+Y*0.0015+fbm(110,81,3)*1.3
        f=frac(t);pal=[lin('#2dffb0'),lin('#3fc9ff'),lin('#a36bff'),lin('#2dffb0')]
        col=np.zeros((H,W,3),np.float32)
        for i in range(3):
            m=(f>=i/3)&(f<(i+1)/3);tt=(f-i/3)*3;col=np.where(m[...,None],mixc(pal[i],pal[i+1],tt),col)
        inten=ss(0.25,0.8,fbm(40,91,3))
        a=mixc(lin('#03161b'),col,0.25+0.6*inten)
        o['alb']=a;o['emis']=col*(0.12*inten)[...,None];o['metal']=one*0.25;o['rough']=one*0.24;o['cc']=one*0.85;o['wear']=0.0;o['acc']=lin('#7bffd4')
    elif key=='rg':
        hl=hexlines(X,Y,22.0,0.05)
        gold=lin('#ffd27a')*np.array([1.0,0.93,0.8],np.float32)
        a=gold*(0.9+0.2*noise(2,101))[...,None];a=mixc(a,lin('#7a5410'),hl*0.8)
        o['alb']=a;o['metal']=one*1.0;o['rough']=0.16+0.12*noise(6,103)+0.25*hl;o['hd']=-1.3*hl;o['wear']=0.0;o['acc']=lin('#ffe9a8')
    elif key=='ph':
        w=np.sin(X*0.028+np.sin(Y*0.045)*2.2+fbm(70,111,3)*3.0)
        ln=1-ss(0.05,0.13,np.abs(w))
        a=mixc(lin('#08080e'),lin('#a9b6ff'),ln*0.9)
        o['alb']=a;o['metal']=0.92-0.9*ln;o['rough']=0.14+0.2*ln;o['emis']=lin('#8fa0ff')[None,None,:]*(ln*0.35)[...,None];o['cc']=one*0.5;o['acc']=lin('#a9b6ff')
    elif key.startswith('case_'):
        C={'case_recon':('#3d5a2c','#9be15d'),'case_arsenal':('#22406a','#4aa3ff'),'case_glove':('#3e2466','#b066ff'),'case_blade':('#5a1d12','#ffc83d')}[key]
        sc=ss(0.82,0.95,noise(2,141,ax=8,ay=0.5))*0.5
        a=lin(C[0])*(0.86+0.2*fbm(30,151,3))[...,None];a=mixc(a,lin('#8b929c'),sc*0.3)
        o['alb']=a;o['rough']=0.5+0.15*noise(4,161);o['cc']=one*0.25;o['wear']=0.07;o['acc']=lin(C[1])
    return o

def env(Rx,Ry,Rz):
    up=-Ry
    top=ss(0.5,0.82,up)*2.4
    key=ss(0.5,0.78,-Rx)*ss(-0.1,0.35,Rz)*ss(-0.6,0.2,up)*1.3
    rim=ss(0.6,0.9,Rx)*ss(-0.5,0.3,up)*0.6
    base=0.07+0.2*np.clip(up*0.5+0.5,0,1)**2
    return base+top+key+rim

LIGHTS=[(np.array([-0.5,-0.72,0.62]),2.6,np.array([1.0,0.97,0.92])),(np.array([0.85,-0.05,0.52]),0.7,np.array([0.8,0.88,1.0])),(np.array([0.15,-0.96,0.22]),1.1,np.array([1,1,1]))]
for i in range(len(LIGHTS)):l=LIGHTS[i][0];LIGHTS[i]=(l/np.linalg.norm(l),LIGHTS[i][1],LIGHTS[i][2])

def render(name,key,out=None,size=(600,270)):
    g=geometry(name);sk=skin(key,g)
    lab=g['lab'];typ=g['typ'];inside=lab>=0
    alb=np.zeros((H,W,3),np.float32);metal=np.zeros((H,W),np.float32);rough=np.full((H,W),0.5,np.float32);cc=np.zeros((H,W),np.float32);emis=np.zeros((H,W,3),np.float32)
    fine=noise(1.5,7)
    m=typ=='d';alb[m]=lin('#2b3038')*(0.9+0.2*fine[m])[:,None];rough[m]=0.46+0.15*fine[m]
    m=typ=='m';alb[m]=lin('#c9ced6')*(0.85+0.25*noise(2,9,ax=20)[m])[:,None];metal[m]=1;rough[m]=0.28
    m=typ=='n';alb[m]=lin('#3d434c')*(0.9+0.2*noise(2,13,ax=12)[m])[:,None];metal[m]=0.8;rough[m]=0.33
    m=typ=='g';alb[m]=lin('#06182a');rough[m]=0.04;cc[m]=1.0;emis[m]=lin('#2a7fc4')*0.25
    m=typ=='c';alb[m]=sk['acc'];rough[m]=0.35;cc[m]=0.5;emis[m]=sk['acc']*0.15
    m=typ=='b'
    alb[m]=sk['alb'][m];metal[m]=sk['metal'][m];rough[m]=sk['rough'][m];cc[m]=sk['cc'][m];emis[m]=sk['emis'][m]
    gx=g['gx'].copy();gy=g['gy'].copy()
    if np.any(sk['hd']):
        hd=ndi.gaussian_filter(sk['hd']*m,0.8);hy,hx=np.gradient(hd);gx+=hx;gy+=hy
    # worn edges on painted parts reveal bare steel
    if sk['wear']>0:
        wr=(g['dist']<3.5)&(g['dist']>0.8)&m&(noise(5,131)>1-sk['wear']*1.2)
        wr=ndi.gaussian_filter(wr.astype(np.float32),0.8)
        alb=mixc(alb,lin('#a7afba'),wr);metal=metal*(1-wr)+wr;rough=rough*(1-wr)+0.35*wr;cc=cc*(1-wr)
    E=g['E']*inside
    alb=mixc(alb,sk['acc'],E*0.85);emis=emis+sk['acc'][None,None,:]*(E*0.12)[...,None]
    n=np.stack([-gx*1.1,-gy*1.1,np.ones_like(gx)],-1);n/=np.linalg.norm(n,axis=-1,keepdims=True)
    nx,ny,nz=n[...,0],n[...,1],n[...,2]
    NV=np.clip(nz,1e-3,1)
    F0=mixc(np.full(3,0.04,np.float32),alb,metal)
    a2=np.clip(rough,0.03,1)**2;a4=a2*a2
    col=np.zeros((H,W,3),np.float32)
    amb=(0.16+0.16*np.clip(-ny*0.5+0.5,0,1))
    shadow=g['sh'];ao=g['ao']
    diff=alb*(1-metal)[...,None]
    col+=diff*(amb*ao)[...,None]
    for i,(L,I,c) in enumerate(LIGHTS):
        NL=np.clip(nx*L[0]+ny*L[1]+nz*L[2],0,1)
        Hh=L+np.array([0,0,1.0]);Hh/=np.linalg.norm(Hh)
        NH=np.clip(nx*Hh[0]+ny*Hh[1]+nz*Hh[2],0,1);VH=float(Hh[2])
        D=a4/(np.pi*((NH*NH)*(a4-1)+1)**2)
        F=F0+(1-F0)*(1-VH)**5
        sf=(1-0.88*shadow) if i==0 else 1.0
        col+=(diff*NL[...,None]*I*c/np.pi*1.6+(D*NL/(4*NV+0.2))[...,None]*F*I*c)*(sf if np.isscalar(sf) else sf[...,None])
        # clear coat lobe
        Dc=0.0016/(np.pi*((NH*NH)*(0.0016-1)+1)**2)
        col+=(cc*0.04*Dc*NL/(4*NV+0.2)*I)[...,None]*c*(sf if np.isscalar(sf) else sf[...,None])
    Rx=2*nz*nx;Ry=2*nz*ny;Rz=2*nz*nz-1
    ev=env(Rx,Ry,Rz);ed=0.18+0.35*np.clip(-ny*0.5+0.5,0,1)
    r=rough;evs=ev*(1-r)**1.5+ed*(1-(1-r)**1.5)
    Fr=(1-NV)**5
    Fe=F0+(np.maximum(1-r,F0.mean(-1))[...,None]-F0)*Fr[...,None]
    col+=evs[...,None]*Fe*(ao*(1-0.5*shadow))[...,None]
    Fc=(0.04+0.96*Fr)*cc
    col=col*(1-Fc)[...,None]+(ev*Fc*ao)[...,None]
    col+=emis
    col=aces(col*1.05)
    rgb=to_srgb(col)
    cover=g['cover']
    # soft contact shadow under the item
    sh=np.zeros((H,W),np.float32);sh[16:,10:]=cover[:-16,:-10]
    sh=ndi.gaussian_filter(sh,14)*0.55
    alpha=cover+sh*(1-cover)
    rgbo=np.where(alpha[...,None]>0,rgb*cover[...,None]/np.maximum(alpha,1e-4)[...,None],0)
    img=np.dstack([rgbo,alpha]);img=(np.clip(img,0,1)*255+0.5).astype(np.uint8)
    im=Image.fromarray(img,'RGBA').resize(size,Image.LANCZOS)
    if out:
        if out.endswith('.webp'):im.save(out,'WEBP',quality=86,method=6)
        else:im.save(out)
    return im

if __name__=="__main__":
    import time
    combos=[c.split(":") for c in sys.argv[1].split(",")]
    for nm,k in combos:
        t=time.time();render(nm,k,f"/tmp/r/out/{nm}.{k}.png");print(nm,k,round(time.time()-t,2))
