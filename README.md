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
- `assets/foosball-controls-tutorial.mp4` is the 30-second controls guide linked from the game and rules pages.
- `assets/foosball-table.blend` is the editable Blender source scene.
- `tools/render_promo.py` renders the motion-poster reel from the artwork and game track. Use `-- --preview` to render a still preview.
- The editable 3D source is `assets/foosball-table.blend`; its runtime model is `assets/foosball-table.glb`.

## Rules and online rooms

- `rules.html` is the public game guide with controls, lobby formats, game rules, and links to the current ITSF rule index and English Standard Matchplay Rules PDF.
- Online rooms use the PlayButterflyFx Worker Durable Object at `/foosball/api/room` and `/foosball/room/<CODE>`. The host simulates the match and relays rod inputs and state snapshots to guests.
- The room Durable Object source is `server/foosball-room.js`; the PlayButterflyFx Worker binds it as `FOOSBALL_ROOMS` and routes those paths to it.
- Room formats include two-player singles, three-player split sides (host selects the one-player side, HOME by default), three-player tag rotation, three players plus a bot in doubles, and four-player doubles. Open seats can be filled with bots before the host starts.
- The browser simulation remains playable locally in Solo vs Bot and same-device modes.
