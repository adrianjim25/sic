# Fact-check: Gemini assessment of a PR legal research tool

Checked 2026-11-26 against `docs/brainstorm/2026-11-26-gemini-assessment.md`.

**How to read this.** "Read" means I extracted the PDF text myself (Rules, Civil Code, the opinions). HTML pages were read through a fetch tool that returns a model-written summary, so re-check any wording you plan to quote from them. "Search only" means a search result, page not opened. "Inference" is my own reasoning, not something a source says.

## 1. What would change the build or embarrass you

1. **Regla 47 does not cite Regla 52.2. It cites no other rule at all.** The brief's central demo moment ("Hover over 'Regla 52.2' inline") has nothing to hover over. 47 says only that the motion interrupts "los términos para recurrir en alzada para todas las partes". The links to 47 are all inbound: from 42.3, 52.2 and 68.2. ([Rules PDF][rpc])
2. **There is no "Regla 6.3(b)" for prescription** (the brief uses it twice). 6.3 lists defenses by letter in one paragraph: (b) is "aceptación como finiquito"; prescription is **(q)**, "prescripción adquisitiva o extintiva". ([Rules PDF][rpc])
3. **The Civil Code example is wrong in two ways.**
   - Art. 1814 does not say the new, *shorter* term applies after interruption. It says: "si el término queda interrumpido después de la entrada en vigor de este Código, su duración será la determinada en este." The new term can be longer.
   - A 2019-2020 *fee-collection* claim is not a 15-year claim. The very case the brief cites, [KLAN202400205][klan], applied the **3-year** term of Art. 1867 of the 1930 Code and held the suit prescribed. The appellant was the one arguing for the *longer* 4-year term.
4. **A citation graph cannot surface Art. 1814 from Art. 1203.** Neither article mentions the other. That link, and Regla 68.1 in the brief's `get_rule_with_dependencies("47")` result (68.1 has no citation link to or from 47), must be curated by hand. Plan for two kinds of edges: extracted citations and your own "also read" links. (Inference from the text.)
5. **The official Rules PDF is stale: "hasta marzo de 2023".** Later amendments I found go well beyond Ley 178-2026, including a renumbering of Rules 57.5-57.7 (section 2). A "verbatim law in force" claim built on this PDF alone would be false.
6. **The demo prompt contains legal errors** (section 3). "Notice served by opposing counsel on Nov 20" does not start any of these terms.
7. **"Nobody offers this over MCP" is not safe to say.** CourtListener has an [official MCP server][flpmcp]. A [Puerto Rico statutes MCP][pipeworx] already serves the 2020 Civil Code in Spanish, and a [PR Supreme Court MCP][erica] searches and verifies TSPR opinions. Neither PR server was tested by me, and neither listing mentions the Rules of Civil Procedure.
8. **"Inbound backlinks that Westlaw, Lexis and Microjuris don't show" is contradicted for Microjuris.** Its guide describes "¿Dónde es citado?" on L.P.R.A. sections: a list of places where that section is cited ([guide][mjguide]). Microjuris also has an AI assistant in beta, MJChat ([2026 guide][mj2026]).
9. **The CourtListener API figures are wrong.** Documented authenticated limits are **5/minute, 50/hour, 125/day** ([API docs][clapi]), not about 5,000/day. My anonymous search call returned HTTP 401. A live agent loop can hit 5/minute.

## 2. The official Rules PDF

[https://poderjudicial.pr/Documentos/SecretariadoConf/Reglas-de-Proc-Civil.pdf][rpc]

| Question | Finding |
|---|---|
| Exists? | Yes. 126 pages, 2.1 MB, file dated 2023-03-21. It is the only Rules document linked from the [Judiciary's laws page](https://poderjudicial.pr/leyes-y-reglamentos-de-la-rama-judicial/). |
| Current through | Cover footnote: updated by the Secretariado, "contiene las enmiendas aprobadas por vía estatutaria hasta marzo de 2023". |
| How many rules | Whole numbers run 1-74. Counting sub-rules, **334** rule entries. "About 73 rules" badly understates the QA work. |
| Text layer | Good. No OCR needed, no end-of-line hyphenation seen. |
| Running headers | "Reglas de Procedimiento Civil de Puerto Rico" plus a page number on body pages; rules break across pages. Easy to strip. |
| Footnotes | Essentially one (the cover). **No per-rule amendment history.** |
| Nesting | (a), (1), (i) levels show only as indentation in `pdftotext -layout`; plain mode loses it. "(i)" is ambiguous between letter and roman numeral. |
| Traps | The table of contents omits Regla 20.6, which is in the body. Inline references such as "Regla 45..." can start a line, so the brief's split-by-regex on `Regla \d+` will create false rules. Justified text leaves double spaces. |

**Amendments after March 2023 that I found** (LexJuris yearly menus for 2023-2026 and law pages; not an exhaustive legislative search):

| Law | Approved | Change |
|---|---|---|
| [132-2025](https://www.lexjuris.com/lexlex/Leyes2025/lexl2025132.htm) | 2025-11-25 | **New Regla 57.5**; old 57.5-57.7 become 57.6-57.8. The PDF's 52.3(c) still says "Regla 57.7" (inference: check whether that reference is now off by one). |
| [22-2026](https://www.lexjuris.com/lexlex/Leyes2026/lexl2026022.htm) | 2026-02-15 | Regla 9.3 |
| [94-2026](https://www.lexjuris.com/lexlex/Leyes2026/lexl2026094.htm) | 2026-05-27 | New Regla 55.7 |
| [172-2026](https://www.lexjuris.com/lexlex/Leyes2026/lexl2026172.htm) | 2026-08-06 | Regla 23.1(c)(1): expert drafts and attorney-expert communications |
| [178-2026](https://www.lexjuris.com/lexlex/Leyes2026/lexl2026178.htm) | 2026-08-13 | Reglas 25.2 and 40.6 (interstate depositions). **The brief is right about this one.** Effective on approval. |

A bill amending Regla 40.2 appears in a [2025 Senate list](https://www.senado.pr.gov/document_vault/leyes_aprobadas/27-octubre-2025---ICamara.pdf) (search only). I could not verify whether it became law. [Ley 44-2023](https://www.lexjuris.com/lexlex/Leyes2023/lexl2023044.htm) is dated 2023-03-03, inside the PDF's stated range.

**A newer official source may exist.** OGP publishes its own compilation at `https://bvirtualogp.pr.gov/ogp/Bvirtual/leyesreferencia/PDF/Justicia/RPCI.pdf`. The connection was refused, so I do not know its revision date or size. **Open this first.**

## 3. The rules, the two examples and the demo prompt

### What the cited provisions say

All rule text is from the [March 2023 PDF][rpc]. None of the rules below appears in the later amendments I found.

| Provision | What it says | Brief's use |
|---|---|---|
| 4.3(c) | 120 days from filing of the complaint, or from issuance of the summons by publication. If the clerk does not issue summonses the same day, equal additional time on a timely request. Dismissal without prejudice; a second one is on the merits. | Right, but "unextendable" omits the clerk-delay provision. |
| 6.3 | Affirmative defenses, waived unless pleaded "en forma clara, expresa y específica", with a discovery exception. | **Wrong subsection** (it is (q)). |
| 10.2 | Six grounds. A 10.2(5) motion with outside material becomes summary judgment under Regla 36. | Right. |
| 36 | 36.3(b): opposition due **20 days** from notice. | Demo says "you have 15 days" for an SJ opposition. **Wrong.** |
| 39.1 | Voluntary dismissal by notice before answer or SJ motion, by stipulation, or by order. | Right. |
| 43.1 | 15 days from archiving of notice of judgment. Additional findings, reconsideration and new trial **"deberán presentarse en un solo escrito"**. Notice within the same 15 days, strict compliance. | **Single-filing rule omitted.** |
| 47 | Orders/resolutions: 15 days, **"cumplimiento estricto"**. Judgments: 15 days, **"jurisdiccional"**. A motion lacking the required specificity is denied and does **not** interrupt. Simultaneous notice, strict compliance. Interrupts for all parties. | Partly. The jurisdictional/strict split and the specificity condition are missing. |
| 49.2 | Reasonable time, never more than **six months** from *registration* of judgment. Does not affect finality or suspend effects. | Right that it does not toll. |
| 52.2(a) | Appeal: 30 days, jurisdictional, from archiving of notice. | Right only when no government party. |
| 52.2(c) | **60 days** when the ELA, a municipality, their officials or non-public-corporation instrumentalities are parties. Terms run from mail deposit if that differs from the archive date. | **Omitted entirely.** |
| 52.2(e), (g), (h) | (e): 43.1, 47, 48 (and reconsideration in the Court of Appeals) interrupt appeal; for 48 the text refers to orders *denying* new trial. (g): certiorari to the Court of Appeals is interrupted per Regla 47. (h): benefits all parties. | Right. |
| 68.1 | Exclude the trigger day; roll weekends and legal holidays forward; exclude intermediate ones only if the term is under 7 days. | Cited, content not stated. |
| 68.2 | Courts cannot extend or shorten 43.1, 44.1, 47, 48.2, 48.4, 49.2, 52.2, "salvo lo dispuesto en éstas". | The seven rules are right. 68.2 says **non-extendable, not "jurisdictional"**; 52.2(b) itself allows an extension of the certiorari term in special circumstances. The proposed "Non-extendable / Jurisdictional" badge is wrong. |
| Art. 1203 | "Las acciones personales de todo tipo prescriben a los cuatro (4) años, salvo cuando la ley fija un plazo distinto." | Right. The old general term was 15 years (Art. 1864, as stated in [KLAN202400425][k425]). |
| Art. 1204 | 1 year extracontractual and possession; 2 disciplinary; 20 mortgage; 30 real actions on immovables. | Partly: more than "1-year tort". |
| Art. 1814 | Running terms keep the old duration; if interrupted after the Code took effect, the new Code sets the duration. | Number right, effect misstated. |

Civil Code text read from an [OGP compilation revised 2022-05-02][cc] on another government site. It says it is not an official compilation. It includes only Ley 19-2021 as an amendment.

**Other Civil Code problems.**
- The prescription title starts at **Art. 1189**, not 1188 (1188 is on novation). The chapter is 1189-1205; caducidad follows at 1206.
- [Ley 130-2026](https://www.lexjuris.com/lexlex/Leyes2026/lexl2026130.htm) (2026-07-15) rewrote **Art. 1198(a)** on suspension of prescription. It falls inside the proposed stretch slice and is not in the 2022 copy.
- Example 2 omits Art. 1812 (acts and contracts under prior law), Art. 1813 (the Code does not apply to contracts being performed when it took effect), Art. 1815 (extracontractual liability follows the law at the time of the act), and Art. 1867's special 3-year terms.
- The Code does have 1,820 articles.

### The demo prompt

> "Opposing counsel just served notice of judgment on Nov 20..."

- **Wrong trigger.** The Secretary notifies judgments and archives the notice ([Regla 46][rpc]). Terms under 43.1, 47, 48.2 and 52.2(a) run from that archiving, or from mail deposit if different. A correct agent should refuse to compute and ask for that date.
- **If the archive-and-notice date were Friday, Nov 20** (inference; assumes no legal holiday, closure or extending resolution):
  - Reconsideration, additional findings, new trial: day 15 is Saturday Dec 5, so **Monday Dec 7**.
  - Appeal, absent interruption: day 30 is Sunday Dec 20, so **Monday Dec 21**.
  - With a government party under 52.2(c): **Jan 19, 2027**.
  - The 3 extra mail days of Regla 68.3 do **not** apply to these terms.
- **Is it a final judgment?** A *partial* judgment is final only with the express findings and order of Regla 42.3. Otherwise it is a resolution: reconsideration is strict compliance, and review is by certiorari, limited by 52.1. The demo's "partial/final adverse judgment" glosses over this.
- **"10 extra days to prepare a Rule 49.2 motion."** The premise is confused. The court cannot extend 49.2, but the client has up to six months (subject to "razonable"), so no extension is needed for a Dec preparation window. The real warning: waiting on 49.2 does not protect reconsideration or appeal.
- **Missing from the expected answer:** one single filing (43.1), the specificity condition (47), and the government-party check.

### Example 1

"Today's workflow" says Regla 47 "references appellate tolling" and the proposed one resolves 47's "outbound links (Regla 52.2)". The first is true in substance, the second false: there is no citation to resolve.

**Cross-reference density** is lower than "extreme". My rough regex found outbound "Regla N" citations in **110 of 334** entries, about 200 links. It misses forms like "la regla anterior", so treat it as an estimate. The brief's other examples are right: 10.2 → 36, 4.3 → 4.6, 68.2 → seven rules.

## 4. Cases and Rule 1.19

- **In re Irizarry Centeno, [2026 TSPR 41][t41]** (April 21, 2026, AB-2025-0232). Real. A motion to dismiss with nonexistent quotations. Outcome: **admonition (apercibimiento) and the complaint archived**, not suspension. Decided under Canons 18, 35 and 38 of the old Ethics Code (and Regla 9.1), because the conduct predated the new rules. The lawyers attributed the errors to general internet sources. The Court warned the profession of the duty to validate content generated by technological tools. A concurrence says it is the first time the Court faced the issue.
- **"Rule 1.19"** is Regla 1.19 of the **Reglas de Conducta Profesional** (not Civil Procedure), effective Jan 1, 2026. The opinion quotes it as the duty of technological competence and diligence but did not apply it to these facts.
- **Not in the brief:** [Velázquez Feliciano, 2026 TSPR 110][t110] (Oct 28, 2026) imposed $500 sanctions on each of two self-represented litigants for filings with falsely attributed citations. Use it in your closer.
- **Ross Valedón, [2024 TSPR 10][t10]** (Feb 7, 2024, CC-2023-0257). Real, and the holding is stated correctly: a plaintiff who missed the 120 days cannot avoid 4.3(c) by voluntary dismissal. Incomplete: the plaintiff **won**, because the second suit was not prescribed (the term restarts when the first judgment becomes final). There was a concurrence and a dissent.
- **[KLAN202400205][klan]** (April 11, 2024, Martínez Romero v. Chico Peña). Real; see section 1. It is one panel judgment, which does not show the issue is "actively litigated".

## 5. CourtListener

| Claim | Verdict | Finding |
|---|---|---|
| `pr` has TSPR current through 2026 | Confirmed (for the TSPR reporter) | [2026 list](https://www.courtlistener.com/c/tspr/2026/?page=2) reaches **2026 TSPR 118, filed Nov 25, 2026**, matching the [Judiciary's latest](https://poderjudicial.pr/tribunal-supremo/decisiones-del-tribunal-supremo/decisiones-del-tribunal-supremo-2026/). 41 and 110 are listed. TSPR 57 was missing from page 1. |
| Cited cases are there | Confirmed for three | Irizarry Centeno ([2026 list](https://www.courtlistener.com/c/tspr/2026/)), Ross Valedón ([2024 list](https://www.courtlistener.com/c/tspr/2024/)), KLAN202400205 ([opinion 9510117](https://www.courtlistener.com/opinion/9510117/martinez-romero-americo-v-chico-pena-aida-luz/), search only). |
| Counts: `prapp` 10,528+, `prb` 1,512+, `ca1` 44,734+; `prapp` 1988-2026; CAP *P.R. Dec.* history | Could not verify | Search pages returned 403 and the search API 401. I did not try to get around either. |
| Court IDs | Partly | [Jurisdictions page](https://www.courtlistener.com/help/api/jurisdictions/) shows `prd`, `prb`, `ca1`. I did not reach the `pr`/`prapp` rows. Recent Court of Appeals items do appear in search. |
| ~100/day anonymous, ~5,000/day with token | **Wrong** (token figure) | [5/min, 50/hr, 125/day][clapi] by default; more with membership or agreement. No anonymous figure stated. |
| No citator or negative treatment | Partly | It has a citation network (cites and cited-by) per its [MCP docs][flpmcp]. I found no treatment flags. Coverage of PR citing links: could not verify. |
| Latency of several seconds; noisy Spanish queries | Could not verify | Not testable without access. |
| Build your own `find_pr_cases` wrapper | Reconsider | [Official MCP][flpmcp] at `https://mcp.courtlistener.com/`, OAuth with a free account, works with Claude Code. Rate limits still apply (inference). |

## 6. Competing tools

| Tool | Found | Not found / not verified |
|---|---|---|
| Microjuris | L.P.R.A., TSPR and Appeals decisions; "¿Dónde es citado?"; MJChat (beta) with links to sources; "Pregúntame", which locates references in the open document ([2026 guide][mj2026]). [Classic page](https://clasico.microjuris.com/buscador/): Esencial $75, Superior $95, Premium $125 per user/month. | MCP or public API: **not found**. Inline cross-reference panel: not found. The brief's "~$105 Superior": could not verify (a search summary showed $85/$105/$135, columns unclear). "Flat browsing": not testable without a login. |
| LexJuris | Members-only annotated and consolidated texts. | Prices and features not verified (membership page connection reset). MCP/API: not found. |
| Westlaw | Thomson Reuters announced an [MCP integration between Claude and CoCounsel Legal](https://www.thomsonreuters.com/en/press-releases/2026/may/thomson-reuters-and-anthropic-expand-partnership-to-connect-claude-with-cocounsel-legal) (May 12, 2026). KeyCite guides describe citing references for statutes (search only; Puerto Rico not named). | So "closed ecosystem" is too strong. Whether the integration reaches PR material: could not verify. |
| Lexis | [Claude legal plugins inside Lexis+ with Protégé](https://www.lexisnexis.com/news/en/lexisnexis-expands-lexis-with-protege-by-integrating-anthropics-claude-legal-plugin-suite) (search only). | Public MCP server for outside agents: not found. PR features: not checked. |
| vLex / Vincent | PR coverage including Supreme and Appeals courts (search only, old page). | Official MCP: not found (a third-party one exists). Current PR coverage: could not verify (403). |
| Free rule sites **the brief missed** | [rulesofcivilprocedure.com/pr](https://rulesofcivilprocedure.com/pr/rule-47/): bilingual rules, "Related rules", deadline calculator, current through March 2023. [courtrules.net](https://www.courtrules.net/puerto_rico): Spanish text with cross-references (lists 278 rules, count not reconciled). | Neither page summary showed "cited by" backlinks or MCP. |

Searches behind the "not found" entries: Microjuris with MCP/API/IA/Claude; "Puerto Rico legal MCP server leyes jurisprudencia"; the two PR MCP listings by name; GitHub for Reglas de Procedimiento Civil with MCP/JSON/graph (no repository found for the civil rules); LexisNexis and vLex with MCP. This is not proof of absence.

## 7. Lex-Ray, repo, MCP, reuse terms

| Claim | Verdict | Source says |
|---|---|---|
| Launched by Simmons & Simmons, Nov 25, 2026 | Confirmed | [Artificial Lawyer](https://www.artificiallawyer.com/2026/11/25/simmons-simmons-launches-lex-ray-legislation-tool/) |
| £50/seat/month, 30-day trial, free for students | Confirmed, incomplete | [Pricing](https://lexray.law/pricing): also a **free tier** (text, permalinks, highlighted terms) and £500/year. MCP and cross-reference navigation are paid. Students-free is from Artificial Lawyer. |
| Verbatim spine, definitions, cross-refs, versions, Floodlight Bar, `#a10`, `d:term` | Confirmed | [lexray.law](https://lexray.law), [About](https://lexray.law/about), [AI transparency](https://lexray.law/ai-transparency) |
| MCP with `get_article` | Confirmed (name); signature not checked | [llms.txt](https://lexray.law/llms.txt) |
| Works "at scale" in EU and UK | Partly | Home page lists a short set: eight EU instruments, the FCA Handbook, Companies Act 2006. |
| PR has no structured official feed or version history | Partly | None found. But OGP does keep at least some prior versions of laws (search only), and [SUTRA](https://sutra.oslpr.org) tracks legislation. |
| English Rules PDF omits 2016-2023 amendments and Ley 178-2026 | Partly | [It](https://poderjudicial.pr/Documentos/Leyes-Reglamentos/English/Rules-of-Civil-Procedure-as-amended.pdf) names Laws 96-2016, 174-2018, 240-2018, 16-2020, 54-2021 and 44-2023 as untranslated. It does include 120-2017 and does not mention 178-2026. |
| `lexifina/puerto-rico-law` | Confirmed it exists | [Repo](https://github.com/lexifina/puerto-rico-law): one file per provision from OGP PDFs, includes the 2020 Civil Code, **no Rules of Civil Procedure**, only current compilations (no real history). README: OGP states no license; tooling MIT. |
| Claude Code and Codex CLI support MCP | Confirmed | [Claude Code](https://code.claude.com/docs/en/mcp), [Codex](https://learn.chatgpt.com/docs/extend/mcp.md): both stdio and HTTP. |
| Official text is freely reusable | **Needs your judgment** | See below. |

**Reuse terms.** The [Judiciary portal terms](https://poderjudicial.pr/politicas-de-privacidad/) (page summary) claim the portal's intellectual property, allow copying and storage "exclusivamente para su uso personal o privado", prohibit altering content and any commercialization, and require attribution. The brief mentions none of this. In [Georgia v. Public.Resource.Org](https://www.supremecourt.gov/opinions/19pdf/18-1150_7m58.pdf) (2020; syllabus read) officials with lawmaking power cannot be authors of their official work. My inference: that likely covers rule text and opinions whatever the portal says, but it does not automatically cover a compiler's formatting or privately authored annotations. Settle this before publishing or selling a derived corpus. I found no PR-specific authority. The advice to avoid LPRA annotations and Microjuris/LexJuris material is sensible.

## 8. Suggested changes to the plan (my inference)

1. Get the OGP compilation. Otherwise patch the March 2023 text with the five later laws and show a per-rule "amended by / as of" label.
2. Demo a real inbound catch: open 47 and show **52.2 and 68.2 pointing to it**. Or open 43.1 and surface the single-filing rule.
3. Add hand-curated "also read" links, labelled as yours, separate from extracted citations.
4. Make the agent's best moment a refusal: "Nov 20 is not the trigger. What date was the notice archived and mailed? Is a government entity a party?"
5. Drop the Civil Code stretch slice unless you can verify post-2022 amendments.
6. Pitch the verified, current, curated procedural corpus and your trap-map, not "first PR law over MCP".

## 9. Not opened or not verified

| Item | Problem |
|---|---|
| `bvirtualogp.pr.gov/.../Justicia/RPCI.pdf` and `.../55-2020.pdf` | Connection refused; sizes unknown |
| CourtListener search API and search pages | 401 and 403 |
| `suscripcion.microjuris.com` | TLS handshake failure |
| `pr.microjuris.com/precios` and `/productos/buscador` | No readable text |
| `lexjuris.net/lexnet_info/membresias_detalles.aspx` | Connection reset |
| `vlex.com/coverage/puerto-rico` | 403 |
| `copyright.lib.harvard.edu/states/puerto_rico/` | Host did not resolve |
| Brief's `lexjuris.net/.../membresias.aspx` and `law.vlex.com/vincent-demo` links | Not tried |
| "LPRA is commercially published", Westlaw/Lexis pricing and click-through behavior | Not checked |
| Broader market demand, 10-day build estimates, line-of-code estimates | Opinion; not checkable |

Also not checked: case law interpreting any rule beyond the opinions named above. In particular, nothing here addresses how courts treat "cumplimiento estricto" or the use of 49.2 in place of appeal.

[rpc]: https://poderjudicial.pr/Documentos/SecretariadoConf/Reglas-de-Proc-Civil.pdf
[cc]: https://cms.estado.pr.gov/sites/default/files/2022-06/55-2020.pdf
[klan]: https://dts.poderjudicial.pr/ta/2024/KLAN202400205-11042024.PDF
[k425]: https://dts.poderjudicial.pr/ta/2024/KLAN202400425-31052024.PDF
[t41]: https://dts.poderjudicial.pr/ts/2026/2026tspr41.pdf
[t10]: https://dts.poderjudicial.pr/ts/2024/2024tspr10.pdf
[t110]: https://dts.poderjudicial.pr/ts/2026/2026tspr110.pdf
[clapi]: https://wiki.free.law/c/courtlistener/help/api/rest/v4/overview
[flpmcp]: https://wiki.free.law/c/courtlistener/help/api/mcp/model-context-protocol-mcp-server-for-agentic-access
[pipeworx]: https://glama.ai/mcp/servers/pipeworx-io/mcp-puerto-rico-code
[erica]: https://github.com/ericalopezfebo/mcp-puerto-rico-investigacion-juridica
[mjguide]: https://aldia.microjuris.com/guia-de-investigacion-microjuris-com/
[mj2026]: https://aldia.microjuris.com/guia-de-uso-de-microjuris/
