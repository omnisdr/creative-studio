# Show it, let them point (choosing and changes)

People can't describe a look, but they can choose between two and point at what's wrong. Both pages below open in the user's browser, run only on this computer, and are free.

## Choosing: 2 to 4 sketches, before anything expensive

Make them quickly: real words, real product, no polish. They differ in the picture, not only in the colour ([concept](concept.md)). In a web sketch, mark the words the user may change with `data-edit="headline"`.

```
node scripts/review.mjs pick sketches/a.html sketches/b.html sketches/c.html --ask "Which opening?" --out creative/<job>/choice.json
```

It waits, then prints what they chose, why, and any words they rewrote. Use those words exactly. Put the choice in `job.md` as a `DECISION:` line. Exit 3 means nobody answered: that is not a choice, so ask in chat.

## Changes: they click on the spot and say what's wrong

```
node scripts/review.mjs point creative/<job>/final.png creative/<job>/site/index.html --log creative/<job>/comments.jsonl
node scripts/review.mjs list --log …                 # what is waiting
node scripts/review.mjs take c1 --log …              # you're on it
node scripts/review.mjs done c1 --note "Lifted the shadows on the left" --before old.png --after new.png --log …
```

- Works on pictures, web pages and films (a film comment keeps the second).
- Change only what was pointed at. Then run `point` again: they see before and after, and press **Yes, that's right** or **Not yet**.
- You can't accept a comment for them. A job with open comments isn't finished.
- Films open in the video editor have the same thing built in: `editor_comments` and `editor_comment_reply`.

## When a page can't open

In a cloud session, on a phone, or in a browser chat the user can't reach this computer. Show the pictures in the chat, numbered, and ask with a multiple-choice question. For a website, show a computer and a phone screenshot of each. For changes, number the parts of the picture and ask which number.
