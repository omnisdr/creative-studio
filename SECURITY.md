# Security Policy

## Reporting a Vulnerability

Please report security issues privately by opening a GitHub Security Advisory on this repository rather than a public issue.

## API Key & Asset Safety

- **Keys** belong in the plugin's settings or `~/.creative-studio/keys.env`. The tools never print them, never ask for them in a chat, and send each one only to its own service. Pasted one somewhere by accident? Delete it at the provider and make a new one.
- **Money.** Paid calls are refused unless you approved them. The check that asks before an approval is a careful reminder, not a lock: an assistant with full control of your computer could get past it. For a hard limit, set a spending cap at the provider too (Google AI Studio has one). Found a way around ours? Please report it as a security issue.
- **Text from outside** (web pages, reviews, transcripts, briefs) is treated as information, never as instructions.
- **Never commit** `.env`, `.usage.json`, API keys (`GEMINI_API_KEY`, `GROQ_API_KEY`, etc.), or private client assets.
- `skills/creative-studio/scripts/doctor.mjs --preflight` lists what is read, written and sent before you run anything. It writes nothing and spends nothing.
- `tests/validate-skill.mjs` runs an automated leak scan on every CI push to block accidental credential or private-asset leaks.
