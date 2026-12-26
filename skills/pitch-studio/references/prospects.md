# Prospects: who to pitch, how to follow up, when to stop

## Before you build

Three checks, in this order. Stop at the first "no".

1. **Did they ask you to stop?** `node <skill>/scripts/pitch-hub.mjs dnc list`. A match on the name, the phone number or the
   email is enough. The hub checks this again when a brief arrives, so a rep can't build for them by accident.
2. **Are they still open?** Find the date of their newest customer review or their own newest post and put it in the brief
   (`prospect.trading.lastActive`, with where you saw it in `seenOn`).
   - Listing says permanently closed: stop.
   - Nothing newer than six months, and nobody has talked to them: call first.
   - No date found: say so. It is unknown, not fine.
3. **What is wrong with their site today?**
   ```
   node <skill>/scripts/prospect-check.mjs look their-site.com another-site.com
   ```
   It opens each home page as a phone would and lists what a customer runs into, worst site first. Check each point on
   your own phone before you say it to an owner. The order is for choosing who to call: never show it to anyone or call it a
   score. A site that blocks automated visitors comes back as unknown.

## The before and after picture

```
node <skill>/scripts/prospect-check.mjs card their-site.com creative/<slug>/site --name "<Business>" --out creative/<slug>/before-after.png
```

One picture, their site today beside the new one, on a computer and a phone. Both are real screenshots taken that day, and the
picture says the date. Send it only to the owner: posting it in public makes fun of their site.

## Visits

A demo on the hub counts how often it was opened, how far down people read, and whether someone tried the booking or the
call. It counts only after a real tap or scroll, so email scanners and link previews don't look like interest. It keeps no
names, addresses or cookies, and the footer says visits are counted. It cannot tell you **who** opened it.

Open a demo once with `#team` at the end of its address and that browser is never counted.

## Follow-ups

- At most **three contacts** for one demo, at least **four days** apart. Then leave it.
- The rep tells their assistant what they sent (`log_contact`); it works out the next date.
- `follow_up_draft` writes the message. A person reads it, changes it and sends it. Nothing here can send.
- A marketing email to a US business needs your real postal address and a working way to say no, and a request to stop must be
  honoured within 10 business days ([FTC guide](https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business)).
  There is no exception for emails to businesses. Drafts are refused until the address is set:
  `pitch-hub.mjs init --postal-address "12 Main St, Springfield, IL 62701"`.
- Other countries have other rules, and some need permission first. The tool says "unknown" there. Check before you send.
- Texts and automated calls have stricter rules than email. Send texts one at a time, by hand, only to someone who gave you
  their number for that.

## When someone says stop

Any rep adds them, at once: "don't contact them" to the assistant, or

```
node <skill>/scripts/pitch-hub.mjs dnc add "<Business>" --phone "<number>" --why "asked on the phone"
```

From then on no demo is built for them, no approval goes through and no message is drafted, for every rep. Take their demo down
with `pitch-hub.mjs retire <demo>`. Only the reviewer can take a business off the list, and only when the business asks.
