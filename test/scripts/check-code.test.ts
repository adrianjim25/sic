// scripts/check-code.ts fails if code under test/ makes a temporary folder
// any way but through test/fixtures/temporary-folder.ts (#51), however it
// names the call.
//
// The check is part of `npm run check`, not of the tool, so neither agreed
// place (the Library build, the running tool) can observe it. These tests run
// the script the way `npm run check` does, on a folder of example files.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { temporaryFolder } from "../fixtures/temporary-folder.ts";
import { runScript } from "./script.ts";

/** Runs the check on a new folder holding just these files. */
async function checkFiles(files: Record<string, string>) {
  const root = await temporaryFolder();
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  return runScript("check-code.ts", [root]);
}

test("a test that makes a temporary folder itself fails the check, under any name for the call", async () => {
  const lines = [
    `import { mkdtemp as makeFolder } from "node:fs/promises";`,
    `import * as fs from "node:fs";`,
    `import * as os from "node:os";`,
    "export const dotted = fs.mkdtempSync(os.tmpdir());",
    `export const bracketed = fs["mkdtempSync"];`,
    "export const templated = fs[`mkdtempSync`];",
    "const { mkdtempSync: renamed } = fs;",
    `const { "tmpdir": quoted } = os;`,
    "export { makeFolder, renamed, quoted };",
  ];
  const { code, output } = await checkFiles({ "test/example.test.ts": lines.join("\n") });

  assert.equal(code, 1, output);
  const flagged = new Set([...output.matchAll(/^test\/example\.test\.ts:(\d+):(\d+) /gm)].map((m) => `${m[1]}:${m[2]}`));
  for (const place of ["1:10", "4:26", "4:41", "5:29", "6:29", "7:9", "8:9"]) {
    assert.ok(flagged.has(place), `line:column ${place} is flagged:\n${output}`);
  }
});

test("the helper itself, and code outside test/, may make temporary folders", async () => {
  const making = `import { mkdtemp } from "node:fs/promises";\nimport { tmpdir } from "node:os";\nexport const made = mkdtemp(tmpdir());\n`;
  const { code, output } = await checkFiles({
    "test/fixtures/temporary-folder.ts": making,
    "scripts/run.ts": making,
    "test/clean.test.ts": `import { temporaryFolder } from "./fixtures/temporary-folder.ts";\nexport const made = temporaryFolder();\n`,
  });

  assert.equal(code, 0, output);
  assert.equal(output, "");
});
