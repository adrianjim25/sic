// The test fixture's passphrase. It unlocks the signing key of the fixture
// library (test/fixtures/library/verification-key.json) and of every library
// copy a test sets up keys in. It is a test value and unlocks nothing else.

import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { runPassphraseCommand } from "../commands/passphrase-command.ts";

export const TEST_PASSPHRASE = "huertos comunitarios de prueba";

/** Signs a base text with the test passphrase, as the lawyer would with theirs. */
export async function signWithTestPassphrase(libraryDir: string, baseText: string): Promise<void> {
  const result = await runPassphraseCommand(["sign", baseText, libraryDir], [TEST_PASSPHRASE]);
  assert.equal(result.code, 0, `the test could not sign ${baseText}:\n${result.output}`);
}

/** Signs a body of law's amendment register with the test passphrase, as the lawyer would with theirs. */
export async function signRegisterWithTestPassphrase(libraryDir: string, shortName: string): Promise<void> {
  const result = await runPassphraseCommand(["register", shortName, libraryDir], [TEST_PASSPHRASE]);
  assert.equal(result.code, 0, `the test could not sign the register of ${shortName}:\n${result.output}`);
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
  const library = join(await mkdtemp(join(tmpdir(), "lex-workbench-")), "library");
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
