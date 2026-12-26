import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(__dirname, "index.js")],
  env: { ...process.env },   // the key, and the way out of the network
});

import * as S from "../skills/creative-studio/scripts/lib/spend.mjs";
S.setBudget({ job: "live-test", usd: 0.2, via: "terminal", words: "npm run test:live" });

const client = new Client({ name: "live-v2-test", version: "2.0.0" });
await client.connect(transport);

const res = await client.callTool({
  name: "nano_banana_generate",
  arguments: {
    job: "live-test",
    intent: "architecture-diagram",
    prompt:
      "Create a 4-layer architecture diagram titled 'NANO BANANA 3 MCP STACK': LAYER 1 (Clients & Skills: Antigravity / T3 Code, nano-banana-3 SKILL.md, nano-banana-diagrams SKILL.md) -> arrows 'MCP Stdio' -> LAYER 2 (nano-banana-mcp v3: 18 Tools, 3 MCP Prompts, 10 Intents, Price check & Approval) -> arrows 'Interactions API v1beta' -> LAYER 3 (Google AI Studio: gemini-nano-banana-3, 14-Ref Lock, RGBA Alpha, Mask Lock, Search Grounding) -> arrows 'Saved Assets' -> LAYER 4 (Local Workspace: assets/, story.md, spending record).",
    aspectRatio: "16:9",
    imageSize: "2K",
    fontFamily: "Inter and JetBrains Mono",
    hexColors: ["#0F172A", "#3B82F6", "#14B8A6", "#F59E0B", "#F8FAFC"],
    outputPath: path.resolve(
      path.dirname(__dirname),
      "assets",
      "live-test",
      "architecture.png"
    ),
  },
});

console.log(res.content[0]?.text);
if (res.isError) process.exitCode = 1;
await client.close();
