# SwapON: 3D scroll site

A scroll-driven 3D concept for [wearswapon.com](https://wearswapon.com), built like the
"Websites in 2027" reference: one object on one continuous journey, with the page changing
around it as you scroll.

## The story

| # | Chapter | What happens |
|---|---------|--------------|
| 0 | For every version of you | The base frame spins in |
| 1 | One frame. Built to bend. | It turns to face you (TR90 story) |
| 2 | Magnets, hidden in the brow | The camera moves in, the page goes dark green, the magnets glow |
| 3 | Hold it close. Click. | A clip-on drops in and snaps on with a pulse |
| 4 | Same frame. New mood. | The clip-on flips through 9 looks, and the page colour follows each one, like the chameleon logo. Clicking a swatch jumps to that look. |
| 5 | Made to fit flush | Exploded view with the real measurements |
| 6 | Square or Cat Eye | Square morphs into Cat Eye, with a Black / Clear finish toggle |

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
- **Looks, colours, prices:** the `LOOKS` list in `js/looks.js`.
- **Pacing:** `DUR` in `js/main.js` (a bigger number means more scrolling for that chapter).
- **Swapping in real product models:** replace the `Glasses` class with a glTF loaded through
  `GLTFLoader`, keeping the `base` and `clip` groups so the timeline still works.
