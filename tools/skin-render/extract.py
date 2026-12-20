# Rasterise every part of every shape (from art.js) into high-res alpha masks, using the browser's Path2D.
import json, base64, os, sys
from playwright.sync_api import sync_playwright
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),"masks"); os.makedirs(OUT,exist_ok=True)
W,H,SS=1200,540,3
only=sys.argv[1].split(",") if len(sys.argv)>1 else None
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page()
    pg.goto("file:///tmp/r/blank.html"); pg.add_script_tag(path="/home/claude/scrim-finder-website/tools/skin-render/art.js")
    names=pg.evaluate("Object.keys(SFArt.SHAPES)")
    for n in names:
        if only and n not in only: continue
        res=pg.evaluate("""([n,W,H,SS])=>{
          var S=SFArt.SHAPES[n],bb=SFArt.BB[n],bw=bb[2]-bb[0],bh=bb[3]-bb[1],mx=16,my=14;
          var sc=Math.min((400-2*mx)/bw,(180-2*my)/bh),tx=200-(bb[0]+bw/2)*sc,ty=92-(bb[1]+bh/2)*sc;
          var cv=document.createElement('canvas');cv.width=W;cv.height=H;var c=cv.getContext('2d');
          var out=[];
          S.p.forEach(function(q){
            c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,W,H);
            c.setTransform(SS*sc,0,0,SS*sc,SS*tx,SS*ty);
            var P=new Path2D(q[1]);
            if('bdmgc'.indexOf(q[0])>=0){c.fillStyle='#fff';c.fill(P,'evenodd')}
            else if(q[0]==='k'||q[0]==='e'||q[0]==='l'){c.strokeStyle='#fff';c.lineCap='round';c.lineJoin='round';c.lineWidth=q[0]==='e'?2.0:1.5;c.stroke(P)}
            out.push([q[0],cv.toDataURL('image/png')]);
          });
          return {parts:out,sc:sc*SS};
        }""",[n,W,H,SS])
        d=os.path.join(OUT,n);os.makedirs(d,exist_ok=True)
        meta=[]
        for i,(t,url) in enumerate(res["parts"]):
            fn="%02d_%s.png"%(i,t);open(os.path.join(d,fn),"wb").write(base64.b64decode(url.split(",")[1]));meta.append([t,fn])
        json.dump({"parts":meta,"sc":res["sc"]},open(os.path.join(d,"meta.json"),"w"))
        print(n,len(meta))
    b.close()
