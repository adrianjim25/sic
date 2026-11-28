// Test place one: the Library build checks each base text against the
// fingerprint the lawyer signed with the passphrase (ADR 0004, issue #9). A
// base text that fails serves no text, and the check report says why; every
// other body of law is still built.

import { test } from "node:test";
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { buildLibrary } from "../../src/library/build.ts";
import { runPassphraseCommand } from "../commands/passphrase-command.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { signRegisterWithTestPassphrase } from "../fixtures/passphrase.ts";

/** The fixture library with a second body of law, "otro": the same base text, and the same signed record beside it. */
async function fixtureWithTwoBodies(): Promise<string> {
  const library = await copyOfFixture();
  const huertos = join(library, "bodies", "huertos");
  const otro = join(library, "bodies", "otro");
  await cp(huertos, otro, { recursive: true });
  const definition = await readFile(join(otro, "definition.ts"), "utf8");
  await writeFile(join(otro, "definition.ts"), definition.replace('shortName: "huertos"', 'shortName: "otro"'));
  await signRegisterWithTestPassphrase(library, "otro");
  return library;
}

const HUERTOS_TEXT = (library: string) => join(library, "bodies", "huertos", "texto.txt");

test("a base text swapped for another serves no text, says why, and every other body of law is still built", async () => {
  const library = await fixtureWithTwoBodies();
  const text = await readFile(HUERTOS_TEXT(library), "utf8");
  await writeFile(HUERTOS_TEXT(library), text.replace("Tres miembros", "Dos miembros"));

  const { library: built, checkReport } = await buildLibrary(library);

  assert.deepEqual(built.bodiesOfLaw.map((body) => body.shortName), ["otro", "riego"]);
  const huertos = checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos");
  assert.match(huertos?.problem ?? "", /^texto\.txt does not match its signed fingerprint\./);
  // The fingerprint the lawyer signed, as sha256sum gives it for the fixture's texto.txt.
  assert.match(huertos?.problem ?? "", /signed on \d{4}-\d{2}-\d{2} is 1d068ea2393b9b4bb9c72b9e8e2017be7801e0cd5c0e5a397842187af98af783/);
  assert.equal(checkReport.bodiesOfLaw.find((r) => r.shortName === "otro")?.problem, undefined);
});

test("a signed record made with another key does not verify, and that base text serves no text", async () => {
  // Someone sets up keys of their own in another folder, signs the same base
  // text there, and puts that record beside the fixture's base text.
  const library = await copyOfFixture();
  const elsewhere = await mkdtemp(join(tmpdir(), "lex-workbench-other-key-"));
  await cp(HUERTOS_TEXT(library), join(elsewhere, "texto.txt"));
  const otherPassphrase = "una frase que no es del abogado";
  assert.equal((await runPassphraseCommand(["setup", elsewhere], [otherPassphrase, otherPassphrase])).code, 0);
  assert.equal((await runPassphraseCommand(["sign", join(elsewhere, "texto.txt"), elsewhere], [otherPassphrase])).code, 0);
  await cp(join(elsewhere, "texto.txt.signature.json"), `${HUERTOS_TEXT(library)}.signature.json`);

  const { library: built, checkReport } = await buildLibrary(library);

  assert.deepEqual(built.bodiesOfLaw.map((body) => body.shortName), ["riego"], "riego, signed, is still built");
  assert.match(
    checkReport.bodiesOfLaw[0].problem ?? "",
    /^The signed fingerprint of texto\.txt \(texto\.txt\.signature\.json\) was not signed with the lawyer's passphrase/,
  );
});

test("a signed record rewritten by hand to name a swapped base text does not verify", async () => {
  const library = await copyOfFixture();
  const text = await readFile(HUERTOS_TEXT(library), "utf8");
  const swapped = text.replace("Tres miembros", "Dos miembros");
  await writeFile(HUERTOS_TEXT(library), swapped);
  const recordPath = `${HUERTOS_TEXT(library)}.signature.json`;
  const record = JSON.parse(await readFile(recordPath, "utf8"));
  // sha256sum of the swapped text, worked out apart from the tool.
  record.sha256 = "2c62e68fd41c2d4649facb823289346ce9ade6599efea7954848307fad3eb95a";
  await writeFile(recordPath, JSON.stringify(record));

  const { library: built, checkReport } = await buildLibrary(library);

  assert.deepEqual(built.bodiesOfLaw.map((body) => body.shortName), ["riego"], "riego, signed, is still built");
  assert.match(checkReport.bodiesOfLaw[0].problem ?? "", /was not signed with the lawyer's passphrase/);
});

test("a base text with no signed record serves no text, and the report says how the lawyer signs it", async () => {
  const library = await copyOfFixture();
  await rm(`${HUERTOS_TEXT(library)}.signature.json`);

  const { library: built, checkReport } = await buildLibrary(library);

  assert.deepEqual(built.bodiesOfLaw.map((body) => body.shortName), ["riego"], "riego, signed, is still built");
  assert.equal(
    checkReport.bodiesOfLaw[0].problem,
    "texto.txt has no signed fingerprint (texto.txt.signature.json). The lawyer signs it with: npm run passphrase -- sign <path to texto.txt>",
  );
});

test("a signed record that is not a signed record at all is reported, and does not stop the build", async () => {
  const library = await fixtureWithTwoBodies();
  await writeFile(`${HUERTOS_TEXT(library)}.signature.json`, '{"sha256": []}');

  const { library: built, checkReport } = await buildLibrary(library);

  assert.deepEqual(built.bodiesOfLaw.map((body) => body.shortName), ["otro", "riego"]);
  assert.equal(
    checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos")?.problem,
    "The signed fingerprint of texto.txt (texto.txt.signature.json) could not be read.",
  );
});

test("with no verification key set up, no base text serves text, and the report says why", async () => {
  const library = await copyOfFixture();
  await rm(join(library, "verification-key.json"));

  const { library: built, checkReport } = await buildLibrary(library);

  assert.deepEqual(built.bodiesOfLaw, []);
  assert.match(checkReport.bodiesOfLaw[0].problem ?? "", /^texto\.txt cannot be checked against its signed fingerprint\. No verification key has been set up \(verification-key\.json\)/);
});

test("a signed record that cannot be read at all is reported, and every other body of law is still built", async () => {
  const library = await fixtureWithTwoBodies();
  const recordPath = `${HUERTOS_TEXT(library)}.signature.json`;
  await rm(recordPath);
  await mkdir(recordPath); // a folder where the record should be

  const { library: built, checkReport } = await buildLibrary(library);

  assert.deepEqual(built.bodiesOfLaw.map((body) => body.shortName), ["otro", "riego"]);
  assert.match(
    checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos")?.problem ?? "",
    /^The signed fingerprint of texto\.txt \(texto\.txt\.signature\.json\) could not be read: /,
  );
});

test("a verification key that cannot be read at all is reported, and does not stop the build", async () => {
  const library = await copyOfFixture();
  await rm(join(library, "verification-key.json"));
  await mkdir(join(library, "verification-key.json"));

  const { library: built, checkReport } = await buildLibrary(library);

  assert.deepEqual(built.bodiesOfLaw, []);
  assert.match(checkReport.bodiesOfLaw[0].problem ?? "", /^texto\.txt cannot be checked against its signed fingerprint\. verification-key\.json could not be read: /);
});
