// Test place two: a word the Library joins across a line break (issue #195,
// slice E, ADR 0011) is quoted as one word. Plazas, invented, prints "proce-"
// at a line's end and "dimiento" on the next; with lineEndHyphens declared,
// the quote check finds "procedimiento", as a lawyer types it.

import { test } from "node:test";
import assert from "node:assert/strict";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { signRegisterWithTestPassphrase } from "../fixtures/passphrase.ts";
import { copyWithUnregisteredPlazas } from "../fixtures/trial.ts";
import { startTool } from "./tool.ts";

const PAGES = [["Artículo 1. Alcance.", "El proce-", "dimiento de la plaza rige.", "", "Este procedimiento es breve."]];

/** The text of the check_quote tool's one answer, for plazas with lineEndHyphens declared or not. */
async function quoted(words: string, declared: boolean): Promise<string> {
  const library = await copyWithUnregisteredPlazas(PAGES, { definition: declared ? (d) => (d.lineEndHyphens = { keep: [], drop: [] }) : undefined });
  await signRegisterWithTestPassphrase(library, "plazas");
  const tool = await startTool(library);
  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  try {
    await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
    const result = await agent.callTool({ name: "check_quote", arguments: { address: "plazas 1", words } });
    const content = Array.isArray(result.content) ? result.content : [];
    return String(content[0]?.text);
  } finally {
    await agent.close();
    await tool.stop();
  }
}

test("the quote check accepts the word joined across a line break, and no longer the break as printed", async () => {
  const answer = await quoted("El procedimiento de la plaza", true);
  assert.equal(JSON.parse(answer).quotedWords, "El procedimiento de la plaza");
  assert.match(await quoted("El proce- dimiento", true), /are not in plazas 1\./);
});

test("without lineEndHyphens, the words are served as printed, the break a space", async () => {
  assert.equal(JSON.parse(await quoted("El proce- dimiento de la plaza", false)).quotedWords, "El proce- dimiento de la plaza");
  assert.match(await quoted("El procedimiento de la plaza", false), /are not in plazas 1\./);
});
