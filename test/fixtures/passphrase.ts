// The test fixture's passphrase. It unlocks the signing key of the fixture
// library (test/fixtures/library/verification-key.json) and of every library
// copy a test sets up keys in. It is a test value and unlocks nothing else.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { runPassphraseCommand } from "../commands/passphrase-command.ts";
import { readBodyOfLawForRegister } from "../../src/library/build.ts";
import { calendarDate } from "../../src/library/calendar.ts";
import { DEFINITION_FILE } from "../../src/library/definition-file.ts";
import { readVerificationKey } from "../../src/library/keys.ts";
import { checkRegister, readRegisterDraft, readThroughHistory, registerToSign, signRegister } from "../../src/library/register.ts";
import { temporaryFolder } from "./temporary-folder.ts";

export const TEST_PASSPHRASE = "huertos comunitarios de prueba";

/** Signs a base text with the test passphrase, as the lawyer would with theirs. */
export async function signWithTestPassphrase(libraryDir: string, baseText: string): Promise<void> {
  const result = await runPassphraseCommand(["sign", baseText, libraryDir], [TEST_PASSPHRASE]);
  assert.equal(result.code, 0, `the test could not sign ${baseText}:\n${result.output}`);
}

/**
 * Signs a body of law's amendment register with the test passphrase, over its
 * definition and base text as they stand, as the lawyer does on the review
 * page once they have reviewed both (ADR 0007). Tests that change either use
 * it; the review page's own signing is tested in
 * test/http/sign-on-review-page.test.ts, and the register command's in
 * test/commands/register.test.ts.
 */
export async function signRegisterWithTestPassphrase(libraryDir: string, shortName: string, passphrase = TEST_PASSPHRASE): Promise<void> {
  const body = await readBodyOfLawForRegister(libraryDir, shortName);
  if (body.kind !== "read") throw new Error(`the test could not sign the register of ${shortName}: ${body.problem}`);
  const read = await readRegisterDraft(libraryDir, shortName, body.language);
  assert.equal(read.kind, "draft", `the test could not read the register of ${shortName}: ${read.kind === "problem" ? read.problem : ""}`);
  if (read.kind !== "draft") throw new Error(`the test could not read the register of ${shortName}`);
  const register = { ...registerToSign(read.draft, shortName, body, calendarDate(new Date())), definition: { file: DEFINITION_FILE, sha256: body.definitionSha256 } };
  const history = readThroughHistory(register, body.language, body.addresses, body.source);
  assert.equal(history.kind, "read", `the test could not sign the register of ${shortName}: ${history.kind === "problem" ? history.problem : ""}`);
  const signed = await signRegister(libraryDir, register, passphrase);
  assert.equal(signed.kind, "signed", `the test could not sign the register of ${shortName}: ${signed.kind === "refused" ? signed.reason : ""}`);
}

/**
 * Signs a body of law's register again with the test passphrase over its
 * definition.json as it now stands, as the lawyer does on the review page
 * after a test changes the definition (ADR 0007). Nothing else in the register
 * changes, its number and day included, so what a test expects of the rest of
 * the build stays the same. A body of law with no register that verifies is
 * left as it is.
 */
export async function signDefinitionWithTestPassphrase(libraryDir: string, shortName: string): Promise<void> {
  const verdict = await checkRegister(await readVerificationKey(libraryDir), libraryDir, shortName);
  if (verdict.kind !== "verified") return;
  const sha256 = createHash("sha256").update(await readFile(join(libraryDir, "bodies", shortName, DEFINITION_FILE))).digest("hex");
  const signed = await signRegister(libraryDir, { ...verdict.register, definition: { file: DEFINITION_FILE, sha256 } }, TEST_PASSPHRASE);
  assert.equal(signed.kind, "signed", `the test could not sign the register of ${shortName}: ${signed.kind === "refused" ? signed.reason : ""}`);
}

/**
 * Signs a body of law's register again with the test passphrase as a register
 * was signed before registers named a definition: the same, without one.
 */
export async function signWithoutDefinition(libraryDir: string, shortName: string): Promise<void> {
  const verdict = await checkRegister(await readVerificationKey(libraryDir), libraryDir, shortName);
  if (verdict.kind !== "verified") throw new Error(`the test found no verified register of ${shortName}: ${verdict.problem}`);
  const { definition: _named, ...without } = verdict.register;
  const signed = await signRegister(libraryDir, without, TEST_PASSPHRASE);
  assert.equal(signed.kind, "signed", `the test could not sign the register of ${shortName}: ${signed.kind === "refused" ? signed.reason : ""}`);
}

/**
 * Signs a base text a test has changed, and gives its body of law a new
 * register over it, as the lawyer would after replacing a base text. A
 * changed base text may hold other provisions, so the old identity history
 * is not kept.
 */
export async function signChangedBaseText(libraryDir: string, shortName: string, baseText: string): Promise<void> {
  await signWithTestPassphrase(libraryDir, baseText);
  await rm(join(libraryDir, "registers", `${shortName}.json`), { force: true });
  await signRegisterWithTestPassphrase(libraryDir, shortName);
}

/** Sets up keys from the test passphrase in a library folder, replacing any there. */
export async function setUpTestKeys(libraryDir: string): Promise<void> {
  const result = await runPassphraseCommand(["setup", libraryDir, "--replace"], [TEST_PASSPHRASE, TEST_PASSPHRASE]);
  assert.equal(result.code, 0, `the test could not set up keys:\n${result.output}`);
}

/**
 * A copy of the repository's own library folder, with keys set up from the
 * test passphrase, every base PDF under sources/ and every body of law's
 * amendment register signed with it. Tests of
 * the Rules use it, so they do not depend on the lawyer's own signature,
 * which only the lawyer can make (test/http/rules-signed.test.ts checks that).
 */
export async function signedCopyOfRepositoryLibrary(): Promise<string> {
  const library = join(await temporaryFolder(), "library");
  await cp(REPOSITORY_LIBRARY, library, { recursive: true });
  await setUpTestKeys(library);
  const sources = join(library, "sources");
  for (const entry of await readdir(sources, { withFileTypes: true, recursive: true })) {
    if (entry.isFile() && entry.name.toLowerCase().endsWith(".pdf")) {
      await signWithTestPassphrase(library, join(entry.parentPath, entry.name));
    }
  }
  for (const body of await readdir(join(library, "bodies"))) await signRegisterWithTestPassphrase(library, body);
  return library;
}

export const REPOSITORY_LIBRARY = fileURLToPath(new URL("../../library", import.meta.url));
