import sys,os
sys.path.insert(0,'/tmp/r')
import render3d as R3
SK=["gr","sd","fr","tx","cr","nd","vl","em","au","rg","ph"]
WB=[("akr","akr"),("m4","m4"),("fal","fal"),("awm","sniper"),("m40","sniper2"),("ump","smg"),("mp7","mp7"),("mac","mac"),("usp","usp"),("g22","g22"),("p350","p350"),("deagle","deagle"),("fp6","shotgun")]
KB=[("kara","kara"),("bfly","bfly"),("kunai","kunai"),("tanto","tanto"),("bayo","bayo"),("dag","dag")]
GB=[("sport","gsport"),("racer","gracer"),("moto","gmoto"),("wrap","gwrap"),("hydra","ghydra")]
jobs=[]
for i,(b,s) in enumerate(WB):
    for k in range(6):jobs.append((b,s,SK[(i*2+k*2)%11]))
for i,(b,s) in enumerate(KB):
    for k in range(5):jobs.append((b,s,SK[(i+k*2)%9+2]))
for i,(b,s) in enumerate(GB):
    for k in range(5):jobs.append((b,s,SK[(i+k)%9+2]))
part=int(sys.argv[1]);n=int(sys.argv[2])
OUT="/home/claude/scrim-finder-website/skins"
jobs.sort(key=lambda j:j[1])
for j,(b,s,k) in enumerate(jobs):
    if j%n!=part:continue
    R3.render3d(s,k,f"{OUT}/{b}.{k}.webp",**R3.VIEW.get(s,{}))
print("done",part,len(jobs))
