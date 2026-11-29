// Test place two: a refused definition serves none of its body of law's text,
// and the running tool says why at start, in the check report and in the
// Reader; every other body of law is still served (issue #85, ADR 0007).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "../fixtures/copy.ts";
import { changeDefinition, objectIn } from "../fixtures/definition-file.ts";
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
