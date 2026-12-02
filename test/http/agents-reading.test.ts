// Test place two: a defined term with the inciso scope (issue #160), on the
// running tool. The fixture's reading is changed to say "parcela" is defined
// in inciso (b) of Norma 3 of the Reglamento de Riego, for that inciso only.
// Norma 3(b) says "cada parcela riega"; Norma 3(c) says "las parcelas
// escolares". Expected values are written by hand from the fixture's text.

import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "../fixtures/copy.ts";
import { cardOf, everyBodyPage, unescapeHtml, visibleText } from "./cards.ts";
import { startTool } from "./tool.ts";

const library = await copyOfFixture();
await writeFile(
  join(library, "bodies", "riego", "reading.json"),
  JSON.stringify({
    writtenBy: "an agent",
    writtenOn: "2026-12-02",
    definedTerms: [{ term: "parcela", forms: ["parcela", "parcelas"], definedIn: "3(b)", appliesIn: "defining inciso" }],
    notDefinitions: [],
  }),
);
const tool = await startTool(library);
test.after(() => tool.stop());

test("a term with the inciso scope is coloured in its inciso only, and its definition is that inciso's words", async () => {
  const html = await everyBodyPage(tool.url);
  const card = cardOf(html, "riego 3");
  const coloured = [...card.matchAll(/<span\b[^>]*class="defined-term"[^>]*>([^<]*)<\/span>/g)].map(([, words]) => unescapeHtml(words));
  // "parcelas" in inciso (c) is outside the inciso that defines the term.
  assert.deepEqual(coloured, ["parcela"]);
  assert.ok(!cardOf(html, "riego 1").includes('class="defined-term"'));

  const [, summary, words] = /<details\b[^>]*class="definition"[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/.exec(card) ?? [];
  assert.equal(visibleText(summary.replace(/<\/?(?:a|span)\b[^>]*>/g, "")), "parcela defined in Norma 3, for inciso (b) of Norma 3 only");
  assert.equal(visibleText(words), "(b) En sequía, cada parcela riega una vez por semana, salvo lo dispuesto en el inciso (a) de esta norma.");
});
