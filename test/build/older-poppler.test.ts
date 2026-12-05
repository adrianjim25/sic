// Test place one: the Library build, on a poppler older than the one this
// computer has. Older pdftotext, such as Ubuntu 24.04's, has no
// -remove-hyphens option and stops on it. A stand-in placed first on the PATH
// acts like that: it leaves the option out of its help, refuses it, and hands
// everything else to the real pdftotext. Node runs each test file in its own
// process, so the changed PATH stays in this file.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { buildLibrary } from "../../src/library/build.ts";
import { signRegisterWithTestPassphrase } from "../fixtures/passphrase.ts";
import { temporaryFolder } from "../fixtures/temporary-folder.ts";
import { copyWithUnregisteredPlazas } from "../fixtures/trial.ts";

test("the build reads and checks a PDF with a pdftotext that has no -remove-hyphens option", async () => {
  // The invented plazas, whose base text is a three-page PDF, signed and served under a register.
  const library = await copyWithUnregisteredPlazas();
  await signRegisterWithTestPassphrase(library, "plazas");
  const real = (await promisify(execFile)("sh", ["-c", "command -v pdftotext"])).stdout.trim();
  const bin = await temporaryFolder();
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

  const { library: built, checkReport } = await buildLibrary(library);

  const report = checkReport.bodiesOfLaw.find((r) => r.shortName === "plazas");
  assert.equal(report?.problem, undefined);
  assert.equal(report?.check?.passed, true);
  assert.match(report?.extraction ?? "", /^poppler pdftotext \d+\.\d+\.\d+, -layout/, "the report names the poppler version");
  assert.doesNotMatch(report?.check?.reading ?? "", /remove-hyphens/, "the report names the options actually used");
  assert.deepEqual(built.bodiesOfLaw.find((b) => b.shortName === "plazas")?.provisions.map((p) => p.title), ["Alcance.", "Horario.", "Fiestas."]);
});
