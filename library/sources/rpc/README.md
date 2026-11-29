# Base PDFs of the Reglas de Procedimiento Civil

The lawyer supplied these two files on 28 November 2026. They are kept here so the Library build can be repeated (issue #1, "Shape"). This repository is private, and the text is not distributed (ADR 0001).

| File | What it is | SHA-256 fingerprint |
|---|---|---|
| `reglas-de-procedimiento-civil-marzo-2023.es.pdf` | The Spanish, the governing text (ADR 0006). The Judiciary's compilation, updated by the Secretariado de la Conferencia Judicial y Notarial, with the amendments approved by statute through March 2023. 126 pages. | `1502b6ede6639914dbe2fafc696a09e12a4adeaef21c6c284cdd3e6493e2615a` |
| `rules-of-civil-procedure-as-amended.en.pdf` | The Judiciary's English translation, a second text and never the governing one (ADR 0006). Its first note names six laws whose translation was not available: Law No. 96 of 2016, 174 of 2018, 240 of 2018, 16 of 2020, 54 of 2021 and 44 of 2023. 122 pages. | `3f80de579124028436254710a0a76553e2ab581f3c27b2975191016eaf4f15ab` |

The fingerprints above are a note for people to read. They are **not** the signed fingerprints of ADR 0004. The lawyer signs each base PDF's fingerprint with the passphrase when it is added, with `npm run passphrase -- sign <file>`, which shows the fingerprint to compare with this table before asking for the passphrase. The signed record is written beside the PDF as `<file>.signature.json`. The lawyer signed the Spanish PDF's fingerprint on 28 November 2026 (`reglas-de-procedimiento-civil-marzo-2023.es.pdf.signature.json`). The English PDF is not signed yet; nothing reads it until #5.

Which issue uses which file:

- The Spanish PDF: #7 splits it into provisions, #8 runs the mechanical check over it, and #10 shows its page beside each card.
- The English PDF: #5 (English text).

The build reads only `library/bodies/`. `library/bodies/rpc/definition.json` names the Spanish PDF, so the build reads it at every start. Nothing names the English PDF yet.
