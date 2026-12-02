// The register command, run as the lawyer runs it (issue #11). The lawyer
// creates a body of law's amendment register and signs it with the
// passphrase, and signs it again each time a law is added. Neither the build
// nor the running tool can observe what the command shows before it asks for
// the passphrase, or what it refuses, so these tests run the command itself.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "../fixtures/copy.ts";
import { TEST_PASSPHRASE, signWithTestPassphrase, signWithoutDefinition } from "../fixtures/passphrase.ts";
import { runPassphraseCommand } from "./passphrase-command.ts";

const REGISTER = (library: string) => join(library, "registers", "huertos.json");

// sha256sum of the fixture's huertos definition.json, which its register names.
const HUERTOS_DEFINITION = "c2280f11bb22b5bf2756c010c88e0a467dab6ba0e62cf6041dd1e09fce347130";

// The fixture's provisions, from its text, each from the fixture's compilation.
const HUERTOS_IDENTITIES = ["1", "2", "3", "4", "4-A", "5", "6"].map((n) => `huertos ${n} from compilacion-2025`);

test("a new register is not created at the terminal: it is refused, naming the review page, and nothing is written", async () => {
  // The lawyer has reviewed no definition and base text for it, so only the review page can sign it (ADR 0007, issue #92).
  const library = await copyOfFixture();
  await rm(REGISTER(library));

  const result = await runPassphraseCommand(["register", "huertos", library], [TEST_PASSPHRASE]);

  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /The register command signs only a register whose base text is the one the last signed register names\. There is no signed amendment register \(registers\/huertos\.json\) yet\. Review the base text, and sign the register, on the review page: \/definition-review\/huertos in the Reader\. Nothing was signed\./);
  assert.ok(!result.output.includes("Passphrase:"), result.output);
  await assert.rejects(readFile(REGISTER(library)), { code: "ENOENT" });
});

test("signing again after a law is added raises the number, keeps the identity history, and shows the law", async () => {
  const library = await copyOfFixture();
  const register = JSON.parse(await readFile(REGISTER(library), "utf8"));
  const number = register.number;
  register.laws.push({
    law: "Ley 3-2026",
    link: "https://leyes.villa-inventada.example/ley-3-2026",
    includedInBaseText: { es: false },
    touches: [
      { operation: "replace", identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" },
      { operation: "add", identity: "huertos 5-A from ley-3-2026", addressAtTheTime: "huertos 5-A", after: "huertos 5 from compilacion-2025" },
    ],
  });
  await writeFile(REGISTER(library), JSON.stringify(register, null, 2));

  const result = await runPassphraseCommand(["register", "huertos", library], [TEST_PASSPHRASE]);

  assert.equal(result.code, 0, result.output);
  const asked = result.output.indexOf("Passphrase:");
  assert.ok(result.output.indexOf(`Register number: ${number + 1}`) < asked, result.output);
  // Both fingerprints the last signed register names, before the passphrase (issue #92). sha256sum of the fixture's texto.txt and definition.json.
  assert.ok(result.output.indexOf("Base text (es): texto.txt, SHA-256 fingerprint 1d068ea2393b9b4bb9c72b9e8e2017be7801e0cd5c0e5a397842187af98af783, as the last signed register names it") < asked, result.output);
  assert.ok(result.output.indexOf(`Definition: definition.json, SHA-256 fingerprint ${HUERTOS_DEFINITION}, as the last signed register names it`) < asked, result.output);
  assert.ok(result.output.indexOf("Ley 3-2026, not in the es base text: replaces huertos 6 [huertos 6 from compilacion-2025]; adds huertos 5-A [huertos 5-A from ley-3-2026] after [huertos 5 from compilacion-2025]") < asked, result.output);
  const signed = JSON.parse(await readFile(REGISTER(library), "utf8"));
  assert.equal(signed.number, number + 1);
  assert.equal(signed.laws.at(-1).law, "Ley 3-2026");
  assert.deepEqual(signed.identities, HUERTOS_IDENTITIES);
});

test("signing with a wrong passphrase is refused, and leaves the register as it was", async () => {
  const library = await copyOfFixture();
  const before = await readFile(REGISTER(library), "utf8");

  const result = await runPassphraseCommand(["register", "huertos", library], ["una frase equivocada"]);

  assert.notEqual(result.code, 0);
  assert.match(result.output, /not the passphrase the keys were set up with\. Nothing was signed\./);
  assert.equal(await readFile(REGISTER(library), "utf8"), before);
});

test("a register that names a provision the base text does not hold is refused before the passphrase is asked for", async () => {
  const library = await copyOfFixture();
  const register = JSON.parse(await readFile(REGISTER(library), "utf8"));
  register.laws.push({
    law: "Ley 9-2026",
    link: "https://leyes.villa-inventada.example/ley-9-2026",
    includedInBaseText: { es: false },
    touches: [{ operation: "replace", identity: "huertos 99 from compilacion-2025", addressAtTheTime: "huertos 99" }],
  });
  const edited = JSON.stringify(register, null, 2);
  await writeFile(REGISTER(library), edited);

  const result = await runPassphraseCommand(["register", "huertos", library], [TEST_PASSPHRASE]);

  assert.notEqual(result.code, 0);
  assert.match(result.output, /Ley 9-2026 names huertos 99 from compilacion-2025, which is not in the identity history\. Nothing was signed\./);
  assert.ok(!result.output.includes("Passphrase:"), result.output);
  assert.equal(await readFile(REGISTER(library), "utf8"), edited);
});

test("a renumbering placed after a provision the same law adds is refused, since the build moves provisions before it adds any", async () => {
  const library = await copyOfFixture();
  const register = JSON.parse(await readFile(REGISTER(library), "utf8"));
  register.laws.push({
    law: "Ley 9-2026",
    link: "https://leyes.villa-inventada.example/ley-9-2026",
    includedInBaseText: { es: false },
    touches: [
      { operation: "add", identity: "huertos 7 from ley-9-2026", addressAtTheTime: "huertos 7", after: "huertos 6 from compilacion-2025" },
      { operation: "renumber", identity: "huertos 1 from compilacion-2025", addressAtTheTime: "huertos 1", becomes: "huertos 8", after: "huertos 7 from ley-9-2026" },
    ],
  });
  await writeFile(REGISTER(library), JSON.stringify(register, null, 2));

  const result = await runPassphraseCommand(["register", "huertos", library], [TEST_PASSPHRASE]);

  assert.notEqual(result.code, 0);
  assert.match(result.output, /Ley 9-2026 places huertos 1 from compilacion-2025 after huertos 7 from ley-9-2026, which is not another provision in the identity history\. Nothing was signed\./);
});

test("a law whose address is not its provision identity's own is refused before the passphrase is asked for", async () => {
  // The lawyer would read "huertos 6", while the build would mark Artículo 1.
  const library = await copyOfFixture();
  const register = JSON.parse(await readFile(REGISTER(library), "utf8"));
  register.laws.push({
    law: "Ley 9-2026",
    link: "https://leyes.villa-inventada.example/ley-9-2026",
    includedInBaseText: { es: false },
    touches: [{ operation: "replace", identity: "huertos 1 from compilacion-2025", addressAtTheTime: "huertos 6" }],
  });
  const edited = JSON.stringify(register, null, 2);
  await writeFile(REGISTER(library), edited);

  const result = await runPassphraseCommand(["register", "huertos", library], [TEST_PASSPHRASE]);

  assert.notEqual(result.code, 0);
  assert.match(result.output, /Ley 9-2026 names huertos 1 from compilacion-2025 as huertos 6, which is not that provision's address\. Nothing was signed\./);
  assert.ok(!result.output.includes("Passphrase:"), result.output);
  assert.equal(await readFile(REGISTER(library), "utf8"), edited);
});

// Characters a terminal acts on instead of showing, each placed in a field the command prints before the passphrase.
const HIDING: [string, string, string][] = [
  ["law", "\u001b[2K", "U+001B"],
  ["law", "‮", "U+202E"],
  ["link", "\u001b[8m", "U+001B"],
  ["addressAtTheTime", "​", "U+200B"],
];

for (const [field, characters, code] of HIDING) {
  test(`a register whose ${field} holds ${code} is refused before the passphrase is asked for`, async () => {
    // Such a character could erase or reorder what the lawyer reads, while the passphrase signs all of it.
    const library = await copyOfFixture();
    const register = JSON.parse(await readFile(REGISTER(library), "utf8"));
    const law = {
      law: "Ley 9-2026",
      link: "https://leyes.villa-inventada.example/ley-9-2026",
      includedInBaseText: { es: false },
      touches: [{ operation: "replace", identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" }],
    };
    if (field === "addressAtTheTime") law.touches[0].addressAtTheTime += characters;
    else if (field === "law") law.law += characters;
    else law.link += characters;
    register.laws.push(law);
    const edited = JSON.stringify(register, null, 2);
    await writeFile(REGISTER(library), edited);

    const result = await runPassphraseCommand(["register", "huertos", library], [TEST_PASSPHRASE]);

    assert.equal(result.code, 1, result.output);
    assert.ok(!result.output.includes("Passphrase:"), result.output);
    assert.match(result.output, new RegExp(`law 2 in "laws" has a character that a terminal could act on instead of showing \\(U\\+${code.slice(2)}\\)\\. Nothing was signed\\.`));
    assert.ok(!result.output.includes(characters), "the command does not print the character itself");
    assert.equal(await readFile(REGISTER(library), "utf8"), edited);
  });
}

async function sha256Of(path: string): Promise<string> {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

test("a register that names a definition, as one signed on the review page does, keeps its fingerprint when signed again at the terminal while definition.json is unchanged", async () => {
  const library = await copyOfFixture();
  const definition = { file: "definition.json", sha256: await sha256Of(join(library, "bodies", "huertos", "definition.json")) };
  const register = JSON.parse(await readFile(REGISTER(library), "utf8"));
  await writeFile(REGISTER(library), JSON.stringify({ ...register, definition }, null, 2));

  const result = await runPassphraseCommand(["register", "huertos", library], [TEST_PASSPHRASE]);

  assert.equal(result.code, 0, result.output);
  assert.ok(result.output.indexOf(`Definition: definition.json, SHA-256 fingerprint ${definition.sha256}`) < result.output.indexOf("Passphrase:"), result.output);
  const signed = JSON.parse(await readFile(REGISTER(library), "utf8"));
  assert.deepEqual(signed.definition, definition);
  assert.equal(signed.number, register.number + 1);
});

/** Runs the register command where it must refuse: no passphrase is asked for, nothing is written, and the reason is given. */
async function assertRefused(library: string, reason: RegExp): Promise<void> {
  const before = await readFile(REGISTER(library), "utf8");
  const result = await runPassphraseCommand(["register", "huertos", library], [TEST_PASSPHRASE]);
  assert.equal(result.code, 1, result.output);
  assert.match(result.output, reason);
  assert.match(result.output, /Review the base text, and sign the register, on the review page: \/definition-review\/huertos in the Reader\. Nothing was signed\./);
  assert.ok(!result.output.includes("Passphrase:"), "no passphrase is asked for");
  assert.equal(await readFile(REGISTER(library), "utf8"), before);
}

test("once definition.json has changed since the last signed register, the register is still signed at the terminal: the lawyer signs the PDF only (ADR 0009)", async () => {
  const library = await copyOfFixture();
  const path = join(library, "bodies", "huertos", "definition.json");
  await writeFile(path, (await readFile(path, "utf8")).replace('"title": "Ley de Huertos Comunitarios de Villa Inventada"', '"title": "Ley de Huertos de Villa Inventada"'));
  const changed = await sha256Of(path);
  assert.notEqual(changed, HUERTOS_DEFINITION);

  const result = await runPassphraseCommand(["register", "huertos", library], [TEST_PASSPHRASE]);
  assert.equal(result.code, 0, result.output);
  assert.equal(JSON.parse(await readFile(REGISTER(library), "utf8")).number, 4);
});

test("a register file edited to name a changed definition's fingerprint is not signed at the terminal: only the last signing counts", async () => {
  // Anything on this computer can write the register file (ADR 0004), so a fingerprint it names that the lawyer never signed vouches for nothing.
  const library = await copyOfFixture();
  const path = join(library, "bodies", "huertos", "definition.json");
  await writeFile(path, (await readFile(path, "utf8")).replace('"title": "Ley de Huertos Comunitarios de Villa Inventada"', '"title": "Ley de Huertos de Villa Inventada"'));
  const register = JSON.parse(await readFile(REGISTER(library), "utf8"));
  register.definition = { file: "definition.json", sha256: await sha256Of(path) };
  await writeFile(REGISTER(library), JSON.stringify(register, null, 2));

  await assertRefused(library, /The last signing of the amendment register \(registers\/huertos\.json\) cannot be found: its signature does not verify, even leaving out the laws entered last\./);
});

test("a register whose last signing names no definition is signed at the terminal: the lawyer signs the PDF only (ADR 0009)", async () => {
  const library = await copyOfFixture();
  await signWithoutDefinition(library, "huertos");

  const result = await runPassphraseCommand(["register", "huertos", library], [TEST_PASSPHRASE]);
  assert.equal(result.code, 0, result.output);
});

test("a newly signed base text under an unchanged definition is not signed at the terminal", async () => {
  // The pair is what the lawyer reviews: the same definition over a new base text can set aside other lines (ADR 0007).
  const library = await copyOfFixture();
  const baseText = join(library, "bodies", "huertos", "texto.txt");
  await writeFile(baseText, (await readFile(baseText, "utf8")).replace("Tres miembros", "Cuatro miembros"));
  await signWithTestPassphrase(library, baseText);
  const changed = await sha256Of(baseText);

  await assertRefused(
    library,
    new RegExp(`The base text texto\\.txt is not the one the last signed register \\(no\\. 3\\) names: its SHA-256 fingerprint is ${changed}, and the register names 1d068ea2393b9b4bb9c72b9e8e2017be7801e0cd5c0e5a397842187af98af783\\.`),
  );
});

