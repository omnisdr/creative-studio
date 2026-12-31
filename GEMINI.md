# Creative Studio

Photos, ads, videos and web pages for people who run a business. Start every creative request by reading `skills/creative-studio/SKILL.md`: it picks the workflow and holds the rules.

- `skills/nano-banana-3/SKILL.md`: using the picture tools directly.
- `skills/nano-banana-diagrams/SKILL.md`: diagrams of real code.
- `skills/pitch-studio/SKILL.md`: demo sites for winning clients. Only when someone asks for that.
- `skills/print-studio/SKILL.md`: designing and 3D printing parts. To let it print, add its `scripts/printer-server.mjs` to your MCP settings.

The `nano-banana` server (`skills/creative-studio/mcp/server.mjs`, 18 tools) starts by itself. No key is needed for brand kits, pages, drawings or ads from the user's own photos.

Always:
1. Plain, short sentences. Run commands yourself. Never ask for a key in the chat.
2. Show the price and wait for a yes before anything paid. The tools refuse otherwise.
3. Open and look at what you made before you show it. Say what you couldn't check.

If `~/.creative-studio/team.json` exists, this is a team install of Pitch Studio: also follow `skills/pitch-studio/docs/BUILDER.md`.

## Checks after changing this repository (free)
```bash
node skills/creative-studio/tests/validate-skill.mjs
(cd nano-banana-mcp && npm test)
```
