# Crystal Brain

See your Obsidian vault as cut crystals inside a glass brain. Every note is a crystal, and every link is a thread of light.

![A glass brain with colored crystals inside](images/crystal-brain.png)

## What you can do

- Drag to turn the brain, and scroll to zoom. You can fly right inside the glass.
- Point at a crystal to see its name and light up its links.
- Select a crystal to open that note in a new tab.
- Type in **Find a note** to light up matches. If there is only one, the view flies to it.

![Pointing at a note lights up the notes it links to](images/links.png)

Notes with more links get bigger crystals. New notes appear on their own, and the others stay close to where they were.

## Open it

Use any of these:

- The gem icon in the ribbon
- The command **Crystal Brain: Open**
- A link in any note: `[Open the brain](obsidian://crystal-brain)`

## Colors

Crystals use the color groups from Obsidian's graph view. If you have no groups, each top-level folder gets its own color. Groups that use `path:` and `file:` searches are supported, including several joined with `OR`. Other kinds of searches are skipped.

## Settings

- **Folders to leave out:** hides whole folders. `Templates` is hidden to start.
- **Match another note:** gives a note the same color and area as another one.
- **Rearrange the crystals:** places every note again from scratch.

## If it feels slow

Turn on **Lighter graphics** at the top of the view. The plugin also lowers its sharpness by itself when it can't keep up. It needs a computer with working 3D graphics (WebGL 2). It has been tried with a made-up vault of 2,500 notes, but very large vaults will be heavier.

## Privacy

Crystal Brain works entirely on your computer. It makes no network requests and collects nothing. It reads your note names, folders and links, plus the color groups in your vault's `graph.json`. It never changes your notes. It saves its settings and the position of each crystal, listed by note path, in its own `data.json`.

## Build it yourself

```
npm ci
npm run build
```

The brain shape in `src/mesh.js` is generated, not scanned from a real brain. `tools/make_shape.py` makes it and `tools/pack_shape.py` shrinks it (this step uses Blender's `bpy` module).

## Credits

The code was written by Claude, an AI model by Anthropic, for the owner of this page. 3D drawing uses [three.js](https://threejs.org) (MIT License).

## License

[MIT](LICENSE)
