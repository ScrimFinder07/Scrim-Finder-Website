"""Side-view part masks for the P350 pistol and the MP7, drawn as vector shapes (the photo traces were taken from
an angle and looked boxy). Writes 1200x540 RGBA masks + meta.json to /tmp/r/masks/<shape>/ and tools/skin-render/traced/<shape>/.
Part types: b skinned, d dark polymer, n blued steel, k groove lines."""
import json, math, os, sys
from PIL import Image, ImageDraw

S = 4                      # supersampling
W, H = 1200, 540
OUTS = ["/tmp/r/masks", os.path.join(os.path.dirname(__file__), "..", "traced")]

def bez(p0, p1, p2, n=14):
    return [((1-t)**2*p0[0]+2*(1-t)*t*p1[0]+t*t*p2[0], (1-t)**2*p0[1]+2*(1-t)*t*p1[1]+t*t*p2[1]) for t in [i/n for i in range(n+1)]]

def path(*segs):
    """segments: points (x,y) or ('q', ctrl, end) quadratic curves from the previous point"""
    pts = []
    for s in segs:
        if s[0] == 'q':
            pts += bez(pts[-1], s[1], s[2])[1:]
        else:
            pts.append(s)
    return pts

def rrect(x0, y0, x1, y1, r):
    return path((x0+r, y0), (x1-r, y0), ('q', (x1, y0), (x1, y0+r)), (x1, y1-r), ('q', (x1, y1), (x1-r, y1)),
                (x0+r, y1), ('q', (x0, y1), (x0, y1-r)), (x0, y0+r), ('q', (x0, y0), (x0+r, y0)))

class Shape:
    def __init__(self, bbox):
        self.parts = []      # (type, [(op, data)])
        self.bbox = bbox     # design-space bbox x0,y0,x1,y1
    def part(self, t):
        self.parts.append((t, []))
        return self.parts[-1][1]
    def render(self, name, top=48, bottom=503, left=48, right=1151):
        x0, y0, x1, y1 = self.bbox
        sc = min((bottom-top)/(y1-y0), (right-left)/(x1-x0))
        ox = W/2 - (x0+x1)/2*sc
        oy = (top+bottom)/2 - (y0+y1)/2*sc
        T = lambda p: ((p[0]*sc+ox)*S, (p[1]*sc+oy)*S)
        meta = []
        for i, (t, ops) in enumerate(self.parts):
            im = Image.new("L", (W*S, H*S), 0)
            d = ImageDraw.Draw(im)
            for op, data, *rest in ops:
                if op == "poly":
                    d.polygon([T(p) for p in data], fill=255)
                elif op == "hole":
                    d.polygon([T(p) for p in data], fill=0)
                elif op == "line":
                    d.line([T(p) for p in data], fill=255, width=max(1, int(rest[0]*sc*S)), joint="curve")
                elif op == "circle":
                    (cx, cy), r = data, rest[0]
                    cx, cy = T((cx, cy))
                    d.ellipse([cx-r*sc*S, cy-r*sc*S, cx+r*sc*S, cy+r*sc*S], outline=255, width=max(1, int(rest[1]*sc*S)))
                elif op == "disc":
                    (cx, cy), r = data, rest[0]
                    cx, cy = T((cx, cy))
                    d.ellipse([cx-r*sc*S, cy-r*sc*S, cx+r*sc*S, cy+r*sc*S], fill=255)
            a = im.resize((W, H), Image.LANCZOS)
            rgba = Image.new("RGBA", (W, H), (255, 255, 255, 0))
            rgba.putalpha(a)
            fn = f"{i:02d}_{t}.png" if t != "k" else "90_k.png"
            meta.append([t, fn, rgba])
        for out in OUTS:
            d = os.path.join(out, name)
            os.makedirs(d, exist_ok=True)
            for f in os.listdir(d):
                if f.endswith(".png") or f.endswith(".npy") or f == "meta.json":
                    os.remove(os.path.join(d, f))
            for t, fn, rgba in meta:
                rgba.save(os.path.join(d, fn))
            json.dump({"parts": [[t, fn] for t, fn, _ in meta]}, open(os.path.join(d, "meta.json"), "w"))
        print(name, [(t, fn) for t, fn, _ in meta])

# ---------------- P350: full-size service pistol, muzzle to the right ----------------
def p350():
    s = Shape((-34, -16, 652, 416))
    # small steel parts underneath: hammer, trigger, slide stop, takedown lever
    n = s.part("n")
    n.append(("poly", path((-6, 92), (-26, 78), ('q', (-30, 70), (-22, 66)), (14, 74), (22, 104), (4, 112))))
    n.append(("poly", path((372, 132), ('q', (356, 150), (360, 186)), (370, 190), ('q', (372, 160), (388, 140)), (392, 128))))
    n.append(("poly", rrect(214, 108, 330, 122, 6)))
    n.append(("poly", rrect(396, 108, 438, 120, 5)))
    # frame: dust cover with rail, trigger guard, grip
    f = s.part("b")
    f.append(("poly", path((30, 104), (612, 104), ('q', (622, 106), (620, 118)), (612, 146), (470, 150),
                        (470, 158), ('q', (474, 214), (430, 226)), (346, 226), ('q', (322, 224), (316, 206)),
                        (300, 166), (226, 166), ('q', (204, 168), (198, 196)), (150, 392),
                        ('q', (146, 410), (128, 410)), (-6, 410), ('q', (-30, 408), (-26, 386)),
                        (28, 176), ('q', (32, 150), (14, 130)), (-4, 116), ('q', (-10, 106), (2, 104)))))
    f.append(("hole", path((336, 150), (444, 150), ('q', (452, 152), (450, 172)), ('q', (446, 206), (418, 208)),
                           (356, 208), ('q', (338, 206), (334, 190)), (330, 162), ('q', (330, 150), (336, 150)))))
    # trigger (again on top of the frame so it shows inside the guard)
    t = s.part("n")
    t.append(("poly", path((372, 150), ('q', (360, 166), (364, 196)), (374, 198), ('q', (376, 172), (390, 156)), (392, 148))))
    # grip panel: textured polymer insert
    g = s.part("d")
    g.append(("poly", path((50, 176), (194, 182), ('q', (182, 196), (178, 214)), (136, 380), ('q', (132, 394), (118, 394)),
                        (10, 394), ('q', (-6, 392), (-2, 376)), (44, 196), ('q', (46, 180), (50, 176)))))
    # slide on top, with sights
    sl = s.part("b")
    sl.append(("poly", path((4, 8), (588, 8), ('q', (612, 8), (624, 22)), (640, 44), ('q', (646, 54), (640, 66)),
                         (630, 96), ('q', (626, 106), (612, 106)), (14, 106), ('q', (0, 106), (-2, 92)),
                         (-6, 26), ('q', (-6, 8), (4, 8)))))
    sl.append(("poly", rrect(18, -14, 62, 12, 4)))      # rear sight
    sl.append(("poly", rrect(574, -10, 596, 12, 4)))    # front sight
    # grooves: rear and front serrations, ejection port, frame lines, grip texture
    k = s.part("k")
    for x in range(26, 140, 13):
        k.append(("line", [(x, 22), (x+6, 96)], 3.2))
    for x in range(520, 584, 13):
        k.append(("line", [(x, 26), (x+5, 92)], 2.6))
    k.append(("line", path((250, 14), (380, 14), (380, 46), (250, 46), (250, 14)), 3.0))
    k.append(("line", [(30, 104), (612, 104)], 2.4))
    k.append(("line", [(470, 128), (610, 128)], 2.2))
    for x in range(486, 604, 22):
        k.append(("line", [(x, 132), (x, 146)], 2.2))
    for yy in range(206, 380, 16):
        k.append(("line", [(60-0.25*(yy-206), yy), (166-0.25*(yy-206), yy+4)], 1.8))
    k.append(("circle", (250, 115), 7, 2.2))
    k.append(("circle", (100, 228), 7, 2.2))
    k.append(("circle", (66, 350), 7, 2.2))
    s.render("p350")

# ---------------- MP7: compact PDW with folded-down foregrip, muzzle to the right ----------------
def mp7():
    s = Shape((-70, -18, 760, 430))
    # retracted stock rods and butt plate, charging handle, barrel, sights
    n = s.part("n")
    n.append(("poly", rrect(-46, 116, 240, 130, 6)))                       # stock rod
    n.append(("poly", rrect(600, 70, 716, 100, 8)))                        # barrel
    n.append(("poly", rrect(700, 64, 752, 106, 10)))                       # muzzle
    n.append(("poly", rrect(-20, 18, 46, 44, 8)))                          # charging handle
    n.append(("poly", path((380, 122), ('q', (366, 140), (370, 172)), (380, 174), ('q', (382, 150), (396, 134)), (398, 122))))  # trigger
    # butt plate
    bp = s.part("d")
    bp.append(("poly", path((-60, 40), (-30, 40), ('q', (-18, 42), (-18, 56)), (-18, 168), ('q', (-20, 180), (-34, 180)),
                         (-60, 180), ('q', (-70, 178), (-70, 166)), (-70, 54), ('q', (-70, 40), (-60, 40)))))
    # receiver, grip, trigger guard
    r = s.part("b")
    r.append(("poly", path((0, 34), (520, 34), ('q', (556, 36), (574, 54)), (604, 78), (604, 96), ('q', (590, 118), (560, 124)),
                        (440, 128), ('q', (424, 130), (420, 146)), (420, 154),
                        ('q', (416, 196), (380, 202)), (330, 202), ('q', (312, 200), (310, 180)), (308, 160),
                        (300, 156), (286, 156), ('q', (270, 160), (266, 182)), (226, 360),
                        ('q', (222, 374), (208, 374)), (150, 374), ('q', (134, 372), (138, 356)), (186, 176),
                        ('q', (188, 150), (166, 140)), (20, 132), ('q', (0, 130), (0, 112)), (0, 34))))
    r.append(("hole", path((322, 132), (402, 132), ('q', (408, 134), (406, 150)), ('q', (402, 184), (376, 186)),
                           (334, 186), ('q', (324, 184), (322, 170)), (320, 140), ('q', (320, 132), (322, 132)))))
    # magazine below the grip
    m = s.part("n")
    m.append(("poly", path((146, 370), (222, 370), (210, 420), ('q', (208, 430), (198, 430)), (148, 430), ('q', (138, 430), (138, 420)), (146, 370))))
    # trigger again on top so it shows inside the guard
    t = s.part("n")
    t.append(("poly", path((372, 136), ('q', (360, 150), (364, 178)), (374, 180), ('q', (376, 156), (388, 142)), (390, 134))))
    # folded-down foregrip
    fg = s.part("b")
    fg.append(("poly", path((470, 124), (530, 124), ('q', (536, 126), (534, 136)), (518, 300), ('q', (516, 316), (500, 316)),
                         (480, 316), ('q', (466, 314), (468, 300)), (472, 150), (462, 138), ('q', (460, 124), (470, 124)))))
    # top rail and sights
    top = s.part("n")
    top.append(("poly", rrect(40, 18, 560, 36, 4)))
    top.append(("poly", path((60, 18), (66, -4), (110, -4), (116, 18))))   # rear sight
    top.append(("poly", path((520, 18), (526, -8), (552, -8), (558, 18))))  # front sight
    # grooves
    k = s.part("k")
    for x in range(52, 552, 16):
        k.append(("line", [(x, 20), (x, 34)], 3.4))
    k.append(("line", path((250, 52), (380, 52), (380, 88), (250, 88), (250, 52)), 3.0))
    k.append(("line", [(14, 70), (220, 70)], 2.4))
    k.append(("line", [(420, 110), (580, 104)], 2.2))
    for yy in range(200, 352, 15):
        k.append(("line", [(190-0.25*(yy-200), yy), (250-0.25*(yy-200), yy+3)], 1.8))
    for yy in range(160, 300, 14):
        k.append(("line", [(478-0.03*(yy-160), yy), (522-0.1*(yy-160), yy)], 1.8))
    k.append(("circle", (120, 96), 8, 2.4))
    k.append(("circle", (460, 84), 8, 2.4))
    s.render("mp7")

# ---------------- M40: bolt-action sniper rifle with a scope, muzzle to the right ----------------
def m40():
    s = Shape((-2, 0, 1008, 216))
    n = s.part("n")
    n.append(("poly", path((520, 84), (998, 90), (998, 102), (520, 110))))                  # barrel
    n.append(("poly", rrect(988, 86, 1008, 106, 4)))                                         # muzzle crown
    n.append(("poly", rrect(326, 76, 536, 112, 14)))                                         # receiver
    n.append(("poly", rrect(292, 84, 336, 104, 8)))                                          # bolt shroud
    n.append(("poly", path((318, 100), (330, 98), (348, 136), (338, 142))))                  # bolt handle
    n.append(("disc", (346, 144), 12))                                                        # bolt knob
    n.append(("poly", rrect(462, 140, 548, 154, 5)))                                         # floor plate
    # stock with pistol grip and forend
    st = s.part("b")
    st.append(("poly", path((16, 72), (60, 64), (226, 58), ('q', (262, 60), (288, 72)), (318, 92), (344, 104),
                         (520, 106), (790, 108), ('q', (808, 110), (808, 124)), ('q', (806, 138), (790, 140)),
                         (560, 146), (470, 152), (396, 152), ('q', (360, 150), (340, 144)),
                         (318, 140), ('q', (292, 150), (276, 180)), (262, 206), ('q', (256, 216), (242, 214)),
                         (214, 206), ('q', (202, 194), (196, 184)), (16, 204))))
    st.append(("hole", path((380, 150), (452, 150), ('q', (456, 178), (430, 182)), (398, 182), ('q', (376, 178), (380, 150)))))
    # trigger guard and trigger
    tg = s.part("n")
    tg.append(("poly", path((372, 146), (460, 146), ('q', (468, 190), (432, 192)), (396, 192), ('q', (364, 190), (372, 146)))))
    tg.append(("hole", path((382, 150), (450, 150), ('q', (454, 180), (428, 184)), (400, 184), ('q', (378, 180), (382, 150)))))
    tg.append(("poly", path((414, 148), ('q', (404, 160), (408, 176)), (416, 177), ('q', (416, 162), (424, 152)), (424, 146))))
    # butt pad
    bp = s.part("d")
    bp.append(("poly", path((4, 70), (20, 68), (20, 206), (4, 208), ('q', (-2, 206), (-2, 196)), (-2, 82), ('q', (-2, 70), (4, 70)))))
    # scope: rings, tube, bells, turrets
    sc = s.part("n")
    sc.append(("poly", rrect(404, 40, 432, 82, 5)))
    sc.append(("poly", rrect(592, 40, 620, 86, 5)))
    sc.append(("poly", path((300, 16), (380, 22), (380, 46), (300, 52), ('q', (290, 50), (290, 34)), ('q', (290, 18), (300, 16)))))
    sc.append(("poly", rrect(376, 22, 646, 46, 10)))
    sc.append(("poly", path((640, 22), (680, 10), (762, 8), ('q', (770, 8), (770, 18)), (770, 50), ('q', (770, 60), (762, 60)), (680, 58), (640, 46))))
    sc.append(("poly", rrect(498, 0, 532, 24, 5)))
    gl = s.part("g")
    gl.append(("poly", rrect(762, 12, 772, 56, 4)))
    k = s.part("k")
    for x in range(278, 322, 9):                                     # grip checkering
        k.append(("line", [(x, 118), (x-22, 176)], 1.7))
    for x in range(600, 760, 12):                                    # forend checkering
        k.append(("line", [(x, 116), (x+10, 136)], 1.6))
    k.append(("line", path((360, 84), (440, 84), (440, 100), (360, 100), (360, 84)), 2.6))   # ejection port
    k.append(("line", [(520, 112), (790, 116)], 2.2))                # barrel channel
    k.append(("line", [(510, 4), (510, 22)], 1.8))
    k.append(("line", [(520, 4), (520, 22)], 1.8))
    k.append(("circle", (120, 200), 7, 2.4))                         # sling swivels
    k.append(("circle", (740, 146), 7, 2.4))
    k.append(("line", [(60, 128), (190, 132)], 1.8))
    s.render("sniper2")

if __name__ == "__main__":
    which = sys.argv[1:] or ["p350", "mp7", "m40"]
    if "p350" in which: p350()
    if "mp7" in which: mp7()
    if "m40" in which: m40()
