// Test place two: the running tool checks each base text against the
// fingerprint the lawyer signed with the passphrase (ADR 0004, issue #9). A
// base text that does not match serves no text, and the tool says why; every
// other base text is still served.

import { test } from "node:test";
import assert from "node:assert/strict";
import { cp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "../fixtures/copy.ts";
import { signRegisterWithTestPassphrase, signedCopyOfRepositoryLibrary } from "../fixtures/passphrase.ts";
import { startTool } from "./tool.ts";

test("starting the tool writes the signed fingerprint each base text matched into the check report", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const report = await readFile(join(library, "check-report.md"), "utf8");
  // The fingerprint sha256sum gives for the fixture's texto.txt, which the fixture's record signs.
  assert.match(
    report,
    /^Signed fingerprint: SHA-256 1d068ea2393b9b4bb9c72b9e8e2017be7801e0cd5c0e5a397842187af98af783, signed on \d{4}-\d{2}-\d{2}; the file matches it\.$/m,
  );
});

test("a base text swapped for one that does not match its signed fingerprint serves no text, and the tool says why", async (t) => {
  // Two bodies of law with the same base text and the same signed record;
  // then the first one's base text is swapped.
  const library = await copyOfFixture();
  const otro = join(library, "bodies", "otro");
  await cp(join(library, "bodies", "huertos"), otro, { recursive: true });
  const definition = await readFile(join(otro, "definition.json"), "utf8");
  await writeFile(join(otro, "definition.json"), definition.replace('"shortName": "huertos"', '"shortName": "otro"'));
  await signRegisterWithTestPassphrase(library, "otro");
  const swapped = join(library, "bodies", "huertos", "texto.txt");
  await writeFile(swapped, (await readFile(swapped, "utf8")).replace("Tres miembros", "Dos miembros"));

  const tool = await startTool(library);
  t.after(() => tool.stop());

  const page = await (await fetch(tool.url)).text();
  const huertos = /<section\b[^>]*data-body-of-law="huertos"[^>]*>([\s\S]*?)<\/section>/.exec(page)?.[1] ?? "";
  assert.doesNotMatch(huertos, /<article\b/, "no provision of the swapped base text is served");
  assert.ok(!huertos.includes("miembros"), "no words of the swapped base text are served");
  assert.match(visibleText(huertos), /No text of this body of law is served\. texto\.txt does not match its signed fingerprint\./);
  assert.doesNotMatch(page, /Finish setting up/, "the review page cannot fix a swapped base text, so neither note links to it");
  assert.match(tool.output(), /No text of huertos is served: texto\.txt does not match its signed fingerprint\./);

  // otro is read on its own page (issue #58).
  const otroPage = await (await fetch(new URL("/?body=otro", tool.url))).text();
  const other = /<section\b[^>]*data-body-of-law="otro"[^>]*>([\s\S]*?)<\/section>/.exec(otroPage)?.[1] ?? "";
  assert.match(other, /<article\b[^>]*data-address="otro 4-A"/, "the other base text is still served");
  assert.ok(other.includes("Tres miembros constituirán quórum."));
});

test("the Rules' PDF swapped for another PDF serves none of the Rules' text, and the tool says why", async (t) => {
  // The Spanish PDF, signed (with the test passphrase), is replaced by the English one.
  const library = await signedCopyOfRepositoryLibrary();
  const sources = join(library, "sources", "rpc");
  await cp(join(sources, "rules-of-civil-procedure-as-amended.en.pdf"), join(sources, "reglas-de-procedimiento-civil-marzo-2023.es.pdf"));

  const tool = await startTool(library);
  t.after(() => tool.stop());

  const page = await (await fetch(tool.url)).text();
  const rules = /<section\b[^>]*data-body-of-law="rpc"[^>]*>([\s\S]*?)<\/section>/.exec(page)?.[1] ?? "";
  assert.doesNotMatch(page, /<article\b/, "no provision is served");
  // The fingerprint the lawyer signed is the Spanish PDF's, as library/sources/rpc/README.md gives it.
  assert.match(
    visibleText(rules),
    /No text of this body of law is served\. reglas-de-procedimiento-civil-marzo-2023\.es\.pdf does not match its signed fingerprint\. The file's SHA-256 fingerprint is 3f80de579124028436254710a0a76553e2ab581f3c27b2975191016eaf4f15ab; the one the lawyer signed on \d{4}-\d{2}-\d{2} is 1502b6ede6639914dbe2fafc696a09e12a4adeaef21c6c284cdd3e6493e2615a\./,
  );
  assert.match(tool.output(), /No text of rpc is served: reglas-de-procedimiento-civil-marzo-2023\.es\.pdf does not match its signed fingerprint\./);
});

function visibleText(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}
