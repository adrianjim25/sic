// Test place one: the Library build, over the Reglas de Procedimiento Civil
// as the Judiciary's March 2023 PDF prints them (issue #7). The expected
// values come from #1's Testing Decisions and from reading the PDF by eye.
// If the build disagrees with a count, find out which is wrong before
// changing the test.

import { test } from "node:test";
import assert from "node:assert/strict";

import { buildLibrary } from "../../src/library/build.ts";
import type { BuiltBodyOfLaw, Provision } from "../../src/library/build.ts";
import { signedCopyOfRepositoryLibrary } from "../fixtures/passphrase.ts";

// The PDF signed with the test passphrase, since only the lawyer can sign it with theirs.
const LIBRARY = await signedCopyOfRepositoryLibrary();

// Extracting the PDF takes a few seconds, so every test here reads one build.
const build = await buildLibrary(LIBRARY);
const rules = bodyOfLaw("rpc");

test("the build finds ten chapters, 74 rule headings, 260 numbered rules beneath them and 19 that stand alone", () => {
  const chapters = new Set(rules.provisions.flatMap((p) => p.structure.map((unit) => `${unit.level} ${unit.number}`)));
  assert.deepEqual([...chapters], [
    "Capítulo I",
    "Capítulo II",
    "Capítulo III",
    "Capítulo IV",
    "Capítulo V",
    "Capítulo VI",
    "Capítulo VII",
    "Capítulo VIII",
    "Capítulo IX",
    "Capítulo X",
  ]);

  const members = rules.ruleGroups.flatMap((group) => group.members);
  const standAlone = rules.provisions.filter((p) => !members.includes(p.address.number));
  assert.equal(rules.ruleGroups.length, 55, "rule groups");
  assert.equal(members.length, 260, "numbered rules beneath a rule heading");
  assert.equal(standAlone.length, 19, "rules that stand alone");
  assert.equal(rules.ruleGroups.length + standAlone.length, 74, "rule headings");
  assert.equal(rules.provisions.length, 279, "provisions: the numbered rules and the rules that stand alone");
});

test("no provision is made from a reference that happens to begin a line, such as the inline \"Regla 45.\"", () => {
  // Each of these starts a line of the PDF in a heading's form, inside the words of the provision named.
  const inline = [
    { in: "6.2", words: "sujeto a lo establecido en la Regla 9." },
    { in: "22.3", words: "La solicitud será notificada conforme se dispone en la Regla 22.1." },
    { in: "60", words: "dictará sentencia conforme a lo establecido en la Regla 45. Si se demuestra al Tribunal" },
    { in: "69.1", words: "según lo dispuesto en la Regla 56.7." },
  ];
  for (const reference of inline) {
    const words = provision(reference.in).text.map((p) => p.words).join(" ");
    assert.ok(words.includes(reference.words), `${reference.in} holds: ${reference.words}`);
  }
  const numbers = [...rules.ruleGroups, ...rules.provisions].map((p) => p.address.number);
  assert.equal(numbers.filter((n) => n === "45").length, 1, "one heading numbered 45: the rule group");
  assert.deepEqual(provisionByNumber("45"), undefined, "45 is a rule group, not a provision");
});

test("Regla 20.6 is present although the table of contents omits it, with the name that runs on to a second line", () => {
  const rule = provision("20.6");
  assert.equal(rule.title, "Sobrante de fondos no distribuidos luego de compensar a la clase y pagar los gastos y honorarios de abogados");
  assert.deepEqual(rule.pages, [40]);
  assert.ok(rule.text[0].words.startsWith("(a) Para propósitos de esta Regla, la frase “fondos sobrantes\" significa"));
});

test("\"(i)\" is read as a letter or a roman numeral by its place in the sequence", () => {
  // In 37.2 it comes after (h): the letter i.
  assert.deepEqual(
    provision("37.2").text.map((p) => p.inciso).filter((inciso) => inciso !== undefined).slice(7, 10),
    ["(h)", "(i)", "(j)"],
  );
  // In 58.3 it begins a list under (c), after (1) to (5): the roman numeral one.
  assert.deepEqual(
    provision("58.3").text.map((p) => p.inciso).filter((inciso) => inciso?.startsWith("(c)")),
    ["(c)", "(c)(1)", "(c)(2)", "(c)(3)", "(c)(4)", "(c)(5)", "(c)(i)", "(c)(ii)", "(c)(iii)", "(c)(iv)"],
  );
});

test("a paragraph without a label, printed no deeper than the inciso before it, closes that inciso", () => {
  // In 49.2, after (a) to (f), the paragraph "Las disposiciones de esta regla
  // no aplicarán…" is printed at the incisos' own indent. The list (1) to (3)
  // after it names powers of the court under the whole rule, not under (f).
  // (In 58.3 a paragraph like it stays within (c), because (d) follows: the
  // "(i)" test above checks that.)
  const text = provision("49.2").text;
  const after = text.findIndex((p) => p.words.startsWith("Las disposiciones de esta regla no aplicarán"));
  assert.equal(text[after - 1].inciso, "(f)");
  assert.equal(text[after].inciso, undefined);
  assert.deepEqual(text.slice(after + 1, after + 4).map((p) => p.inciso), ["(1)", "(2)", "(3)"]);
});

test("Regla 47 has no incisos", () => {
  const rule = provision("47");
  assert.equal(rule.title, "Reconsideración");
  assert.equal(rule.text.length, 6, "six paragraphs");
  assert.deepEqual(rule.text.filter((p) => p.inciso !== undefined), []);
  assert.ok(rule.text[0].words.startsWith("La parte adversamente afectada por una orden o resolución del Tribunal de Primera Instancia"));
});

test("each paragraph is indented as the PDF indents it, and each inciso carries its full label", () => {
  assert.deepEqual(
    provision("3.1").text.map(({ inciso, depth }) => ({ inciso, depth })),
    [
      { inciso: "(a)", depth: 0 },
      { inciso: "(a)(1)", depth: 1 },
      { inciso: "(a)(2)", depth: 1 },
      { inciso: "(b)", depth: 0 },
    ],
  );
  // The PDF prints the incisos of 4.4 a step in, except (c), and the paragraph
  // that follows (b) back at the paragraph's own indent.
  assert.deepEqual(
    provision("4.4").text.slice(0, 6).map(({ inciso, depth }) => ({ inciso, depth })),
    [
      { inciso: undefined, depth: 0 },
      { inciso: "(a)", depth: 1 },
      { inciso: "(b)", depth: 1 },
      { inciso: undefined, depth: 0 },
      { inciso: "(c)", depth: 0 },
      { inciso: "(d)", depth: 1 },
    ],
  );
});

test("each provision records the PDF page or pages it came from", () => {
  assert.deepEqual(provision("1").pages, [15]);
  assert.deepEqual(provision("4.4").pages, [17, 18, 19]);
  assert.deepEqual(provision("74").pages, [126]);
  for (const p of rules.provisions) assert.ok(p.pages.length > 0, `${p.address.number} has a page`);
});

test("a rule group holds its own words before its first member, and lists its members in order", () => {
  const group = rules.ruleGroups.find((g) => g.address.number === "36");
  assert.ok(group);
  assert.equal(group.title, "Sentencia dictada sumariamente");
  assert.deepEqual(group.members, ["36.1", "36.2", "36.3", "36.4", "36.5", "36.6", "36.7"]);
  assert.deepEqual(group.text, []);
  const fifty = rules.ruleGroups.find((g) => g.address.number === "50");
  assert.ok(fifty?.text[0].words.startsWith("Ningún error en la admisión o exclusión de prueba"));
});

test("the titles are front matter and the Secretariado's footnote is a compiler's note, neither a provision", () => {
  assert.deepEqual(rules.frontMatter, [
    "REGLAS DE PROCEDIMIENTO CIVIL DE PUERTO RICO (según enmendadas)1",
    // Page 15, above Capítulo I.
    "REGLAS DE PROCEDIMIENTO CIVIL DE PUERTO RICO",
  ]);
  assert.equal(rules.compilersNotes.length, 1);
  assert.ok(rules.compilersNotes[0].startsWith("1 Aprobadas por el Tribunal Supremo de Puerto Rico mediante Resolución ER-2009-03"));
  assert.ok(rules.compilersNotes[0].endsWith("contiene las enmiendas aprobadas por vía estatutaria hasta marzo de 2023."));
});

test("the check report lists each excluding rule, the lines it took, and the poppler version", () => {
  const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === "rpc");
  assert.ok(report);
  assert.equal(report.problem, undefined);
  assert.equal(report.file, "reglas-de-procedimiento-civil-marzo-2023.es.pdf");
  assert.match(report.extraction ?? "", /^poppler pdftotext \d+\.\d+\.\d+, -layout/);
  assert.deepEqual(
    report.setAside.map(({ kind, rule, lines }) => ({ kind, rule: rule.name, lines })),
    [
      // Pages 2 to 14.
      { kind: "exclusion", rule: "Table of contents", lines: 389 },
      // One on each page of the Rules after the first, pages 16 to 126.
      { kind: "exclusion", rule: "Running header", lines: 111 },
      // One on each page of the Rules, pages 15 to 126.
      { kind: "exclusion", rule: "Page number", lines: 112 },
      // The footnote's six lines.
      { kind: "compiler's note", rule: "The Secretariado's note on the title page", lines: 6 },
      // The title's three lines.
      { kind: "front matter", rule: "Title page", lines: 3 },
      { kind: "front matter", rule: "Title above the first chapter", lines: 1 },
    ],
  );
});

test("the check report lists each line in a heading's form that was read as text, and each skipped inciso label", () => {
  const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === "rpc");
  assert.deepEqual(
    report?.readAsText.map(({ page, words }) => ({ page, words })),
    [
      { page: 23, words: "Regla 9." },
      { page: 43, words: "Regla 22.1." },
      { page: 115, words: "Regla 45. Si se demuestra al Tribunal que la parte demandada tiene alguna reclamación" },
      { page: 124, words: "Regla 56.7." },
    ],
  );
  // The PDF prints 4.5's "(c)" in the middle of a line, so no paragraph begins with it.
  assert.deepEqual(report?.skippedLabels, [{ number: "4.5", label: "(d)", follows: "(b)" }]);
});

function provision(number: string): Provision {
  const found = provisionByNumber(number);
  assert.ok(found, `the Rules have a provision ${number}`);
  return found;
}

function provisionByNumber(number: string): Provision | undefined {
  return rules.provisions.find((p) => p.address.number === number);
}

function bodyOfLaw(shortName: string): BuiltBodyOfLaw {
  const body = build.library.bodiesOfLaw.find((b) => b.shortName === shortName);
  assert.ok(body, `the Library holds ${shortName}`);
  return body;
}

test("the mechanical check passes on the Rules' PDF, read a second time by poppler in the order its content is drawn", () => {
  const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === "rpc");
  assert.equal(report?.check?.passed, true);
  assert.match(report?.check?.on ?? "", /^\d{4}-\d{2}-\d{2}$/);
  assert.match(report?.check?.reading ?? "", /^poppler pdftotext \d+\.\d+\.\d+, -raw/);
});

test("the four words the PDF prints with a gap inside are read whole, by the definition's listed fixes", () => {
  // Read by eye in the PDF, and by poppler's second reading.
  const words = (number: string) => provision(number).text.map((p) => p.words).join(" ");
  assert.ok(words("4.6").includes("(10) Término dentro del cual la persona así emplazada"));
  assert.ok(words("10.6").includes("en los incisos (1) al (6) de la Regla 10.2 que deban"));
  assert.ok(words("40.2").includes("por el Secretario o la Secretaria del tribunal"));
  assert.ok(words("45.2").includes("(a) Por el Secretario o la Secretaria. Cuando la reclamación"));

  const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === "rpc");
  assert.deepEqual(report?.spacingFixes, [
    { page: 21, printed: "(10 ) Término", reads: "(10) Término" },
    { page: 31, printed: "d e la Regla 10.2", reads: "de la Regla 10.2" },
    { page: 77, printed: "o l a Secretaria", reads: "o la Secretaria" },
    { page: 86, printed: "o l a Secretaria", reads: "o la Secretaria" },
  ]);
});
