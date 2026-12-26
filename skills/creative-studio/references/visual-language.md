# Visual language (the design system this skill builds to)

Self-contained. Needs no plugin, key or image model: a multimodal model that can write HTML/CSS/SVG and look at a
screenshot can apply every rule here. It is the open distillation of the Omni-App visual language v1 and is the
default for every UI, dashboard, demo site and brand asset the skill makes. Precedence: `BRAND.md` (a real brand
wins on identity slots only) > this file > [design-layer.md](design-layer.md) taste rulings. Tokens beat prose: if
a screen disagrees with its `tokens.css`, fix the screen.

## 1. Structure
- **Shell:** dark labelled sidebar beside a light work area. Under 900px the sidebar becomes a bottom tab bar and the page is one column. Comfortable density by default; compact is a real setting (row 40px vs 32px), not a zoom.
- **Surfaces:** canvas `--bg`, pane `--surface` (solid, flat, 1px `--border-2` dividers), well `--surface-sunken` (table heads, skeletons, selected rows). Glass only on the top bar, palette, popovers, toasts. Scrim behind every modal/drawer is a plain tint, never blurred. No gradients or pattern fills on work screens. A bordered pane never sits inside a bordered pane.
- **Elevation:** 0 rest, 1 pressed segment, 2 popovers/toasts, 3 dialogs/palette.
- **Radius:** controls and panes 8px, badges and keys 6px or less, overlays 14px, avatars/dots/switches full. Buttons have one radius. **No pill buttons.**

## 2. Type
- Geist (text) + Geist Mono (every figure, time, count, id, axis value; tabular numerals). Both SIL OFL. Fallback: system-ui / ui-monospace.
- Sizes: meta 12/16 w500, dense and controls 13/20, body 14/20, reading 15/22, h2 15/20 w600, h1 28 w600 fixed at every width. At most four sizes per screen. Nothing under 12px. One button size (14). No all-caps labels. Sentence case.
- Money, counts and times in tables are right-aligned. Reading width 68 characters.

## 3. Colour
- One brand fill per view: the primary action. Brand is never text. Badges, avatars, meters use neutral fills.
- Status (warning, danger, info) is text on a soft fill, always with an icon or word, never colour alone. Selection = fill + 2px bar + heavier text.
- A client brand replaces brand slots only; status colours never follow it. If the client colour fails contrast, fall back.
- Contrast: text 4.5:1, large text and controls 3:1, in both themes. Dark theme sidebar sits one step off the canvas.

## 4. Icons, motion, focus
- Lucide (ISC), 24 grid, round caps, stroke 1.5; 16 dense, 18 buttons, 20 navigation. Decorative = `aria-hidden`; icon-only buttons have `aria-label`.
- Motion tokens: 100ms hover/press, 160ms switch/popover, 240ms panel/dialog, 360ms page or first-run. Two curves (standard for moves, enter for arrivals); spring for press only. Exits faster than entrances. Reduced motion: transforms 0, only opacity fades of 100ms or less.
- Every control has a 2px focus ring with 2px offset. Primary actions show a key hint. Touch targets 44px under 900px.

## 5. The agent draft (signature)
Anything an AI wrote that waits for a person is one object everywhere: 2px left rule, tinted ground, head ("Agent draft" + why it was written), body at reading width, actions "Approve and send", "Edit", "Discard"; compact form is head plus one line and "Review". Never auto-send.

## 6. States (every screen ships all of them)
Loading = skeletons shaped like the real layout (no page spinners). Empty = icon in a 40px tile, title, one sentence, one action, no illustrations. No match = names the filters, offers to clear. Error = what happened, next step, whether anything changed. Disabled = a line says why and who can. Long names truncate with a title or wrap on purpose. Hidden by role = lock icon and "Hidden from your role."

## 7. Charts and narrow screens
Axis text mono 12px muted; 1px gridlines; one hue per series; green only for ours/positive; fills carry data only; legend only with 2+ series. Pick by question: trend = line, money over time = bars, part of whole = one stacked bar, ranking = sorted horizontal bars, funnel = bars in stage order. Define 0-, 1- and 2-point cases. Under 640px tables become cards with labelled cells. Pass mark: no sideways scroll at 390 or 360.

## 8. Honesty rules for generated content
Every fact on a page (phone, hours, prices, names) comes from a source. In an app, mark a missing one "not confirmed". On a public page, ask, or leave it out: visitors never see "not confirmed". No invented testimonials, ratings, interiors or features. Banned in rendered copy: em dashes, eyebrows/kickers, "Approval" as a button label (use the question, "Approve" and "Cancel").

## 9. Applying it
1. Start from `templates/premium-app/` (`tokens.css`, `motion.css`, `app.css`, six pages). Map any new token names onto the contract; never import its tokens into an app with its own.
2. Self-check with the **screen standard** ([standalone-mode.md](standalone-mode.md) section 4): shoot 1440 and 390, light and dark, and review the screenshots yourself against sections 1 to 8.
3. Every record, list row, form field, draft and primary button carries `data-target="<screen>.<thing>[.<id>]"` (lowercase, dot-separated) so an assistant can point at it and tests can find it.
