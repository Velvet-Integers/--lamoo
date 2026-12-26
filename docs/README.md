# From five photographs to 8,064 characters

The [gallery inventory](gallery-inventory.csv) records the five [original photographs](../public/frames) in the order defined by [gallery.ts](../src/lib/lab/gallery.ts). The home page, film viewer and terminal use the same sequence.

| Stage | What to inspect |
| --- | --- |
| Decode | The original logo is a 1,024 px square. Each of the other four photos is 1,254 px square. |
| Sample | The renderer reduces each photo to a 112 × 72 pixel grid. Each sample becomes one character cell. |
| Expose | The average brightness sets the gamma curve. A small positional adjustment breaks up bands of identical glyphs. |
| Draw | A 1,008 px square canvas fits 9 × 14 px cells. Green, cream and orange ink retain cues from the colour photo. |
| Focus | The circular lens clips a magnified patch of the original photograph over the character grid. |

Open the terminal with **Ctrl K** or **⌘ K**, enter `gallery 1` and switch to **ASCII**. Move the pointer over the eyes. The crosshair should reveal both eyes without shifting the surrounding characters.

<img src="images/focus.png" width="340" alt="The cow's original eyes visible through the circular lens against the character grid">

[Renderer source](../src/lib/lab/ascii.ts) · [Asset tests](../src/test/local.test.ts) · [Run the inventory exercise](../README.md#the-five-photo-test)
