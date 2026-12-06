// Test place one: the Library build, on a poppler whose pdftotext has no
// -bbox-layout option (issue #195, slice D). A definition that reads where
// lines are printed is refused with a clear reason there; one that does not
// is read as before. A stand-in placed first on the PATH leaves the option
// out of its help, refuses it, and hands everything else to the real
// pdftotext. Node runs each test file in its own process, so the changed PATH
// stays in this file.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { trialBuild } from "../../src/library/trial.ts";
import { temporaryFolder } from "../fixtures/temporary-folder.ts";
import { positionedPdf } from "../fixtures/text-pdf.ts";
import { copyWithUnregisteredPlazas } from "../fixtures/trial.ts";

test("with no -bbox-layout in pdftotext, a definition that reads positions is refused, saying why; one that does not is read", async () => {
  const real = (await promisify(execFile)("sh", ["-c", "command -v pdftotext"])).stdout.trim();
  const bin = await temporaryFolder();
  await writeFile(
    join(bin, "pdftotext"),
    `#!/bin/sh
for arg in "$@"; do
  if [ "$arg" = "-bbox-layout" ]; then echo "pdftotext: unknown option -bbox-layout" >&2; exit 99; fi
done
if [ "$1" = "-h" ]; then "${real}" -h 2>&1 | grep -v -- -bbox >&2; exit 0; fi
exec "${real}" "$@"
`,
  );
  await chmod(join(bin, "pdftotext"), 0o755);
  process.env.PATH = `${bin}:${process.env.PATH}`;
  const pdf = positionedPdf([[{ x: 150, text: "Artículo 1. Alcance." }, { x: 160, text: "Este Reglamento rige las plazas." }]]);

  const byPosition = await trialBuild(
    await copyWithUnregisteredPlazas(pdf, {
      unsigned: true,
      definition: (d) => (d.paragraphs = { startsAt: "position", leftEdge: 150, tolerance: 2, headingNameIndent: 100, paragraphIndent: 10, indentStep: 20, laterLines: "at the left edge" }),
    }),
    "plazas",
  );
  assert.equal(byPosition.passed, false);
  assert.match(byPosition.failures[0].problem, /needs pdftotext's -bbox-layout option, which this poppler does not have\. Install a newer poppler\./);

  const byBlankLine = await trialBuild(await copyWithUnregisteredPlazas(pdf, { unsigned: true }), "plazas");
  assert.deepEqual(byBlankLine.failures, []);
  assert.deepEqual(byBlankLine.body?.provisions.map((p) => p.title), ["Alcance."]);
});
