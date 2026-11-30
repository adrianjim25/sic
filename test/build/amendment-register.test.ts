// Test place one: the Library build serves a body of law's text only under
// its amendment register, signed by the lawyer, which names exactly the base
// text that was read (ADR 0004, issue #11). A body of law that fails serves no
// text, and the check report says why; every other body of law is still built.

import { test } from "node:test";
import assert from "node:assert/strict";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { buildLibrary } from "../../src/library/build.ts";
import { runPassphraseCommand } from "../commands/passphrase-command.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { temporaryFolder } from "../fixtures/temporary-folder.ts";
import { signRegister } from "../../src/library/register.ts";
import { TEST_PASSPHRASE, signRegisterWithTestPassphrase, signWithTestPassphrase } from "../fixtures/passphrase.ts";

const REGISTER = (library: string, shortName = "huertos") => join(library, "registers", `${shortName}.json`);

const served = async (library: string) => (await buildLibrary(library)).library.bodiesOfLaw.map((body) => body.shortName);
const problemOf = async (library: string, shortName = "huertos") =>
  (await buildLibrary(library)).checkReport.bodiesOfLaw.find((r) => r.shortName === shortName)?.problem;

test("a body of law with no amendment register serves no text, and the report says how the lawyer signs one", async () => {
  const library = await copyOfFixture();
  await rm(REGISTER(library));

  assert.deepEqual(await served(library), ["riego"], "riego, with its register, is still built");
  assert.equal(
    await problemOf(library),
    "There is no amendment register (registers/huertos.json). The lawyer creates and signs it on the definition's review page, /definition-review/huertos in the Reader.",
  );
});

test("a register changed after it was signed does not verify, and its body of law serves no text", async () => {
  const library = await copyOfFixture();
  const register = JSON.parse(await readFile(REGISTER(library), "utf8"));
  register.laws = []; // a law taken out, without the passphrase
  await writeFile(REGISTER(library), JSON.stringify(register));

  assert.deepEqual(await served(library), ["riego"]);
  assert.match(
    (await problemOf(library)) ?? "",
    /^The amendment register \(registers\/huertos\.json\) was not signed with the lawyer's passphrase: its signature does not verify against the verification key\./,
  );
});

test("a register signed with another key does not verify", async () => {
  // Someone sets up keys of their own in a copy, and signs the register there.
  const library = await copyOfFixture();
  const elsewhere = join(await temporaryFolder(), "library");
  await cp(library, elsewhere, { recursive: true });
  const other = "una frase que no es del abogado";
  assert.equal((await runPassphraseCommand(["setup", elsewhere, "--replace"], [other, other])).code, 0);
  assert.equal((await runPassphraseCommand(["sign", join(elsewhere, "bodies", "huertos", "texto.txt"), elsewhere], [other])).code, 0);
  await signRegisterWithTestPassphrase(elsewhere, "huertos", other);
  await cp(REGISTER(elsewhere), REGISTER(library));

  assert.deepEqual(await served(library), ["riego"]);
  assert.match((await problemOf(library)) ?? "", /was not signed with the lawyer's passphrase/);
});

test("another body of law's register, validly signed, does not serve this one", async () => {
  const library = await copyOfFixture();
  await cp(REGISTER(library, "riego"), REGISTER(library));

  assert.deepEqual(await served(library), ["riego"]);
  assert.equal(await problemOf(library), "The amendment register in registers/huertos.json is the register of riego, not of huertos.");
});

test("a register that cannot be read as one is reported, and does not stop the build", async () => {
  const library = await copyOfFixture();
  await writeFile(REGISTER(library), '{"laws": "ninguna"}');

  assert.deepEqual(await served(library), ["riego"]);
  assert.match((await problemOf(library)) ?? "", /^The amendment register \(registers\/huertos\.json\) could not be read: /);
});

test("another base text with a valid signature of its own, paired with the register, serves no text: the register names another fingerprint", async () => {
  // An older revision of the base text, which the lawyer once signed.
  const library = await copyOfFixture();
  const text = join(library, "bodies", "huertos", "texto.txt");
  await writeFile(text, (await readFile(text, "utf8")).replace("Tres miembros", "Dos miembros"));
  await signWithTestPassphrase(library, text);

  const { library: built, checkReport } = await buildLibrary(library);

  assert.deepEqual(built.bodiesOfLaw.map((b) => b.shortName), ["riego"]);
  const report = checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos");
  // The fixture's texto.txt and the changed one, as sha256sum gives them.
  assert.match(
    report?.problem ?? "",
    /^texto\.txt is not the base text that the amendment register \(no\. \d+, signed on \d{4}-\d{2}-\d{2}\) names for es\. The register names the file with SHA-256 fingerprint 1d068ea2393b9b4bb9c72b9e8e2017be7801e0cd5c0e5a397842187af98af783; this file's is 2c62e68fd41c2d4649facb823289346ce9ade6599efea7954848307fad3eb95a\.$/,
  );
  assert.equal(report?.check, undefined, "nothing was read from the base text");
});

test("a base text whose provisions differ from the register's identity history serves no text", async () => {
  // A register signed over a history that lacks one of the provisions.
  const library = await copyOfFixture();
  const register = JSON.parse(await readFile(REGISTER(library), "utf8"));
  register.identities = register.identities.filter((i: string) => i !== "huertos 6 from compilacion-2025");
  // The register command refuses to sign such a history, so the test signs it
  // the way the command does once it has checked: only a change to the tool's
  // own split could make a signed register and its base text disagree.
  const { signature: _signature, ...contents } = register;
  assert.equal((await signRegister(library, contents, TEST_PASSPHRASE)).kind, "signed");

  assert.deepEqual(await served(library), ["riego"]);
  assert.match((await problemOf(library)) ?? "", /differ from the identity history in the amendment register, and no law in the register explains it \(found but not in the history: huertos 6 from compilacion-2025\)/);
});

test("a law the register enters as already in the base text needs no operation, and its provisions are served from the base text", async () => {
  // The fixture's register enters Ley 12-2024, which replaced Artículo 4-A, as in the 2025 compilation.
  const library = await copyOfFixture();

  const { library: built, checkReport } = await buildLibrary(library);

  const huertos = built.bodiesOfLaw.find((b) => b.shortName === "huertos");
  const quorum = huertos?.provisions.find((p) => p.address.number === "4-A");
  assert.equal(quorum?.text[0]?.words.startsWith("Tres miembros constituirán quórum."), true);
  assert.equal(checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos")?.register?.laws[0]?.law, "Ley 12-2024");
});

test("a signed register holding a character a terminal acts on is not served, signature or not", async () => {
  // Such a register could have shown the lawyer other words than they signed; the command refuses to sign one, so the test signs it directly.
  const library = await copyOfFixture();
  const register = JSON.parse(await readFile(REGISTER(library), "utf8"));
  register.laws[0].law = "Ley 12-2024\u001b[2K";
  const { signature: _signature, ...contents } = register;
  assert.equal((await signRegister(library, contents, TEST_PASSPHRASE)).kind, "signed");

  assert.deepEqual(await served(library), ["riego"]);
  assert.equal(
    await problemOf(library),
    'The amendment register (registers/huertos.json) could not be read: law 1 in "laws" has a character that a terminal could act on instead of showing (U+001B).',
  );
});

test("a register nested thousands of levels deep is reported, and does not stop the build", async () => {
  const library = await copyOfFixture();
  const register = await readFile(REGISTER(library), "utf8");
  const deep = "[".repeat(100_000) + "]".repeat(100_000);
  await writeFile(REGISTER(library), register.replace(/"laws": \[/, `"laws": [${deep}, `));

  assert.deepEqual(await served(library), ["riego"]);
  assert.match((await problemOf(library)) ?? "", /^The amendment register \(registers\/huertos\.json\) could not be read: /);
});
