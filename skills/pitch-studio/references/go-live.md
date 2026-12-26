# Go live: from demo to the business's real site

The owner said yes. A demo has sample prices, a pretend booking calendar and a "not the live site" footer. All of that has to
go, and the facts have to be theirs. Free until you publish, and nothing here publishes.

## 1. Sit down with the owner

Read them the hours, address, phone, every service, its length and its price. Fix `business.json` as you go. Ask for:

- the web address the site will use, and who can change its settings
- the booking system they use now, and its public link (Square, Fresha, Vagaro, Booksy…). None yet? "Book" becomes
  "Call to book"
- a yes, in writing, for every photo that shows a person
- how they want to be asked for changes later

Add this to `business.json`:

```json
"live": { "host": "lindenlane.com", "bookingUrl": "https://book.example.com/lindenlane" }
```

Then record that they confirmed it. Any later change to a price, the hours or the address needs their yes again:

```
node <skill>/scripts/omni-golive.mjs confirm --biz creative/<slug>/business.json --by "Dana Reyes"
```

## 2. Build the real site

```
node <skill>/scripts/omni-demo-scaffold.mjs --biz creative/<slug>/business.json --img creative/<slug>/img --out creative/<slug>/live --live
```

`--live` leaves out the pretend booking, the call demo and the owner's view, lets search engines in, and puts the business's
details in the page in the form search engines read.

The AI receptionist is not part of a live site. It works in the demo with a pretend calendar. Connecting one to a real phone
line and a real calendar is a separate job, with its own rules on recording and on telling callers they're talking to an AI.

## 3. Prove it

```
node <skill>/scripts/omni-golive.mjs questions --biz creative/<slug>/business.json --site creative/<slug>/live
node <skill>/scripts/omni-golive.mjs check --biz creative/<slug>/business.json --site creative/<slug>/live --demo https://<hub>/<demo>/
```

`questions` prints the page as a search engine or an assistant first reads it, with no script run, and five things a customer
asks. Answer each one from those words only and paste the exact words into the file it names. If you can't answer one, customers
can't either: fix the page.

`check` stops on anything left from the demo, a 555 phone number, a price that differs between the page and `business.json`,
facts the owner hasn't confirmed, a page still hidden from search, or a demo that is still open to search. It says what to
fix. Don't work around it.

## 4. Publish, and take the demo down

A person publishes, on the business's own hosting account if they have one, so they own it. Then:

- open it on a phone, book (or call), and check the map
- `pitch-hub.mjs retire <demo>`, so two versions of their business aren't online
- `node <skill>/scripts/omni-golive.mjs note --biz creative/<slug>/business.json --out creative/<slug>/google-profile.md`: a page
  for the owner on keeping their Google Business Profile in step with the site

Hand over: where the site lives, who can sign in, how to ask for a change, and what isn't included.
