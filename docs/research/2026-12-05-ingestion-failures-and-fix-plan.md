# Why ingesting a statute keeps stopping, and the PR that fixes it

Date: 2026-12-05. Status: diagnosis and plan only. **Nothing in this document is implemented.** No file of the tool or of the Library was changed to write it.

This document is written for the coding agent that will implement the fixes, whichever one it is. It is meant to be enough on its own: the evidence, the causes, the changes, the tests and the order of work are all here.

## 0. Rules for whoever implements this

- Read `CODING_STANDARDS.md`, `GLOSSARY.md`, ADRs 0002, 0004, 0007, 0009 and 0010 first. They bind the code.
- **Never write inside `library/`.** It is the lawyer's own (ADR 0010). To try a real PDF, copy `library/sources/<name>/` and `library/verification-key.json` to a scratch folder outside the repository and run `npm run trial -- <short name> <that folder>`. A trial build reads a base PDF that has no signature yet.
- No statute-specific code. Every new behaviour is either declared in `definition.json` (data, ADR 0007) or is a check that applies to every body of law. Do not build a parser that guesses a layout; ADR 0007 rejected that.
- No agent writes a provision's words (ADR 0002). Two changes below touch what is served (line-end hyphens, section 6 slice E) or how a page is vouched for (page check, slice A). Each needs an ADR written or amended in the same PR, and slice E needs the lawyer's yes before it is merged.
- Tests go in the two places the standards name: through the Library build (`test/build/`) or over HTTP (`test/http/`). Fixtures are invented bodies of law (`test/fixtures/`), and every expected value is written by hand from the fixture's text. Do not commit any real statute's text.
- Field names proposed below are proposals. The behaviour is the contract. Existing definitions must keep building to the same Library, byte for byte.
- This plan travels in the pull request that carries it. Push the implementation to that pull request's branch, slice by slice, and say in it which slices are done.

## 1. Evidence

### Sessions reviewed

All five project sessions that touched ingestion were read in full.

| Session | PDF | Outcome |
|---|---|---|
| Install and setup | none | Set up poppler, Tesseract, passphrase. No ingestion. |
| Puerto Rico Civil Procedure Rules ingestion | Reglas de Procedimiento Civil (Judiciary) | **Passed**, 74 Rules. Passed only because the agent found an old definition of the same PDF in the tool repository's history and reused it. The lawyer then met 14 flagged pages and asked what the point of reviewing them was when nothing could be changed. |
| Puerto Rico Civil Code ingestion | Código Civil 2020 (OGP compilation, 382 pages) | **Stopped** at the definition, five features named. |
| PROMESA statute ingestion | PROMESA (House Legislative Counsel compilation, 65 pages) | **Stopped**, three features named. |
| Federal Rules of Civil Procedure ingestion | Committee print, Rules as amended to Dec. 1, 2025 | **Stopped** before the definition, two reasons named. |

Three of four ingestions stopped. Each stop named only the first features the agent ran into, so each PDF would have needed several more rounds.

### How the causes were confirmed

- The pipeline code was read: `src/library/build.ts` (`readBaseText`, `splitBodyOfLaw`, `paragraphsOf`, `labelOf`, `headingPattern`), `lines.ts`, `check.ts`, `page-check.ts`, `trial.ts`, `definition.ts`, `definition-file.ts`, `definition-review.ts`, `src/reader/definition-review.ts`, the page-check routes in `src/server.ts`, and the three recipes in `docs/agents/`.
- Each reported failure was reproduced with the tool's own `trialBuild` on slices of the four PDFs' text, in a scratch Library outside the repository.
- The four PDFs' layouts were measured with `pdftotext -layout` (what the split reads) and `pdftotext -bbox-layout` (the real position of every word).
- The proposed paragraph rule for the federal layouts was prototyped outside the tool and run over PROMESA (pages 3 to 65) and the Federal Rules print (pages 20 to 142).

## 2. Confirmed root causes

Each cause below was reproduced or read directly in the code. Line numbers are those of `main` at commit `4e5a92e` and will drift.

### C1. A heading the split does not recognise becomes text, and nothing fails

This is the most serious finding, and no session identified it. **A trial build can pass while a whole provision is missing from the list of provisions.**

- Civil Code, definition with `provision` separator `". —"` and no structure levels: the trial build **passed** with 1,819 of 1,820 articles. "Artículo 1298. —Términos." (p. 279, no space after the dash) did not match the heading form, so Article 1298 was served as a paragraph of Article 1297. Every LIBRO, TÍTULO and CAPÍTULO heading was served as a paragraph of the article before it. Nothing in the report said so.
- PROMESA, one page: the trial build **passed** with SEC. 101 served inside SEC. 7. The two "TITLE I—…" lines were not headings (C2), so they were read as text, and "SEC. 101." was then demoted by the rule that a heading never continues a sentence (`build.ts` 975, 980–981).

Why nothing catches it:

- The mechanical check compares words in order (`check.ts` `firstDifference`, 213). It does not know which provision a word belongs to. A misplaced heading is still the same words in the same order.
- Only a line that matches a heading form exactly and is demoted is recorded (`readAsText`, `build.ts` 981). It is shown in a folded list on the review page (`src/reader/definition-review.ts` 351) and never fails anything. A line that misses the form by one character is recorded nowhere.
- The trial build passes whenever the report carries no `problem` (`src/library/trial.ts`).

### C2. The heading form is too rigid for how statutes are printed

`headingPattern` (`build.ts` 1441–1446) is one literal word, whitespace, a number, one literal separator, then whitespace and a name. `HeadingForm` (`definition.ts` 18–25) has no other fields, and `headingFormOf` (`definition-file.ts` 243) refuses any.

Lines that are headings and cannot be described, counted over each PDF's body:

| PDF | Lines | Examples (page) |
|---|---|---|
| Civil Code | 8 | "TÍTULO PRELIMINAR" (16, no number, no separator); "TÍTULO VI — LA FILIACIÓN NATURAL" (129) and "CAPÍTULO X — DECLARACIÓN…" (60), no period; "TITULO X. —" (153) and "TITULO I. —" (262), no accent; "SECCION QUINTA —" (247), no accent; "SECCIÓN SEGUNDA —LA REMUNERACIÓN…" (300) and "Artículo 1298. —Términos." (279), no space after the dash |
| PROMESA | 7 | "TITLE I—ESTABLISHMENT AND" (5): no whitespace before the name. Also "SECTION 1." (1) beside "SEC. 2." onward: two words for one level |
| Civil Code | 1 | "DISPOSICIONES FINALES" (372): a heading with no number at all |

### C3. A structure heading's name on more than one line stops the build

After a structure heading, the name runs on only to a line indented at least `headingNameIndent` and not past a blank line (`build.ts` 940–941, 1031–1032). Any other line with no provision open throws "words outside any provision" (`build.ts` 1061–1066).

- FRCP p. 20: "TITLE II. COMMENCING AN ACTION; SERVICE OF PROCESS," then a centred "PLEADINGS, MOTIONS, AND ORDERS". Reproduced: the build stops on the second line.
- PROMESA p. 5: "TITLE I—ESTABLISHMENT AND" then centred "ORGANIZATION OF OVERSIGHT BOARD".
- Civil Code p. 28: a LIBRO's name is printed after a blank line.

### C4. Every outer structure level must already be open

`build.ts` 984–991 throws when a level's heading comes before any heading of a level above it. Civil Code p. 16: "TÍTULO PRELIMINAR" and its chapters (Articles 1 to 66) come before LIBRO PRIMERO. Reproduced: "a Capítulo heading comes before any Libro."

### C5. Indentation is measured in text columns, which are not where the words are printed

No session identified this one either. It is the cause behind the PROMESA and FRCP layout failures.

The split takes a line's indentation as its count of leading spaces in `pdftotext -layout` output (`lines.ts` 20–31). Poppler works those columns out from the text around each line, so the same printed position lands on different columns:

- PROMESA: subsection labels all printed at x = 167 points fall on column 42 ("(a)", p. 5), 43 ("(b)", p. 5) and 45 ("(d)", p. 6). Paragraph labels at x = 187 fall on 48 and 50.
- Page furniture printed left of the text (a file path at the head, "VerDate…" at the foot) pushes PROMESA's whole body to column 38. The split assumes the left edge is column 0 (`line.indent > layout.indentTolerance`, `build.ts` 1031 and 1075), so every line started a paragraph.

The real positions are exact in all four PDFs, the same on odd and even pages:

| PDF | Left edge (points) | Other positions lines start at |
|---|---|---|
| Reglas de Procedimiento Civil | 67 | 85, 103 |
| Civil Code | 72 | 90, 107 |
| PROMESA | 147 | 167, 187, 207, 227 |
| FRCP | 147 | 156, 165, 174, 183, 192, 201, 210 |

Every line of the layout reading can be given its real position: of 28,735 lines in the four PDFs, all but 8 match exactly one printed row from `-bbox-layout`. The 8 are on cover pages and on footnotes of the Civil Code's statement of motives, which a definition sets aside.

### C6. The paragraph model assumes later lines return to the left edge

`build.ts` 1075: in a layout-kept text a line starts a paragraph when it is indented at all. That fits the Judiciary's and OGP's layouts. In the federal "cut-in" layout (FRCP, PROMESA), each paragraph's later lines stand a fixed distance left of its first line, at every depth:

| | First line of a paragraph at depth 0, 1, 2, 3 | Its later lines |
|---|---|---|
| PROMESA | 167, 187, 207, 227 | 147, 167, 187, 207 (20 left) |
| FRCP | 156, 174, 192, 210 | 147, 165, 183, 201 (9 left) |

Reproduced: Rule 4 split into 64 fragments, one per indented later line.

### C7. A word broken across two lines is served with a hyphen and a space

`joinLines` (`build.ts` 1373) always joins lines with a space. Rule 1 is served as "…all civil actions and pro- ceedings…". The second reading is taken with `-remove-hyphens none` (`build.ts` 767), so both readings agree and the mechanical check passes. A quotation typed correctly ("proceedings") would then fail the quote check, and text copied from the Reader would carry the break.

| PDF | Line-end breaks | Settled by the text's own unbroken words: drop the hyphen | Settled: keep it | Not settled |
|---|---|---|---|---|
| FRCP, pages 20 to 142 | 1,114 | 1,035 | 6 (third-party, e-mail, subject-matter…) | 73 (inexpen-/sive, de-/tention…) |
| PROMESA | 768 | 706 | 2 (then-applicable, long-term) | 60 |
| Reglas de Procedimiento Civil | 0 | | | |
| Civil Code | 0 | | | |

"Settled" means: the joined form without the hyphen is printed whole somewhere else in the same PDF and the hyphenated form is not, or the reverse.

### C8. An inciso label is read only at the start of a paragraph

`labelOf` (`build.ts` 1319–1330) anchors at the paragraph's first character.

- FRCP p. 23: "(A)(i) deliver a copy…" is read as (A) alone. The next line's "(ii)" then throws "the inciso (ii) follows no inciso it could come after" (`build.ts` 1307). Reproduced.
- Reglas de Procedimiento Civil p. 20: Regla 4.5's inciso "(c)" is printed in the middle of a line. It is served inside (b). Neither a definition nor the review page can change that. No report mentions it.

### C9. A set-aside rule cannot describe a run of lines that ends before the page does

`takes` (`lines.ts` 80–90) knows three shapes: whole pages, lines matching `line`, or `from` a matching line to the end of that page. There is no way to say "from this line until that line", or to cross a page break.

- PROMESA pp. 1–2: section 1(b) is an enacted table of contents. Its "TITLE I—…" lines have exactly the form of the real Title headings, and it starts and ends in the middle of a page.
- Civil Code p. 16: the statement of motives ends and "TÍTULO PRELIMINAR" begins on the same page.
- FRCP p. 20: title lines stand above "TITLE I." on the page where Rule 1 begins.

### C10. One PDF is one series of numbers

`build.ts` 1100 refuses a second heading with the same address. The FRCP print holds Rules 1 to 86 (pp. 20–124), then the Supplemental Rules for Admiralty (Rules A to G, from p. 125) and for Social Security Actions (Rules 1 to 8, from p. 140, the same numbers as Civil Rules 1 to 8).

### C11. The page check does not know what the definition sets aside

`PageChecks.open` (`page-check.ts` 148) receives only the PDF's bytes and language. It reads every page "before any line is set aside" (`page-check.ts` 235), and `refusalToSign` (208–223) refuses until every flagged page is marked compared.

Reglas de Procedimiento Civil: 14 pages flagged. 13 are pages 2 to 14, the table of contents, which the definition excludes whole (`{"name": "Table of contents", "pages": {"first": 2, "last": 14}}`) and which is never served. OCR reads the dot leaders as letters; the reading drops them. The lawyer was asked to compare and mark 13 pages, one by one, for text that is not in the Library.

### C12. The review page offers one answer per flagged page

`renderFlaggedPage` (`src/reader/definition-review.ts` 310–345) renders one button: "I have compared page N". There is no way to say the page does not match, nowhere to record what was seen, and no word on what to do next. The 14th flag (p. 109, Regla 58.3) was an OCR false alarm ("(ii)" read as "(11)"), and the page gave the lawyer no way to tell a false alarm from a real difference except by eye, and nothing to do about a real one.

### C13. The recipes report limits one at a time, as things to look at

`docs/agents/add-a-body-of-law.md` says to stop when "the PDF has a feature a definition cannot describe". Each session stopped at the first few features it hit. None surveyed the whole PDF first, so the lawyer got partial lists three times. `docs/agents/ingest-a-law.md` step 10 asks for "what you are least sure of… the pages you would look at first", which presents a limit of the tool as something the lawyer can settle by looking.

## 3. Hypotheses, not verified

- **H1.** Tables of contents in the other PDFs raise the same false flags (Civil Code pp. 373–382 with "…" leaders, FRCP pp. 15–19). Inferred from the Rules; the page check was not run on them.
- **H2.** The "(As amended Jan. 21, 1963, …)" history notes after each Federal Rule can be kept apart with today's `markedCompilersNotes` (opens "(As amended" or "(As added", closes ".)"). Not tried.
- **H3.** The FRCP's Supplemental Rules can be held as separate bodies of law over the same PDF, each excluding the other's pages whole. Each series begins on a page of its own (pp. 125 and 140), which makes this plausible. Whether two definitions may name one base PDF, and how its signature file is then shared, was not checked.
- **H4.** Run-in headings (the name and the text on one line, as in Civil Code Arts. 1819–1820 and in many Puerto Rico session laws printed "Artículo 5.- Se enmienda…") matter beyond those two articles. No session law was examined.
- **H5.** Some printed books mirror their margins on odd and even pages. None of the four PDFs does.
- **H6.** The Civil Code's paragraphs inside an article split correctly with a first-line indent of 18 points (positions 72 and 90). Measured, not built end to end, because C2 to C4 stop the build first.
- **H7.** The count of inciso labels printed inside a line, across the Rules, is small. Only Regla 4.5 (c) is known.

## 4. Open decisions for the lawyer

- **Q1. Line-end hyphens (slice E).** Should the Library serve "proceedings" where the PDF prints "pro-" at a line's end and "ceedings" on the next? Recommended: yes, by a declared rule, with every join the text does not settle by itself declared by the agent and listed for the lawyer. This changes what "verbatim" means at a line break and needs an ADR.
- **Q2. PROMESA's enacted table of contents (slice F).** It is part of section 1(b). Recommended: keep its words as front matter, by a range rule, so they stay in the Library and in the mechanical check without being read as headings.
- **Q3. Several series of rules in one PDF (C10).** Recommended: one body of law per series, after H3 is checked. Not part of this PR's required scope.

## 5. What the fix must achieve

1. A trial build that passes means every line that opens like a heading was read as one, or was declared not to be. No provision goes missing in silence.
2. A definition can describe the four layouts here without code for any one of them.
3. The lawyer is asked to compare only pages whose words are in the Library, and can say "this page does not match".
4. When the tool cannot do something, the agent finds every such thing in one pass and puts each to the lawyer as a decision.

## 6. The changes

One PR, in slices. Each slice leaves `npm run check` green and can be reviewed alone. Order: A, B, C, D, F, E, then G to I if time allows.

### Slice A (first priority). The page check follows the definition; a page can be marked as not matching

This is the table-of-contents handling the lawyer agreed to.

**Behaviour**

- A page is **set aside whole** when it lies in the `pages` of an **exclusion** rule that has neither `line` nor `from`. Nothing on such a page can be served. Whole pages of front matter or of a compiler's note stay in the check, because their words are in the Library.
- OCR still reads every page, and the comparison still depends only on the PDF's bytes. What changes is what the lawyer is asked: a flagged page that is set aside whole is not counted, needs no mark, and does not block signing.
- The review page shows those pages apart, folded, under a line such as "Pages 2–14 are set aside whole by 'Table of contents'. Nothing on them is served, so they are not compared." with their images, so the lawyer can see at a glance that they are what the rule's name says.
- Work out the set at the time it is used, not when the check starts. The check is held per PDF and outlives a change to the definition.
- Each flagged page gets a second button, **"This page does not match"**, with an optional short note. A page so marked blocks signing: "You marked page N as not matching. The register cannot be signed while a page is marked so." The page then states the choices: supply a different PDF; do not sign, and give the agent the request the page offers to copy (it names the body of law, the page and the note); or withdraw the mark.
- A "does not match" mark saved from an earlier run blocks at once. Blocking is the safe direction, so it needs no "keep" press. "Compared" marks keep today's rule.

**Files**

- `src/library/page-check.ts`: `stateOf`, `markCompared`, `refusalToSign` take the set of pages set aside whole; the finished state carries the flagged pages to compare and, apart, those set aside whole; new `markMismatched` and `withdrawMismatch`; the marks file gains the mismatched pages and their notes.
- `src/server.ts`: `showDefinitionReview` (about 437–453) derives the set from `read.review.trial.report.setAside`; the route at 251 accepts the two new actions; `signOnReviewPage` (about 541–554) must take the set from the trial build run for signing, not from the page as shown.
- `src/library/definition-review.ts`: `registerToSignFromReview` (172) runs that trial build and today returns only the register; it must also return the pages set aside whole.
- `src/reader/definition-review.ts`: `renderPageCheck` (268), `renderFlaggedPage` (310), the checklist and the signing section.
- Docs: amend ADR 0007's page-check consequence and the `GLOSSARY.md` entry; `docs/agents/add-a-body-of-law.md` says a table of contents on pages of its own goes in `exclusions` as whole pages.

**Tests** (`test/http/page-check.test.ts`, `test/http/sign-on-review-page.test.ts`)

- A PDF whose page 2 holds a drawn picture of words and is excluded whole: page 2 is not among the pages to compare, is shown apart, and signing is accepted once the other flagged pages are marked.
- The same page excluded by a `line` rule, or set aside as front matter: still flagged, still blocks.
- The definition changes between two openings of the review page so that the page is no longer excluded: it must then be compared, with no restart.
- "This page does not match" blocks signing with the message above; withdrawing it restores the earlier state; a note with HTML in it is shown escaped; a note longer than the limit is refused.
- A mismatch mark saved for other bytes does not count.

**Done when** the Rules' review shows 1 page to compare (p. 109), not 14, and a page can be marked as not matching.

### Slice B (first priority). No silent mis-split

Checks that apply to every body of law. They use only the definition's own heading forms.

**B1. Lines that open like a heading.** For every kept line that was not read as a heading, including lines taken as a heading's name and lines demoted today. At the provision level, compare with accents and capitals folded: the line "opens like a heading" when it starts with the provision's word, then whitespace, then a number in its number form, and the number ends there (the next character is not a letter or digit).

- Provision level, and no provision found carries that number: **failure**. "Page 279, line 5 opens like the heading of Artículo 1298, which is not among the provisions found: '…'. If it is a heading, the heading form does not describe it. If it is text, declare it under `notHeadings`."
- Provision level, and the number was found elsewhere: **listed** under "To check against the PDF" (a reference wrapped to the start of a line). Today's "Headings read as a sentence's next line" list becomes part of this one.
- Structure level: the test is wider and the answer stricter. The line starts with the level's word as a whole word, with accents folded and capitals as the form gives them, **whatever follows**. That is a **failure** unless the line was read as a heading or is declared. Structure numbers repeat (every Título has a Capítulo I), so "found elsewhere" proves nothing, and the wider test is what catches a heading with no number ("TÍTULO PRELIMINAR").
- `notHeadings`: a list of `{ page, printed }`, each found exactly once on its page, like `spacingFixes`. The review page lists every one.

Measured on the real PDFs, so the checks will not flood: in the Civil Code 416 lines start with LIBRO, TÍTULO, CAPÍTULO or SECCIÓN in capitals (accents folded) and every one is a heading; the same holds for PROMESA's 73 "SEC." and "TITLE" lines on pages 3 to 65, the FRCP's 11 "TITLE" lines and the Reglas' 10 "CAPÍTULO" lines. Against a one-form definition, 8 Civil Code lines and PROMESA's 7 Title lines would fail, all of them real headings. Provision-level lines that would only be listed: 4 in the Reglas and 19 in the FRCP, all wrapped references to rules that exist.

**B2. A structure unit with no provision under it** (none in it or in any unit inside it): **failure** unless declared (`emptyUnits`, by level and number). An empty unit almost always means a contents line was read as a heading or the provisions under it were not recognised.

**B3. Numbers the sequence skips.** Listed, never a failure: each place where two provision numbers in a row are whole numbers and the second is not the first plus one, and each place a number goes down. This catches a heading whose own word is misprinted or missing. Federal acts skip by design (7 to 101), so it only informs.

**B4. A label printed inside a line.** Listed: inside a paragraph, a label that is the next in the open sequence, standing right after a sentence end. This is Regla 4.5 (c). Slice G lets a definition fix it.

**B5. All failures of these kinds are reported together**, each with page and line, so the agent corrects the definition in one round. The structural stops that exist today stay as they are.

**Files**: `build.ts` (`splitBodyOfLaw` collects candidates as it reads; a pass after the entries are known classifies them; `BaseTextReport` gains the lists); `definition.ts`, `definition-file.ts` (`notHeadings`, `emptyUnits`); `trial.ts` (`formatTrialReport`); `src/reader/definition-review.ts` (`renderToCheck`); `docs/agents/add-a-body-of-law.md`.

**Tests** (`test/build/`, new file, on an invented body of law)

- A heading printed with no space after its separator, where the form requires one: the trial fails and names the page, line and number. Today it passes.
- A provision heading demoted because the line before it ends no sentence, whose number appears nowhere else: failure.
- "Regla 4.3." wrapped to a line's start, with Regla 4.3 found elsewhere: listed, and the build passes.
- An unaccented structure word ("TITULO X.") where the form says "TÍTULO": failure; declared under `notHeadings`: passes and is listed.
- A structure unit with no provision: failure; declared: passes.
- Two failures of different kinds in one text: both in one report.
- The existing fixtures (huertos, riego, plazas, mercados) build unchanged.

**Done when** the two silent passes in C1 are failures that name the line.

### Slice C. Heading forms that describe what is printed

All additions are optional. A definition without them reads exactly as today.

| Addition | Meaning | Needed for |
|---|---|---|
| `word` may be a list | Any of the words opens the heading | "SEC." and "SECTION"; "TÍTULO" and "TITULO"; "SECCIÓN" and "SECCION" |
| `separator` may be a list | Tried longest first | ". —" and " —" in the Civil Code |
| `spaceBeforeName: "optional"` | The name may follow the separator with no space. Default stays "required", which is what keeps "Regla 4.5" from reading as Regla 4 named "5" | "TITLE I—ESTABLISHMENT", "Artículo 1298. —Términos." |
| `unnumbered: ["TÍTULO PRELIMINAR", …]` on a level | These whole lines are headings of the level with no number; the Reader shows them as printed | "TÍTULO PRELIMINAR", "DISPOSICIONES FINALES", part headings |
| `mayStandAlone: true` on a level | A heading of this level may come with no unit of the levels above open | Título Preliminar before Libro Primero |
| `nameRunsOn: { lines: N }` on a level | After this level's heading, up to N further lines before the next heading are its name, wherever they stand and across blank lines. More than N is a failure naming the heading | Centred and wrapped names of Titles and Libros |

Consequences to handle:

- `check.ts` `printedHeading` (200–202) rebuilds a heading from the form's one word and one separator. Each heading read must keep the word, separator and spacing **as printed on its own line**, and the check must compare those. Every heading word stays checked.
- B1 applies to lines taken as a name, so a provision heading cannot hide inside a long name.
- The level-order check (`build.ts` 984–991) stays for levels not marked `mayStandAlone`.
- Per the standards, a pattern that reads a number checks both of its ends. With a list of separators that includes a short one, test that "Regla 4.5" never reads as Regla 4.

**Files**: `definition.ts` (18–31), `definition-file.ts` (`headingFormOf` 243, `structureLevelOf` 252), `build.ts` (`headingPattern` 1441, `readHeading`, the structure branch 982–1000, the name run-on 1031–1038, the throw at 1061–1066), `check.ts` (84–131, 200–202), the Reader's heading display for an unnumbered unit.

**Tests** (`test/build/`, an invented Spanish code with Libro, Título, Capítulo, Sección)

- One test per row of the table, each asserting the headings found and the mechanical check passing.
- An unnumbered Título with chapters and articles before the first Libro: its articles carry the structure [Título, Capítulo].
- A name over three lines with a blank line between: read whole with `nameRunsOn: { lines: 3 }`; fails with `lines: 1`.
- A separator list ["", "."] is refused or proven safe; "Regla 4.5" with no period stays text.
- Unknown values for the new fields are refused with the field named (`test/build/definition-file.test.ts`).

**Done when** a definition for the Civil Code finds 1,820 articles and every Libro, Título, Capítulo and Sección heading, with slice B passing, in a scratch Library. Articles 1819–1820 remain as in slice H.

### Slice D. Indentation from the PDF's real positions, and the cut-in paragraph

**D1. A third reading that only measures.** `readBaseText` (`build.ts` 732–795) also runs `pdftotext -bbox-layout`. Words are grouped into printed rows by vertical overlap. Each line of the layout reading is matched, page by page and in order, to the row holding the same characters with whitespace removed (small capitals come out as "I N GENERAL" there, so compare without spaces), and takes the x of that row's leftmost word, rounded to a whole point. `Line` (`lines.ts` 9–17) gains that position. No word is ever taken from this reading. A line that cannot be matched has no position, and the build fails on it only if the split needs it (the line is not set aside and the definition uses positions). The extraction note in the report names the third run. Plain-text base files have no positions and keep today's modes.

**D2. A new paragraph mode.** `paragraphs.startsAt: "position"`, for PDFs:

| Field | Meaning |
|---|---|
| `leftEdge` | Where text that is not indented begins, in points |
| `tolerance` | How far two positions may differ and be the same, in points |
| `headingNameIndent`, `paragraphIndent`, `indentStep`, `hangingIncisos.hang` | As today, in points from the left edge |
| `laterLines` | `"at the left edge"` (the Rules, the Civil Code) or `{ "leftOfFirstLineBy": N }` (cut-in: FRCP 9, PROMESA 20) |

A kept line that stands left of the left edge by more than the tolerance fails the build and is named: it is page furniture to set aside, or the edge is wrong. `"indent"` (columns) stays as it is, so existing definitions and the plain-text fixtures do not change. The recipe tells agents to use `"position"` for every new PDF.

**D3. The cut-in rule** (`laterLines: { leftOfFirstLineBy: N }`). For each line of text, where "a sentence may begin" means after a heading or after a line that ends a sentence, as today:

1. It **opens a paragraph by its label** when it opens with an inciso label and either a sentence may begin there, or it does not stand where the open paragraph's later lines stand. (A reference wrapped to a line's start, "(c) of this section", stands exactly where later lines stand and follows no sentence end.)
2. Otherwise it **continues** the open paragraph when it stands where that paragraph's later lines stand: N left of the first line; or, for a paragraph that has one line so far and whose line ends no sentence, at the first line's own position. The second case is flush text, a paragraph printed with no first-line indent, such as the words that follow a list. Once a paragraph has a second line, its later lines stand where that line stands.
3. Any other line **starts** a paragraph.

Depth is the position of the paragraph's later lines divided by `indentStep`, rounded.

Prototype results on real positions:

- PROMESA, pages 3 to 65: 774 paragraphs. Every first line stands exactly at 0, 20, 40, 60, 80 or 100 points from the edge. 18 paragraphs have no label and are not the first of their section; all 18 were read and are right (flush text after a list on pp. 19, 26, 35, 38, 42, 59, 64, and quoted amendments to other acts on pp. 40, 46, 49).
- FRCP Rule 4: every labelled item is its own paragraph, including the one-line items that end no sentence: "(F) … ; and" then "(G)" in 4(a)(1), "(i) … ; or" then "(ii)" in 4(d)(1)(A), "(A) … ; and" then "(B)" in 4(d)(2). The flush paragraph after the list in Rule 12(b) ("A motion asserting any of these defenses…", p. 39) comes out whole. What remains wrong there belongs to other causes: the double label (C8), the footnote and page number on p. 20 (set aside by today's rules), the history notes (H2).

**D4. Lines off the declared positions.** Listed, never a failure: each kept line of text that stands at none of the positions the definition's numbers give (a centred line, a table, a form). This is what brings an unnumbered heading with no heading word, such as "DISPOSICIONES FINALES", in front of the agent and the lawyer; slice B cannot see it.

Known limit: where the two grids coincide (PROMESA: a first line at depth 0 stands where depth-1 later lines stand), a paragraph with no label that begins exactly there, right after a paragraph of one line that ends no sentence, is read as more of it. The words stay in order. None was found in PROMESA, but only the opposite error was looked for.

**Files**: `build.ts` (`readBaseText`; `layoutOf` 828; the paragraph decisions at 1027–1086; depth at 1264–1266), `lines.ts`, `definition.ts` (41–90), `definition-file.ts` (`paragraphsOf` 269), `pdf.ts` if a helper is wanted, `test/fixtures/` (a hand-written PDF helper that draws each line at a given x; today's `textPdf` draws every line at x = 72).

**Tests** (`test/build/`, an invented English act drawn at positions)

- Lines drawn at one x come back with that position, on two pages whose other content differs.
- A paragraph at each of three depths with later lines N to the left: one paragraph each, right depth.
- A paragraph that crosses a page break continues.
- "(A) one; and" then "(B) two." on single lines: two paragraphs.
- A wrapped reference "(c) of this section" at the later-lines position, after a line that ends no sentence: one paragraph.
- Flush text after a list: its own paragraph, all its lines together.
- Furniture left of the edge, not set aside: failure naming the line; set aside: passes.
- A line with no measurable position on an excluded page: passes; on a kept page: failure naming it.
- An older poppler (see `test/build/older-poppler.test.ts`): confirm `-bbox-layout` is there or the refusal is clear.
- The four existing fixtures build to the same Library.

**Done when**, in a scratch Library, PROMESA's SEC. 101 has the paragraphs listed above and FRCP Rule 4 splits as the prototype did.

### Slice F. Set-aside rules that end before the page does

`SetAsideRule` gains `until`: with `from`, the rule takes from the first line matching `from` through the first later line matching `until`, across page breaks. With `pages` and no `from`, it takes from the first line of its first page through the `until` line. A range that never meets its `until` fails the build, as an unclosed compiler's note does. `from` alone keeps today's meaning. The split and the check both read through `takes` (`lines.ts` 80–90) and stay in step.

Use: PROMESA's contents as front matter (decision Q2); the Civil Code's statement of motives ending on p. 16; the FRCP's title lines on p. 20.

**Files**: `lines.ts`, `definition.ts` (116–129), `definition-file.ts` (`setAsideRulesOf` 317), the review page's "Set aside" section (already lists each line under its rule).

**Tests**: a range inside one page; across a page break; `until` never met; a front-matter range holding lines in a heading's form, which are then not headings and whose words pass the mechanical check as front matter; the recipe's step 5 (each rule takes only what its name says) still applies.

### Slice E. Words broken across lines (needs decision Q1 and an ADR)

Off unless the definition declares `lineEndHyphens`. With it, where a line of a paragraph or of a heading's name ends with a letter and a hyphen and the same paragraph goes on with a letter:

1. A pair the definition lists under `keep` joins with its hyphen ("third-party"); one under `drop` joins without ("proceedings").
2. Otherwise the text settles it: the form printed whole elsewhere in the base text, when only one of the two is.
3. Otherwise it is **not settled**, and the build fails with every such pair listed at once, for the agent to declare each after looking at the page.

The review page lists every declared pair in full and gives the count of pairs the text settled, with the list folded. The mechanical check gets one allowance, mirroring `joinedPieces` (`check.ts` 250): a Library word may match a second-reading word that ends its line with a hyphen plus the word that starts the next line, with or without the hyphen. `wordsOfReading` must therefore keep where lines end.

**Files**: `build.ts` (`joinLines` 1373 and its callers), `check.ts`, `definition.ts`, `definition-file.ts`, `src/reader/definition-review.ts`, a new ADR.

**Tests**: drop by the text's own word; keep by the text's own word; both forms printed (not settled, fails, both listed); declared pairs; a break across a page; a line ending in a dash that is not a hyphen is left alone; the quote check accepts the joined word; with the rule absent, the text is served as today.

### Later slices (same PR if small, otherwise the next)

- **G. Labels.** Two labels opening a paragraph ("(A)(i)") open both incisos, when the second can begin a sequence (fixes C8's build failure). `paragraphBreaks: [{ page, printed, before }]`, found once on its page like a spacing fix, breaks a line before a label printed inside it (Regla 4.5 (c)); no word changes, and each is listed for the lawyer.
- **H. Run-in headings.** A form may say where a heading's name ends (`nameEndsAt`), with the rest of the line beginning the text (Civil Code Arts. 1819–1820). Also: PROMESA prints its second cite between the number and the name ("SEC. 6. ø48 U.S.C. 2105¿ PLACEMENT."), and `secondCite` only reads a cite at the end.
- **I. Several series in one PDF** (C10), after H3 is checked.
- **J. A survey command** (`npm run survey -- <pdf>`): prints the positions lines start at, lines repeated on most pages, lines that open like headings by word with counts, line-end breaks and whether the text settles them, pages of dot leaders. It guesses nothing into the build; it replaces the one-off scripts every session wrote.

## 7. Updated ingestion rules (recipe text to change)

In `docs/agents/add-a-body-of-law.md` and `docs/agents/ingest-a-law.md`:

1. **Measure before writing.** Read the positions lines start at (`pdftotext -bbox-layout`, or the survey). Use `startsAt: "position"` for a PDF. Set `laterLines` from whether a paragraph's later lines stand left of its first line.
2. **Find every heading word, with and without accents and in any case**, and compare the count with the headings the trial build finds. Slice B fails the build on the difference, but look first.
3. **A table of contents on pages of its own is an exclusion of whole pages.** One inside the enacted text is front matter by a range rule.
4. **Find every blocking feature before stopping.** When a PDF needs something a definition cannot say, go through the whole PDF and report all such features once, each with its page.
5. **Put a limit of the tool to the lawyer as a decision.** For each: what the tool cannot do, what the lawyer would be signing if they sign anyway, and the choices (sign knowing it, do not sign, ask for a change to the tool). Never as "a page to look at".
6. **Say so when a definition was reused** from anywhere, and from where.
7. **The closing sentence changes**: "compare each page the page check asks you to compare; if one does not match, press 'This page does not match' and nothing will be signed."

## 8. Edge cases the tests must cover

- A heading demoted by the sentence rule right after an unrecognised heading (the PROMESA chain in C1).
- A wrapped reference that has a heading's exact form, to a number of another body of law that this one does not have ("Regla 702." in a civil-procedure text): fails until declared under `notHeadings`.
- A reserved or repealed chapter with no provisions.
- A structure name that swallows more lines than declared.
- A page excluded whole that the definition later stops excluding, while the page check is held.
- A page holding both contents lines and provisions: it stays in the page check.
- A paragraph crossing a page break in each paragraph mode.
- Quoted amendments whose lines open with quotation marks before a label (PROMESA pp. 40, 46, 49): paragraphs with no inciso label.
- Small capitals, which `-bbox-layout` splits into single letters.
- Ruled lines a PDF holds as text ("Date:lllllllllll" in the forms after Rule 4): served as printed; not this PR's concern.
- Hyphens: a compound broken at its own hyphen ("third-" / "party"); a break at a page end; capitals ("SOCIAL-" / "SECURITY").
- A range rule whose `until` line also matches a heading form.
- Unknown fields and wrong kinds for every new field: refused with the field named.
- A definition with none of the new fields: same Library, byte for byte.

## 9. Acceptance for the whole PR

Automated: `npm run check` passes; every test above exists; the existing fixtures' Library is unchanged.

By hand, in a scratch Library (never `library/`), on the lawyer's four PDFs:

| PDF | After slices A to F |
|---|---|
| Reglas de Procedimiento Civil | Existing definition builds the same 74 Rules. One page to compare, not 14. Regla 4.5 (c) is listed (B4). |
| Civil Code | A definition can be written. 1,820 articles and every structure heading found. Removing `spaceBeforeName` makes the trial fail on Article 1298 by name. |
| PROMESA | A definition can be written. SEC. 101 is its own provision under Title I, whose name is whole. Paragraphs as the prototype. The contents are front matter. With slice E, no "pro- vide". |
| FRCP, Rules 1 to 86 (pp. 20–124) | Titles' names whole. Rule 4's items split as the prototype. Still stopped by "(A)(i)" until slice G, and the Supplemental Rules wait for slice I. Say so plainly in the PR. |

## 10. What stays unresolved after this PR

- OCR false alarms on roman-numeral labels (Rules p. 109). Loosening the comparison would weaken the check that catches a missing digit. One page; left as it is.
- A page that holds both dot-leader contents and provisions will still be flagged (H1).
- Several series in one PDF (C10, H3), run-in headings and a cite before the name (H4), mirrored margins (H5).
- An unnumbered heading that carries no heading word, in a definition that still uses columns: slice B cannot see it, and the list in slice D (D4) needs positions.
- The known limit of the cut-in rule where the two grids coincide (slice D).
- Whether agents should be given the survey command (slice J).

## Appendix. Reproducing the measurements

Real positions, for any PDF (rows grouped by vertical overlap, x of the leftmost word, counted per page parity):

```bash
pdftotext -bbox-layout -enc UTF-8 -f 5 -l 6 <pdf> -
```

Column drift, same pages:

```bash
pdftotext -layout -enc UTF-8 -f 5 -l 6 <pdf> -
```

On PROMESA, compare the lines "(a) PURPOSE", "(b) ESTABLISHMENT" (p. 5) and "(d) OVERSIGHT" (p. 6): x = 167 in the first output for all three; columns 42, 43 and 45 in the second.

`pdftotext -layout -fixed <n>` gives steady columns but changes the words and the lines (it glues "tality''means" and splits lines), so it cannot be the reading the split uses.

The silent passes in C1: a definition for the Civil Code with `provision: { word: "Artículo", number: "\\d+", separator: ". —" }`, no structure levels, text taken from "Artículo 1. —" on; and for PROMESA, page 5 from "SEC. 6." with `provision: { word: "SEC.", number: "\\d+", separator: "." }` and a Title level with separator "—". Both pass today.
