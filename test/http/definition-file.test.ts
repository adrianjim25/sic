// Test place two: a refused definition serves none of its body of law's text,
// and the running tool says why at start, in the check report and in the
// Reader; every other body of law is still served (issue #85, ADR 0007).

import { test } from "node:test";
import assert from "node:assert/strict";
import { access, readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "../fixtures/copy.ts";
import { DEFINITION_TS_SET_ASIDE, ONLY_DEFINITION_TS, RAN_MARKER, changeDefinition, definitionPath, leaveDefinitionTs, objectIn } from "../fixtures/definition-file.ts";
import { visibleText } from "./cards.ts";
import { startTool } from "./tool.ts";

const WHY = 'definition.json is refused: "provision.colour" is a field the schema does not know.';

test("a refused definition serves no text of its body of law, says why at start, in the check report and in the Reader, and the other is still served", async (t) => {
  const library = await copyOfFixture();
  await changeDefinition(library, "huertos", (d) => (objectIn(d.provision, "provision").colour = "verde"));

  const tool = await startTool(library);
  t.after(() => tool.stop());

  assert.ok(tool.output().includes(`No text of huertos is served: ${WHY}`), tool.output());
  const report = await readFile(join(library, "check-report.md"), "utf8");
  assert.ok(report.includes(`**Not built.** No text of huertos is in the Library: ${WHY}`), report);

  const page = await (await fetch(new URL("/?body=huertos", tool.url))).text();
  const huertos = /<section\b[^>]*data-body-of-law="huertos"[^>]*>([\s\S]*?)<\/section>/.exec(page)?.[1] ?? "";
  assert.doesNotMatch(huertos, /<article\b/, "no provision of huertos is served");
  assert.ok(visibleText(huertos).includes(WHY), visibleText(huertos));

  const riegoPage = await (await fetch(new URL("/?body=riego", tool.url))).text();
  const riego = /<section\b[^>]*data-body-of-law="riego"[^>]*>([\s\S]*?)<\/section>/.exec(riegoPage)?.[1] ?? "";
  assert.match(riego, /<article\b[^>]*data-address="riego 1"/, "riego is still served");
});

test("a definition.ts left in a body of law's folder is never loaded, and the tool says it was set aside at start and in the check report; with no definition.json beside it, its body of law serves no text, with the reason", async (t) => {
  // Issue #86: no definition is ever run (ADR 0007). huertos keeps its definition.json; riego has only a definition.ts.
  const SET_ASIDE = DEFINITION_TS_SET_ASIDE;
  const library = await copyOfFixture();
  for (const shortName of ["huertos", "riego"]) {
    await leaveDefinitionTs(library, shortName, objectIn(JSON.parse(await readFile(definitionPath(library, shortName), "utf8")), "the definition"));
  }
  await rm(definitionPath(library, "riego"));

  const tool = await startTool(library);
  t.after(() => tool.stop());

  for (const shortName of ["huertos", "riego"]) {
    assert.ok(tool.output().includes(`${shortName}: ${SET_ASIDE}`), tool.output());
    await assert.rejects(access(join(library, "bodies", shortName, RAN_MARKER)), `nothing ran ${shortName}'s definition.ts`);
  }
  assert.ok(tool.output().includes(`No text of riego is served: ${ONLY_DEFINITION_TS}`), tool.output());
  assert.ok(!tool.output().includes("No text of huertos is served"), tool.output());

  const report = await readFile(join(library, "check-report.md"), "utf8");
  assert.ok(report.includes(`## huertos: texto.txt\n\n${SET_ASIDE}\n\n`), report);
  assert.ok(report.includes(`## riego: definition.json\n\n${SET_ASIDE}\n\n**Not built.** No text of riego is in the Library: ${ONLY_DEFINITION_TS}`), report);

  // The Reader says why riego serves no text, naming the definition.ts it did not load.
  const riegoPage = await (await fetch(new URL("/?body=riego", tool.url))).text();
  const riego = /<section\b[^>]*data-body-of-law="riego"[^>]*>([\s\S]*?)<\/section>/.exec(riegoPage)?.[1] ?? "";
  assert.doesNotMatch(riego, /<article\b/, "no provision of riego is served");
  assert.ok(visibleText(riego).includes(ONLY_DEFINITION_TS), visibleText(riego));

  const page = await (await fetch(new URL("/?body=huertos", tool.url))).text();
  assert.match(page, /<article\b[^>]*data-address="huertos 1"/, "huertos is served from its definition.json");
  assert.doesNotMatch(page, /Cargada desde definition\.ts/u, "with the title its definition.json gives");
});
