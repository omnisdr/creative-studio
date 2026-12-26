# The demo floor

The minimum every omni demo meets before anyone sees it, hand-built or from the hub. It was set by the best demo we
shipped (its page, styles and phone/desktop screenshots sit in the local floor folder, `creative/floor/`, which the
design agent reads as `REFERENCE/floor/`). A demo can go past this; it never ships below it.

## The page (in this order unless the design has a reason)

| # | Section | What makes it floor, not filler |
|---|---|---|
| 1 | Hero | An art-directed plate made from **their own room** (Nano Banana: the real space recomposed and lit, the owner blended in on the right third when there's an owner photo, left third calm). Their real logo as a crest. A headline about *them* ("Hair, lashes and skin, under one chandelier"), never "Welcome to X". Book and Call buttons. A real phone recompose, not a crop. |
| 2 | Menu | The tabbed service menu beside their real work (the 3D carousel of their posts or work photos). Category blurbs in plain words. |
| 3 | Place | A descriptive heading about the actual space ("Marble floors, stone walls, a team that knows your order"), a lede in their voice, a mosaic of 3 or 4 real photos (front, chairs or rooms, details). |
| 4 | Meet the owner | Their photo, a specific heading, years and story from their own pages, a Book button. |
| 5 | Team | Each person: photo, name, role, years, a line about them, what they recommend (only what their pages say). |
| 6 | Visit | Real address with directions, phone, hours as they really are, parking, socials, the map. |
| - | Footer | The concept-preview line. |

## The rules

- **Real and descriptive.** Every heading says something true and specific about this business. Banned as headings:
  Services, Our services, Gallery, About, About us, Contact, Contact us, Welcome, Our work, Portfolio, Location.
- **Their pictures, everywhere.** Every photo the build placed is used. 6 or more real photos on the page when they
  exist (3+ of the space, 3+ of their work), plus the owner and team.
- **Merged imagery.** The hero is the AI plate when one exists (`img/hero.jpg` is then the plate, made from their
  photos). Extra AI pictures (`img/ai-*.jpg`) go where they lift the page.
- **Brand from their identity.** Colours from their logo and room, type with a stated reason (hallmark), one signature
  moment (scroll-craft), premium components restyled to the brand (premium-kit, pulse).
- **Not three sections and done.** Hero, menu and visit alone is below the floor. When the brief is missing the
  story, team or photos, the page says less, but the hub warns the rep to go and find them.

## How it is enforced

- The brief check warns the rep (in Gemini) when the photos, owner story, team or place line are missing.
- The hub fills the kit's place, owner and team sections from the brief and photos, and makes the AI hero plate
  (`scripts/lib/hub-imagery.mjs`, under the reviewer's spend approval, at most the per-demo limit).
- Every design change passes `floorCheck` (`scripts/lib/hub-design.mjs`) on the built page: sections present for the
  material that exists, the photos used, no generic headings, enough real copy. A design that drops below the floor is
  sent back to the design agent with the reasons.
