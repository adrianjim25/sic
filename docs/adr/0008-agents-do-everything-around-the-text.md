---
status: accepted
date: 2026-12-02
---

# Agents do everything around the text; only the text and what decides it are closed to them and signed

> Changed by ADR 0009 (2026-12-02): the lawyer signs the PDF only. The register's signature no longer covers the definition, and a changed definition needs no signing.

The lawyer wants statute intelligence, not only the statute's text: what a body of law's words mean under that law, and later what each provision leans on. The first of it, the defined terms, lived in the definition, which the lawyer's signature covers (ADR 0007). So every term an agent added stopped the body of law from being served until the lawyer went through the review page again, though no word of the text and no line of the split had changed. The Rules held three terms where a word search finds ten defining passages, and nothing checked the list (issue #159).

The rule is now: **everything that adds to a body of law beyond its words is done by an agent, following a recipe. The only things no agent decides alone are the text itself and what decides the text**, which is the definition. Those stay as ADR 0002, ADR 0004 and ADR 0007 leave them: the words come from the signed base PDF, and the lawyer signs the definition.

This narrows one sentence of ADR 0002, "An agent can write nothing else through the tool." ADR 0002's core stands unchanged: no agent writes or changes a provision's words, and a definition shown to the lawyer is the defining provision's own words.

Two choices follow.

- **The agent's reading is a file of its own, outside the signature.** `library/bodies/<short name>/reading.json` is read by the tool's one reader of definitions against a fixed schema and never run. The amendment register does not name it, because it changes no word and no split. It can be redone at any time, and the lawyer never signs for it.
- **Nothing in it is taken on trust.** At every build each item is checked against the signed text: a provision it names must exist, and a term's defining provision must use the term. An item that fails is left out and reported, with the reason. A file the schema refuses leaves its body of law served, without a reading. A sweep by fixed defining phrases lists every sentence that looks like a definition and is neither declared nor explained, so a thin list cannot pass unseen; the list stops nothing.

Items that rest on an agent's judgment (later tickets of issue #159) are shown without the lawyer's approval one by one, each resting on a checked quote and labelled as the agent's. Approving hundreds one by one would mean none get read.

## Considered options

- **Keep defined terms in the signed definition.** Rejected: each improvement costs the lawyer a review and a signing, and serves no text meanwhile, for a change that touches no word.
- **A signature of its own for the reading.** Rejected: the same cost, for a file whose every item the tool can check against the text.
- **Have the lawyer approve each item.** Rejected: it is the suggestion flow, one item at a time, and a body of law has hundreds.
- **A model that finds the uses of a term.** Rejected: uses are found by the fixed finder (whole words, exact forms), so none is picked by hand and none is missed.

## Consequences

- Anything on the computer can change `reading.json` (ADR 0004 assumes as much of every file). What contains that is the check at each build, that a definition is shown only in the provision's own words, and that the file's own words are short lines with no character a page or terminal could act on.
- The definition loses `definedTerms` and keeps only what decides the text. Each definition changes once for this, so the lawyer signs each signed register once more.
- An agent reading a body of law has a recipe of its own, `docs/agents/read-a-body-of-law.md`, which names `reading.json` as the one file it may write.
- The trial build reads the reading and reports what was kept, what was left out and why, and what the sweep still lists, so an agent corrects its own work before the lawyer sees it.
