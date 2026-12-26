# Ad ideas with evidence, and tests that teach you something

**Where hooks come from.** Best first: a customer's own words (reviews, messages, sales calls), comments under past ads, ads of theirs that did well, a rival's ad that has been running for months. A long run suggests an ad works; it doesn't prove it. Everything else is `guess`, and that's fine if you say so.

```
node scripts/ad-tests.mjs evidence creative/<job>/hooks.json
```
If every hook is a guess, ask the user for reviews or messages before making a batch. Ten real sentences beat a hundred invented ones.

Rival ads go in a small table: angle, offer, format, first seen, still running. Borrow the angle, never the words or pictures.

**A test changes one thing.** `plan.json` holds the question, the one change, why it's worth testing, which ad you expect to win and why, today's rate, the smallest gain worth having, and an end date. Then:

```
node scripts/ad-tests.mjs plan plan.json      says how many people each ad needs
node scripts/ad-tests.mjs lock <test>         before launch. The prediction can't change after this
node scripts/ad-tests.mjs result <test> --shown a=5200,b=5100 --acted a=61,b=92
```

- It won't name a winner before the date and the numbers are reached. Checking daily and stopping on a good day is how people fool themselves.
- Small budget? Test big differences (another idea, not another shade of blue). They need far fewer people.
- An ad is "worn out" only when its rate falls over weeks, never from one look.
- Up to five tests at once. Under twenty finished tests, call any pattern a hunch.
