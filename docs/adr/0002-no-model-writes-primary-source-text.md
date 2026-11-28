---
status: accepted
date: 2026-11-27
updated: 2026-11-27
---

# No model writes primary-source text

The lawyer relies on the Library's words in filings, so no AI model writes, alters, translates or serves the text the Library holds, whether it comes from a primary source, a compilation or a translation, and none sits in the amendment watch. Provisions are split and cross-references are found by fixed rules that can be checked against the text. This is slower than letting a model parse scans and propose links, and it is deliberate: the Reader is where an agent's work is checked, so its text cannot depend on one.

## What a model may do

- Draft a transcription of a scanned law. The draft is kept apart from the Library and is never served as a provision's text. It becomes Library text only when the lawyer approves it against the scan. Approval is tied to the exact wording, so any later edit withdraws it. Approval needs a passphrase only the lawyer knows, because an agent on the same computer can reach every local interface and file.
- Write summaries and descriptions, labelled as machine-made and never shown as the text.
- Act as a second reader that looks for cross-references the fixed rules missed. A miss is stored only after the same mechanical check passes: the naming words are in the provision and the provision they name exists.
- Leave a suggestion: a case or an also-read link for the lawyer to consider. A suggestion is kept apart and marked as an agent's. It becomes a pinned case or an also-read link only when the lawyer accepts it in the Reader, and a suggested case only after the tool has fetched the opinion and shown it. An agent can write nothing else through the tool.

A model may not translate a provision for the Library. Where the official translation is superseded or missing, the Library holds no English for that provision (ADR 0006).

The rule is about what is stored and served, not about how the code is written. The code may be written with an AI coding agent.

## Considered options

- **A model pass to parse the PDF and propose cross-references** (the Gemini assessment's plan). Rejected: its output would need the same word-for-word check that fixed rules make unnecessary.
- **A scheduled agent that watches the legislature's site and applies amendments.** Rejected: noticing a change is a comparison of lists, and applying one is the lawyer's act.
- **An agent that pins cases or adds also-read links itself.** Rejected: a pinned case is the lawyer's choice, and an agent can cite a case that does not exist.
