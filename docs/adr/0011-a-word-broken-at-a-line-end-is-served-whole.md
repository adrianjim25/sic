---
status: accepted
date: 2026-12-05
---

# A word broken at a line's end is served whole, by a declared rule

Decided by the lawyer on 2026-12-05 (issue #195, question Q1). It changes what "the words as printed" means at a line break, within ADR 0002.

## Context

A PDF breaks a word that does not fit at the end of a line: "pro-" at the end of one line and "ceedings" at the start of the next. Until now the Library joined every two lines with a space, so Rule 1 of the Federal Rules of Civil Procedure was served as "all civil actions and pro- ceedings". The mechanical check passed, because its second reading also kept the hyphen. But a quotation typed correctly, "proceedings", failed the quote check, and text copied from the Reader carried the break. In the FRCP, pages 20 to 142, there are 1,114 such breaks.

The hyphen at a line's end is sometimes the printer's, added to break the word ("pro-ceedings" is "proceedings"), and sometimes the word's own ("third-" and "party" is "third-party"). Nothing on the page says which. ADR 0002 forbids any model from deciding the words, and the tool must not guess.

## Decision

A body of law whose definition declares `lineEndHyphens` has each such break joined into one word. Where a line of a paragraph, or of a heading's name, ends with a letter and a hyphen, and the same paragraph goes on with a letter on the next line, the two pieces are joined:

1. **As declared.** A pair the definition lists under `keep` is joined with its hyphen ("third-party"); one under `drop` without it ("proceedings").
2. **Otherwise, as the text settles it.** When the base text prints exactly one of the two forms whole somewhere else ("proceedings" on another line, and never "pro-ceedings"), that form is served. Capitals do not count.
3. **Otherwise, the build fails**, listing every pair that is not settled at once. The agent writing the definition looks at each on its page and declares it. A declared pair the text never breaks fails the build too.

The rule is off unless the definition declares it, so every body of law already held is served exactly as before. A line ending in a dash that is not a hyphen ("—", "–"), or in a hyphen after no letter ("2-"), is left as printed, with a space.

What is served is still the base text's words: only the line break between two pieces of one word is read as no space, and the hyphen is read as the printer's or the word's. This is a mechanical rule: the same text and the same declarations always give the same words. Every declaration is listed for the lawyer on the review page in full, and the pairs the text settled by itself are counted there, their list folded.

The mechanical check allows for it in one way only: where the definition declares `lineEndHyphens`, one word of the Library may match a word of the second reading that ends its line with a hyphen together with the word that starts the next line, run together with the hyphen or without it. The check still matches every letter, so a join that adds, drops or changes a letter fails it.

## Consequences

- A correct quotation of a word broken in the PDF passes the quote check, and text copied from the Reader reads as the law does.
- The words a definition declares under `keep` and `drop` change what is served without a signature (ADR 0009). The mechanical check cannot tell a kept hyphen from a dropped one, so a mistaken declaration ("in-expensive" kept) would be served. The review page lists every declaration so the lawyer can see them, and only declared pairs and pairs the text itself settles are ever joined.
- Words in front matter and in compiler's notes set aside whole are not joined: they are not provisions' text.

## Considered options

- **Serve the break as printed** (as before). Rejected by the lawyer: correct quotations fail and copied text carries the break.
- **Drop every line-end hyphen.** Rejected: it would serve "thirdparty", a word the law does not print.
- **A dictionary or a model to decide each pair.** Rejected by ADR 0002: the words would rest on something other than the text and the definition.
