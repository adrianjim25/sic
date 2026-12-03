# Base PDF of the Reglamento del Tribunal Supremo de Puerto Rico (2011)

The lawyer supplied this file (their copy `Reglamento-Tribunal-Supremo.pdf`) for issue #136. It is kept here so the Library build can be repeated (issue #1, "Shape"). This repository is private, and the text is not distributed (ADR 0001).

| File | What it is | SHA-256 fingerprint |
|---|---|---|
| `reglamento-del-tribunal-supremo-2011.es.pdf` | The Spanish, the governing text (ADR 0006). The Reglamento del Tribunal Supremo de Puerto Rico (2011), adopted by Resolución ER-2011-05. The footnote on its title page lists the resolutions it includes, the last being ER-2023-0001, approved on 14 June 2023 (2023 TSPR 74). It holds Reglas 1 to 53. 80 pages, with text (not a scan), made with Microsoft Word on 24 August 2023 and modified on 28 September 2023. | `aee357558378650fad68b62c190bbd270c504433414ef078062853855f47d049` |

The fingerprint above is a note for people to read. It is **not** the signed fingerprint of ADR 0004. The lawyer signs the base PDF's fingerprint with the passphrase, with `npm run passphrase -- sign library/sources/rtspr/reglamento-del-tribunal-supremo-2011.es.pdf`, which shows the fingerprint to compare with this table before asking for the passphrase. The signed record is written beside the PDF as `<file>.signature.json`. The lawyer signed its fingerprint on 3 December 2026 (`reglamento-del-tribunal-supremo-2011.es.pdf.signature.json`). No text of it is served until its amendment register is signed, on `/definition-review/rtspr` in the Reader.

The PDF does not say who published it beyond the Court's resolutions, and does not call itself official. Whether the Court has amended the Reglamento by resolution after June 2023 is not known from the PDF.

`library/bodies/rtspr/definition.json` names this file, so the build reads it at every start once it is signed.
