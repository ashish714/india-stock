# SwapON: 3D scroll site

A scroll-driven 3D concept for [wearswapon.com](https://wearswapon.com), built like the
"Websites in 2027" reference: one object on one continuous journey, with the page changing
around it as you scroll.

## The story

| # | Chapter | What happens |
|---|---------|--------------|
| 0 | For every version of you | Full-screen campaign photo; scrolling zooms into the orange frames and hands over to the 3D glasses |
| 1 | One frame. Built to bend. | The top frame lifts off, leaving the base on a white studio sweep |
| 2 | Magnets, hidden in the brow | Macro shot on dark green with glowing magnets and floating dust |
| 3 | Hold it close. Click. | A clip-on drops in and snaps on with a ring pulse and sparks |
| 4 | Same frame. New mood. | Each new look pours into the clip-on like liquid filling a glass: a stream drops in from above and the colour rises from the bottom with a wavy surface. The backdrop and a giant name behind the glasses change too. The ← → arrows (and the studio swatches) pour in a look on click. |
| 5 | Made to fit flush | Exploded view with the real measurements |
| 6 | Make it yours | Studio: pick Square / Cat Eye, Black / Clear and any clip-on; the 3D updates as you click, the price adds up, and you can drag to turn the glasses |

Then come the campaign photo gallery, the three bundles with prices, and the footer. Shop
links go to the live wearswapon.com pages.

## How it's built

- **No build step.** Plain HTML, CSS and ES modules. The libraries are copied into `vendor/`:
  Three.js r187 (minified), GSAP 3 with ScrollTrigger, and Lenis for smooth scrolling.
- **The glasses are generated in code** (`js/glasses.js`) from the real frame measurements,
  not loaded from a model file. The clip-on patterns (plaid, gingham, daisies, denim,
  gradients) are drawn on canvases in `js/looks.js`.
- `js/main.js` holds one pinned GSAP timeline. Each chapter has a length in `DUR`, and its
  tweens move a small state object (`S`) that the render loop reads.
- Works on phones (glasses above, text below), respects reduced-motion settings, and shows a
  campaign photo if WebGL isn't available.

## Run it locally

ES modules need a web server (opening the file directly won't work):

```bash
cd swapon-3d && python3 -m http.server 8000
```

Then open http://localhost:8000.

## Editing

- **Copy:** `index.html`, one `<article class="chapter">` per chapter.
- **Looks, backdrop colours, prices:** the `LOOKS` list in `js/looks.js` (`bgA` is the backdrop centre, `bgB` the edge).
- **Scene colours** for the non-swap chapters: `SCENES` in `js/main.js`.
- **Pacing:** `DUR` in `js/main.js` (a bigger number means more scrolling for that chapter).
- **Swapping in real product models:** replace the `Glasses` class with a glTF loaded through
  `GLTFLoader`, keeping the `base` and `clip` groups so the timeline still works.
