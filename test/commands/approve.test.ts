// The approve command, run as the lawyer runs it (issue #12). The lawyer must
// see on screen exactly what the passphrase signs. A record could carry
// characters that a terminal acts on instead of showing: an escape sequence
// that erases a line, a carriage return that writes over it, a bidirectional
// override that reorders it, or an invisible character. The command refuses
// such a record before asking for the passphrase, and approves nothing. Neither
// the build nor the running tool can observe what the command shows or
// refuses, so these tests run the command itself.

import { test } from "node:test";
import assert from "node:assert/strict";
import { access, readFile, writeFile } from "node:fs/promises";

import { copyOfFixture } from "../fixtures/copy.ts";
import { TEST_PASSPHRASE } from "../fixtures/passphrase.ts";
import { addLaw3Record, approvalOf, enterLaw3Of2026 } from "../fixtures/amendments.ts";
import { runPassphraseCommand } from "./passphrase-command.ts";

const exists = (path: string) => access(path).then(() => true, () => false);

/** Characters that hide, overwrite or reorder text on a terminal, each with what it does. */
const HIDING: [string, string][] = [
  ["\u001b[2K\r", "an escape sequence that erases the line, then a carriage return"],
  ["\r", "a carriage return that writes over the line"],
  ["\u001b[8m", "an escape sequence that conceals what follows"],
  ["\u009b2K", "a one-character escape that erases the line"],
  ["‮", "a right-to-left override that reorders what follows"],
  ["⁦", "a left-to-right isolate"],
  ["​", "a zero-width space"],
  ["\b", "a backspace"],
];

for (const [characters, what] of HIDING) {
  test(`a record whose wording holds ${what} is refused before the passphrase is asked for`, async () => {
    const library = await copyOfFixture();
    await enterLaw3Of2026(library);
    const record = await addLaw3Record(library);
    const draft = JSON.parse(await readFile(record, "utf8"));
    draft.operations[0].wording[0].words = `UNREVIEWED WORDING${characters}La Junta podrá revocar un permiso.`;
    await writeFile(record, JSON.stringify(draft, null, 2));

    const result = await runPassphraseCommand(["approve", record, library], [TEST_PASSPHRASE]);

    assert.equal(result.code, 1, result.output);
    assert.ok(!result.output.includes("Passphrase:"), result.output);
    assert.match(result.output, /operation 1 in "operations" has wording with a character that a terminal could act on instead of showing \(U\+[0-9A-F]{4}\)\. Nothing was approved\./);
    assert.ok(!result.output.includes(characters), "the command does not print the character itself");
    assert.equal(await exists(approvalOf(record)), false);
  });
}

test("a record whose law or effective-date clause holds an escape sequence is refused", async () => {
  for (const field of ["law", "effectiveDate"]) {
    const library = await copyOfFixture();
    const record = await addLaw3Record(library);
    const draft = JSON.parse(await readFile(record, "utf8"));
    draft[field] = `${draft[field]}\u001b[2K\rotra cosa`;
    await writeFile(record, JSON.stringify(draft, null, 2));

    const result = await runPassphraseCommand(["approve", record, library], [TEST_PASSPHRASE]);

    assert.equal(result.code, 1, result.output);
    assert.match(result.output, new RegExp(`"${field}" has a character that a terminal could act on instead of showing \\(U\\+001B\\)`));
    assert.equal(await exists(approvalOf(record)), false);
  }
});

test("a record in plain Spanish, with accents and typographic quotes, is shown and approved", async () => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  const record = await addLaw3Record(library);
  const draft = JSON.parse(await readFile(record, "utf8"));
  draft.operations[0].wording[0].words = "Según el «Artículo 6», la Junta —por mayoría— podrá revocar el permiso; ¿quién decide? Ñ, ü.";
  await writeFile(record, JSON.stringify(draft, null, 2));

  const result = await runPassphraseCommand(["approve", record, library], [TEST_PASSPHRASE]);

  assert.equal(result.code, 0, result.output);
  assert.doesNotMatch(result.output, /⟨U\+/, "nothing in plain text is written out as a code");
  assert.ok(result.output.indexOf("Según el «Artículo 6», la Junta —por mayoría— podrá revocar el permiso; ¿quién decide? Ñ, ü.") < result.output.indexOf("Passphrase:"), result.output);
  assert.equal(await exists(approvalOf(record)), true);
});
