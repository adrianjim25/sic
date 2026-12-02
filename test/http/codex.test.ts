// Test place two: the Codex connection (issue #25), through the running tool
// over HTTP. Codex does not use the official MCP SDK that Claude Code uses; it
// has its own client. The requests below are the ones Codex 0.172.0 sent to
// the tool, recorded on 2026-11-28: the same headers, the same JSON-RPC bodies,
// no session and no Origin. Each answer is compared with the one Claude Code's
// client gets from the same running tool, and checked against values written
// by hand from the fixture.

import { test } from "node:test";
import assert from "node:assert/strict";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixture } from "../fixtures/copy.ts";
import { startTool, type RunningTool } from "./tool.ts";

const tool = await startTool(await copyOfFixture());
test.after(() => tool.stop());

/** The Codex release whose requests were recorded, and the protocol version it asked for. */
const CODEX_VERSION = "0.172.0";
const PROTOCOL_VERSION = "2025-06-18";

/** Before initialize is answered, Codex sends no protocol version header; after, it sends one with every request. */
type Stage = "initializing" | "initialized";

/** The headers Codex sends with every request. */
function codexHeaders(stage: Stage): Record<string, string> {
  return {
    "user-agent": `codex-mcp-client/${CODEX_VERSION}`,
    accept: "text/event-stream, application/json",
    "content-type": "application/json",
    ...(stage === "initialized" ? { "mcp-protocol-version": PROTOCOL_VERSION } : {}),
  };
}

/** Codex, connected to the running tool: initialize, then the initialized notification. */
class CodexClient {
  private readonly endpoint: URL;
  private nextId = 0;
  /** What the tool said in answer to initialize. */
  initializeAnswer: { instructions?: string; protocolVersion?: string } = {};

  constructor(running: RunningTool) {
    this.endpoint = new URL("/mcp", running.url);
  }

  async connect(): Promise<void> {
    const result = await this.request("initializing", "initialize", {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { elicitation: { form: {}, url: {} } },
      clientInfo: { name: "codex-mcp-client", title: "Codex", version: CODEX_VERSION },
    });
    assert.ok(isRecord(result));
    this.initializeAnswer = { instructions: stringOrUndefined(result.instructions), protocolVersion: stringOrUndefined(result.protocolVersion) };
    const notified = await fetch(this.endpoint, {
      method: "POST",
      headers: codexHeaders("initialized"),
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });
    assert.equal(notified.status, 202, "the tool accepts Codex's initialized notification");
  }

  async listTools(): Promise<unknown[]> {
    const result = await this.request("initialized", "tools/list", { _meta: { progressToken: 0 } });
    assert.ok(isRecord(result) && Array.isArray(result.tools));
    return result.tools;
  }

  /** A tool call as Codex makes it, with Codex's own metadata beside the arguments. */
  async callTool(name: string, args: Record<string, string>): Promise<string> {
    const callId = `exec-${crypto.randomUUID()}`;
    const result = await this.request("initialized", "tools/call", {
      _meta: { callId, "x-codex-turn-metadata": { session_id: "codex-test-session", thread_id: "codex-test-session", reasoning_effort: "medium", turn_id: "codex-test-turn" } },
      name,
      arguments: args,
    });
    return textOf(result);
  }

  private async request(stage: Stage, method: string, params: unknown): Promise<unknown> {
    const id = this.nextId++;
    const response = await fetch(this.endpoint, {
      method: "POST",
      headers: codexHeaders(stage),
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    assert.equal(response.status, 200, `the tool answers Codex's ${method}`);
    const answer: unknown = await response.json();
    assert.ok(isRecord(answer) && answer.id === id, `the answer to ${method} is to Codex's request`);
    assert.equal(answer.error, undefined, `${method} is answered without an error`);
    return answer.result;
  }
}

/** Claude Code, connected to the same running tool through the official MCP SDK. */
async function claudeCode(t: { after(fn: () => Promise<void>): void }): Promise<Client> {
  const client = new Client({ name: "claude-code", version: "2.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => client.close());
  return client;
}

async function codex(): Promise<CodexClient> {
  const client = new CodexClient(tool);
  await client.connect();
  return client;
}

test("Codex connects to the running tool and lists the same tools as Claude Code", async (t) => {
  const fromCodex = await codex();
  const tools = await fromCodex.listTools();
  const names = tools.map((tool) => (isRecord(tool) ? tool.name : undefined));
  assert.deepEqual([...names].sort(), ["check_quote", "get_provision", "leave_suggestion", "list_bodies_of_law", "list_chapters", "list_provisions", "list_terms", "search"]);

  const fromClaude = await (await claudeCode(t)).listTools();
  assert.deepEqual(tools, fromClaude.tools, "the same tools, with the same descriptions and inputs");
});

test("Codex gets the same agent instructions as Claude Code", async (t) => {
  const fromCodex = await codex();
  assert.match(fromCodex.initializeAnswer.instructions ?? "", /^Lex Workbench serves the lawyer's Library/);
  assert.match(fromCodex.initializeAnswer.instructions ?? "", /Check every quotation with check_quote before you give it/);
  assert.equal(fromCodex.initializeAnswer.protocolVersion, "2025-06-18", "the tool speaks the protocol version Codex asked for");

  const claude = await claudeCode(t);
  assert.equal(fromCodex.initializeAnswer.instructions, claude.getInstructions());
});

test("fetching a provision from Codex returns the same words, status and link as from Claude Code", async (t) => {
  const fromCodex = await (await codex()).callTool("get_provision", { address: "huertos 4-A" });
  const answer: unknown = JSON.parse(fromCodex);
  assert.ok(isRecord(answer) && isRecord(answer.textStatus));
  assert.deepEqual(answer.words, [
    { depth: 0, words: "Tres miembros constituirán quórum. Las decisiones se tomarán por mayoría de los presentes, salvo lo dispuesto en el Artículo 6 de esta Ley." },
  ]);
  assert.equal(answer.readerLink, `${tool.url}provision?identity=huertos%204-A%20from%20compilacion-2025&address=huertos%204-A`);
  assert.equal(answer.textStatus.source, "Compilación de la Ley de Huertos Comunitarios, 2025");
  assert.equal(answer.textStatus.mark, "attention");

  const fromClaude = await (await claudeCode(t)).callTool({ name: "get_provision", arguments: { address: "huertos 4-A" } });
  assert.equal(fromCodex, textOf(fromClaude), "the same answer, character for character");
});

test("quote checking works from Codex, as from Claude Code", async (t) => {
  const fromCodex = await codex();
  const claude = await claudeCode(t);
  const check = async (words: string) => {
    const args = { address: "huertos 4-A", words };
    const answer = await fromCodex.callTool("check_quote", args);
    assert.equal(answer, textOf(await claude.callTool({ name: "check_quote", arguments: args })), "the same answer as Claude Code's");
    return answer;
  };

  const found: unknown = JSON.parse(await check("Tres miembros constituirán quórum."));
  assert.ok(isRecord(found));
  assert.equal(found.quotedWords, "Tres miembros constituirán quórum.");
  assert.equal(found.quoteLink, `${tool.url}provision?identity=huertos%204-A%20from%20compilacion-2025&address=huertos%204-A&language=es&quote=Tres%20miembros%20constituir%C3%A1n%20qu%C3%B3rum.`);

  // One accent dropped: the words are not in the provision, and no link is given.
  const missing = await check("Tres miembros constituiran quórum.");
  assert.match(missing, /^The words “Tres miembros constituiran quórum\.” are not in huertos 4-A\. No quote link is given\./);
  assert.doesNotMatch(missing, /http:/);
});

/** The one text answer of a tool call. */
function textOf(result: unknown): string {
  assert.ok(isRecord(result) && Array.isArray(result.content), "a tool answer");
  assert.equal(result.content.length, 1, "one text answer");
  const [content] = result.content;
  assert.ok(isRecord(content) && content.type === "text" && typeof content.text === "string");
  return content.text;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}
