# Check report

What the last Library build did to each base text. The tool writes this file at every start; it is never read back.

## rpc: reglas-de-procedimiento-civil-marzo-2023.es.pdf

Signed fingerprint: SHA-256 1502b6ede6639914dbe2fafc696a09e12a4adeaef21c6c284cdd3e6493e2615a, signed on 2026-11-28; the file matches it.

Amendment register: no. 2, signed on 2026-11-29. It names this base text's fingerprint, and its identity history holds 334 provision identities, which match the provisions found.

Laws it enters, latest last. What a law the base text does not include touches is served as superseded, or with no wording, until its operation is approved:

- Ley 132-2025 (https://www.lexjuris.com/lexlex/Leyes2025/lexl2025132.htm), not in the es base text: adds rpc 57.5 [rpc 57.5 from ley-132-2025] after [rpc 57.4 from compilacion-2023]; renumbers rpc 57.5 [rpc 57.5 from compilacion-2023] as rpc 57.6; renumbers rpc 57.6 [rpc 57.6 from compilacion-2023] as rpc 57.7; renumbers rpc 57.7 [rpc 57.7 from compilacion-2023] as rpc 57.8
- Ley 22-2026 (https://www.lexjuris.com/lexlex/Leyes2026/lexl2026022.htm), not in the es base text: replaces rpc 9.3 [rpc 9.3 from compilacion-2023]
- Ley 94-2026 (https://www.lexjuris.com/lexlex/Leyes2026/lexl2026094.htm), not in the es base text: adds rpc 55.7 [rpc 55.7 from ley-94-2026] after [rpc 55.6 from compilacion-2023]
- Ley 172-2026 (https://www.lexjuris.com/lexlex/Leyes2026/lexl2026172.htm), not in the es base text: replaces rpc 23.1(c)(1) [rpc 23.1 from compilacion-2023]
- Ley 178-2026 (https://www.lexjuris.com/lexlex/Leyes2026/lexl2026178.htm), not in the es base text: replaces rpc 25.2 [rpc 25.2 from compilacion-2023]; replaces rpc 40.6 [rpc 40.6 from compilacion-2023]

Operations applied by hand, each approved by the lawyer against the law's scan. The mechanical check does not cover them:

- Ley 132-2025 renumbers rpc 57.5 from compilacion-2023 (es), model draft, approved on 2026-12-02; PDF: https://sutra.oslpr.org/SutraFilesGen/152814/Ley%20132-2025.pdf
- Ley 132-2025 renumbers rpc 57.6 from compilacion-2023 (es), model draft, approved on 2026-12-02; PDF: https://sutra.oslpr.org/SutraFilesGen/152814/Ley%20132-2025.pdf
- Ley 132-2025 renumbers rpc 57.7 from compilacion-2023 (es), model draft, approved on 2026-12-02; PDF: https://sutra.oslpr.org/SutraFilesGen/152814/Ley%20132-2025.pdf
- Ley 132-2025 adds rpc 57.5 from ley-132-2025 (es), model draft, approved on 2026-12-02; PDF: https://sutra.oslpr.org/SutraFilesGen/152814/Ley%20132-2025.pdf
- Ley 22-2026 replaces the wording of rpc 9.3 from compilacion-2023 (es), model draft, approved on 2026-12-02; PDF: https://sutra.oslpr.org/SutraFilesGen/152812/0022c0171.pdf
- Ley 94-2026 adds rpc 55.7 from ley-94-2026 (es), model draft, approved on 2026-12-02; PDF: https://sutra.oslpr.org/SutraFilesGen/159403/Ley%2094-2026.pdf
- Ley 172-2026 replaces the wording of rpc 23.1 from compilacion-2023 (es), model draft, approved on 2026-12-02; PDF: https://sutra.oslpr.org/SutraFilesGen/152439/Ley%20172-2026.pdf
- Ley 178-2026 replaces the wording of rpc 25.2 from compilacion-2023 (es), model draft, approved on 2026-12-02; PDF: https://sutra.oslpr.org/SutraFilesGen/158948/Ley%20178-2026.pdf
- Ley 178-2026 replaces the wording of rpc 40.6 from compilacion-2023 (es), model draft, approved on 2026-12-02; PDF: https://sutra.oslpr.org/SutraFilesGen/158948/Ley%20178-2026.pdf

Read with: poppler pdftotext 26.03.0, -layout -enc UTF-8

Mechanical check: passed on 2026-12-03, against poppler pdftotext 26.03.0, -raw -enc UTF-8.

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

### Cross-references

Found by the definition's fixed patterns. Every example phrase was run through its pattern and read as the definition says:

- A rule by number (provisions): "Regla 47", "Reglas 43.1, 44.1, 47, 48.2, 48.4, 49.2 y 52.2", "Regla 15.2(b)", "Regla 4.3(b)(2) y (5)", "Regla 20.2(a) o (b)", "Reglas 27.6 ó 28", "Regla 63.1 (a) a (i)", "Regla 72 de Procedimiento Civil de 1979"
- Incisos of a rule (provisions): "inciso (b) de la Regla 34.3", "incisos (1) al (6) de la Regla 10.2"
- An inciso of this rule (incisos here): "inciso (a) de esta regla", "incisos (a) y (b) de esta regla"
- An inciso of this inciso (incisos here): "subincisos (1), (2) y (3) de este inciso"
- An inciso named by label (incisos here): "incisos (a) al (e) que anteceden", "subinciso (5) anterior", "inciso (a) que antecede", "inciso (j)"
- The inciso before (inciso before): "inciso anterior", "subincisos (1), (2) y (3) del inciso anterior"
- A rule or inciso named before (points back): "dicha regla", "dicho inciso"
- A body of law the Library does not hold (body of law): "Reglas de Evidencia", "Reglas de Procedimiento Civil de 1979", "Código de Enjuiciamiento Civil", "Ley Núm. 39 de 20 de abril de 1942"

No pattern finds anything in: "estas reglas", "Estas reglas", "esta regla", "este inciso".

Missing targets: numbers named in a body of law the Library holds that no provision there has. Check each against the PDF: None.

Incisos not found: each reference resolves to its provision instead. Check each against the PDF:

- rpc 63.2: "inciso (j)"; rpc 63.2 has no inciso (j)

Incisos of rule groups: each reference resolves to the rule group, and which member holds the inciso is not determined. Read each in the text: None.

Words that point back to an earlier reference, listed and not linked:

- rpc 6.2: "dicho inciso"
- rpc 10.2: "dicha regla"
- rpc 58.1: "dicha regla"
- rpc 58.6: "dicha regla"

Outside references, to bodies of law the Library does not hold:

- rpc 29.1: "Reglas de Evidencia" names Reglas de Evidencia
- rpc 30.2: "Reglas de Evidencia" names Reglas de Evidencia
- rpc 41.3: "Reglas de Evidencia" names Reglas de Evidencia
- rpc 44.2: "Ley Núm. 235 de 12 de agosto de 1998" names Ley Núm. 235 de 12 de agosto de 1998
- rpc 55.3: "Reglas de Evidencia" names Reglas de Evidencia
- rpc 57.7: "Ley Núm. 50 de 4 de agosto de 1947" names Ley Núm. 50 de 4 de agosto de 1947
- rpc 73: "Reglas de Procedimiento Civil de 1979" names Reglas de Procedimiento Civil de 1979
- rpc 73: "Código de Enjuiciamiento Civil" names Código de Enjuiciamiento Civil
- rpc 73: "Regla 72 de Procedimiento Civil de 1979" names Procedimiento Civil de 1979
- rpc 73: "Código de Enjuiciamiento Civil" names Código de Enjuiciamiento Civil
- rpc 73: "Ley Núm. 39 de 20 de abril de 1942" names Ley Núm. 39 de 20 de abril de 1942
- rpc 73: "Ley Núm. 433 de 14 de mayo de 1951" names Ley Núm. 433 de 14 de mayo de 1951

### Defined terms

Coloured in the words, each with its definition taken from the provision that defines it:

- "sentencia", defined in rpc 42.1, for the whole body of law
- "resolución", defined in rpc 42.1, for the whole body of law
- "fondos sobrantes", defined in rpc 20.6, for rpc 20.6 only
- "tercero demandado", defined in rpc 12.1, for the whole body of law
- "declaración prestada con anterioridad al juicio", defined in rpc 23.1, for rpc 23.1 only
- "tribunal ante el cual el pleito esté pendiente", defined in rpc 24.1, for rpc 24.1 only
- "respuesta evasiva o incompleta", defined in rpc 34.2(b), for inciso (b) of rpc 34.2 only
- "comisionado", defined in rpc 41.1, for rpc 41.1 only
- "estudio de título reciente", defined in rpc 58.3(c)(2), for inciso (c)(2) of rpc 58.3 only
- "Entregar una copia", defined in rpc 67.2, for rpc 67.2 only

### Governed terms

Coloured in the words as an agent's reading, each with the provision or rule group an agent reads as governing it:

- "sentencia sumaria", governed by rpc 36
- "sentencia declaratoria", governed by rpc 59
- "requerimiento de admisiones", governed by rpc 33
- "injunction preliminar", governed by rpc 57.2
- "injunction", governed by rpc 57
- "emplazamiento", governed by rpc 4
- "deposición", governed by rpc 27 and rpc 28
- "nuevo juicio", governed by rpc 48
- "reconvención", governed by rpc 11
- "demanda contra coparte", governed by rpc 11
- "demanda contra tercero", governed by rpc 12
- "oferta de sentencia", governed by rpc 35
- "conferencia con antelación al juicio", governed by rpc 37.5
- "orden de calendarización", governed by rpc 37.3
- "anotación de rebeldía", governed by rpc 45
- "rebeldía", governed by rpc 45
- "exequátur", governed by rpc 55
- "mandamus", governed by rpc 54
- "expropiación forzosa", governed by rpc 58
- "pleito de clase", governed by rpc 20
- "prohibición de enajenar", governed by rpc 56
- "reconsideración", governed by rpc 47
- "certiorari", governed by rpc 52
- "descubrimiento de prueba", governed by rpc 23

### The agent's reading

reading.json, written by Claude Code on 2026-12-02. No signature covers it: every item is checked against the text at each build.

Each term kept, with the number of provisions that use it:

- "sentencia": 87
- "resolución": 26
- "fondos sobrantes": 1
- "tercero demandado": 2
- "declaración prestada con anterioridad al juicio": 1
- "tribunal ante el cual el pleito esté pendiente": 1
- "respuesta evasiva o incompleta": 1
- "comisionado": 1
- "estudio de título reciente": 1
- "Entregar una copia": 1
- "sentencia sumaria": 7
- "sentencia declaratoria": 2
- "requerimiento de admisiones": 3
- "injunction preliminar": 6
- "injunction": 7
- "emplazamiento": 26
- "deposición": 37
- "nuevo juicio": 8
- "reconvención": 15
- "demanda contra coparte": 7
- "demanda contra tercero": 5
- "oferta de sentencia": 1
- "conferencia con antelación al juicio": 6
- "orden de calendarización": 3
- "anotación de rebeldía": 2
- "rebeldía": 16
- "exequátur": 1
- "mandamus": 2
- "expropiación forzosa": 3
- "pleito de clase": 6
- "prohibición de enajenar": 2
- "reconsideración": 3
- "certiorari": 8
- "descubrimiento de prueba": 12

Concepts kept: 32. Implied meanings kept: 10.

Sentences that look like definitions and are not declared, each to be declared as a term or explained in the reading. They stop nothing:

None.

## rtspr: reglamento-del-tribunal-supremo-2011.es.pdf

**Not built.** No text of rtspr is in the Library: There is no amendment register (registers/rtspr.json). The lawyer creates and signs it on the definition's review page, /definition-review/rtspr in the Reader.
