# Skin renderer

Builds the shop images in `skins/` and `cases/`.

1. `art.js` holds the hand-drawn part outlines of every weapon, knife and glove (types: b skinned body, d dark polymer, m steel, g glass, c accent, k groove line, e paint line).
2. `extract.py` rasterises each part with the browser (Playwright) into high-resolution masks; `cases_extract.py` does the same for the cases.
3. `render.py` turns the masks into height fields and normals and lights them (key/fill/rim lights, studio reflections, clear coat, shadows, ambient occlusion, worn edges). Skin paints are generated procedurally.
4. `batch.py 0 1` renders every item to `skins/<weapon>.<skin>.webp`.

After re-rendering, bump `ART_V` in `index.html` so browsers fetch the new images.

## Shapes traced from reference photos

`trace.py` builds the AKR and G22 part masks from side-view reference photos (the photos themselves are not stored here, only the masks in `traced/`). It segments the gun from the background, splits it into parts (stock, receiver, magazine, slide, frame ...), adds groove lines from the real edges and a stipple height map. Copy `traced/<name>` into `masks/<name>` before running `render.py`/`batch.py`.
