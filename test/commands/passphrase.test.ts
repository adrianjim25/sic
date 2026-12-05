// The passphrase command, run as the lawyer runs it (issue #9). Neither the
// Library build nor the running tool can observe what it writes or refuses,
// so these tests run the command itself and look at its output and the files.
//
// ADR 0004: the lawyer chooses a passphrase that is never stored. Setting up
// creates a signing key that can be used only with it, and a verification key
// committed to the repository. Signing a base text needs the passphrase.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { runPassphraseCommand } from "./passphrase-command.ts";
import { temporaryFolder } from "../fixtures/temporary-folder.ts";

const PASSPHRASE = "la frase que solo yo sé";

/** An empty library folder, and empty temporary and home folders for the command to use. */
async function emptyPlaces() {
  const root = await temporaryFolder();
  const library = join(root, "library");
  const temporary = join(root, "tmp");
  const home = join(root, "home");
  await Promise.all([mkdir(library), mkdir(temporary), mkdir(home)]);
  const env = { ...process.env, TMPDIR: temporary, TEMP: temporary, TMP: temporary, HOME: home };
  return { root, library, temporary, home, env };
}

/** Every file under a folder, with its contents. */
async function filesUnder(dir: string): Promise<Map<string, Buffer>> {
  const files = new Map<string, Buffer>();
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) files.set(join(entry.parentPath, entry.name), await readFile(join(entry.parentPath, entry.name)));
  }
  return files;
}

test("setting up writes only the verification key, and never the passphrase or the signing key", async () => {
  const places = await emptyPlaces();

  const result = await runPassphraseCommand(["setup", places.library], [PASSPHRASE, PASSPHRASE], places.env);

  assert.equal(result.code, 0, result.output);
  const files = await filesUnder(places.root);
  assert.deepEqual([...files.keys()], [join(places.library, "verification-key.json")], "the one file written");
  for (const [path, contents] of files) {
    assert.ok(!contents.includes(PASSPHRASE), `${path} does not hold the passphrase`);
  }
  assert.ok(!result.output.includes(PASSPHRASE), "the passphrase is not printed");

  // The key file holds the verification key and what turns the passphrase
  // into the signing key, and nothing else.
  const key: unknown = JSON.parse(files.get(join(places.library, "verification-key.json"))?.toString("utf8") ?? "");
  assert.ok(typeof key === "object" && key !== null);
  assert.deepEqual(Object.keys(key).sort(), ["algorithm", "setUpOn", "signingKeyFromPassphrase", "verificationKey"]);
  assert.deepEqual(Object.keys((key as { signingKeyFromPassphrase: object }).signingKeyFromPassphrase).sort(), [
    "N",
    "kdf",
    "p",
    "r",
    "salt",
  ]);
});

test("setting up on a Library folder that does not exist yet makes it, and writes the verification key there (issue #192)", async () => {
  const places = await emptyPlaces();
  const library = join(places.root, "not-yet", "library");

  const result = await runPassphraseCommand(["setup", library], [PASSPHRASE, PASSPHRASE], places.env);

  assert.equal(result.code, 0, result.output);
  assert.equal(JSON.parse(await readFile(join(library, "verification-key.json"), "utf8")).algorithm, "Ed25519");
});

test("setting up refuses two passphrases that differ, a short one, and replacing a key without --replace", async () => {
  const places = await emptyPlaces();
  const keyFile = join(places.library, "verification-key.json");

  const differ = await runPassphraseCommand(["setup", places.library], [PASSPHRASE, `${PASSPHRASE}.`], places.env);
  assert.notEqual(differ.code, 0);
  assert.match(differ.output, /The two passphrases differ\. Nothing was set up\./);

  const short = await runPassphraseCommand(["setup", places.library], ["corta", "corta"], places.env);
  assert.notEqual(short.code, 0);
  assert.match(short.output, /at least 12 characters\. Nothing was set up\./);
  assert.deepEqual([...(await filesUnder(places.root)).keys()], [], "nothing was written");

  assert.equal((await runPassphraseCommand(["setup", places.library], [PASSPHRASE, PASSPHRASE], places.env)).code, 0);
  const first = await readFile(keyFile, "utf8");
  const again = await runPassphraseCommand(["setup", places.library], ["otra frase distinta", "otra frase distinta"], places.env);
  assert.notEqual(again.code, 0);
  assert.match(again.output, /--replace/);
  assert.equal(await readFile(keyFile, "utf8"), first, "the key is left as it was");

  const replaced = await runPassphraseCommand(["setup", places.library, "--replace"], ["otra frase distinta", "otra frase distinta"], places.env);
  assert.equal(replaced.code, 0, replaced.output);
  assert.notEqual(await readFile(keyFile, "utf8"), first, "the key is replaced");
});

test("signing shows the base text's fingerprint, then signs it with the passphrase and writes the record beside it", async () => {
  const places = await emptyPlaces();
  const baseText = join(places.library, "texto.txt");
  await writeFile(baseText, "Artículo 1.- Uno.\n");
  assert.equal((await runPassphraseCommand(["setup", places.library], [PASSPHRASE, PASSPHRASE], places.env)).code, 0);

  const result = await runPassphraseCommand(["sign", baseText, places.library], [PASSPHRASE], places.env);

  assert.equal(result.code, 0, result.output);
  // sha256sum of "Artículo 1.- Uno.\n", worked out apart from the tool.
  const fingerprint = "271b8367b51d26ad3db079ee55c5b480cd78ecac251043fcd2ba90dffb814021";
  assert.ok(result.output.indexOf(fingerprint) < result.output.indexOf("Passphrase:"), "the fingerprint is shown before the passphrase is asked for");
  const record = JSON.parse(await readFile(`${baseText}.signature.json`, "utf8"));
  assert.equal(record.sha256, fingerprint);
  assert.ok(!result.output.includes(PASSPHRASE), "the passphrase is not printed");
  for (const [path, contents] of await filesUnder(places.root)) {
    assert.ok(!contents.includes(PASSPHRASE), `${path} does not hold the passphrase`);
  }
});

test("signing with a wrong passphrase is refused, and writes nothing", async () => {
  const places = await emptyPlaces();
  const baseText = join(places.library, "texto.txt");
  await writeFile(baseText, "Artículo 1.- Uno.\n");
  assert.equal((await runPassphraseCommand(["setup", places.library], [PASSPHRASE, PASSPHRASE], places.env)).code, 0);

  const result = await runPassphraseCommand(["sign", baseText, places.library], ["una frase equivocada"], places.env);

  assert.notEqual(result.code, 0);
  assert.match(result.output, /not the passphrase the keys were set up with\. Nothing was signed\./);
  assert.deepEqual(
    [...(await filesUnder(places.root)).keys()].sort(),
    [baseText, join(places.library, "verification-key.json")],
    "no signed record was written",
  );
});
