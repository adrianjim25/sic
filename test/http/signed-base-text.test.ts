// Test place two: the running tool checks each base text against the
// fingerprint the lawyer signed with the passphrase (ADR 0004, issue #9). A
// base text that does not match serves no text, and the tool says why; every
// other base text is still served.

import { test } from "node:test";
import assert from "node:assert/strict";
import { cp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "../fixtures/copy.ts";
import { signRegisterWithTestPassphrase } from "../fixtures/passphrase.ts";
import { textPdf } from "../fixtures/text-pdf.ts";
import { copyWithUnregisteredPlazas, PLAZAS_PAGES } from "../fixtures/trial.ts";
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

test("a base PDF swapped for another PDF serves none of its text, and the tool says why", async (t) => {
  // plazas' PDF, signed with the test passphrase and served under a register, is replaced by one that says "siete" for "seis".
  const library = await copyWithUnregisteredPlazas();
  await signRegisterWithTestPassphrase(library, "plazas");
  const swapped = PLAZAS_PAGES.map((page) => page.map((line) => line.replace("abren a las seis", "abren a las siete")));
  await writeFile(join(library, "bodies", "plazas", "texto.pdf"), textPdf(swapped));

  const tool = await startTool(library);
  t.after(() => tool.stop());

  const page = await (await fetch(new URL("/?body=plazas", tool.url))).text();
  const plazas = /<section\b[^>]*data-body-of-law="plazas"[^>]*>([\s\S]*?)<\/section>/.exec(page)?.[1] ?? "";
  assert.doesNotMatch(plazas, /<article\b/, "no provision is served");
  // The fingerprints sha256sum gives for the PDF the test signed and for the one it swapped in.
  assert.match(
    visibleText(plazas),
    /No text of this body of law is served\. texto\.pdf does not match its signed fingerprint\. The file's SHA-256 fingerprint is 5b24f47ab4564a5f73ce3ff5eb6b08c461ec9f5ecee278dc917266583abbac2f; the one the lawyer signed on \d{4}-\d{2}-\d{2} is 29c4a7811671314c95ee177b86c169d1a32466c30af23d41ff8ac9a852fa0441\./,
  );
  assert.match(tool.output(), /No text of plazas is served: texto\.pdf does not match its signed fingerprint\./);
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
