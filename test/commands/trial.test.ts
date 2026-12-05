// The trial build's command, run as an agent runs it (issue #87): the build's
// own split and checks for one body of law whose base text the lawyer has
// signed and whose amendment register is not yet signed. It serves nothing,
// writes none of the build's records, and leaves a report for the agent that
// the tool never reads back. Expected values are written by hand from the
// fixtures' text.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { promisify } from "node:util";

import { buildLibrary } from "../../src/library/build.ts";
import { textPdf } from "../fixtures/text-pdf.ts";
import { temporaryFolder } from "../fixtures/temporary-folder.ts";
import { copyOfFixtureWithNotes } from "../fixtures/huertos-notes.ts";
import { copyWithUnregisteredMercados, copyWithUnregisteredPlazas, PLAZAS_PAGES } from "../fixtures/trial.ts";
import { runTrialCommand } from "./trial-command.ts";

const REPORT = (library: string, shortName: string) => join(library, "trial", `${shortName}.md`);
const NO_TEXT = "This PDF has no text in it; it may be a scan. Scanned PDFs are not supported yet.";

/** Every file under a folder, by its path in the folder, with its contents. */
async function filesIn(folder: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const entry of await readdir(folder, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files.set(relative(folder, path), (await readFile(path)).toString("base64"));
  }
  return files;
}

/** The paths that are new or changed in `after`, or gone from it. */
function changes(before: Map<string, string>, after: Map<string, string>): string[] {
  const paths = new Set([...before.keys(), ...after.keys()]);
  return [...paths].filter((path) => before.get(path) !== after.get(path)).sort();
}

test("a signed base text with no register passes the trial build, whose report says at the top that it vouches for nothing and needs no register", async () => {
  const library = await copyWithUnregisteredMercados();

  const result = await runTrialCommand(["mercados", library]);

  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /Trial build of mercados: passed\./);
  const report = await readFile(REPORT(library, "mercados"), "utf8");
  const top = report.split("\n").slice(0, 4).join("\n");
  assert.match(top, /^# Trial build of mercados\n/);
  assert.match(top, /It vouches for nothing and needs no amendment register/);
  assert.match(report, /^Result: passed\.$/m);
  // The build's own report on the base text, and every heading its split found.
  assert.match(report, /^Mechanical check: passed on \d{4}-\d{2}-\d{2}, against the text file, read a second time\.$/m);
  assert.match(report, /^ {2}Sección 1\.1\. Título\. \(p\. 1\)$/m);
  assert.match(report, /^ {2}Sección 1\.3\. Horario\. \(p\. 2\)$/m);
});

test("the trial build writes none of the build's records, only its own report, and the build never reads that report back", async () => {
  const library = await copyWithUnregisteredMercados();
  const now = new Date("2026-11-29T12:00:00Z");
  const builtBefore = await buildLibrary(library, { now });
  const before = await filesIn(library);

  const result = await runTrialCommand(["mercados", library]);

  assert.equal(result.code, 0, result.output);
  // No library.json, check report or list of provisions is written or changed; the report is kept out of git.
  assert.deepEqual(changes(before, await filesIn(library)), [join("trial", ".gitignore"), join("trial", "mercados.md")]);
  assert.equal(await readFile(join(library, "trial", ".gitignore"), "utf8"), "*\n");
  // A report changed by anyone is still never read: the build is the same as before the trial.
  await writeFile(REPORT(library, "mercados"), "Sección 1.1.- Título.\n    Palabras que nadie firmó.\n");
  assert.deepEqual(await buildLibrary(library, { now }), builtBefore);
});

test("a base PDF the lawyer has not signed yet passes the trial build, whose output and report say it is not signed yet; nothing is signed", async () => {
  const library = await copyWithUnregisteredPlazas(PLAZAS_PAGES, { unsigned: true });
  const pdf = join(library, "bodies", "plazas", "texto.pdf");
  const fingerprint = createHash("sha256").update(await readFile(pdf)).digest("hex");

  const result = await runTrialCommand(["plazas", library]);

  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /Trial build of plazas: passed\./);
  assert.match(result.output, /texto\.pdf is not signed yet\. Nothing of it is served until the lawyer signs it on its review page\./);
  const report = await readFile(REPORT(library, "plazas"), "utf8");
  assert.match(report, /^Result: passed\.$/m);
  assert.ok(report.includes(`Not signed yet: SHA-256 ${fingerprint}. Nothing of it is served until the lawyer signs it on its review page.`), report);
  assert.match(report, /^Artículo 2\. Horario\. \(p\. 2\)$/m);
  await assert.rejects(stat(`${pdf}.signature.json`), { code: "ENOENT" }, "the trial build signs nothing");
});

test("a base text whose signature does not verify reads nothing, and the trial build says why", async () => {
  const library = await copyWithUnregisteredPlazas();
  // The PDF changed after it was signed.
  await writeFile(join(library, "bodies", "plazas", "texto.pdf"), textPdf([...PLAZAS_PAGES, ["Artículo 4. Añadido.", "Palabras que nadie firmó."]]));
  // A pdftotext placed first on the PATH that notes each time it is run, then hands over to the real one.
  const real = (await promisify(execFile)("sh", ["-c", "command -v pdftotext"])).stdout.trim();
  const bin = await temporaryFolder();
  const ran = join(bin, "ran");
  await writeFile(join(bin, "pdftotext"), `#!/bin/sh\necho "$@" >> "${ran}"\nexec "${real}" "$@"\n`);
  await chmod(join(bin, "pdftotext"), 0o755);

  const result = await runTrialCommand(["plazas", library], { ...process.env, PATH: `${bin}:${process.env.PATH}` });

  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /Trial build of plazas: failed\./);
  assert.match(result.output, /texto\.pdf does not match its signed fingerprint\./);
  await assert.rejects(stat(ran), { code: "ENOENT" }, "pdftotext never read the PDF");
  const report = await readFile(REPORT(library, "plazas"), "utf8");
  assert.match(report, /^Result: failed\.$/m);
  assert.match(report, /texto\.pdf does not match its signed fingerprint\./);
  assert.doesNotMatch(report, /Palabras que nadie firmó|Este Reglamento rige/);
});

test("a split that fails ends the trial build with a failure that gives its page and line", async () => {
  // A second heading for Sección 1.1, on page 2 line 14.
  const library = await copyWithUnregisteredMercados({ lines: ["Sección 1.1.- Otra vez.", "    Texto."] });

  const result = await runTrialCommand(["mercados", library]);

  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /Trial build of mercados: failed\./);
  assert.match(result.output, /^Page 2, line 14: .*a second heading has the address mercados 1\.1\.$/m);
  const report = await readFile(REPORT(library, "mercados"), "utf8");
  assert.match(report, /^- Page 2, line 14: .*a second heading has the address mercados 1\.1\.$/m);
});

test("a mechanical check that fails ends the trial build with a failure that gives its page and line", async () => {
  // A declared fix that joins "de Villa", on page 1 line 5, which the second reading has apart.
  const library = await copyWithUnregisteredMercados({
    definition: (definition) => {
      definition.spacingFixes = [{ page: 1, printed: "de Villa", reads: "deVilla" }];
    },
  });

  const result = await runTrialCommand(["mercados", library]);

  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /^Page 1, line 5 of the second reading: The mechanical check failed\. .*"[^"]*deVilla[^"]*"/m);
  const report = await readFile(REPORT(library, "mercados"), "utf8");
  assert.match(report, /^- Page 1, line 5 of the second reading: The mechanical check failed\./m);
});

test("a mismatch inside a compiler's note that runs on to the next line gives that line, not the line the note opens on", async () => {
  // Artículo 5's note opens on page 2 line 38 and closes on line 39, "enmendado por la Ley 9-2024.]"; a declared fix joins "Ley 9-2024" there.
  const library = await copyOfFixtureWithNotes();
  const file = join(library, "bodies", "huertos", "definition.json");
  const definition = JSON.parse(await readFile(file, "utf8"));
  definition.spacingFixes = [{ page: 2, printed: "Ley 9-2024", reads: "Ley9-2024" }];
  await writeFile(file, JSON.stringify(definition, null, 2));

  const result = await runTrialCommand(["huertos", library]);

  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /^Page 2, line 39 of the second reading: The mechanical check failed\. In the compiler's notes inside provisions, /m);
});

test("an inciso that follows none gives its own page and line, not its provision's heading", async () => {
  // Sección 1.4 is headed on page 2 line 14, and its "(c)" opens line 15 with no "(a)" before it.
  const library = await copyWithUnregisteredMercados({ lines: ["Sección 1.4.- Otra.", "(c) Texto."] });

  const result = await runTrialCommand(["mercados", library]);

  assert.equal(result.code, 1, result.output);
  assert.match(result.output, /^Page 2, line 15: .*the inciso \(c\) follows no inciso it could come after\.$/m);
});

test("a PDF in which no page has words is refused, and the trial build says it may be a scan", async () => {
  const library = await copyWithUnregisteredPlazas([[], []]);

  const result = await runTrialCommand(["plazas", library]);

  assert.equal(result.code, 1, result.output);
  assert.ok(result.output.includes(NO_TEXT), result.output);
  assert.ok((await readFile(REPORT(library, "plazas"), "utf8")).includes(NO_TEXT));
});

test("a PDF with one page without words passes the trial build, whose report lists that page", async () => {
  const library = await copyWithUnregisteredPlazas([PLAZAS_PAGES[0], [], PLAZAS_PAGES[1], PLAZAS_PAGES[2]]);

  const result = await runTrialCommand(["plazas", library]);

  assert.equal(result.code, 0, result.output);
  const report = await readFile(REPORT(library, "plazas"), "utf8");
  assert.match(report, /^Pages with no words on them, which may be blank or scanned: 2\.$/m);
  assert.match(report, /^Artículo 2\. Horario\. \(p\. 3\)$/m);
  // References are found against the body of law itself and the bodies of law the Library serves.
  assert.match(report, /^- plazas 2: "Artículo 3" names plazas 3$/m);
  assert.match(report, /^- plazas 3: "Ley de Huertos Comunitarios" names the body of law huertos$/m);
});

test("a body of law that has a register is read without it: a register that does not verify does not fail the trial", async () => {
  const library = await copyWithUnregisteredMercados();
  await writeFile(join(library, "registers", "huertos.json"), "{ not a register");

  const result = await runTrialCommand(["huertos", library]);

  assert.equal(result.code, 0, result.output);
  assert.match(await readFile(REPORT(library, "huertos"), "utf8"), /^Result: passed\.$/m);
});

test("a body of law the library does not hold, or a missing short name, is refused", async () => {
  const library = await copyWithUnregisteredMercados();

  const unheld = await runTrialCommand(["pesca", library]);
  assert.equal(unheld.code, 1, unheld.output);
  assert.match(unheld.output, /Trial build of pesca: failed\./);

  const none = await runTrialCommand([]);
  assert.equal(none.code, 2, none.output);
  assert.match(none.output, /Usage: npm run trial -- <short name> \[library folder\]/);
});
