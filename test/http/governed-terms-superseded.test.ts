// Test place two: a governed term whose governing provision's words are not
// current (issue #161), on the running tool. A law entered in the register
// and not approved supersedes the words it touches; what is shown of a
// governing provision keeps that warning, and agent access withholds its
// title as it withholds its words. Expected values are written by hand from
// the fixture's text: Norma 2 of the Reglamento de Riego has no words of its
// own, and its first member, Norma 2.1, says "El primer turno comienza a las
// cinco."; Artículo 5 of the Ley de Huertos says "un permiso", and Artículo 6
// ("Revocación.") says "revocar un permiso".

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { enterLaw3Of2026, LAW_3_LINK } from "../fixtures/amendments.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { signRegisterWithTestPassphrase } from "../fixtures/passphrase.ts";
import { cardOf, visibleText } from "./cards.ts";
import { startTool } from "./tool.ts";

const reading = (governedTerms: object[]) => JSON.stringify({ writtenBy: "an agent", writtenOn: "2026-12-02", definedTerms: [], governedTerms, notDefinitions: [] });

const library = await copyOfFixture();
// Riego: Norma 2 governs "turno"; a law replaces Norma 2.1, and its change is not approved.
await writeFile(join(library, "bodies", "riego", "reading.json"), reading([{ term: "turno", forms: ["turno"], governedBy: ["2"] }]));
const riegoRegister = join(library, "registers", "riego.json");
const register = JSON.parse(await readFile(riegoRegister, "utf8"));
register.laws.push({
  law: "Ley 9-2026",
  link: "https://leyes.villa-inventada.example/ley-9-2026",
  includedInBaseText: { es: false },
  touches: [{ operation: "replace", identity: "riego 2.1 from reglamento-2025", addressAtTheTime: "riego 2.1" }],
});
await writeFile(riegoRegister, JSON.stringify(register, null, 2));
await signRegisterWithTestPassphrase(library, "riego");
// Huertos: Artículo 6 governs "permiso"; Ley 3-2026 replaces it, and its change is not approved.
await writeFile(join(library, "bodies", "huertos", "reading.json"), reading([{ term: "permiso", forms: ["permiso"], governedBy: ["6"] }]));
await enterLaw3Of2026(library);

const tool = await startTool(library);
test.after(() => tool.stop());

test("a governing rule group's opening words, taken from its first member, carry that member's superseded notice", async () => {
  const page = await (await fetch(new URL("/?body=riego", tool.url))).text();
  const governed = /<details\b[^>]*class="governed"[^>]*data-term="turno"[^>]*>([\s\S]*?)<\/details>/.exec(cardOf(page, "riego 4"))?.[1] ?? "";
  assert.ok(visibleText(governed).includes("El primer turno comienza a las cinco."), "the first member's words are shown");
  assert.match(governed, /<p class="superseded"[^>]*>Superseded\. [\s\S]*Ley 9-2026/);
});

test("get_provision withholds a superseded governing provision's title, and says why", async (t) => {
  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => agent.close());
  const result = await agent.callTool({ name: "get_provision", arguments: { address: "huertos 5" } });
  const content = Array.isArray(result.content) ? result.content : [];
  const answer = JSON.parse(String(content[0].text)) as {
    agentsReading: { governedTerms: { term: string; governedBy: { address: string; title: string | null; wordingWithheld?: { law: string; link: string } }[] }[] };
  };
  const [governing] = answer.agentsReading.governedTerms.find((g) => g.term === "permiso")?.governedBy ?? [];
  assert.equal(governing?.address, "huertos 6");
  assert.equal(governing?.title, null);
  assert.equal(governing?.wordingWithheld?.law, "Ley 3-2026");
  assert.equal(governing?.wordingWithheld?.link, LAW_3_LINK);
});
