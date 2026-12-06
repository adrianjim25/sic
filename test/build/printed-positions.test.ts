// Test place one: paragraphs read from where a PDF's lines are printed
// (issue #195, slice D). pdftotext's layout reading puts the same printed
// position on different columns, so a definition may instead read each line's
// real position, in points, and describe the federal "cut-in" layout, where a
// paragraph's later lines stand a fixed distance left of its first line.
//
// The body of law is plazas, invented, here an English act whose base text
// is a PDF each test draws line by line at the x it gives (positionedPdf),
// with no signature file yet, as an agent finds a PDF it was handed. Its left
// edge is at 150 points; a paragraph's first line stands 10 points further
// right at each depth of 20 points, and its later lines 10 points left of it:
//
//   depth 0: first line 160, later lines 150
//   depth 1: first line 180, later lines 170
//   depth 2: first line 200, later lines 190

import { test } from "node:test";
import assert from "node:assert/strict";

import { formatTrialReport, trialBuild } from "../../src/library/trial.ts";
import { type PositionedLine, positionedPdf } from "../fixtures/text-pdf.ts";
import { copyWithPlazasText, copyWithUnregisteredPlazas } from "../fixtures/trial.ts";

const ACT = {
  provision: { word: "Sec.", number: "\\d+", separator: "." },
  // "; and" and "; or" end a sentence too, so the label after a list's last-but-one item opens the next.
  sentenceEnd: "(?:[.:;]|; (?:and|or))$",
  incisos: { open: "(", close: ")", sequences: ["a", "1", { labels: ["A", "B", "C"] }] },
  paragraphs: { startsAt: "position", leftEdge: 150, tolerance: 2, headingNameIndent: 100, paragraphIndent: 10, indentStep: 20, laterLines: { leftOfFirstLineBy: 10 } },
};

const at = (x: number, text: string): PositionedLine => ({ x, text });

/** The trial build of plazas, drawn from `pages` and read with the act's definition, changed by `change`. */
async function act(pages: PositionedLine[][], change?: (definition: Record<string, unknown>) => void) {
  const library = await copyWithUnregisteredPlazas(positionedPdf(pages), {
    unsigned: true,
    definition: (definition) => {
      Object.assign(definition, structuredClone(ACT));
      change?.(definition);
    },
  });
  return trialBuild(library, "plazas");
}

test("a line comes back at the x it is printed at, on two pages whose other content differs", async () => {
  // Page 2's furniture, set aside, is printed far left, which moves every column of page 2's layout reading.
  const trial = await act(
    [
      [at(150, "Sec. 1. Scope."), at(160, "This Act governs the squares."), at(255, "A CENTRED LINE")],
      [at(40, "Furniture 2"), at(160, "It applies to every square."), at(255, "A CENTRED LINE")],
    ],
    (definition) => (definition.exclusions = [{ name: "Running furniture", line: "^Furniture \\d+$" }]),
  );

  assert.deepEqual(trial.failures, []);
  assert.deepEqual(trial.report?.offPositions, [
    { page: 1, line: 3, words: "A CENTRED LINE", fromLeftEdge: 105 },
    { page: 2, line: 3, words: "A CENTRED LINE", fromLeftEdge: 105 },
  ]);
  assert.match(trial.report?.extraction ?? "", /; where lines are printed from -bbox-layout -enc UTF-8$/);
  assert.match(formatTrialReport(trial), /page 1, line 3, 105 points from the left edge: A CENTRED LINE/);
});

test("a paragraph at each of three depths, its later lines cut in to the left, is one paragraph at its depth", async () => {
  const trial = await act([
    [
      at(150, "Sec. 1. Scope."),
      at(160, "(a) The first item, which runs"),
      at(150, "on to a second line."),
      at(180, "(1) The inner item, which runs"),
      at(170, "on to its second line."),
      at(200, "(A) The deepest item, which runs"),
      at(190, "on to its second line."),
    ],
  ]);

  assert.deepEqual(trial.failures, []);
  assert.deepEqual(trial.body?.provisions[0].text, [
    { inciso: "(a)", depth: 0, words: "(a) The first item, which runs on to a second line." },
    { inciso: "(a)(1)", depth: 1, words: "(1) The inner item, which runs on to its second line." },
    { inciso: "(a)(1)(A)", depth: 2, words: "(A) The deepest item, which runs on to its second line." },
  ]);
  assert.equal(trial.report?.offPositions, undefined, "every line stands where the definition's numbers say");
});

test("a paragraph that crosses a page break goes on", async () => {
  const trial = await act([
    [at(150, "Sec. 1. Scope."), at(160, "(a) A paragraph that crosses")],
    [at(150, "the page break."), at(160, "(b) The next one.")],
  ]);

  assert.deepEqual(trial.failures, []);
  assert.deepEqual(trial.body?.provisions[0].text.map((p) => p.words), ["(a) A paragraph that crosses the page break.", "(b) The next one."]);
  assert.deepEqual(trial.body?.provisions[0].pages, [1, 2]);
});

test("items of one line each, the first ending \"; and\", are two paragraphs", async () => {
  const trial = await act([[at(150, "Sec. 1. Scope."), at(160, "(A) one; and"), at(160, "(B) two.")]]);

  assert.deepEqual(trial.failures, []);
  assert.deepEqual(trial.body?.provisions[0].text.map((p) => p.words), ["(A) one; and", "(B) two."]);
});

test("a reference wrapped to a line's start, where the paragraph's later lines stand, after a line that ends no sentence, stays in the paragraph", async () => {
  const trial = await act([[at(150, "Sec. 1. Scope."), at(160, "(a) A party may act under subsection"), at(150, "(c) of this section."), at(160, "(b) The next one.")]]);

  assert.deepEqual(trial.failures, []);
  assert.deepEqual(trial.body?.provisions[0].text.map((p) => p.words), ["(a) A party may act under subsection (c) of this section.", "(b) The next one."]);
});

test("flush text after a list is a paragraph of its own, all its lines together", async () => {
  const trial = await act([
    [
      at(150, "Sec. 1. Scope."),
      at(160, "(a) These may apply:"),
      at(180, "(1) one;"),
      at(180, "(2) two."),
      at(150, "A motion under this section must"),
      at(150, "be made in time."),
    ],
  ]);

  assert.deepEqual(trial.failures, []);
  assert.deepEqual(trial.body?.provisions[0].text, [
    { inciso: "(a)", depth: 0, words: "(a) These may apply:" },
    { inciso: "(a)(1)", depth: 1, words: "(1) one;" },
    { inciso: "(a)(2)", depth: 1, words: "(2) two." },
    { depth: 0, words: "A motion under this section must be made in time." },
  ]);
});

test("a kept line printed left of the left edge fails, naming it; set aside, the build passes", async () => {
  const pages = [[at(150, "Sec. 1. Scope."), at(160, "This Act governs the squares."), at(60, "Printed 2026")]];
  const failed = await act(pages);

  assert.equal(failed.passed, false);
  assert.deepEqual(failed.failures.map((f) => f.at), [{ page: 1, line: 3 }]);
  assert.match(failed.failures[0].problem, /Page 1, line 3: it is printed at 60 points, left of the left edge at 150: page furniture to set aside, or the left edge is wrong: "Printed 2026"/);

  const setAside = await act(pages, (definition) => (definition.exclusions = [{ name: "Printing date", line: "^Printed \\d+$" }]));
  assert.deepEqual(setAside.failures, []);
  assert.deepEqual(setAside.body?.provisions[0].text.map((p) => p.words), ["This Act governs the squares."]);
});

test("lines whose position cannot be measured pass on a page set aside whole, and fail, named, on a kept page", async () => {
  // A capital printed large beside two lines: the layout reading puts it on the first line, the rows of printed words
  // put all three in one row, so neither line is found among the rows.
  const dropCapital: PositionedLine[] = [at(190, "first line of it"), at(190, "second line of it"), { x: 150, text: "X", size: 36, sameRow: true }];
  const pages = [[at(150, "Sec. 1. Scope."), at(160, "This Act governs the squares.")], dropCapital];

  const kept = await act(pages);
  assert.equal(kept.passed, false);
  assert.deepEqual(kept.failures.map((f) => f.at), [{ page: 2, line: 1 }]);
  assert.match(kept.failures[0].problem, /^2 kept lines stand where the split cannot read it, all listed here\. Page 2, line 1: its printed position could not be measured: "X +first line of it" Page 2, line 2: its printed position could not be measured: "second line of it"$/);

  const excluded = await act(pages, (definition) => (definition.exclusions = [{ name: "Ornament", pages: { first: 2, last: 2 } }]));
  assert.deepEqual(excluded.failures, []);
  assert.deepEqual(excluded.body?.provisions[0].text.map((p) => p.words), ["This Act governs the squares."]);
});

test("a base text that is a text file cannot be read by position, and says so", async () => {
  const library = await copyWithPlazasText(["Sec. 1. Scope.", "", "This Act governs the squares."], (definition) => Object.assign(definition, structuredClone(ACT)));
  const trial = await trialBuild(library, "plazas");

  assert.equal(trial.passed, false);
  assert.match(trial.failures[0].problem, /texto\.txt is a text file, which has no printed positions: paragraphs that start at a "position" need a PDF\./);
});

test("with later lines at the left edge, a paragraph starts where a line is indented, whatever the columns of the layout reading", async () => {
  const trial = await act(
    [[at(150, "Sec. 1. Scope."), at(160, "This Act governs the squares of the town"), at(150, "and their markets."), at(160, "It applies from today."), at(151, "Every square is open.")]],
    (definition) => (definition.paragraphs = { ...ACT.paragraphs, laterLines: "at the left edge" }),
  );

  assert.deepEqual(trial.failures, []);
  assert.deepEqual(trial.body?.provisions[0].text, [
    { depth: 0, words: "This Act governs the squares of the town and their markets." },
    { depth: 0, words: "It applies from today. Every square is open." },
  ]);
});

test("a marked compiler's note printed left of the left edge is kept with the note, and its place is never asked of it", async () => {
  const trial = await act(
    [[at(150, "Sec. 1. Scope."), at(160, "This Act governs the squares."), at(120, "(As amended 2026.)")]],
    (definition) => (definition.markedCompilersNotes = [{ name: "History note", opens: "(As amended", closes: ".)" }]),
  );

  assert.deepEqual(trial.failures, []);
  assert.deepEqual(trial.body?.provisions[0].compilersNotes, ["(As amended 2026.)"]);
});
