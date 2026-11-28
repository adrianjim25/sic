# Check report

What the last Library build did to each base text. The tool writes this file at every start; it is never read back.

## rpc: reglas-de-procedimiento-civil-marzo-2023.es.pdf

Read with: poppler pdftotext 26.10.0, -layout -enc UTF-8

Lines set aside by the definition's declared rules, never part of a provision:

| Rule | Kind | Pages | Lines it takes | Lines with words taken |
|---|---|---|---|---|
| Table of contents | exclusion | 2–14 | every line | 389 |
| Running header | exclusion | every page | `/^Reglas de Procedimiento Civil de Puerto Rico$/i` | 112 |
| Page number | exclusion | every page | `/^\d+$/` | 112 |
| Title page and the Secretariado's note | front matter | 1 | every line | 9 |

Inciso labels that skip ahead in their sequence, because the base text leaves one out or prints it where no paragraph begins. Check each against the PDF:

- 4.5 (d) follows (b)
