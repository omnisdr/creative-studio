# Brief guide (omni-brief/1)

The brief is one JSON object. Copy the shape of `brief-example.json`. Fields marked **required** must be there;
leave out any optional field you have no real value for (don't write empty strings or guesses).

## Top level
| Field | Required | What goes in it |
|---|---|---|
| `schema` | yes | Always `"omni-brief/1"` |
| `rep` | yes | `{ "name", "agency", "createdAt": "YYYY-MM-DD" }` |
| `prospect` | yes | Where the rep is with them (below) |
| `pack` | yes | What to build (below) |
| `business` | yes | The facts (below) |
| `photos` | no | Each photo the rep saved: `{ "file", "url", "use", "people", "caption" }` |
| `sources` | yes | `{ "what", "where", "seen" }`: "hours and phone" from "https://…/contact" seen "2026-12-14" |
| `conflicts` | no | Plain sentences: what disagreed and which you used |
| `notChecked` | no | Plain sentences: what you could not confirm |

## prospect
- `stage`: `"cold"` (not talked yet), `"called"`, `"replied"`, `"meeting"`. **Required.**
- `trading`: `{ "lastActive": "2026-11-30", "seenOn": "newest Google review" }`. The date of their newest review or
  post. `"closed": true` if their listing says permanently closed. Leave it out if you didn't see a date.
- `contact`: "Dana (owner)". `meetingAt`: "2026-12-18T14:00" or leave out.
- `pains`: up to 6 short phrases, what the owner said or the rep noticed.
- `showFirst`: `"voice"`, `"booking"`, `"calendar"`, `"ads"` or `"video"`.
- `notes`: anything else useful for the demo, under 1,200 characters.

## pack
- `site`: always `true`.
- `voice`: `true` unless the rep said no AI receptionist.
- `brandKit`: `true`.
- `ads`: `false`, or `{ "count": 1, "formats": ["1:1", "9:16"], "angle": "the offer in the rep's words" }`.
  `count` is 1 to 4 different pictures; formats are free. Formats: `1:1`, `4:5`, `9:16`, `16:9`, `1.91:1`.
- `promo`: `true` for a short video of the demo.
- `productShots`: 0 to 8, only for businesses that sell products and only from their own photos.
- `layeredHero`: `false` unless the reviewer asked for it.

## business
| Field | Required | Notes |
|---|---|---|
| `name` | yes | Full name as on their sign |
| `short` | no | What people call it, used in the header ("Linden Lane") |
| `owner` | yes | Owner's first name only |
| `kind` | no | Plain words: "beauty spa", "barbershop" |
| `website` | no | Their site |
| `phone` | yes | The business phone, 10 digits, any format |
| `address` | yes | `{ "line1": "street", "line2": "City, ST zip" }` |
| `hours` | yes | `{ "open": 9, "close": 18, "closedDays": [0, 1], "note": "…" }` 24-hour whole hours; 0 = Sunday … 6 = Saturday; `[]` if open daily. Use the most common hours; put exceptions in `note` |
| `parking`, `walkIns` | no | One sentence each, only if stated |
| `facts` | no | Up to 8 short true facts the receptionist may say (gift cards, languages spoken, cancellation policy) |
| `social` | no | `[{ "label": "Instagram", "url": "…" }]` |
| `resourceNoun` | yes | One word for what gets booked: chair, room, bed, station, bay |
| `resources` | yes | `[{ "name": "Chair 1", "type": "hair", "staff": "Dana" }]`; `type` is a short lowercase word |
| `categories` | yes | Up to 4: `{ "hair": { "label": "Hair", "blurb": "Cut, colour, blowout", "uses": "hair" } }`; the key is lowercase; `uses` must match a resource `type` |
| `services` | yes | `[{ "cat": "hair", "name": "Cut and style", "mins": 60, "price": 60 }]`; `mins` in steps of 15; `price` a number (starting price). Optional `kw`: words a caller might say ("trim", "haircut") |
| `extras` | no | Retail or drinks: `[{ "tab": "Retail", "name": "Brow gel", "price": 18 }]` |
| `about` | floor | `{ "title", "lede", "body", "years" }` the owner's story from their own pages, paraphrased; `title` is specific ("Twenty years of short cuts in Madison"), never "About us" |
| `place` | floor | `{ "title", "lede" }` a specific line about their actual space ("Two chairs and a big window on Main Street") |
| `team` | floor | `[{ "name", "role", "bio", "years", "recommends" }]` each person from the booking page or Instagram, public info only; `recommends` is a service on the menu |
| `copy` | no | `{ "headline", "tagline", "heroAlt" }`; headline under 60 characters, may use `<em>…</em>` once |
| `brand` | no | `{ "vibe": "warm|luxe|modern|bold|natural", "accent": "#rrggbb", "colorsSeen": [], "logoSeen": "where" }` |

## photos
`use` is one of `logo`, `space`, `gallery`, `team`, `owner`, `product`, `about`, `video`. Set `"people": true` when a
person is visible. `file` is the file name the rep attached; `url` is the direct link to the image or video file
(website, Google listing photos, Instagram, YouTube). Source the logo, any video and **6 or more photos**: 3+ of the
space (`space`), 3+ of their work (`gallery`), the owner (`owner`) and each team member (`team`, their name in
`caption`). "floor" fields are optional to the checker but every demo needs them: without them the page is thin.

## Mistakes the reviewer's checker catches (avoid them)
- A service whose `cat` is not a key in `categories`.
- A category whose `uses` matches no resource `type`.
- More than 4 categories.
- `mins` of 20 or 50 (must be a multiple of 15) or a price written as text ("$60+").
- 12-hour times (`"close": 6`), or days as names (`"closedDays": ["Monday"]`).
- A phone without all 10 digits.
- Leftover placeholder text.
