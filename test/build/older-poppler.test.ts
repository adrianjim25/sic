// Test place one: the Library build, on a poppler older than the one this
// computer has. Older pdftotext, such as Ubuntu 24.04's, has no
// -remove-hyphens option and stops on it. A stand-in placed first on the PATH
// acts like that: it leaves the option out of its help, refuses it, and hands
// everything else to the real pdftotext. Node runs each test file in its own
// process, so the changed PATH stays in this file.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { buildLibrary } from "../../src/library/build.ts";
import { signedCopyOfRepositoryLibrary } from "../fixtures/passphrase.ts";

// The PDF signed with the test passphrase, since only the lawyer can sign it with theirs.
const LIBRARY = await signedCopyOfRepositoryLibrary();

test("the build reads and checks the Rules with a pdftotext that has no -remove-hyphens option", async () => {
  const real = (await promisify(execFile)("sh", ["-c", "command -v pdftotext"])).stdout.trim();
  const bin = await mkdtemp(join(tmpdir(), "lex-workbench-poppler-"));
  await writeFile(
    join(bin, "pdftotext"),
    `#!/bin/sh
for arg in "$@"; do
  if [ "$arg" = "-remove-hyphens" ]; then echo "pdftotext: unknown option -remove-hyphens" >&2; exit 99; fi
done
if [ "$1" = "-h" ]; then "${real}" -h 2>&1 | grep -v -- -remove-hyphens >&2; exit 0; fi
exec "${real}" "$@"
`,
  );
  await chmod(join(bin, "pdftotext"), 0o755);
  process.env.PATH = `${bin}:${process.env.PATH}`;

  const { library, checkReport } = await buildLibrary(LIBRARY);

  const report = checkReport.bodiesOfLaw.find((r) => r.shortName === "rpc");
  assert.equal(report?.problem, undefined);
  assert.equal(report?.check?.passed, true);
  assert.doesNotMatch(report?.check?.reading ?? "", /remove-hyphens/, "the report names the options actually used");
  assert.equal(library.bodiesOfLaw.find((b) => b.shortName === "rpc")?.provisions.length, 279);
});
