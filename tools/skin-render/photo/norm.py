import numpy as np, cv2, json
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
ROT={"bayo":(35.5,1),"bfly":(-57.6,1),"kara":(-50.3,0),"shotgun":(0,0),"deagle":(-28.2,1),"p350":(0,1),"usp":(6.0,1),"mac":(-20,1),"mp7":(13.4,1),"smg":(0,1),"sniper2":(-13.3,1),"sniper":(0,1),"fal":(-41.3,0),"m4":(37.5,1)}
EXCL={"mac":[[(52,236),(100,236),(110,226),(186,224),(186,252),(52,252)]]}
def run(n):
    im=Image.open(f"/tmp/ref2/{n}.jpg").convert("RGB");m=Image.open(f"/tmp/ref2/{n}_mask.png").convert("L")
    if n in EXCL:
        mm=np.asarray(m).copy()
        for pts in EXCL[n]:
            e=Image.new("L",m.size,0);ImageDraw.Draw(e).polygon(pts,fill=255);mm[np.asarray(e)>0]=0
        lab,k=ndi.label(mm>0);s=ndi.sum(mm>0,lab,range(1,k+1));mm=((lab==(np.argmax(s)+1))*255).astype(np.uint8);m=Image.fromarray(mm)
    U=max(2,int(round(1400/max(im.size))))
    im=im.resize((im.width*U,im.height*U),Image.BICUBIC)
    mf=ndi.gaussian_filter(np.asarray(m).astype(np.float32)/255,0.8)
    mf=cv2.resize(mf,(im.width,im.height),interpolation=cv2.INTER_CUBIC)
    m=Image.fromarray((np.clip(mf,0,1)*255).astype(np.uint8))
    ang,flip=ROT[n]
    im=im.rotate(ang,Image.BICUBIC,expand=True,fillcolor=(255,255,255));m=m.rotate(ang,Image.BILINEAR,expand=True,fillcolor=0)
    if flip:im=im.transpose(Image.FLIP_LEFT_RIGHT);m=m.transpose(Image.FLIP_LEFT_RIGHT)
    a=np.asarray(m)>127;ys,xs=np.where(a);p=6
    box=(max(0,xs.min()-p),max(0,ys.min()-p),xs.max()+p,ys.max()+p)
    im=im.crop(box);m=m.crop(box)
    im.save(f"/tmp/ref2/n_{n}.png");m.save(f"/tmp/ref2/n_{n}_m.png")
    return im.size,U
for n in ROT:print(n,run(n))
