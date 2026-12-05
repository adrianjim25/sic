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

Read with: poppler pdftotext 26.10.0, -layout -enc UTF-8

Mechanical check: passed on 2026-12-05, against poppler pdftotext 26.10.0, -raw -remove-hyphens none -enc UTF-8.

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

Signed fingerprint: SHA-256 aee357558378650fad68b62c190bbd270c504433414ef078062853855f47d049, signed on 2026-12-03; the file matches it.

Amendment register: no. 1, signed on 2026-12-04. It names this base text's fingerprint, and its identity history holds 53 provision identities, which match the provisions found.

It enters no law.

No amendment record is on file.

Read with: poppler pdftotext 26.10.0, -layout -enc UTF-8

Mechanical check: passed on 2026-12-05, against poppler pdftotext 26.10.0, -raw -remove-hyphens none -enc UTF-8.

Lines set aside by the definition's declared rules, never part of a provision:

| Rule | Kind | Pages | Lines it takes | Lines with words taken |
|---|---|---|---|---|
| Cover | exclusion | 1 | every line | 4 |
| Running title | exclusion | every page | `/^REGLAMENTO DEL TRIBUNAL SUPREMO DE PUERTO RICO \(2011\)$/` | 2 |
| Page number | exclusion | 5–80 | `/^\d+$/` | 76 |
| The Court's footnotes | exclusion | 6–79 | from `/^(?:1 La\s?palabra|2 Este\s?texto\s?añadido|5 Esta\s?disposición\s?es\s?una\s?fusión|7 Este\s?párrafo\s?reconoce|8 Esta\s?enmienda\s?reconoce|10 Esta\s?enmienda\s?tiene\s?un\s?propósito\s?dual|11 Se\s?fija\s?el\s?quórum|12 Como\s?sabemos|13 Actualmente,\s?la\s?Regla\s?17|14 Este\s?requerimiento\s?faculta|15 Este\s?requerimiento\s?faculta|16 El\s?texto\s?propuesto|17 Se\s?invirtió\s?el\s?orden|18 Esta\s?añadidura|19 Por\s?deferencia|20 Se\s?añadió\s?el\s?mecanismo|21 Esta\s?disposición\s?tiene\s?el\s?objetivo|22 Esta\s?disposición\s?se\s?extrae|23 Las\s?enmiendas\s?a\s?esta|25 La\s?enmienda\s?a\s?esta\s?regla|26 Se\s?crea\s?esta\s?Regla\s?51)/` to the end of the page | 120 |
| The list of amending resolutions on the title page | compiler's note | 2 | from `/^\* In re Reglamento del Tribunal Supremo/` to the end of the page | 17 |
| Title page | front matter | 2 | every line | 2 |
| Table of contents | front matter | 3–4 | every line | 57 |

Footnote markers the base text prints glued to a word, dropped by the definition's declared markers. The mechanical check's second reading shows each in the same place:

- page 5: "*" dropped from "Tribunal*"
- page 6: "1" dropped from "recomendar1"
- page 7: "2" dropped from "consecutivamente.2"
- page 7: "3" dropped from "este.3"
- page 7: "4" dropped from "notificadas.4"
- page 8: "*" dropped from "méritos*"
- page 9: "5" dropped from "mayoría.5"
- page 9: "6" dropped from "este.6"
- page 10: "7" dropped from "nombramiento.7"
- page 11: "8" dropped from "término.8"
- page 11: "9" dropped from "horas.9"
- page 13: "10" dropped from "sala.10"
- page 14: "11" dropped from "(5)11"
- page 14: "*" dropped from "Supremo*"
- page 20: "*" dropped from "abogacía*"
- page 27: "*" dropped from "notariado*"
- page 29: "*" dropped from "notarias*"
- page 41: "13" dropped from "Reglamento.13"
- page 42: "14" dropped from "apelación.14"
- page 48: "15" dropped from "certiorari.15"
- page 49: "16" dropped from "“certiorari”16"
- page 50: "17" dropped from "contenido.17"
- page 56: "18" dropped from "necesario.18"
- page 56: "*" dropped from "interjurisdiccional*"
- page 57: "19" dropped from "certificación.19"
- page 64: "*" dropped from "Alegatos*"
- page 68: "*" dropped from "Notificaciones*"
- page 68: "20" dropped from "electrónico.20"
- page 69: "*" dropped from "copias*"
- page 70: "21" dropped from ".docx″.21"
- page 71: "*" dropped from "orales*"
- page 73: "22" dropped from "posible.22"
- page 74: "23*" dropped from "curiae23*"
- page 74: "24" dropped from "curiae.24"
- page 78: "25" dropped from "término.25"
- page 79: "26" dropped from "Especial26"
- page 80: "*" dropped from "anuales*"

Compiler's notes found inside provisions by the words that open and close them. Each is shown on its provision's card, never as its words:

- rtspr 4, page 8 (The Court's note on a Regla's amendments): [*Según enmendada por la Resolución del Tribunal Supremo de Puerto Rico In re Aprobación Enmdas. Regl. TS, Resolución ER-2023-0001 aprobada el 14 de junio de 2023, 2023 TSPR 74, 212 DPR ___ (2023).]
- rtspr 5, page 12 (The Court's note on a Regla's amendments): [*Según enmendada por la Resolución del Tribunal Supremo de Puerto Rico In re Aprobación Enmdas. Regl. TS, Resolución ER-2023-0001 aprobada el 14 de junio de 2023, 2023 TSPR 74, 212 DPR ___ (2023).]
- rtspr 9, page 18 (The Court's note on a Regla's amendments): [*Según enmendada por la Resolución del Tribunal Supremo de Puerto Rico In re Aprobación del Reglamento para la Asignación de Abogados y Abogadas de Oficio de Puerto Rico; enmienda a la Regla 36 del Reglamento del Programa de Educación Jurídica Continua y a la Regla 9 del Reglamento del Tribunal Supremo, Resolución ER-2018-4, aprobada el 12 de octubre de 2018, e In re Aprobación Enmdas. Regl. TS, Resolución ER-2023-0001 aprobada el 14 de junio de 2023, 2023 TSPR 74, 212 DPR ___ (2023). La vigencia de estas enmiendas fue diferida hasta el 17 de noviembre de 2019, mediante la Resolución del Tribunal Supremo In re Enmienda a la Regla 26 del Reglamento para la Asignación de Abogados y Abogadas de Oficio de Puerto Rico; efectividad de las enmiendas a la Regla 36 del Reglamento del Programa de Educación Jurídica Continua y a la Regla 9 del Reglamento del Tribunal Supremo de Puerto Rico, Resolución ER-2018-04A, aprobada el 6 de mayo de 2019.]
- rtspr 12, page 27 (The Court's note on a Regla's amendments): [*Según enmendada por las Resoluciones del Tribunal Supremo de Puerto Rico In re Enmienda a la Regla 12(f) del Reglamento del Tribunal Supremo sobre admisión por cortesía, Resolución ER-2015-4, aprobada el 23 de junio de 2015, 193 DPR 321 (2015), e In re Aprobación Enmdas. Regl. TS, Resolución ER-2023-0001 aprobada el 14 de junio de 2023, 2023 TSPR 74, 212 DPR ___ (2023).]
- rtspr 13, page 29 (The Court's note on a Regla's amendments): [*Según enmendada por las Resoluciones del Tribunal Supremo de Puerto Rico In re Enmiendas al Reglamento para la Admisión de Aspirantes al Ejercicio de la Abogacía y la Notaría, al Reglamento Notarial de Puerto Rico, al Reglamento del Programa de Educación Jurídica Continua y al Reglamento del Tribunal Supremo de Puerto Rico, Resolución ER- 2020-10, aprobada el 7 de febrero de 2020, 203 DPR 966 (2020), e In re Aprobación Enmdas. Regl. TS, Resolución ER-2023-0001 aprobada el 14 de junio de 2023, 2023 TSPR 74, 212 DPR ___ (2023).]
- rtspr 14, page 33 (The Court's note on a Regla's amendments): [*La Regla 14 (d) fue enmendada por las Resoluciones del Tribunal Supremo de Puerto Rico, In re Enmienda a la Regla 14(d) del Reglamento del Tribunal Supremo, Resolución ER-2012- 03, aprobada el 22 de febrero de 2012, 184 DPR 677 (2012), e In re Aprobación Enmdas. Regl. TS, Resolución ER-2023-0001 aprobada el 14 de junio de 2023, 2023 TSPR 74, 212 DPR ___ (2023). La Resolución aprobada incluyó el siguiente texto explicativo sobre la Regla 14: “Por otra parte, el reglamento establece que las quejas que se presenten se referirán a la Oficina del Procurador o de la Procuradora General, o a la Oficina de Inspección de Notarías, según sea el caso, para investigación y recomendación. Permitir que se presenten quejas directamente en la Oficina del Procurador o de la Procuradora General representa una duplicidad de los procedimientos que, además, sobrecarga innecesariamente los recursos de esa oficina y de este Tribunal. Tomando en consideración lo anterior, y en virtud de nuestra facultad inherente de reglamentar la profesión legal, se ordena al Procurador o a la Procuradora General que instruya a las personas que acudan a su oficina a presentar una queja contra algún abogado o alguna abogada a que presenten su queja directamente en el Tribunal Supremo. No obstante, el Procurador o la Procuradora General deberá atender y tomar una determinación en las quejas que fueron presentadas directamente en su oficina y que a la fecha de esta Resolución están pendientes.”]
- rtspr 25, page 59 (The Court's note on a Regla's amendments): [*Según enmendada por la Resolución del Tribunal Supremo de Puerto Rico In re Aprobación Enmdas. Regl. TS, Resolución ER-2023-0001 aprobada el 14 de junio de 2023, 2023 TSPR 74, 212 DPR ___ (2023).]
- rtspr 33, page 66 (The Court's note on a Regla's amendments): [*Según enmendada por la Resolución del Tribunal Supremo de Puerto Rico In re Enmiendas a las Reglas 33(i)-(j), 40(d) y 41(a)(1) del Reglamento del Tribunal Supremo de Puerto Rico, Resolución ER-2012-004, aprobada el 23 de octubre de 2012, 187 DPR 130 (2012).]
- rtspr 39, page 69 (The Court's note on a Regla's amendments): [*Según enmendada por la Resolución del Tribunal Supremo de Puerto Rico In re Aprobación Enmdas. Regl. TS, Resolución ER-2023-0001 aprobada el 14 de junio de 2023, 2023 TSPR 74, 212 DPR ___ (2023).]
- rtspr 40, page 71 (The Court's note on a Regla's amendments): [*Según enmendada por la Resolución del Tribunal Supremo de Puerto Rico In re Enmiendas a las Reglas 33(i)-(j), 40(d) y 41(a)(1) del Reglamento del Tribunal Supremo de Puerto Rico, Resolución ER-2012-004, aprobada el 23 de octubre de 2012, 187 DPR 130 (2012).]
- rtspr 41, page 73 (The Court's note on a Regla's amendments): [*Según enmendada por las Resoluciones del Tribunal Supremo de Puerto Rico In re Enmiendas a las Reglas 33(i)-(j), 40(d) y 41(a)(1) del Reglamento del Tribunal Supremo de Puerto Rico, Resolución ER-2012-004, aprobada el 23 de octubre de 2012, 187 DPR 130 (2012), e In re Aprobación Enmdas. Regl. TS, Resolución ER-2023-0001 aprobada el 14 de junio de 2023, 2023 TSPR 74, 212 DPR ___ (2023).]
- rtspr 43, page 75 (The Court's note on a Regla's amendments): [*Según enmendada por la Resolución del Tribunal Supremo de Puerto Rico In re Aprobación Enmdas. Regl. TS, Resolución ER-2023-0001 aprobada el 14 de junio de 2023, 2023 TSPR 74, 212 DPR ___ (2023).]
- rtspr 52, page 80 (The Court's note on a Regla's amendments): [*Según enmendada por la Resolución del Tribunal Supremo de Puerto Rico In re Aprobación Enmdas. Regl. TS, Resolución ER-2023-0001 aprobada el 14 de junio de 2023, 2023 TSPR 74, 212 DPR ___ (2023).]

Lines printed in a heading's form but read as text, because the line before them does not end a sentence. Check each against the PDF:

- page 43, line 32: Regla 33.
- page 49, line 3: Regla 40.

### Cross-references

Found by the definition's fixed patterns. Every example phrase was run through its pattern and read as the definition says:

- A Regla by number (provisions): "Regla 38", "Regla 35(c)", "Reglas 21 y 22", "Regla 39 de Procedimiento Civil", "Regla 198 de Procedimiento Criminal", "Regla 7 del Reglamento para la Asignación de Abogados y Abogadas de Oficio", "Regla 81 del Reglamento Notarial de Puerto Rico"
- Incisos of a Regla (provisions): "Regla 14, en sus incisos (i) al (n)"
- An inciso of this Regla (incisos here): "inciso (a) de esta regla", "incisos (c), (d) y (f) de esta regla"
- An inciso named by label (incisos here): "inciso (c)", "incisos (d) y (e)"
- The inciso before (inciso before): "inciso anterior"
- A body of law named as a whole (body of law): "Reglas de Procedimiento Civil", "Reglas de Evidencia", "Ley de la Judicatura de 2003", "Código Electoral de Puerto Rico para el Siglo XXI"

No pattern finds anything in: "este Reglamento", "esta regla", "este inciso".

Missing targets: numbers named in a body of law the Library holds that no provision there has. Check each against the PDF: None.

Incisos not found: each reference resolves to its provision instead. Check each against the PDF:

- rtspr 13: "Regla 13(n)"; rtspr 13 has no inciso (n)

Incisos of rule groups: each reference resolves to the rule group, and which member holds the inciso is not determined. Read each in the text: None.

Words that point back to an earlier reference, listed and not linked: None.

Outside references, to bodies of law the Library does not hold:

- rtspr 9: "Regla 7 del Reglamento para la Asignación de Abogados y Abogadas de Oficio" names Reglamento para la Asignación de Abogados y Abogadas de Oficio
- rtspr 14: "Regla 81 del Reglamento Notarial de Puerto Rico" names Reglamento Notarial de Puerto Rico
- rtspr 16: "Reglas de Evidencia" names Reglas de Evidencia
- rtspr 18: "Ley de la Judicatura de 2003" names Ley de la Judicatura de 2003
- rtspr 18: "Ley de la Judicatura de 2003" names Ley de la Judicatura de 2003
- rtspr 22: "Código Electoral de Puerto Rico para el Siglo XXI" names Código Electoral de Puerto Rico para el Siglo XXI
- rtspr 29: "Regla 198 de Procedimiento Criminal" names Procedimiento Criminal
- rtspr 32: "Regla 39 de Procedimiento Civil" names Procedimiento Civil

### Defined terms

Coloured in the words, each with its definition taken from the provision that defines it:

- "decisión", defined in rtspr 3, for the whole body of law
- "ponencia", defined in rtspr 5, for rtspr 5 only
- "incapacidad mental", defined in rtspr 15(a), for rtspr 15 only

### Governed terms

Coloured in the words as an agent's reading, each with the provision or rule group an agent reads as governing it:

- "Secretaría del Tribunal Supremo", governed by rtspr 9
- "recurso gubernativo", governed by rtspr 27
- "auxilio de jurisdicción", governed by rtspr 28
- "jurisdicción original", governed by rtspr 16
- "sala de despacho", governed by rtspr 4
- "procedimiento disciplinario", governed by rtspr 14
- "Registro Único de Abogados y Abogadas de Puerto Rico", governed by rtspr 9
- "certificación intrajurisdiccional", governed by rtspr 23
- "certificación interjurisdiccional", governed by rtspr 25
- "vista oral", governed by rtspr 41
- "amicus curiae", governed by rtspr 43
- "moción de reconsideración", governed by rtspr 45
- "orden para mostrar causa", governed by rtspr 46

### The agent's reading

reading.json, written by Claude Code on 2026-12-03. No signature covers it: every item is checked against the text at each build.

Each term kept, with the number of provisions that use it:

- "decisión": 13
- "ponencia": 1
- "incapacidad mental": 1
- "Secretaría del Tribunal Supremo": 7
- "recurso gubernativo": 4
- "auxilio de jurisdicción": 4
- "jurisdicción original": 8
- "sala de despacho": 4
- "procedimiento disciplinario": 3
- "Registro Único de Abogados y Abogadas de Puerto Rico": 3
- "certificación intrajurisdiccional": 1
- "certificación interjurisdiccional": 1
- "vista oral": 6
- "amicus curiae": 2
- "moción de reconsideración": 6
- "orden para mostrar causa": 3

Concepts kept: 17. Implied meanings kept: 8.

Sentences that look like definitions and are not declared, each to be declared as a term or explained in the reading. They stop nothing:

- rtspr 3: En este Reglamento, el término “Tribunal” incluirá cualquiera de sus salas, cuando ello sea compatible con el propósito de la regla.
