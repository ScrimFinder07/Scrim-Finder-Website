import json,base64,os
from playwright.sync_api import sync_playwright
W,H=1200,540;S=2.7;OX=276
L=(-0.55,0.25,0.8);Rn=(0.55,0.25,0.8);T=(0,-0.82,0.57)
def parts(cid):
    P=[]
    P.append(["b","M28 80 L120 120 L120 180 L28 140 Z",None,L])
    P.append(["b","M120 120 L212 80 L212 140 L120 180 Z",None,Rn])
    P.append(["k","M36 98 L112 131 M36 112 L112 145 M36 126 L112 159 M36 140 L112 173",None,None])
    P.append(["k","M128 131 L204 98 M128 145 L204 112 M128 159 L204 126",None,None])
    P.append(["d","M24 136 L36 141 L36 148 L24 143 Z M110 172 L124 178 L124 186 L110 180 Z M204 141 L216 136 L216 143 L204 148 Z",None,(0,0.3,0.95)])
    P.append(["b","M28 62 L120 102 L120 120 L28 80 Z",None,L])
    P.append(["b","M120 102 L212 62 L212 80 L120 120 Z",None,Rn])
    P.append(["b","M28 62 L120 22 L212 62 L120 102 Z",None,T])
    P.append(["k","M54 62 L120 33 L186 62 L120 91 Z",None,None])
    P.append(["e","M28 80 L120 120 L212 80",None,None])
    P.append(["m","M28 62 L40 57 L40 74 L28 80 Z M28 128 L40 133 L40 145 L28 140 Z",None,L])
    P.append(["m","M200 57 L212 62 L212 80 L200 74 Z M200 133 L212 128 L212 140 L200 145 Z",None,Rn])
    P.append(["m","M114 99 L120 102 L126 99 L126 180 L120 183 L114 180 Z",None,(0,0.25,0.97)])
    P.append(["m","M58 96 L72 102 L72 120 L58 114 Z M84 107 L98 113 L98 131 L84 125 Z",None,L])
    P.append(["m","M142 113 L156 107 L156 125 L142 131 Z M168 102 L182 96 L182 114 L168 120 Z",None,Rn])
    P.append(["d","M60 100 L70 104 L70 108 L60 104 Z M86 111 L96 115 L96 119 L86 115 Z M144 117 L154 113 L154 117 L144 121 Z M170 106 L180 102 L180 106 L170 110 Z",None,(0,0,1)])
    P.append(["d","M94 60 Q120 34 146 60 L138 62 Q120 46 102 62 Z",None,(0,-0.5,0.86)])
    M=[1,-0.435,0,1,166,153]
    P.append(["d","M-22 0a22 22 0 1 0 44 0a22 22 0 1 0 -44 0Z",M,Rn])
    P.append(["c",{"recon":"M0 -14a14 14 0 1 0 .1 0Z M0 -8a8 8 0 1 1 -.1 0Z M-19 -1H-11V1H-19Z M11 -1H19V1H11Z M-1 -19H1V-11H-1Z M-1 11H1V19H-1Z","arsenal":"M-12 12V-6L-8 -14L-4 -6V12Z M-2 12V-6L2 -14L6 -6V12Z M8 12V-6L12 -14L16 -6V12Z","glove":"M-12 14V-2Q-12 -6 -9 -6Q-6 -6 -6 -2V-12Q-6 -16 -3 -16Q0 -16 0 -12V-14Q0 -18 3 -18Q6 -18 6 -14V-10Q6 -13 9 -13Q12 -13 12 -10V6Q12 14 4 14Z","blade":"M-16 16L-10 10L-6 14L-12 20Z M-8 8L14 -14Q18 -18 20 -16L-2 10Z"}[cid],M,Rn])
    P.append(["c","M44 110 L100 134 L100 139 L44 115 Z M44 120 L100 144 L100 149 L44 125 Z",None,L])
    return P
with sync_playwright() as p:
    b=p.chromium.launch();pg=b.new_page();pg.goto("file:///tmp/r/blank.html")
    for cid in ["recon","arsenal","glove","blade"]:
        P=parts(cid)
        res=pg.evaluate("""([P,W,H,S,OX])=>{var cv=document.createElement('canvas');cv.width=W;cv.height=H;var c=cv.getContext('2d');var out=[];
          P.forEach(function(q){c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,W,H);c.setTransform(S,0,0,S,OX,0);
            if(q[2]){var m=q[2];c.transform(m[0],m[1],m[2],m[3],m[4],m[5])}
            var Pp=new Path2D(q[1]);
            if('bdmgc'.indexOf(q[0])>=0){c.fillStyle='#fff';c.fill(Pp,'evenodd')}else{c.strokeStyle='#fff';c.lineCap='round';c.lineWidth=q[0]==='e'?1.6:1.1;c.stroke(Pp)}
            out.push(cv.toDataURL('image/png'))});return out}""",[P,W,H,S,OX])
        d="/tmp/r/masks/case_"+cid;os.makedirs(d,exist_ok=True);meta=[]
        for i,(q,url) in enumerate(zip(P,res)):
            fn="%02d_%s.png"%(i,q[0]);open(os.path.join(d,fn),"wb").write(base64.b64decode(url.split(",")[1]));meta.append([q[0],fn,q[3]])
        json.dump({"parts":meta},open(os.path.join(d,"meta.json"),"w"))
    b.close()
print("ok")
