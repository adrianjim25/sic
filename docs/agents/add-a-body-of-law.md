# Adding a body of law

This is the one recipe an agent (Claude Code or Codex) follows to add a body of law to the Library: a law, a code of rules or a regulation, held in full. Claude Code reaches it through the `add-a-body-of-law` skill, Codex through `AGENTS.md`; both point here, and nothing else repeats these steps.

Read first: `GLOSSARY.md` (the words used below), ADR 0002 (no model writes primary-source text), ADR 0004 (served text is rebuilt from signed sources), ADR 0006 (the Spanish governs) ADR 0007 (an agent writes a definition and the lawyer signs it) and ADR 0010 (the Library is the user's own, and the lawyer signs once). `docs/library.md` says what each folder of the Library holds. The worked examples are the invented test bodies of law, `test/fixtures/trial/plazas/definition.json` (a PDF) and `test/fixtures/library/bodies/huertos/definition.json`, and any body of law the Library already holds. Copy their shape, never their wording or their assumptions.

A new body of law is usually added by `docs/agents/ingest-a-law.md`, which runs this recipe as one of its steps.

## What you do, and what you never do

You write a **definition**: data that tells the tool how the base PDF is laid out, which lines are no part of any provision, and how its text names other provisions. The tool's fixed rules then split the text, check it word for word against a second reading, and find the cross-references. The lawyer reviews your work on the review page and signs it.

**No agent ever writes a provision's words (ADR 0002).** Every word the Library serves comes from the signed base PDF, read by the tool. You never type, correct, complete, translate or summarise a provision's text into any file, and you never pass the text through a model to clean it up. The only words of the law you copy are the example phrases of cross-reference patterns (step 3), exactly as the text prints them, and the build checks each one against the text.

## The files you may write

Exactly two, and nothing else (but see the base PDF's copy below):

- `library/bodies/<short name>/definition.json`, the body of law's definition;
- `library/sources/<short name>/README.md`, the source's README beside its base PDF.

When you are ingesting the law (`docs/agents/ingest-a-law.md`), you also write the base PDF once: the copy of the file the lawyer handed over, into `library/sources/<short name>/`, and never change it afterwards. Recording your work in the Library's own history is not writing a file of the Library.

You never write or change the tool's code, an amendment register (`library/registers/`), a signature or `.signature.json` file, an approval, an amendment record (`library/amendments/`), `library/library.json`, `library/check-report.md`, the list of provisions (`library/provisions/`), the watch file, the verification key or the base PDF itself. The trial build's report (`library/trial/`) is written by the tool, not by you. You never sign anything and never run `npm run passphrase`: signing is the lawyer's act.

## Before you start

- The base PDF is in `library/sources/<short name>/`: copied there by the ingesting agent (`docs/agents/ingest-a-law.md`), or put there by the lawyer. It may not be signed yet: the lawyer signs it with the amendment register, once, at the end (ADR 0010). The short name is lowercase letters, digits and `-`, starts with a letter or digit and is at most 100 characters (`lpau`, `rpc`, `ley-38`); it becomes every address of the body of law, so use the one the lawyer gave, or ask.
- Run `npm ci` if `node_modules/` is missing.
- Record your work in the Library's own history, as `docs/library.md` says under "The Library's own history": at the start, anything left since the last run; at the end, your own work. Never commit a file of the Library to the tool's repository, never open a pull request for it, and never give the Library's history a remote (ADR 0010).
- The base text is the text in the language the body of law is officially enacted in: the Spanish for Puerto Rico law, the English for a law officially enacted in English, such as a United States federal statute (ADR 0006 and its addendum). An English translation of a Spanish text is never the base text of a definition.

## The steps

### 1. Check the base PDF's signature, if it has one

If there is no `<base PDF>.signature.json` beside the PDF, the PDF is not signed yet. That is expected for a new body of law: go on with step 2. Otherwise check that the signature verifies:

```bash
node --input-type=module -e '
import { readFile } from "node:fs/promises";
import { readVerificationKey } from "./src/library/keys.ts";
import { checkSignedBaseText } from "./src/library/signed-base-text.ts";
const [file, library = "library"] = process.argv.slice(1);
const verdict = await checkSignedBaseText(await readVerificationKey(library), file, await readFile(file));
console.log(verdict.kind === "verified" ? `Verified: ${verdict.sha256}, signed on ${verdict.signedOn}.` : verdict.problem);
process.exitCode = verdict.kind === "verified" ? 0 : 1;
' library/sources/<short name>/<base PDF>
```

Run it from the repository root. It must print `Verified:` with the fingerprint and the day the lawyer signed it. Anything else (a signature that does not verify, a file that does not match its fingerprint) means stop and tell the lawyer what it printed. Do not go on: the trial build refuses a base PDF whose signature does not verify (ADR 0004), and checks it again at every run. It reads a PDF with no signature yet, and says so in its report.

### 2. Read the PDF through poppler, with its layout kept

```bash
pdftotext -layout -enc UTF-8 library/sources/<short name>/<base PDF> -
```

This is the reading the split works from: each page ends with a form feed, and the lines and their indentation are as the build will see them. Read every page, not a sample: the table of contents, the running headers and page numbers, the footnotes, the compiler's notes, the front matter, and how headings, provisions and incisos are printed. Keep the output out of the Library and the repository.

Then find every heading in it, before you write anything. For each heading word (the provision's, such as "Artículo" or "SEC.", and each level of structure's, such as "LIBRO", "TÍTULO", "CAPÍTULO"), search the whole reading **with and without accents and in any case**: "TITULO" and "SECCION" are printed for "TÍTULO" and "SECCIÓN" in real PDFs. Note every way a heading is printed: each word, each separator (". —", " —", "—"), whether a name ever follows its separator with no space ("Artículo 1298. —Términos."), headings with no number ("TÍTULO PRELIMINAR", "DISPOSICIONES FINALES"), names printed over several lines or after a blank line, and units that come before the levels above them. Count the headings of each level; step 4 compares your counts with the trial build's.

Then measure where lines are printed, before you write any paragraph rule. The layout reading's columns are not where words are printed: poppler works them out from the text around each line, so lines printed at one place land on different columns, and page furniture printed left of the text moves a whole page's columns. Read the real positions instead:

```bash
pdftotext -bbox-layout -enc UTF-8 -f <first> -l <last> library/sources/<short name>/<base PDF> -
```

Each `<word>` has its `xMin` in points from the page's left side. Over several pages of the body, odd and even, note the x at which lines start, rounded to a whole point: the left edge (the most common), where a paragraph's first line stands at each depth, and where its later lines stand. If later lines go back to the left edge, the layout is "at the left edge"; if each paragraph's later lines stand a fixed distance left of its first line at every depth, as in federal statutes, it is "cut in" by that distance. Note any line printed left of the left edge (a running header, a page number, a file path): it must be set aside.

If the reading has no text (blank pages, or only page numbers), the PDF is a scan. Stop and tell the lawyer: scanned PDFs are not supported, and the trial build refuses them.

### 3. Write the definition

Write `library/bodies/<short name>/definition.json`. It is data, never a program (ADR 0007): the one reader, `src/library/definition-file.ts`, checks it against a fixed schema and refuses a field it does not know, a value of the wrong kind, a pattern that does not compile or a piece that is not named, with the field named. `src/library/definition.ts` documents every field.

- `baseText.file` names the PDF by a path relative to the definition's folder (`../../sources/<short name>/<base PDF>`), with `language` `"es"` for a Spanish text or `"en"` for an English one. `compilation`, `publisher`, `upToDate` and `official` are the publisher's own words, from the PDF, with a `note` saying where in it you found them.
- Patterns are strings. The build compiles them with its own flags; give none. A piece used in several patterns goes once in `patternPieces` and is used as `{{NAME}}`.
- Any object may carry a `note` for the people who read the file. Use notes to say why a rule is there and which page it comes from.
- Set-aside rules (`exclusions`, `compilersNotes`, `frontMatter`) each have a `name` that says exactly what the rule takes ("Running header", "Table of contents"), and the narrowest `pages`, `line` or `from` that takes it. A run of lines that ends before its page does, or goes on past a page break, is a range: `from` its first line, or the first line of its `pages`, `until` its last line, which the rule takes too. Its `until` line must come after its first line, and no earlier rule may take it (exclusions are tried first, then compiler's notes, then front matter): a range that never meets its `until` line fails the build.
- `paragraphs`: for a PDF, use `"startsAt": "position"`, with the numbers you measured in step 2, all in points: `leftEdge` (from the page's left side), `tolerance` (how far two positions may differ and be the same, usually 2), and, from the left edge, `headingNameIndent`, `paragraphIndent` (a paragraph's first line at depth 0), `indentStep` (what each further depth adds) and `laterLines`: `"at the left edge"`, or `{ "leftOfFirstLineBy": N }` for the cut-in layout. In the cut-in layout a label after a line that ends no sentence does not open a paragraph where the open paragraph's later lines stand, so where a list's items end "; and" or "; or", say so in `sentenceEnd`. `"indent"`, the same rule in the layout reading's columns, is for definitions written before positions could be read: do not use it for a new PDF. The trial build fails on every kept line printed left of the left edge, and on every kept line whose position cannot be measured, all at once, each with its page and line; its report lists, under "To check against the PDF", each line printed at none of the positions your numbers give, such as a centred line or a heading with no heading word. Read that list: a heading in it must be described in a heading form.
- Headings (`provision`, `structure`): describe every way step 2 found them printed. `word` and `separator` may each be a list ("SEC." and "SECTION"; ". —" and " —"); separators are tried longest first, and a list never holds an empty one. `spaceBeforeName: "optional"` lets a name follow its separator with no space; leave it out unless the PDF needs it. On a level of structure, `unnumbered` lists whole lines that are its headings with no number, exactly as printed; `mayStandAlone: true` lets its headings come before any unit of the levels above (a preliminary title before the first book); `nameRunsOn: { "lines": N }` takes up to N lines after its heading, before the next heading, as its name, wherever they stand and across blank lines.
- `notHeadings` lists lines that open like a heading and are text, each by its `page` and words `printed` on it, found once on the page, as a reference to another law's provision wrapped to a line's start. A declared line is never read as a heading. Never declare a real heading there to make the trial pass: describe it in the heading form instead.
- `emptyUnits` lists the units of structure the law prints with no provision under them, as a reserved or repealed chapter, by `level` and `number` (for a unit with no number, its line as printed). Declare one only after reading that page.
- A table of contents printed on pages of its own goes in `exclusions` as whole pages: its `pages`, and none of `line`, `from` or `until`. Nothing on such pages is served, so the page check shows them apart and does not ask the lawyer to compare them. A contents page that also holds provisions stays out of this: set aside only its lines.
- A table of contents inside the enacted text, which starts or ends in the middle of a page, is front matter taken by a range rule (`from` and `until`), so its words stay in the Library and in the mechanical check and its lines in a heading's form are never read as headings. The same goes for a statement of motives that ends on the page where the first heading begins.
- `lineEndHyphens`: declare it when the PDF breaks words at a line's end with a hyphen ("pro-" at the end of a line, "ceedings" on the next), so the Library serves them whole (ADR 0011). Count such lines in step 2's reading: a line that ends with a letter and "-". With none, leave the field out. With it, the trial build joins each break by the form the text prints whole elsewhere, and fails listing every break the text does not settle: both forms printed ("detention" and "de-tention"), or neither ("inexpen-" and "sive"). For each, open its page and decide whether the hyphen belongs to the word: one the word has wherever it is printed, as in "third-party" or "subject-matter", goes under `keep`; one the printer added only to break the word goes under `drop`. The review page lists every pair you declare for the lawyer. Write each pair as its two pieces joined by the hyphen, `"keep": ["third-party"], "drop": ["inexpen-sive"]`. If you cannot tell, stop and tell the lawyer. Declare only pairs the trial lists: a declared pair the text never breaks fails the build.
- `crossReferences`: every pattern has at least one example. **Copy every example phrase from the text, exactly as printed, with the provision it is in as the example's `note`** ("Regla 42.3"). Never invent or tidy an example. `names` gives what the phrase names, as written. A phrase that names another body of law gives that name in `body`, exactly as printed ("Procedimiento Civil de 1979").
- `measureTitles` may give the words a measure's title on the legislature's site names the body of law by, for the amendment watch, where titles name it more loosely than `title` and `citedAs`.

### 4. Run the trial build until it passes

```bash
npm run trial -- <short name>
```

It runs the Library build's own split and checks for that one body of law, without its amendment register, and serves nothing. It ends with `Trial build of <short name>: passed.` or with each failure and, where it is at one place, its page and line. Its full report is in `library/trial/<short name>.md`: the build's report (how the text was read, each rule that set lines aside and how many lines it took), the cross-references found and every heading found with its pages.

The trial build fails on every line that opens like a heading and was not read as one, and on every unit of structure with no provision under it, all at once, each with its page and line: a passing trial build means no heading went missing. Correct every one of them in the definition before you run it again. Then compare the counts under "Headings found" in its report with your counts from step 2; they must be the same. Read the report's "To check against the PDF" list too: references wrapped to a line's start, numbers that skip or go down, and inciso labels printed inside a line.

Correct the definition and run it again until it passes. Fix a failure only by changing the definition. If the only way to pass would be to change any other file, stop and tell the lawyer (see below).

### 5. Check that each set-aside rule takes only what its name says

A line a rule sets aside is in neither reading, so the mechanical check cannot see a sentence of the law taken by a rule that is too wide. Check every rule yourself:

- For each rule in `exclusions`, `compilersNotes` and `frontMatter`, find in the reading from step 2 every line it takes (its `line` or `from` pattern on its `pages`, its range from `from` or its first page through `until`, or every line of its pages) and read each one. Every line must be what the rule's name says, and no line may hold a word of a provision.
- Compare the counts in the trial report's table with what you expect: a running header on every page takes about one line a page; a sudden large count is a rule taking text.
- Narrow any rule that takes more, and run the trial build again.

### 6. Write the source's README

Write `library/sources/<short name>/README.md` beside the base PDF, saying what the PDF is, who published it, how up to date it says it is, its page count, where it came from and when the lawyer supplied it, and its SHA-256 fingerprint (`sha256sum <file>`), marked as a note for people and not the signed fingerprint. Say which file the definition names. Put no text of the law in it beyond the publisher's own description.

### 7. Record your work, and report to the lawyer

Record the two files in the Library's own history (see "Before you start"). In your report to the lawyer, say:

- the trial build's result, with the number of headings found and the counts of lines each set-aside rule took;
- what to look at on the review page: it is at `/definition-review/<short name>` in the Reader (`npm start`, then open the address it prints), listed under "Needs you" on `/review` while it is waiting to be turned on, as for every new body of law. It shows every heading beside its PDF page and every line set aside, in full, under the rule that took it, and runs the page check, which reads every page with OCR and flags each one the lawyer must compare by eye (it needs Tesseract and its data in the base text's language, Spanish or English; see the README). Name the rules you are least sure of;
- whether you reused a definition, or part of one, from anywhere (an earlier definition of the same PDF, another body of law, the tool's history), and from where;
- each limit of the tool you met, put as a decision (see "When to stop and tell the lawyer").

The lawyer reviews the definition there and signs, once: a base PDF not signed yet is signed with the register, by the same passphrase entry. You sign nothing.

## When to stop and tell the lawyer

Stop, change nothing more, and tell the lawyer when:

- the base PDF's signature does not verify (step 1);
- the PDF has no text (step 2);
- the PDF has a feature a definition cannot describe. Do not stop at the first one: go through the whole PDF and find every such feature, then report them all at once, each with its page. Put each to the lawyer as a decision, never as a page to look at: what the tool cannot do; what the lawyer would be signing if they sign anyway (for example, "Article 1819's text is served as part of its title"); and the choices, which are to sign knowing it, not to sign, or to ask for a change to the tool;
- passing the trial build, or anything else in this recipe, would need a change to any file other than the body of law's `definition.json` and the source's README.

## What comes next

Once the trial build passes, the body of law can be read by an agent, in a file of its own that the lawyer never signs. That is a recipe of its own: `docs/agents/read-a-body-of-law.md`.
