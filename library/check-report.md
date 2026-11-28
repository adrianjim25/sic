# Check report

What the last Library build did to each base text. The tool writes this file at every start; it is never read back.

## rpc: reglas-de-procedimiento-civil-marzo-2023.es.pdf

Signed fingerprint: SHA-256 1502b6ede6639914dbe2fafc696a09e12a4adeaef21c6c284cdd3e6493e2615a, signed on 2026-11-28; the file matches it.

Read with: poppler pdftotext 26.10.0, -layout -enc UTF-8

Mechanical check: passed on 2026-11-28, against poppler pdftotext 26.10.0, -raw -remove-hyphens none -enc UTF-8.

Lines set aside by the definition's declared rules, never part of a provision:

| Rule | Kind | Pages | Lines it takes | Lines with words taken |
|---|---|---|---|---|
| Table of contents | exclusion | 2–14 | every line | 389 |
| Running header | exclusion | every page | `/^Reglas de Procedimiento Civil de Puerto Rico$/` | 111 |
| Page number | exclusion | every page | `/^\d+$/` | 112 |
| The Secretariado's note on the title page | compiler's note | 1 | from `/^1 Aprobadas por el Tribunal Supremo/` to the end of the page | 6 |
| Title page | front matter | 1 | every line | 3 |
| Title above the first chapter | front matter | 15 | `/^REGLAS DE PROCEDIMIENTO CIVIL DE PUERTO RICO$/` | 1 |

Words the base text prints with a gap inside, read whole by the definition's declared fixes. The mechanical check's second reading confirms each:

- page 21: "(10 ) Término" read as "(10) Término"
- page 31: "d e la Regla 10.2" read as "de la Regla 10.2"
- page 77: "o l a Secretaria" read as "o la Secretaria"
- page 86: "o l a Secretaria" read as "o la Secretaria"

Lines printed in a heading's form but read as text, because the line before them does not end a sentence. Check each against the PDF:

- page 23, line 28: Regla 9.
- page 43, line 24: Regla 22.1.
- page 115, line 7: Regla 45. Si se demuestra al Tribunal que la parte demandada tiene alguna reclamación
- page 124, line 13: Regla 56.7.

Inciso labels that skip ahead in their sequence, because the base text leaves one out or prints it where no paragraph begins. Check each against the PDF:

- 4.5 (d) follows (b)
