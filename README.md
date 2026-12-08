# Foosball Fever '76

A full-screen, browser-based 3D foosball game. The game uses a locally bundled Three.js build, the Blender table scene, and custom player models and soundtrack.

## Run locally

From this folder, start a static server and open its root URL:

```powershell
python -m http.server 8000
```

## Promo assets

- `assets/foosball-promo.png` is the site and social preview artwork.
- `assets/foosball-promo.mp4` is the 14-second promo reel with the game's funk track.
- `assets/foosball-table.blend` is the editable Blender source scene.
- `tools/render_promo.py` renders the motion-poster reel from the artwork and game track. Use `-- --preview` to render a still preview.
- The editable 3D source is `assets/foosball-table.blend`; its runtime model is `assets/foosball-table.glb`.
