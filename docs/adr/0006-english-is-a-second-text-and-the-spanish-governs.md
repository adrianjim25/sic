---
status: accepted
date: 2026-11-27
---

# English is held as a second text of a provision, and the Spanish governs

The lawyer sometimes quotes Puerto Rico law in English, and the official translations are behind the Spanish: OGP's English of the LPAU lacks seven amending laws, and the Judiciary's English of the Rules names six laws as untranslated. Under Article 26 of the Civil Code of 2020, the Spanish prevails when the two differ. So an English text is a second text of the same provision, with its own signed base PDF, its own mechanical check and its own text status, and it is served only where it includes every law that has amended that provision. Elsewhere the tool shows the English as superseded, or shows none, and agents receive no English wording.

## Considered options

- **A language switch that shows English for every provision, with a model translating the gaps.** Rejected: a model's translation would be read and quoted as the law's words (ADR 0002), on exactly the provisions that changed.
- **English as a reading aid only, never quoted.** Rejected: the lawyer needs to quote it.

## Consequences

- Language is not part of a provision's address or identity. Additions are the same in both languages, and cross-references are found in the Spanish.
- Agents receive Spanish unless they ask for English, and every English answer carries the notice that the Spanish governs.
- The amendment register records, for each language, which laws its text does not include.
- Where the Legislature publishes a certified translation of an amending law, it can be applied to the English text through the approval gate.

## Addendum, 2026-12-02: a law officially enacted in English

All of the above is about Puerto Rico law, whose Spanish governs. A body of law whose official text is English, such as a United States federal statute, has no Spanish text: its English base PDF is its base text, the one that governs, and not a translation (issue #152). Its definition gives `baseText.language` as `"en"`, its amendment register names that English text and nothing in Spanish, and the page check reads it with Tesseract's English data. A base text is always in the language its body of law is officially enacted in, and a register names exactly one base text. Holding an English translation beside a Spanish text, as described above, is still not built (#5).
