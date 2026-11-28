# Fact-check: the changes to the first-version spec

Checked 2026-11-27, for the changes agreed that day to the spec in issue #1 and its sub-issues #3 (the LPAU), #4 (suggestions from agents) and #5 (English text).

**How to read this.** "Read" means the PDF's text was extracted and read directly: the two LPAU files the lawyer supplied, the Rules' Spanish and English PDFs, and the Civil Code. Web pages were read through a fetch tool that returns a model-written summary, so re-check any wording you plan to quote from them. Findings from SUTRA come from its record pages and its search by title. "Inferred" and "not verified" are marked where they apply.

## 1. What changed the spec

1. **The English texts are behind the Spanish, and say so themselves** (sections 2 and 6). English is therefore held only where it is current (ADR 0006).
2. **The Spanish governs** when the two differ (section 3).
3. **The LPAU has no current official text.** Its only current text is OGP's compilation, which calls itself not official, and the enacted laws are scanned images (sections 4 and 5). The compilation is the base text (ADR 0005).
4. **The English LPAU file in hand is not the latest.** OGP has a revision of 23 June 2025 (section 4).
5. **No law after Ley 16-2025 was found amending the LPAU,** and no bill was awaiting signature (section 5).
6. **Codex has a CourtListener plugin, and it is CourtListener's own MCP server** (section 7). The tool's own case search was dropped for that reason.
7. **CourtListener's citation check has gaps for Puerto Rico** (section 7). "Not found" does not show that a case is invented.
8. **No open-source project links Spanish-language or Puerto Rico legislation by rule** (section 9). Five projects give ideas, and three allow their code to be reused.
9. **A range cannot be expanded by arithmetic.** The LPAU says "Secciones 2.1 a 2.12" (section 10).
10. **Spanish OCR data is missing on the lawyer's computer** (section 11).
11. **Ley 94-2026 may touch Regla 55 as well as add Regla 55.7** (section 12). The law itself has not been read.

## 2. The Rules in English

[Rules of Civil Procedure of Puerto Rico][rpc-en], linked from the Judiciary's [English laws and regulations page][pj-en]. Read.

| Question | Finding |
|---|---|
| Length | 122 pages: cover, title page, contents i to xii, body 1 to 108. About 52,000 words. |
| Text layer | Real text, made with Microsoft Word. Not a scan. |
| Stated date | None. PDF metadata only: created 2023-12-11, modified 2024-12-06. |
| Translator | Not credited. The title footnote cites the Supreme Court's official translations (76 PR Offic. Trans. 38) and says the document compiles later translations "as made available by the Legislature". |
| Laws included | 98-2010, 177-2010, 68-2011, 90-2012, 98-2012, 18-2013, 148-2013 and 120-2017. |
| Laws it names as untranslated | 96-2016, 174-2018, 240-2018, 16-2020, 54-2021 and 44-2023. It tells the reader to consult the Spanish version. |
| Later laws | None of 132-2025, 22-2026, 94-2026, 172-2026 or 178-2026 is mentioned. |
| English counterpart of the March 2023 Spanish compilation | None. |

Effect in the body, from its footnotes 2 to 10:

| Rule | State in the English text | Missing law |
|---|---|---|
| 20.7, 50.1, 62.3 | Empty headings | 174-2018 |
| 27.3 | Earlier wording. Its footnote calls it "Rule 20.7" | 174-2018 |
| 37.2 | Earlier wording | 240-2018 |
| 37.7 | Earlier wording | 54-2021 |
| 60 | Earlier wording | 96-2016 |
| 62.1(c) | Earlier wording | 16-2020 |
| 65.3(c) | Earlier wording | 44-2023 |

The English table of contents omits Rule 3.2, which is in the body.

Other English sources, not inspected: the LexisNexis [English edition of L.P.R.A.][lexis-store] is a paid product. LexisNexis also offers [free public access to the unannotated English laws][lexis-free] behind terms that need acceptance, so its currency is unknown.

## 3. Which text governs

- **Civil Code of 2020, Article 26** (31 L.P.R.A. § 5348), read in [OGP's compilation of Ley 55-2020][cc2020], revised 2 May 2022: "Cuando existan discrepancias entre el texto en español y el texto en inglés de una ley, prevalecerá la versión en español, a no ser que la ley disponga algo distinto."
- **Article 3** of the same Code defines "ley" to include every "norma, reglamento, ordenanza, orden o decreto" issued by a competent authority. That Article 26 therefore reaches the Rules is an inference.
- **The Rules themselves** say nothing on which language version prevails. Regla 8.7 covers only the language of filings.
- **The Rules were adopted in Spanish:** [In re Aprobación de las Reglas de Procedimiento Civil, 2009 TSPR 143][tspr143], and Ley 220-2009. The English exists only as a translation.
- Not verified: whether Article 26 has been amended since May 2022, and the current status of Ley 1-1993 on official languages.

## 4. The LPAU: the files

"Ley de Procedimiento Administrativo Uniforme del Gobierno de Puerto Rico", Ley Núm. 38 de 30 de junio de 2017, 3 L.P.R.A. § 9601 et seq. Both files are compilations by the Oficina de Gerencia y Presupuesto (OGP). Read.

| | Spanish | English, in hand | English, latest |
|---|---|---|---|
| Revision | 16 May 2025 | 4 March 2024 | 23 June 2025 |
| Pages | 34 | 27 | 28 |
| Text layer | Real text | Real text | Not read directly |
| Amending laws included | Twelve, through Ley 16-2025 | 48-2018, 85-2020, 26-2023 | Those three, and 28-2023 and 16-2025 |
| Amending laws it lists as not included | None | Seven | 174-2018, 147-2019, 73-2020, 150-2020, 110-2022, 48-2024 |
| Not mentioned at all | | 153-2024, 16-2025 | 153-2024 |
| Source | The lawyer's file; identical [mirror][lpau-es-mirror] | The lawyer's file | [Web-archive capture][lpau-en-archive] of 2026-05-21 |

- **Structure of the Spanish:** eight chapters and 72 sections (6, 20, 23, 7, 4, 5, 1 and 6 by chapter). The act as enacted had 70; Secciones 3.22 and 3.2-A were added.
- **L.P.R.A. cites:** each section heading prints one, such as "(3 L.P.R.A. § 9655)" on Sección 3.15. A rough pattern found 68; some break across two lines, and Sección 3.2-A prints a note in its place.
- **OGP's bracketed notes** sit in the headings of Secciones 3.2-A, 3.19 and 3.22. OGP's closing note says that notes in italics and brackets are not part of the law.
- **Status, in OGP's own words,** on the last page of each file: the Spanish says it "no es una compilación oficial", and the English says "this is not an official compilation". Both send the reader to the original laws and to L.P.R.A. for accuracy.
- **Traps:** the table of contents is at the end and prints Sección 3.2-A as "3.2"; the Exposición de Motivos runs for several pages before Sección 1.1.
- **English gaps with the latest revision:** Secciones 3.2, 3.13 and 3.14 (174-2018), 3.4 (147-2019), 3.3 (73-2020), 3.19 (150-2020, 110-2022, 48-2024, 153-2024) and 4.2 (48-2024).
- OGP's own site could not be reached on 2026-11-27. The Spanish revision date was confirmed against web-archive captures of September and October 2026.

## 5. The LPAU: amendments and bills

The twelve amending laws, from SUTRA's titles and amendment fields:

| Law | Sections |
|---|---|
| 48-2018 | 2.8 |
| 174-2018 | 3.2, 3.13, 3.14 |
| 147-2019 | 3.4 |
| 73-2020 | 3.3 |
| 85-2020 | 3.2, 3.4, 3.9, 3.14, 3.15, 3.16 |
| 150-2020 | 3.19 |
| 110-2022 | 3.19, removed and added again |
| 26-2023 | 4.1 |
| 28-2023 | new 3.22 |
| 48-2024 | 3.19 replaced; 4.2 |
| 153-2024 | 3.19 |
| 16-2025 | new 3.2-A |

- **After Ley 16-2025: none found.** Every record in [SUTRA's index of approved laws][sutra-leyes] for 2025 and 2026 was opened (415 laws, the latest signed 13 November 2026), and the Department of State's library and LexJuris's yearly menus were checked by title. This reads titles and the amendment field, not full texts, and is not proof of absence.
- **SUTRA's amendment field is not reliable on its own.** It is empty for Ley 150-2020, which amends Sección 3.19.
- **Bills.** None was awaiting signature. Three passed both chambers and were pocket-vetoed: [P. de la C. 248][pc248] (Secciones 2.1, 2.4, 2.8; new 2.21), [P. del S. 58][ps58] (3.19) and [P. del S. 290][ps290] (new 8.2, renumbering 8.2 to 8.6). [P. de la C. 1080][pc1080], an administration bill on Chapters I and II, passed the House on 24 June 2026 and is in a Senate committee. About fifteen others are in committee. SUTRA's filter by event could not be operated, so there is no independent list of everything at the Governor's desk.
- **Enacted texts.** [Ley 38-2017's record][sutra-38] holds a 35-page scan with no text layer and a Word file with real text. The amending laws sampled (48-2018, 174-2018, 110-2022, 48-2024, 153-2024, 16-2025) are scans, two of them with a noisy OCR layer.

## 6. Who makes the English

- The Legislature's [translation office][osl-trad] publishes English translations of laws. Each sits in the law's SUTRA record.
- The [English of Act 38-2017][a38] is 43 pages of real text and ends with a certificate that the act "has been translated from Spanish to English and that the English version is correct", dated 18 January 2023. That the certifying office is the Legislature's translation office is an inference.
- English exists on SUTRA for 48-2018, 85-2020, 26-2023, 28-2023 and 16-2025. There is none for 174-2018, 147-2019, 73-2020, 150-2020, 110-2022, 48-2024 or 153-2024, which is exactly the set missing from OGP's English compilation.

## 7. CourtListener for agents

- **The plugin.** [OpenAI's plugin directory][oai-cl] lists "CourtListener", developed by Free Law Project. OpenAI's [plugin documentation][oai-plugins] says ChatGPT and Codex use the same public plugin catalog. Not verified: the plugin was not seen from inside a signed-in Codex session. Plugins are not available in Codex's IDE extension, and some need the ChatGPT sign-in and not an API key.
- **It is CourtListener's own MCP server.** Free Law Project's [documentation][flp-mcp] links the same plugin identifier as OpenAI's listing. The [server][cl-mcp] was live, and its [source][cl-mcp-src] lists 27 tools, among them search, reading a document, a citation check, and writing tools for alerts and tags on the user's CourtListener account.
- **Other ways in.** Claude Code adds the same server as a remote MCP server. Codex can add it directly as well, without the plugin (inferred from OpenAI's [MCP documentation][oai-mcp], not tried).
- **Sign-in and limits.** OAuth with a CourtListener account. Usage counts against the account's API limits: 5 requests a minute, 50 an hour, 125 a day.
- **Courts.** Search takes a court filter. Both `prsupreme` and `prapp` exist. A live filtered search was not tried, because it needs a sign-in.
- **Results** carry a stable opinion identifier and a path that must be prefixed with CourtListener's address.
- **Citation check.** It reports whether a citation resolves to a case. Tested on CourtListener's public citation pages:

| Citation | Result |
|---|---|
| 2026 TSPR 41 | Resolves |
| 2015 TSPR 100, 2005 TSPR 50 | Resolve |
| 2020 TSPR 1 | Not found, although 2020 is indexed |
| 100 DPR 1, 150 DPR 100 | Resolve |
| 210 DPR 123 | Not found; no D.P.R. volume from 199 up is indexed |

  The TSPR listing has no 2021 volume. Coverage of Court of Appeals decisions by citation could not be determined.
- **Fetching an opinion's file.** The Judiciary's site served a PDF to a plain request. CourtListener's opinion pages answered automated requests with a challenge, so fetching from there is untried.

## 8. eve and gbrain

- **[eve][eve]** is an open-source framework for building long-running agents. It runs locally or on Vercel and needs a model account. It was not adopted: the lawyer's agents are Claude Code and Codex.
- **[gbrain][gbrain]** links pages by pattern matching on explicit page references that authors write, with no model. It also labels some links from the surrounding sentence, and its documentation says that extracted links are evidence to inspect and not proof. Laws carry no such written references, so only the principle applies. The spec stores each cross-reference with its naming words and does not label relationships.

## 9. Open-source projects that link legislation by rule

Read through summaries of their pages, not line by line. Read each licence before taking any code.

| Project | What it links | Language, licence | Worth taking |
|---|---|---|---|
| [laws-africa/indigo][indigo] | "section 26(a) and (b) of this Act" | Python, LGPL | Ideas only. Anchor then grammar; nearest-parent resolution; a large list of test cases. |
| [Tisseuse][tisseuse] | French legislation | TypeScript, AGPL | Ideas only. A record of each undecided reference: status, candidates, reasons. |
| [yamachig/Lawtext][lawtext] | Japanese statutes | TypeScript, MIT | Positional references ("the previous paragraph") as a named kind with a count. |
| [eregs/regulations-parser][eregs] | US regulations | Python, CC0 | Filling the levels a reference leaves out from the current provision; checking each target against the known list. |
| [unitedstates/citation][uscite] | US Code citations | JavaScript, CC0 | A simple layout of pattern, fields and processor that fits a no-build setup. |

- Nothing was found for Spanish-language legislation or for Puerto Rico.
- **What none of them does well,** and the spec requires: reporting a reference whose target does not exist; flagging a reference left stale by a renumbering; resolving a number that names a group of provisions; expanding a range of decimal numbers.
- **Taken into the spec:** ranges expanded against the Library's own list of provisions; each named provision keeping its own place in the text; positional references; phrases that point back listed and not linked; a missing inciso resolved to its provision with a flag; example phrases on each pattern that are also its tests.
- The Judiciary's 2023 rules of citation write "LPRA sec." without periods or "§", so patterns accept both styles.

## 10. Counts from the two Spanish texts

From rough patterns over the extracted text. Treat as estimates.

| | Rules | LPAU |
|---|---|---|
| "de esta regla" / "de esta Sección" | 21 | 9 |
| "de este inciso" | 2 | 0 |
| "de esta Ley" (the whole act) | | 60 |
| Positional ("inciso anterior") | 1 | 0 |
| Pointing back ("de dicha regla") | 0 | 1 |
| Ranges with decimal numbers | 0 | 3: "2.1 a 2.12", "2.1 a la 2.8", "2.9 a 2.12" |
| Names the other body of law | 0 | 2: Sección 3.8(b), the Rules as a whole; Sección 3.21, "la Regla 44 de Procedimiento Civil" |
| Names a body of law not held | Reglas de Evidencia 4, Ley Hipotecaria 1 | Not counted |

A reference can break across two lines in the PDF's text, as "la Regla" and "44 de Procedimiento Civil" do.

## 11. The lawyer's computer

- tesseract is installed with English language data only. Spanish data must be added before OCR can draft a Spanish law.
- The poppler tools (`pdftotext`, `pdftoppm`) are present.

## 12. Not verified

- **Ley 94-2026.** A secondary source describes it as touching "Regla 55" and adding Regla 55.7. The spec lists only the new 55.7. The law has not been read.
- **OGP's site** could not be reached, so its current files were not read directly.
- **OGP's terms** for reuse of its compilations were not checked.
- **Supreme Court resolutions** amending the Rules after 2023 were not searched for.
- **Laws signed after 13 November 2026** may not be indexed yet.

[rpc-en]: https://poderjudicial.pr/Documentos/Leyes-Reglamentos/English/Rules-of-Civil-Procedure-as-amended.pdf
[pj-en]: https://poderjudicial.pr/eng/community-services/laws-and-regulations/
[lexis-store]: https://store.lexisnexis.com/products/laws-of-puerto-rico-annotated-english-edition-skuSKU7671/details
[lexis-free]: https://www.lexisnexis.com/hottopics/lawsofpuertorico/
[cc2020]: https://cms.estado.pr.gov/sites/default/files/2022-06/55-2020.pdf
[tspr143]: https://dts.poderjudicial.pr/ts/2009/2009tspr143.pdf
[lpau-es-mirror]: https://docs.pr.gov/files/JRT/LeyesReglamentos/Leyes/38-2017.pdf
[lpau-en-archive]: https://web.archive.org/web/20260521211631/https://bvirtualogp.pr.gov/ogp/Bvirtual/leyesreferencia/PDF/2-ingles/38-2017.pdf
[sutra-leyes]: https://sutra.oslpr.org/prontuarios/leyes-aprobadas
[sutra-38]: https://sutra.oslpr.org/prontuarios/leyes-aprobadas/123247
[pc248]: https://sutra.oslpr.org/medidas/153128
[ps58]: https://sutra.oslpr.org/medidas/152448
[ps290]: https://sutra.oslpr.org/medidas/153497
[pc1080]: https://sutra.oslpr.org/medidas/160116
[osl-trad]: https://www.oslpr.org/traduccion-de-leyes-de-puerto-rico
[a38]: https://sutra.oslpr.org/SutraFilesGen/123247/A-38-2017.pdf
[oai-cl]: https://openai.com/business/plugins/courtlistener/
[oai-plugins]: https://learn.chatgpt.com/docs/plugins
[oai-mcp]: https://learn.chatgpt.com/docs/extend/mcp?surface=cli
[flp-mcp]: https://wiki.free.law/c/courtlistener/help/api/mcp/model-context-protocol-mcp-server-for-agentic-access
[cl-mcp]: https://mcp.courtlistener.com/
[cl-mcp-src]: https://github.com/freelawproject/courtlistener-mcp
[eve]: https://vercel.com/eve
[gbrain]: https://github.com/garrytan/gbrain
[indigo]: https://github.com/laws-africa/indigo
[tisseuse]: https://www.npmjs.com/package/@tricoteuses/tisseuse
[lawtext]: https://github.com/yamachig/Lawtext
[eregs]: https://github.com/eregs/regulations-parser
[uscite]: https://github.com/unitedstates/citation
