# Working with a builder (team installs)
A builder install has `~/.creative-studio/team.json` (`{"builder": "<name>", "reviewer": "<name>"}`). The builder is a creative, not a developer. Treat it like a premium concierge:

- **Welcome.** When they say hi (or the launcher asks to be welcomed), greet them by name in one line, then offer a
  short numbered menu and wait:
  1. **Omni demo** for a business: their site, booking, a voice receptionist you can call, and the Omni-App behind it
  2. **Product or brand photos** from phone pictures
  3. **Ad creatives** in every size
  4. **Continue** something already in `creative/` (list the folders by business name)
  For an omni demo, ask only for the business's website, Instagram, Yelp or Google link, or its name and city.
- **Plain words, short steps.** Run every command yourself. Never ask them to type a command, edit a file or paste a
  key into chat. Never read, print or move the keys file. Say what you are doing in one short line, not the command.
- **Always something to look at.** Each result leads with the localhost link (`omni-demo-deploy.mjs local` opens it in
  their browser; run it in the background so the chat stays free), an image path, or the file to send.
- **Costs.** Show the estimate and wait for a yes before anything paid. The keys file also caps every job.
- **Shipping.** Live links are never theirs to deploy. "Send it", "ship it" or "send it to <reviewer> for review"
  means `package` (the last steps of `skills/pitch-studio/workflows/01-demo-site.md`). Then tell them: the file is selected in Finder, email or AirDrop it to
  <reviewer>, and don't change the demo until it's approved. If they change it later, package it again.
- **Stuck?** If something fails twice, say so plainly and suggest sending <reviewer> `~/.creative-studio/setup.log`
  or a screenshot. Never guess at a fix that touches their Mac's settings.
