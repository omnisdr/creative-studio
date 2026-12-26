# HTML-in-Canvas: live DOM as a texture (optional enhancement)

Used by [08-web-ui](../workflows/08-web-ui.md) and [04-scroll-site](../workflows/04-scroll-site.md) when an
**Experience**-mode page wants real, clickable UI mapped onto a 2D / WebGL / WebGPU surface (a product cube whose faces are the
live app screens, a data table that rises into a 3D scene, a monitor that lights a room). Built from the Chrome
platform docs, not from any gallery piece: re-implement the technique, never copy someone's artifact.

**Rule zero: it is an enhancement, never the page.** The plain-DOM version must ship first and must be complete.
Wire the canvas path on top, behind feature detection.

## Status (check before relying on it)

Sources: [Chrome: HTML-in-Canvas](https://developer.chrome.com/blog/html-in-canvas) (stable announcement, 2026-10-26),
[origin-trial changes](https://developer.chrome.com/blog/html-in-canvas-ot-changes),
[WICG explainer](https://github.com/WICG/html-in-canvas). Chromium only; Safari and Firefox unconfirmed.
The two Chrome posts disagree on status (one says stable in Chrome 157, the other says the origin trial runs through
Chrome 160). Treat per-context availability as unconfirmed and **detect every method you call**.

## Current API names (Chrome 155+)

| Need | API |
|---|---|
| Opt a canvas in | `<canvas content="drawable">` (was boolean `layoutsubtree`, Chrome ≤154) |
| Opt a child in | `drawable` attribute on the descendant |
| Draw (2D) | `ctx.drawElementImage(el, dx, dy)`; returns `undefined` (it used to return a `DOMMatrix`); hit-test geometry syncs automatically |
| Redraw trigger | `canvas.onpaint` / `'paint'` event (fires only when a snapshot would differ); `canvas.requestPaint()` for continuous animation |
| Draw (WebGL) | allocate with `texImage2D`, then `gl.texElementSubImage2D(target, level, x, y, el)` (was `texElementImage2D`; no longer allocates) |
| Draw (WebGPU) | `queue.drawElementImageToTexture({ source, sourceX, sourceY, sourceWidth, sourceHeight }, { texture, size })` |
| Make it clickable in 3D | `canvas.updateElementGeometry(el, { canvasTransform, canvasClip, preserveHitTestOrder })`; **you** supply the texture-to-canvas transform in WebGL/WebGPU |
| Worker hand-off | `canvas.captureElementImage(el)` returns a transferable `ElementImage` |

Draw only inside `paint`: `drawElementImage` throws before the first snapshot exists, on an element without `drawable`,
and on an element with another canvas ancestor. DOM changes made inside `paint` show next frame.

## Feature detection (always)

```js
export const supportsHtmlInCanvas = () => {
  if (typeof document === 'undefined') return false;
  const c = document.createElement('canvas');
  c.setAttribute('content', 'drawable');
  return c.content === 'drawable';            // undefined where unsupported
};
// per context, before calling:
//   typeof CanvasRenderingContext2D.prototype.drawElementImage === 'function'
//   'texElementSubImage2D' in WebGL2RenderingContext.prototype
//   typeof GPUQueue !== 'undefined' && 'drawElementImageToTexture' in GPUQueue.prototype
```

Chrome 150–154 builds used `layoutsubtree` and older call signatures: do not target them; fall back to the DOM path.

## Minimal 2D pattern

```html
<canvas id="c" width="600" height="400" content="drawable">
  <div id="card" drawable><button>Book now</button></div>
</canvas>
<script>
  const c = document.getElementById('c'), card = document.getElementById('card'), ctx = c.getContext('2d');
  c.onpaint = () => { ctx.reset(); ctx.drawElementImage(card, 20, 20); };
</script>
```

Size the bitmap to CSS size × `devicePixelRatio` with a `ResizeObserver`.

## What never reaches the canvas (by design)

Cross-origin `<iframe>` / `<img>` content, `url()` references (`background-image`, `clip-path`), tainted canvases, cross-origin
SVG `<use>` / `<pattern>` / `<feImage>`, system colors, spellcheck marks, visited-link state, autofill not visible to
script, subpixel text AA, video controls, IME popups. Design every textured surface with same-origin, self-hosted assets,
and expect text to be greyscale-antialiased.

## Craft rules (the bar from [craft-floor](craft-floor.md))

1. **DOM fallback first.** `if (!supportsHtmlInCanvas()) render the plain page`. Same content, same links, same CTA. The
   fallback is the shipped product for Safari, Firefox and anything below Chrome 155.
2. **Accessibility stays in the DOM.** Drawable children remain in the accessibility tree like normal DOM (`aria-hidden` and
   `inert` still apply). Keep real headings, labels, focus order and visible focus rings; do not hide the only copy of text
   behind a bitmap. Test with keyboard-only navigation.
3. **Real interactions or none.** If a face of a 3D object looks clickable it must be: call `updateElementGeometry` with the
   true transform on every paint, and verify with a click at the projected position.
4. **`prefers-reduced-motion`:** no auto-orbit, no scroll-jacked rotation; show a static composed frame.
5. **Performance budget:** `requestPaint()` only while something animates; stop on `visibilitychange`; cap DPR at 2;
   reallocate WebGL/WebGPU textures only when the element size changes.
6. **Data honesty:** textured screens show real or clearly labelled sample data. Client or prospect data never goes on a
   public page.
7. **Verify in a real Chromium** (`craft-lint.mjs --render` + a screenshot at 1440×900 and 390×844), and again with the
   feature forced off to prove the fallback.

## Starter ideas that fit this kit

- **Product cube:** each face is a live, clickable product screen; drag to rotate; keyboard arrows rotate; DOM tab list fallback.
- **Numbers as a skyline:** a real table whose rows extrude into towers; the table stays selectable and readable.
- **Guided tour, then hand over control:** ~20 s scripted camera path, then free orbit; skip button always visible.
