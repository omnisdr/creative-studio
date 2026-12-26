import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(__dirname, "index.js")],
});

const client = new Client({ name: "handshake-test", version: "2.0.0" });
await client.connect(transport);

const { tools } = await client.listTools();
console.log("Tools:", tools.map((t) => t.name));

const { prompts } = await client.listPrompts();
console.log("Prompts:", prompts.map((p) => p.name));

const status = await client.callTool({ name: "nano_banana_status", arguments: {} });
console.log("Status:", status.content[0]?.text);

const intents = await client.callTool({ name: "nano_banana_list_intents", arguments: {} });
const parsedIntents = JSON.parse(intents.content[0]?.text || "[]");
console.log("Intents count:", parsedIntents.length);

await client.close();
