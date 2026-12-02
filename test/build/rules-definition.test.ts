// Test place one: the Rules' definition is data, a definition.json read
// through the one reader, and the Library the Rules give is the same as when
// their definition was a program (issue #86, ADR 0007). "Before" is the
// repository's library folder as committed: library.json, the check report and
// the list of provisions the build wrote from the definition as TypeScript,
// over the PDF and amendment register the lawyer signed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { access, cp, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { buildLibrary, serializeLibrary } from "../../src/library/build.ts";
import { readDefinition } from "../../src/library/definition-file.ts";
import { CHECK_REPORT_FILE, PROVISION_LISTS_FOLDER, writeBuildFiles } from "../../src/library/outputs.ts";
import { REPOSITORY_LIBRARY } from "../fixtures/passphrase.ts";
import { listIn, objectIn } from "../fixtures/definition-file.ts";
import { temporaryFolder } from "../fixtures/temporary-folder.ts";

const RULES = join(REPOSITORY_LIBRARY, "bodies", "rpc");

/** The Rules' library folder as committed, copied, so a build reads it as the tool would at start. */
async function copyOfRepositoryLibrary(): Promise<string> {
  const library = join(await temporaryFolder(), "library");
  await cp(REPOSITORY_LIBRARY, library, { recursive: true });
  return library;
}

test("the Rules' definition is a definition.json, and no definition.ts is left in their folder", async () => {
  await access(join(RULES, "definition.json"));
  await assert.rejects(access(join(RULES, "definition.ts")), "the Rules' folder holds no definition.ts");
  const read = await readDefinition(RULES);
  assert.equal(read.kind, "read", read.kind === "refused" ? read.problem : "");
  assert.equal(read.file, "definition.json");
});

test("the Rules give the same library.json, check report and list of provisions as before, byte for byte", async () => {
  const committedReport = await readFile(join(REPOSITORY_LIBRARY, CHECK_REPORT_FILE), "utf8");
  // The mechanical check is dated the day the build runs: this build runs on the day the committed report was written.
  const day = /^Mechanical check: passed on (\d{4})-(\d{2})-(\d{2}),/mu.exec(committedReport);
  assert.ok(day, "the committed check report dates the Rules' mechanical check");
  const now = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]), 12);

  const build = await buildLibrary(await copyOfRepositoryLibrary(), { now });
  const rules = build.checkReport.bodiesOfLaw.find((r) => r.shortName === "rpc");
  assert.equal(rules?.problem, undefined, "the Rules are built");
  const out = await temporaryFolder();
  await writeBuildFiles(out, build);

  assert.equal(serializeLibrary(build.library), await readFile(join(REPOSITORY_LIBRARY, "library.json"), "utf8"), "library.json is the same, byte for byte");
  const lists = (await readdir(join(out, PROVISION_LISTS_FOLDER))).sort();
  assert.deepEqual(lists, (await readdir(join(REPOSITORY_LIBRARY, PROVISION_LISTS_FOLDER))).sort());
  for (const list of lists) {
    const before = await readFile(join(REPOSITORY_LIBRARY, PROVISION_LISTS_FOLDER, list));
    assert.equal(Buffer.compare(await readFile(join(out, PROVISION_LISTS_FOLDER, list)), before), 0, `${PROVISION_LISTS_FOLDER}/${list} is the same, byte for byte`);
  }
  // The report names the pdftotext that read the PDF, and how. Where this computer's is not the one that wrote the
  // committed report (an older poppler takes other options), the Rules' two lines that name it are compared with
  // this computer's put in; every other byte is compared as it is.
  const { extraction, check } = rules ?? {};
  assert.ok(extraction !== undefined && check !== undefined, "the report names the pdftotext that read the PDF");
  const committed = committedReport
    .replace(/^Read with: poppler pdftotext .*$/mu, `Read with: ${extraction}`)
    .replace(/^(Mechanical check: passed on [\d-]+, against )poppler pdftotext .*\.$/mu, (_, start: string) => `${start}${check.reading}.`);
  assert.equal(rulesPart(await readFile(join(out, CHECK_REPORT_FILE), "utf8")), rulesPart(committed), "the check report is the same, byte for byte");
});

/**
 * The check report's opening and the Rules' section, every byte of them. A body
 * of law added beside the Rules has a section of its own, before or after
 * theirs, which is not the Rules' to compare (#139): its PR holds a base text
 * not yet signed.
 */
function rulesPart(report: string): string {
  const sectionEnd = (from: number) => {
    const next = report.indexOf("\n## ", from + 1);
    return next === -1 ? report.length : next;
  };
  const start = report.indexOf("\n## rpc: ");
  assert.ok(start !== -1, "the check report has a section for the Rules");
  return report.slice(0, sectionEnd(-1)) + report.slice(start, sectionEnd(start));
}

// Every cross-reference example of the Rules' definition when it was TypeScript, with the pattern it was given under
// and the provision of the Rules it was copied from.
const EXAMPLES_BEFORE: { pattern: string; reads: string; examples: { phrase: string; names: string[]; body?: string; in?: string }[] }[] = [
  {
    pattern: "A rule by number",
    reads: "provisions",
    examples: [
      { phrase: "Regla 47", names: ["47"], in: "42.3" },
      { phrase: "Reglas 43.1, 44.1, 47, 48.2, 48.4, 49.2 y 52.2", names: ["43.1", "44.1", "47", "48.2", "48.4", "49.2", "52.2"], in: "68.2" },
      { phrase: "Regla 15.2(b)", names: ["15.2(b)"], in: "4.4" },
      { phrase: "Regla 4.3(b)(2) y (5)", names: ["4.3(b)(2)", "4.3(b)(5)"], in: "4.7" },
      { phrase: "Regla 20.2(a) o (b)", names: ["20.2(a)", "20.2(b)"], in: "20.3" },
      { phrase: "Reglas 27.6 ó 28", names: ["27.6", "28"], in: "34.3" },
      { phrase: "Regla 63.1 (a) a (i)", names: ["63.1(a) to 63.1(i)"], in: "63.2" },
      { phrase: "Regla 72 de Procedimiento Civil de 1979", names: ["72"], body: "Procedimiento Civil de 1979", in: "73" },
    ],
  },
  {
    pattern: "Incisos of a rule",
    reads: "provisions",
    examples: [
      { phrase: "inciso (b) de la Regla 34.3", names: ["34.3(b)"], in: "34.5" },
      { phrase: "incisos (1) al (6) de la Regla 10.2", names: ["10.2(1) to 10.2(6)"], in: "10.6" },
    ],
  },
  {
    pattern: "An inciso of this rule",
    reads: "incisos here",
    examples: [
      { phrase: "inciso (a) de esta regla", names: ["(a)"], in: "4.3" },
      { phrase: "incisos (a) y (b) de esta regla", names: ["(a)", "(b)"], in: "59.2" },
    ],
  },
  {
    pattern: "An inciso of this inciso",
    reads: "incisos here",
    examples: [{ phrase: "subincisos (1), (2) y (3) de este inciso", names: ["(1)", "(2)", "(3)"], in: "34.3" }],
  },
  {
    pattern: "An inciso named by label",
    reads: "incisos here",
    examples: [
      { phrase: "incisos (a) al (e) que anteceden", names: ["(a) to (e)"], in: "4.5" },
      { phrase: "subinciso (5) anterior", names: ["(5)"], in: "4.5" },
      { phrase: "inciso (a) que antecede", names: ["(a)"], in: "27.7" },
      { phrase: "inciso (j)", names: ["(j)"], in: "63.2" },
    ],
  },
  {
    pattern: "The inciso before",
    reads: "inciso before",
    examples: [
      { phrase: "inciso anterior", names: [] },
      { phrase: "subincisos (1), (2) y (3) del inciso anterior", names: ["(1)", "(2)", "(3)"], in: "36.3" },
    ],
  },
  {
    pattern: "A rule or inciso named before",
    reads: "points back",
    examples: [
      { phrase: "dicha regla", names: [], in: "10.2" },
      { phrase: "dicho inciso", names: [], in: "6.2" },
    ],
  },
  {
    pattern: "A body of law the Library does not hold",
    reads: "body of law",
    examples: [
      { phrase: "Reglas de Evidencia", names: [], body: "Reglas de Evidencia", in: "29.1" },
      { phrase: "Reglas de Procedimiento Civil de 1979", names: [], body: "Reglas de Procedimiento Civil de 1979", in: "73" },
      { phrase: "Código de Enjuiciamiento Civil", names: [], body: "Código de Enjuiciamiento Civil", in: "73" },
      { phrase: "Ley Núm. 39 de 20 de abril de 1942", names: [], body: "Ley Núm. 39 de 20 de abril de 1942", in: "73" },
    ],
  },
];

test("every cross-reference example the Rules' definition held before is still there, under its pattern and with the provision it is in, and runs through its pattern", async () => {
  const read = await readDefinition(RULES);
  assert.ok(read.kind === "read", read.kind === "refused" ? read.problem : "");
  const { patterns } = read.definition.crossReferences;
  // The file as written, read without the reader: the expected phrases and notes do not come from the code under test.
  const written = listIn(objectIn(objectIn(JSON.parse(await readFile(join(RULES, "definition.json"), "utf8")), "the definition").crossReferences, "crossReferences").patterns, "patterns").map((p, i) => {
    const pattern = objectIn(p, `pattern ${i}`);
    const examples = listIn(pattern.examples, `pattern ${i}'s examples`).map((e, j) => objectIn(e, `example ${j} of pattern ${i}`));
    return { name: pattern.name, examples: examples.map((e) => ({ phrase: e.phrase, note: e.note })) };
  });
  for (const before of EXAMPLES_BEFORE) {
    const pattern = patterns.find((p) => p.name === before.pattern);
    assert.ok(pattern, `the pattern "${before.pattern}" is still there`);
    assert.equal(pattern.reads, before.reads, `"${before.pattern}" reads as before`);
    const writtenPattern = written.find((p) => p.name === before.pattern);
    for (const { in: provision, ...example } of before.examples) {
      assert.ok(
        pattern.examples.some((e) => JSON.stringify(e) === JSON.stringify(example)),
        `"${example.phrase}" is still an example of "${before.pattern}", naming what it named`,
      );
      if (provision === undefined) continue;
      // The provision an example was copied from is a note beside it, for the people who read the file.
      const note = writtenPattern?.examples.find((e) => e.phrase === example.phrase)?.note;
      const words = typeof note === "string" ? note : Array.isArray(note) ? note.join(" ") : "";
      assert.match(words, new RegExp(`(?<![\\d.])${provision.replaceAll(".", "\\.")}(?![\\d.]*\\d)`, "u"), `"${example.phrase}" names the provision it is in, ${provision}`);
    }
  }

  // The build ran every example of the definition through its pattern, and served the Rules.
  const build = await buildLibrary(await copyOfRepositoryLibrary());
  const rules = build.checkReport.bodiesOfLaw.find((r) => r.shortName === "rpc");
  assert.equal(rules?.problem, undefined, "the Rules are built");
  assert.deepEqual(
    rules?.crossReferences?.patterns.map(({ name, examples }) => ({ name, examples })),
    written.map(({ name, examples }) => ({ name, examples: examples.map((e) => e.phrase) })),
    "every example phrase written in the definition was run through its pattern",
  );
});
