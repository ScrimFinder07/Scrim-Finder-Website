# True 3D look: every part becomes a rounded slab (thickness from its outline), the item is turned in 3D
# (yaw/pitch) and ray-marched; skins are wrapped on the surface and lit with the same PBR-ish model.
import numpy as np, json, os, math, sys
from PIL import Image
from scipy import ndimage as ndi
import render as R2
W,H=R2.W,R2.H
lin,aces,to_srgb,mixc,noise,env=R2.lin,R2.aces,R2.to_srgb,R2.mixc,R2.noise,R2.env
TCAP={'b':17.0,'d':14.0,'n':11.0,'m':9.0,'g':9.0,'c':5.0}
KNIVES={'bayo','bfly','kara','dag','tanto','kunai'}
GLOVES={'gsport','gracer','gmoto','gwrap','ghydra'}
_g3={}
VIEW={g:dict(yaw=-12,pitch=-8,margin=(30,24)) for g in ['gsport','gracer','gmoto','gwrap','ghydra']}
def geo3d(name):
    if name in _g3:return _g3[name]
    g=R2.geometry(name)
    meta=json.load(open(f"{R2.MASKS}/{name}/meta.json"))
    sol=[]
    for q in meta['parts']:
        if q[0] in 'bdmgcn':
            a=np.asarray(Image.open(f"{R2.MASKS}/{name}/{q[1]}").convert('RGBA'))[:,:,3].astype(np.float32)/255
            sol.append((q[0],a>0.5))
    lab=g['lab'];T=np.zeros((H,W),np.float32);under=np.zeros((H,W),np.float32)
    for k,(t,m) in enumerate(sol):
        if not m.any():continue
        mf=ndi.binary_fill_holes(m)
        d=ndi.distance_transform_edt(mf).astype(np.float32);dm=float(d.max())
        cap=TCAP[t]
        if name in KNIVES:
            cap={'b':5.0,'d':10.0,'m':7.0,'n':6.0}.get(t,cap)
        if name in GLOVES:
            cap={'b':26.0,'d':6.0,'m':5.0}.get(t,cap)
        Tp=min(cap,dm)
        if name in KNIVES and t=='b':
            prof=Tp*np.clip(d/max(4.0,0.45*dm),0,1)**0.7
        else:
            if name in GLOVES:R=max(1.0,min(Tp*1.25,dm))
            else:R=max(1.0,min(max(2.5,Tp*0.5),dm))
            prof=Tp*np.sqrt(np.clip(1-(1-np.clip(d/R,0,1))**2,0,1))
            if name not in GLOVES:prof=prof*(0.92+0.08*np.clip(d/max(dm,1),0,1))
        sel=lab==k
        T[sel]=prof[sel]+under[sel]
        under=np.maximum(under,np.where(mf,prof+under,under))
    T=ndi.gaussian_filter(T,0.8)*(lab>=0)
    T-=2.2*ndi.gaussian_filter(g['K'],0.9)
    dp=f"{R2.MASKS}/{name}/detail.npy"
    if os.path.exists(dp):T+=0.6*np.load(dp)
    T=np.where(lab>=0,np.maximum(T,0.4),0).astype(np.float32)
    Ty,Tx=np.gradient(ndi.gaussian_filter(T,0.6))
    out=dict(g=g,T=T,Tx=Tx.astype(np.float32),Ty=Ty.astype(np.float32))
    _g3[name]=out;return out

def rotm(yaw,pitch,roll=0.0):
    a,b,c=math.radians(yaw),math.radians(pitch),math.radians(roll)
    Ry=np.array([[math.cos(a),0,math.sin(a)],[0,1,0],[-math.sin(a),0,math.cos(a)]])
    Rx=np.array([[1,0,0],[0,math.cos(b),-math.sin(b)],[0,math.sin(b),math.cos(b)]])
    Rz=np.array([[math.cos(c),-math.sin(c),0],[math.sin(c),math.cos(c),0],[0,0,1]])
    return (Rz@Rx@Ry).astype(np.float64)

def bil(arr,x,y):
    return ndi.map_coordinates(arr,[y,x],order=1,mode='nearest')

def render3d(name,key,out=None,size=(600,270),yaw=-26,pitch=-15,roll=0,SS=1.0,margin=(48,40),ss=2):
    G=geo3d(name);g=G['g'];T=G['T']
    Rm=rotm(yaw,pitch,roll);Ri=Rm.T
    ys,xs=np.where(T>0);cx=(xs.min()+xs.max())/2;cy=(ys.min()+ys.max())/2;Zm=float(T.max())+1
    # fit the rotated item into the frame
    pts=np.array([[x,y,z] for x in (xs.min(),xs.max()) for y in (ys.min(),ys.max()) for z in (-Zm,Zm)],np.float64)-[cx,cy,0]
    sub=np.stack([xs[::7],ys[::7],np.zeros(len(xs[::7]))],1).astype(np.float64)-[cx,cy,0]
    pr=(Rm@sub.T).T
    S=min((W-2*margin[0])/(pr[:,0].max()-pr[:,0].min()+2*Zm),(H-2*margin[1])/(pr[:,1].max()-pr[:,1].min()+2*Zm))*SS
    ou=(pr[:,0].max()+pr[:,0].min())/2;ov=(pr[:,1].max()+pr[:,1].min())/2
    Ws,Hs=W*ss,H*ss;S2=S*ss
    U,V=np.meshgrid(np.arange(Ws,dtype=np.float64),np.arange(Hs,dtype=np.float64))
    qx=(U-Ws/2)/S2+ou;qy=(V-Hs/2)/S2+ov
    a=Ri[2,0]*qx+Ri[2,1]*qy;c2=Ri[2,2]
    thi=(Zm-a)/c2;tlo=(-Zm-a)/c2
    px0=Ri[0,0]*qx+Ri[0,1]*qy+cx;py0=Ri[1,0]*qx+Ri[1,1]*qy+cy
    dxt,dyt=Ri[0,2],Ri[1,2]
    # only march pixels whose ray footprint can touch the item
    cand=np.zeros((Hs,Ws),bool)
    for f in np.linspace(0,1,9):
        t=thi+(tlo-thi)*f;xx=np.round(px0+dxt*t).astype(int);yy=np.round(py0+dyt*t).astype(int)
        ok=(xx>=0)&(xx<W)&(yy>=0)&(yy<H);m=np.zeros((Hs,Ws),bool);m[ok]=T[yy[ok],xx[ok]]>0;cand|=m
    cand=ndi.binary_dilation(cand,iterations=3*ss)
    ci=np.where(cand.ravel())[0]
    P0x=px0.ravel()[ci];P0y=py0.ravel()[ci];TH=thi.ravel()[ci];TL=tlo.ravel()[ci];A=a.ravel()[ci]
    n=len(ci);hit=np.full(n,np.nan);dt=0.45/ss*1.6
    steps=int(math.ceil((2*Zm/c2)/dt))+2
    tprev=TH.copy()
    for i in range(steps):
        t=TH-i*dt
        live=np.isnan(hit)&(t>=TL-dt)
        if not live.any():break
        li=np.where(live)[0];tt=t[li]
        x=P0x[li]+dxt*tt;y=P0y[li]+dyt*tt;z=A[li]+c2*tt
        xi=np.clip(np.round(x).astype(int),0,W-1);yi=np.clip(np.round(y).astype(int),0,H-1)
        tv=T[yi,xi];ins=(tv>0)&(np.abs(z)<=tv)
        hit[li[ins]]=tt[ins]
    hi=np.where(~np.isnan(hit))[0]
    th=hit[hi];lo_=th+dt   # outside at lo_, inside at th
    for it in range(5):
        mid=(th+lo_)/2
        x=P0x[hi]+dxt*mid;y=P0y[hi]+dyt*mid;z=A[hi]+c2*mid
        tv=bil(T,x,y);ins=(tv>0.05)&(np.abs(z)<=tv)
        th=np.where(ins,mid,th);lo_=np.where(ins,lo_,mid)
    x=P0x[hi]+dxt*th;y=P0y[hi]+dyt*th;z=A[hi]+c2*th
    front=z>=0
    tx=bil(G['Tx'],x,y);ty=bil(G['Ty'],x,y)
    nz=np.where(front,1.0,-1.0)
    n_it=np.stack([-tx*1.15,-ty*1.15,nz],1);n_it/=np.linalg.norm(n_it,axis=1,keepdims=True)
    nc=(Rm@n_it.T).T
    nc[:,2]=np.abs(nc[:,2])*0.999+0.001
    nc/=np.linalg.norm(nc,axis=1,keepdims=True)
    xi=np.clip(np.round(x).astype(int),0,W-1);yi=np.clip(np.round(y).astype(int),0,H-1)
    # materials (same rules as the flat renderer)
    sk=R2.skin(key,g);typ=g['typ'][yi,xi]
    N=len(hi);alb=np.zeros((N,3),np.float32);metal=np.zeros(N,np.float32);rough=np.full(N,0.5,np.float32);cc=np.zeros(N,np.float32);emis=np.zeros((N,3),np.float32)
    fine=noise(1.5,7)[yi,xi]
    m_=typ=='d';alb[m_]=lin('#2b3038')*(0.9+0.2*fine[m_])[:,None];rough[m_]=0.46+0.15*fine[m_]
    m_=typ=='n';alb[m_]=lin('#3d434c')*(0.9+0.2*noise(2,13,ax=12)[yi,xi][m_])[:,None];metal[m_]=0.8;rough[m_]=0.33
    m_=typ=='m';alb[m_]=lin('#c9ced6')*(0.85+0.25*noise(2,9,ax=20)[yi,xi][m_])[:,None];metal[m_]=1;rough[m_]=0.28
    m_=typ=='g';alb[m_]=lin('#06182a');rough[m_]=0.04;cc[m_]=1.0;emis[m_]=lin('#2a7fc4')*0.25
    m_=typ=='c';alb[m_]=sk['acc'];rough[m_]=0.35;cc[m_]=0.5;emis[m_]=sk['acc']*0.15
    m_=typ=='b'
    alb[m_]=sk['alb'][yi,xi][m_];metal[m_]=sk['metal'][yi,xi][m_];rough[m_]=sk['rough'][yi,xi][m_];cc[m_]=sk['cc'][yi,xi][m_];emis[m_]=sk['emis'][yi,xi][m_]
    if sk['wear']>0:
        wr=((g['dist'][yi,xi]<3.5)&(g['dist'][yi,xi]>0.8)&m_&(noise(5,131)[yi,xi]>1-sk['wear']*1.2)).astype(np.float32)
        alb=alb*(1-wr[:,None])+lin('#a7afba')*wr[:,None];metal=metal*(1-wr)+wr;rough=rough*(1-wr)+0.35*wr;cc=cc*(1-wr)
    E=g['E'][yi,xi]*(typ!='')
    alb=alb*(1-E[:,None]*0.85)+sk['acc'][None,:]*(E[:,None]*0.85);emis=emis+sk['acc'][None,:]*(E[:,None]*0.12)
    ao=np.where(front,g['ao'][yi,xi],0.8).astype(np.float32);shadow=np.where(front,g['sh'][yi,xi],0).astype(np.float32)
    # lighting (camera space, viewer along +z)
    nx,ny,nzc=nc[:,0],nc[:,1],nc[:,2];NV=np.clip(nzc,1e-3,1)
    F0=np.full((N,3),0.04,np.float32)*(1-metal[:,None])+alb*metal[:,None]
    a4=np.clip(rough,0.03,1)**4
    col=np.zeros((N,3),np.float32)
    diff=alb*(1-metal)[:,None]
    amb=(0.16+0.16*np.clip(-ny*0.5+0.5,0,1))
    col+=diff*(amb*ao)[:,None]
    for i,(L,I,c) in enumerate(R2.LIGHTS):
        NL=np.clip(nx*L[0]+ny*L[1]+nzc*L[2],0,1)
        Hh=L+np.array([0,0,1.0]);Hh/=np.linalg.norm(Hh)
        NH=np.clip(nx*Hh[0]+ny*Hh[1]+nzc*Hh[2],0,1);VH=float(Hh[2])
        D=a4/(np.pi*((NH*NH)*(a4-1)+1)**2);F=F0+(1-F0)*(1-VH)**5
        sf=(1-0.85*shadow) if i==0 else np.ones(N,np.float32)
        col+=(diff*NL[:,None]*I*c/np.pi*1.6+(D*NL/(4*NV+0.2))[:,None]*F*I*c)*sf[:,None]
        Dc=0.0016/(np.pi*((NH*NH)*(0.0016-1)+1)**2)
        col+=(cc*0.04*Dc*NL/(4*NV+0.2)*I*sf)[:,None]*c
    Rx=2*nzc*nx;Ry=2*nzc*ny;Rz=2*nzc*nzc-1
    ev=env(Rx,Ry,Rz);ed=0.18+0.35*np.clip(-ny*0.5+0.5,0,1)
    evs=ev*(1-rough)**1.5+ed*(1-(1-rough)**1.5)
    Fr=(1-NV)**5
    Fe=F0+(np.maximum(1-rough,F0.mean(1))[:,None]-F0)*Fr[:,None]
    col+=evs[:,None]*Fe*(ao*(1-0.5*shadow))[:,None]
    Fc=(0.04+0.96*Fr)*cc
    col=col*(1-Fc)[:,None]+(ev*Fc*ao)[:,None]
    col+=emis
    rgb=to_srgb(aces(col*1.05))
    img=np.zeros((Hs*Ws,4),np.float32);idx=ci[hi]
    img[idx,:3]=rgb;img[idx,3]=1
    img=img.reshape(Hs,Ws,4)
    cov=img[...,3]
    # contact shadow on the ground below the item
    o1,o2=18*ss,6*ss
    sh=np.zeros((Hs,Ws),np.float32);sh[o1:,o2:]=cov[:-o1,:-o2];sh=ndi.gaussian_filter(sh,14*ss)*0.5
    alpha=cov+sh*(1-cov)
    rgbo=np.where(alpha[...,None]>0,img[...,:3]*cov[...,None]/np.maximum(alpha,1e-4)[...,None],0)
    o=np.dstack([rgbo,alpha]);o=(np.clip(o,0,1)*255+0.5).astype(np.uint8)
    im=Image.fromarray(o,'RGBA').resize(size,Image.LANCZOS)
    if out:
        if out.endswith('.webp'):im.save(out,'WEBP',quality=86,method=6)
        else:im.save(out)
    return im

if __name__=="__main__":
    import time
    for c in sys.argv[1].split(","):
        n,k=c.split(":");t=time.time();render3d(n,k,f"/tmp/r/out/3d_{n}.{k}.png",**VIEW.get(n,{}));print(n,k,round(time.time()-t,1))
