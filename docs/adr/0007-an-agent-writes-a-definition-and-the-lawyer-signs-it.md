---
status: accepted
date: 2026-11-29
---

> Changed by issue #195 (2026-12-05): the page check asks the lawyer to compare only pages whose words can be in the Library, and a flagged page can be marked as not matching, which blocks signing. See the page check under Consequences.

# An agent writes a body of law's definition as data, and the lawyer's signature covers it

> Changed by ADR 0010 (2026-12-05): the trial build also reads a base PDF that has no signature yet, and the lawyer signs the PDF and the first register together on the review page.

> Changed by ADR 0009 (2026-12-02): the lawyer signs the PDF only. The register's signature no longer covers the definition, and a changed definition needs no signing.

The lawyer wants to add statutes and regulations without an engineer for each one. The only part of adding a body of law that is not mechanical is its definition: how its PDF is laid out, which lines to set aside, and how its text names other provisions. So an agent (Claude Code or Codex) writes the definition, following a recipe in the repository, and everything else stays fixed rules: the split, the mechanical check against a second reading, and the cross-references. ADR 0002 already allows this, because a definition is not the Library's words. But a definition decides which lines are never part of a provision, and lines it sets aside are left out of both readings, so the mechanical check cannot catch a rule that takes a sentence of the law. Three things follow (issue #80):

- **A definition is data, never a program.** It is a JSON file that the tool reads and checks against a fixed schema, and never runs. A definition written as code could give a different answer at each build (from the time, the environment or a file) under the same fingerprint, and code run inside the tool's process could change the build's own functions. Data cannot do either.
- **The signature on the amendment register covers the definition.** The register names the SHA-256 fingerprint of the definition file. The build reads the file's bytes once, checks them against that fingerprint, and parses exactly those bytes. A definition changed after the lawyer signed serves no text until the lawyer signs again.
- **The lawyer signs what the lawyer reviewed.** A definition is signed only on the Reader's review page, which shows every heading beside its PDF page and every line set aside, in full, with the fingerprints of the definition and the base PDF it was made from. The page signs only that pair: if either file has changed since the page was shown, the signing is refused and the lawyer reviews again. The pair is what is reviewed: an unchanged definition over a new base PDF can set aside different lines, so a change to either needs the review page. The register command at the terminal can still sign a register whose definition and base PDF are both the ones the last signed register names, as when a law is added, and refuses any other.

## Considered options

- **Definitions written by hand by an engineer, as for the Rules.** Rejected: every new body of law would wait for an engineer.
- **A general parser that guesses any PDF's layout, behind an upload button.** Rejected: the guessing is where words would be lost unseen, and a guess cannot be reviewed the way a declared rule can.
- **A model that splits the text itself.** Rejected by ADR 0002.
- **Definitions kept as TypeScript that may import only their type.** Rejected after review: a module that imports nothing can still read the time or the environment, or change shared built-in functions the build uses, so its fingerprint would not fix what it does.
- **Run the TypeScript, then sign a plain copy of the object it produces.** Rejected: the module would still run inside the tool before anything is checked.
- **Review on the page, sign at the terminal.** Rejected after review: the definition could change between the two, and the terminal would sign a set of excluded lines the lawyer never saw. A count of lines set aside does not show which lines.
- **List the pages that carry an image, and have the lawyer compare those.** Rejected after review: lettering drawn as shapes is neither text nor an image, and a test PDF showed both readings and the image list missing it.
- **The lawyer compares every page.** Rejected: 126 pages for the Rules at each review, where OCR flags the few that need it.
- **A signature of its own for the definition.** Rejected: the register already names the base PDF by its fingerprint and holds the provisions the split found, which depend on the definition, so one signing covers both.

## Consequences

- Every pattern is a string, compiled by the build with flags the build sets. A definition gives no flags.
- A definition may name pieces of a pattern once and use them in several patterns; the build puts the pieces in by plain substitution, within that one file. Explanations that were comments become note fields, which the build keeps out of every rule.
- One reader in the tool loads definitions, for the build, the trial build, the register command and the amendment watch. A field the schema does not know, a pattern that does not compile and a piece that is not named are refused, with the field named.
- The Rules' definition and the test fixtures' definitions are rewritten once as data. The Library they produce must be the same, byte for byte, and the Rules' register is signed again with its definition's fingerprint.
- A **trial build** runs the build's own steps for one body of law without its register and serves nothing, so the agent can correct the definition before the lawyer signs anything. It reads only a base PDF whose signed fingerprint verifies (ADR 0004).
- Only PDFs with text are taken. A PDF with no text is refused.
- **The page check.** Wording that a PDF draws as an image or as shapes is in neither reading, so the mechanical check cannot see it missing, even on a page whose running header is real text. So the review page renders each page of the base PDF, reads it with OCR, and lines up what OCR sees with the page's reading in order, character by character, short words and numbers included. A page is flagged wherever OCR sees two or more characters close together that the reading does not have at that place, whether or not the alignment splits them apart, so a missing "no" or a missing deadline is flagged even when the same words appear elsewhere on the page. The lawyer compares each flagged page by eye and marks it before the page accepts the signing; a mark counts only for the base PDF it was made on. Only pages whose words can be in the Library are asked of the lawyer: a flagged page that an exclusion rule sets aside whole (the rule names its pages and none of a line, a "from" or an "until") serves nothing, so it is shown apart, under a line naming the rule, with its image, and needs no mark. OCR still reads it, and the flags still depend only on the PDF's bytes; which pages are set aside whole is taken from the trial build each time, and at signing from the trial build run for that signing. Whole pages of front matter or of a compiler's note stay in the check, because their words are in the Library. The lawyer may instead mark a flagged page as not matching, with a short note: the register cannot be signed while such a mark stands, even one saved before the tool last started, and the page offers the choices (a different PDF, a request for the agent, or withdrawing the mark). The OCR's words only raise flags: they are never served, stored or given to an agent, so ADR 0002 holds. Two limits are accepted: wording OCR cannot read either, such as very small or faint print, is not flagged; and neither is a single missing character with no other near it, because OCR adds single characters where none are printed.
- This narrows ADR 0004's last consequence: a definition is no longer outside the signed sources. The tool's code and the committed verification key still are.
