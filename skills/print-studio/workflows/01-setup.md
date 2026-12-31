# 01 · Set up the tools and the printer

Designing needs no printer. Do only the parts this person needs today.

## Intake

Run `node scripts/printer.mjs` first. Then, only if it isn't clear:

**Q1** · header `Printer`
> "Which printer do you have?"
> - **Bambu Lab A1 (Recommended)** — "The larger one, 256 mm plate"
> - **Bambu Lab A1 mini** — "180 mm plate"
> - **None, or another one** — "I'll design and check parts, and you print the file your own way"

**Q2** — only when they want printing from the chat · header `Connect`
> "To print from here, the printer has to switch to local control. That turns off the Bambu Handy app and cloud printing while it's on. Is that OK?"
> - **Keep it as it is (Recommended)** — "I prepare the file, you press print in your slicer. Nothing changes"
> - **Switch it** — "I can start prints after your yes, and watch the camera"

## Decide

- **"Keep it as it is"** is a complete setup. Everything in [02-design](02-design.md) works, and [03-print](03-print.md) ends with them pressing print.
- Another make of printer: copy `printers/a1.json`, fill it in from the maker's own specifications, and use `--printer <name>`. Checking works; printing from here is for Bambu Lab only.

## Steps

1. **Missing tools.** `printer.mjs` names each one with the command. Say what it's for, ask once, then run it. uv is for designing. OrcaSlicer or Bambu Studio is for slicing.
   The first part made takes a few minutes, because it fetches the design engine (a few hundred MB each for CAD and Blender, once).
2. **Local control, on the printer's own screen** (only after "Switch it"). Settings, then the network page: turn on **LAN Only Mode**, then **Developer Mode** below it and accept the warning.
   No Developer Mode there? The A1 needs firmware 01.05.00.00 or newer. Menus move between versions: Bambu's page is
   https://wiki.bambulab.com/en/knowledge-sharing/enable-developer-mode. In this mode anyone on the same network who has the code can control the printer, so keep it off guest Wi-Fi.
3. **The settings file.** `node scripts/printer.mjs setup --model a1` makes it and opens it. They type in the address, serial number and access code from the printer's screen, and save.
   Never ask for these in the chat, and don't open the file yourself.
4. **Keep the address.** Suggest they reserve it for the printer in their router, or the connection breaks when it changes.
5. **The connection.** In Claude Code the add-on brings it: restart the app. Elsewhere, add this to the app's MCP settings, with the full path:
   `{ "mcpServers": { "printer": { "command": "node", "args": ["<skill>/scripts/printer-server.mjs"] } } }`.
   It fetches `bambu-printer-mcp`, a separate open-source program. Don't also add that one directly: calls to it would skip the approval.
6. **Their own print settings.** Ask if they have settings they like in the slicer. Have them save a project there as `.3mf`, then `save_template` with a clear name:
   `a1-strong-petg`, `a1-fine-pla`, `a1-soft-tpu`. Tuned settings beat the defaults on every later print.

## Verify

- `node scripts/printer.mjs` shows a tick for each part they wanted.
- `get_printer_status` answers with the right model. This heats nothing and moves nothing. Don't start a print to test the setup.
- `camera_snapshot` returns a picture: look at it, and say what is on the plate.
- Refused connection? In order: same network, LAN Only Mode and Developer Mode both on, address changed, code retyped (it changes when the mode is switched).

## Outputs

A working tool list, and for a connected printer the private settings file in the studio's own folder. Nothing in the project, so nothing can be shared by accident.
