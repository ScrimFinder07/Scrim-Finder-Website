"""Weapon-case images: a hard case (rounded body, lid seam, metal corners and latches, carry handle,
printed emblem on the front) ray-marched in 3D with numpy. Writes cases/<id>.webp (432x360, transparent).
Usage: python3 cases3d.py [recon arsenal glove blade]"""
import sys, math, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "cases")
FONT = "/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf"
W, H, SS = 432, 360, 2
CASES = {
    "recon":   dict(body="#3f5a2e", body2="#2c4220", acc="#9be15d", name="RECON",   icon="scope"),
    "arsenal": dict(body="#24466f", body2="#17304f", acc="#4aa3ff", name="ARSENAL", icon="rifle"),
    "glove":   dict(body="#3f2668", body2="#2a1849", acc="#b066ff", name="GLOVE",   icon="glove"),
    "blade":   dict(body="#5e2015", body2="#3f140c", acc="#ffc83d", name="BLADE",   icon="knife"),
}
BX, BY, BZ, BR = 1.55, 0.7, 0.5, 0.09          # body half sizes and corner radius
SEAM = 0.26                                      # lid seam height

def hexc(h): return np.array([int(h[i:i+2], 16) for i in (1, 3, 5)], np.float32) / 255

def sd_rbox(p, c, b, r):
    q = np.abs(p - c) - (np.array(b) - r)
    return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(np.max(q, axis=-1), 0) - r

def sd_capsule(p, a, b, r):
    a = np.array(a); b = np.array(b); pa = p - a; ba = b - a
    h = np.clip((pa @ ba) / (ba @ ba), 0, 1)
    return np.linalg.norm(pa - h[..., None] * ba, axis=-1) - r

def scene(p):
    """returns distance and material id (0 body, 1 metal, 2 rubber)"""
    body = sd_rbox(p, (0, 0, 0), (BX, BY, BZ), BR)
    d = body; m = np.zeros(p.shape[:-1], np.int8)
    metal = np.full(p.shape[:-1], 1e9, np.float32)
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                metal = np.minimum(metal, sd_rbox(p, (sx*(BX-0.08), sy*(BY-0.08), sz*(BZ-0.08)), (0.16, 0.16, 0.16), 0.05))
        metal = np.minimum(metal, sd_rbox(p, (sx*0.95, SEAM, BZ+0.02), (0.13, 0.17, 0.05), 0.035))      # latches
        metal = np.minimum(metal, sd_rbox(p, (sx*0.5, BY+0.03, 0), (0.08, 0.05, 0.12), 0.03))           # handle mounts
    rub = np.minimum(sd_capsule(p, (-0.5, BY+0.2, 0), (0.5, BY+0.2, 0), 0.065),
                     np.minimum(sd_capsule(p, (-0.5, BY+0.04, 0), (-0.5, BY+0.2, 0), 0.06),
                                sd_capsule(p, (0.5, BY+0.04, 0), (0.5, BY+0.2, 0), 0.06)))
    sel = metal < d; d = np.where(sel, metal, d); m = np.where(sel, 1, m)
    sel = rub < d; d = np.where(sel, rub, d); m = np.where(sel, 2, m)
    return d, m

def decal(cfg, res=640):
    """front-face print: accent bands, emblem disc with icon, case name. uv covers x[-BX,BX], y[-BY,SEAM]."""
    w, h = res, int(res * (BY + SEAM) / (2 * BX))
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    acc = cfg["acc"]
    d.rectangle([0, int(h*0.08), w, int(h*0.08)+5], fill=acc)
    d.rectangle([0, h-int(h*0.12)-5, w, h-int(h*0.12)], fill=acc)
    cx, cy, r = w//2, int(h*0.47), int(h*0.3)
    d.ellipse([cx-r, cy-r, cx+r, cy+r], fill=(12, 14, 22, 235), outline=acc, width=6)
    ic = Image.new("L", (2*r, 2*r), 0); g = ImageDraw.Draw(ic); R = r
    t = cfg["icon"]
    if t == "scope":
        g.ellipse([R*0.35, R*0.35, R*1.65, R*1.65], outline=255, width=int(R*0.12))
        for a, b in [((R, R*0.2), (R, R*0.8)), ((R, R*1.2), (R, R*1.8)), ((R*0.2, R), (R*0.8, R)), ((R*1.2, R), (R*1.8, R))]:
            g.line([a, b], fill=255, width=int(R*0.09))
        g.ellipse([R*0.9, R*0.9, R*1.1, R*1.1], fill=255)
    elif t == "rifle":
        s = R/100
        pts = [(18,92),(60,86),(70,78),(150,78),(160,84),(186,84),(186,92),(150,94),(128,96),(118,118),(104,118),(108,98),(84,100),(78,124),(60,126),(66,100),(40,104),(20,112)]
        g.polygon([(x*s, y*s) for x, y in pts], fill=255)
        g.rectangle([96*s, 66*s, 130*s, 76*s], fill=255)
    elif t == "glove":
        s = R/100
        g.rounded_rectangle([62*s, 88*s, 138*s, 160*s], radius=int(18*s), fill=255)
        for i, (x, top) in enumerate([(64, 50), (84, 38), (104, 40), (124, 52)]):
            g.rounded_rectangle([x*s, top*s, (x+16)*s, 100*s], radius=int(8*s), fill=255)
        g.rounded_rectangle([34*s, 96*s, 74*s, 112*s], radius=int(8*s), fill=255)
        g.rectangle([68*s, 150*s, 132*s, 170*s], fill=0)
        g.rounded_rectangle([66*s, 158*s, 134*s, 176*s], radius=int(4*s), fill=255)
    else:
        s = R/100
        g.polygon([(30*s,132*s),(140*s,58*s),(176*s,38*s),(156*s,72*s),(62*s,148*s)], fill=255)
        g.rounded_rectangle([20*s, 128*s, 70*s, 146*s], radius=int(6*s), fill=255)
        g.polygon([(28*s,150*s),(60*s,128*s),(48*s,170*s),(16*s,178*s)], fill=255)
    col = Image.new("RGBA", ic.size, acc); im.paste(col, (cx-R, cy-R), ic)
    try: f = ImageFont.truetype(FONT, int(h*0.15))
    except Exception: f = ImageFont.load_default()
    for x0, txt in [(int(w*0.06), cfg["name"]), (int(w*0.66), "CASE")]:
        d.text((x0, int(h*0.40)), txt, font=f, fill=(230, 232, 240, 230))
    return np.asarray(im).astype(np.float32) / 255

def render(cid):
    cfg = CASES[cid]
    Wr, Hr = W*SS, H*SS
    cam = np.array([2.3, 1.55, 4.9]); tgt = np.array([0.0, 0.02, 0.0])
    fw = tgt - cam; fw /= np.linalg.norm(fw)
    rt = np.cross(fw, [0, 1, 0]); rt /= np.linalg.norm(rt); up = np.cross(rt, fw)
    fov = 0.34
    xs = (np.arange(Wr) + 0.5) / Wr * 2 - 1; ys = 1 - (np.arange(Hr) + 0.5) / Hr * 2
    X, Y = np.meshgrid(xs * fov * Wr / Hr, ys * fov)
    rd = fw + X[..., None] * rt + Y[..., None] * up; rd /= np.linalg.norm(rd, axis=-1, keepdims=True)
    ro = np.broadcast_to(cam, rd.shape).copy()
    t = np.zeros(X.shape, np.float32); hit = np.zeros(X.shape, bool); alive = np.ones(X.shape, bool)
    for _ in range(140):
        idx = alive
        if not idx.any(): break
        p = ro[idx] + rd[idx] * t[idx][:, None]
        d, _m = scene(p)
        t[idx] += d * 0.9
        h = d < 1e-3; far = t[idx] > 12
        sub = np.where(idx)
        hit[sub[0][h], sub[1][h]] = True
        al = ~(h | far); a2 = np.zeros_like(alive); a2[sub[0][al], sub[1][al]] = True; alive = a2
    P = ro + rd * t[..., None]
    pts = P[hit]
    d0, mat = scene(pts)
    e = 1e-3; n = np.zeros_like(pts)
    for i in range(3):
        o = np.zeros(3); o[i] = e
        n[:, i] = scene(pts + o)[0] - scene(pts - o)[0]
    n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-9
    V = -rd[hit]
    # base colours
    base = np.zeros_like(pts); rough = np.zeros(len(pts)); metal = np.zeros(len(pts))
    c1, c2 = hexc(cfg["body"]), hexc(cfg["body2"])
    bm = mat == 0
    rib = 0.5 + 0.5 * np.cos(pts[:, 0] * 22)                         # horizontal ribs on the sides
    ribsel = (np.abs(pts[:, 2]) < BZ - 0.02) & (np.abs(n[:, 2]) < 0.5)
    shade = np.where(pts[:, 1] > SEAM, 1.0, 0.92)
    col = c1[None] * shade[:, None]
    col = np.where((ribsel & (np.abs(pts[:, 1]) < BY - 0.12))[:, None], col * (0.9 + 0.12 * rib[:, None]), col)
    seam = np.abs(pts[:, 1] - SEAM) < 0.018
    col = np.where(seam[:, None], c2[None] * 0.45, col)
    # front print
    dec = decal(cfg); dh, dw = dec.shape[:2]
    front = bm & (n[:, 2] > 0.9) & (pts[:, 1] < SEAM - 0.03)
    u = ((pts[:, 0] + BX) / (2 * BX) * (dw - 1)).astype(int).clip(0, dw - 1)
    v = ((SEAM - pts[:, 1]) / (BY + SEAM) * (dh - 1)).astype(int).clip(0, dh - 1)
    dd = dec[v, u]; a = (dd[:, 3] * front)[:, None]
    col = col * (1 - a) + dd[:, :3] * a
    # top stripe in accent colour
    topm = bm & (n[:, 1] > 0.9) & (np.abs(pts[:, 2]) < 0.07)
    col = np.where(topm[:, None], hexc(cfg["acc"])[None] * 0.85, col)
    base[bm] = col[bm]; rough[bm] = 0.55; metal[bm] = 0.0
    mm = mat == 1; base[mm] = [0.62, 0.64, 0.68]; rough[mm] = 0.28; metal[mm] = 1.0
    rm = mat == 2; base[rm] = [0.07, 0.07, 0.08]; rough[rm] = 0.7
    base = base ** 2.2
    # lighting
    lights = [(np.array([-0.4, 0.9, 0.6]), 2.4, np.array([1.0, 0.97, 0.92])),
              (np.array([0.9, 0.3, 0.5]), 0.9, np.array([0.75, 0.85, 1.0])),
              (np.array([0.2, 0.4, -1.0]), 1.4, np.array([1.0, 1.0, 1.0]))]
    out = base * 0.18 * (0.6 + 0.4 * n[:, 1:2])
    # ambient occlusion
    ao = np.ones(len(pts))
    for k in range(1, 6):
        hk = 0.03 * k
        ao -= (hk - scene(pts + n * hk)[0]).clip(0) * (1.6 / k)
    ao = ao.clip(0.25, 1)
    for L, I, C in lights:
        L = L / np.linalg.norm(L)
        ndl = (n @ L).clip(0)
        Hh = (L + V); Hh /= np.linalg.norm(Hh, axis=-1, keepdims=True)
        sp = ((n * Hh).sum(-1).clip(0)) ** (2 / np.maximum(rough, 0.05) ** 4 + 2) * (1 - rough) * 2.0
        diff = base * (1 - metal[:, None]) * ndl[:, None]
        spec = (np.where(metal[:, None] > 0.5, base, 0.04) * sp[:, None])
        out += (diff + spec) * I * C[None]
    out += base * metal[:, None] * (0.55 + 0.45 * n[:, 1:2].clip(0)) * 1.1   # studio reflection on metal
    out *= ao[:, None]
    out = out / (1 + out)                                            # tone map
    out = out ** (1 / 2.2)
    img = np.zeros((Hr, Wr, 4), np.float32); img[hit, :3] = out; img[hit, 3] = 1
    # soft contact shadow on an invisible floor
    sh = Image.new("L", (Wr, Hr), 0); sd = ImageDraw.Draw(sh)
    yy, xx = np.where(hit); yb = yy.max(); x0, x1 = xx.min(), xx.max()
    sd.ellipse([x0 + (x1-x0)*0.04, yb - Hr*0.06, x1 - (x1-x0)*0.02, yb + Hr*0.035], fill=170)
    sh = np.asarray(sh.filter(ImageFilter.GaussianBlur(14 * SS))).astype(np.float32) / 255
    a = img[..., 3]; rgb = img[..., :3]
    outa = a + sh * (1 - a)
    rgb = np.where(outa[..., None] > 0, rgb * a[..., None] / np.maximum(outa[..., None], 1e-6), 0)
    res = np.dstack([rgb, outa])
    im = Image.fromarray((res * 255).clip(0, 255).astype(np.uint8), "RGBA").resize((W, H), Image.LANCZOS)
    os.makedirs(OUT, exist_ok=True)
    im.save(os.path.join(OUT, cid + ".webp"), quality=90, method=6)
    print("case", cid)

if __name__ == "__main__":
    for c in (sys.argv[1:] or list(CASES)):
        render(c)
