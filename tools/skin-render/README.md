# Skin renderer

Builds the shop images in `skins/` and `cases/`.

1. `art.js` holds the hand-drawn part outlines of every weapon, knife and glove (types: b skinned body, d dark polymer, m steel, g glass, c accent, k groove line, e paint line).
2. `extract.py` rasterises each part with the browser (Playwright) into high-resolution masks; `cases_extract.py` does the same for the cases.
3. `render.py` turns the masks into height fields and normals and lights them (key/fill/rim lights, studio reflections, clear coat, shadows, ambient occlusion, worn edges). Skin paints are generated procedurally.
4. `batch.py 0 1` renders every item to `skins/<weapon>.<skin>.webp`.

After re-rendering, bump `ART_V` in `index.html` so browsers fetch the new images.

## Shapes traced from reference photos

`trace.py` builds the AKR and G22 part masks from side-view reference photos (the photos themselves are not stored here, only the masks in `traced/`). It segments the gun from the background, splits it into parts (stock, receiver, magazine, slide, frame ...), adds groove lines from the real edges and a stipple height map. Copy `traced/<name>` into `masks/<name>` before running `render.py`/`batch.py`.

## Photo-guided shapes (second batch)

`photo/` holds the scripts that turned side-view reference photos into masks for the bayonet, butterfly, karambit, dagger, tanto, kunai, FP6, Desert Eagle, USP, Mac-10, UMP45, AWM, FAL and M4: `prep.py`/`prep2.py` segment the photo (white background threshold or GrabCut), `norm.py` rotates it so the muzzle or tip points right, and `build2.py` splits it into parts (thin parts become steel, the body is split at narrow necks, knives are split into blade, guard and handle) and adds groove lines from real edges only for plain product photos, never from painted skin artwork. The reference photos and the stipple detail maps (`*.npy`) are not stored; the resulting masks are in `traced/`. The P350, MP7 and M40 (`sniper2`) are drawn as side-view vector shapes by `photo/draw_p350_mp7.py` (their photos were taken at an angle), which writes straight to `traced/` and `/tmp/r/masks/`.

## 3D renders (current)

`render3d.py` gives every part a thickness (rounded slab from its outline; barrels become cylinders, blades thin and ground, gloves puffy), turns the item in 3D (yaw/pitch) and ray-marches it, then lights it with the same model as `render.py`. `batch3d.py 0 1` renders every item to `skins/`. Copy `traced/<name>` into `masks/<name>` before rendering.
