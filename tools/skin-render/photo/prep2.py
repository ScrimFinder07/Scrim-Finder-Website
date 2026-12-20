import numpy as np, cv2
from PIL import Image
from scipy import ndimage as ndi
def white_mask(a):
    sat=a.max(-1)-a.min(-1);m=((765-a.sum(-1))>40)|(sat>28)
    m=ndi.binary_closing(m,iterations=2);m=ndi.binary_opening(m,iterations=1);return m
def pick(m,seed=None):
    lab,k=ndi.label(m)
    if seed is not None:return lab==lab[seed[1],seed[0]]
    s=ndi.sum(m,lab,range(1,k+1));return lab==(np.argmax(s)+1)
def finish(n,im,m,ang,flip,U):
    im=im.resize((im.width*U,im.height*U),Image.BICUBIC)
    mf=ndi.gaussian_filter(m.astype(np.float32),0.8);mf=cv2.resize(mf,(im.width,im.height),interpolation=cv2.INTER_CUBIC)
    mm=Image.fromarray((np.clip(mf,0,1)*255).astype(np.uint8))
    im=im.rotate(ang,Image.BICUBIC,expand=True,fillcolor=(255,255,255));mm=mm.rotate(ang,Image.BILINEAR,expand=True,fillcolor=0)
    if flip:im=im.transpose(Image.FLIP_LEFT_RIGHT);mm=mm.transpose(Image.FLIP_LEFT_RIGHT)
    a=np.asarray(mm)>127;ys,xs=np.where(a);p=6;box=(max(0,xs.min()-p),max(0,ys.min()-p),xs.max()+p,ys.max()+p)
    im.crop(box).save(f"/tmp/ref2/n_{n}.png");mm.crop(box).save(f"/tmp/ref2/n_{n}_m.png");print(n,im.crop(box).size)
# dagger: third knife of the four
im=Image.open("/tmp/ref2/dag_full.jpg").convert("RGB").crop((222,25,302,422));a=np.asarray(im).astype(np.float32)
m=pick(white_mask(a));m=ndi.binary_fill_holes(m);finish("dag",im,m,90,0,4)
# tanto: the knife, not the sheath
im=Image.open("/tmp/ref2/tanto_full.jpg").convert("RGB");a=np.asarray(im).astype(np.float32)
m=pick(white_mask(a),(40,200));m=ndi.binary_fill_holes(m);finish("tanto",im,m,134,0,6)
# kunai: keep the ring hole
im=Image.open("/tmp/ref2/kunai.jpg").convert("RGB");a=np.asarray(im).astype(np.float32)
m=pick(white_mask(a));full=ndi.binary_fill_holes(m);holes=full&~m;hl,hk=ndi.label(holes)
for i in range(1,hk+1):
    if (hl==i).sum()<400:m|=hl==i
finish("kunai",im,m,90,0,2)
# M40: GrabCut on a 4x upscaled photo for a smoother outline
im0=Image.open("/tmp/ref2/sniper2.jpg").convert("RGB");U=4;imu=im0.resize((im0.width*U,im0.height*U),Image.BICUBIC)
au=np.asarray(imu).astype(np.uint8)
gm=np.zeros(au.shape[:2],np.uint8);bgd=np.zeros((1,65));fgd=np.zeros((1,65))
cv2.grabCut(au[:,:,::-1].copy(),gm,(4*U,8*U,322*U,132*U),bgd,fgd,6,cv2.GC_INIT_WITH_RECT)
m=(gm==1)|(gm==3);m=ndi.binary_opening(m,iterations=2);m=pick(m)
finish("sniper2",im0,m,-13.3,1,4)
