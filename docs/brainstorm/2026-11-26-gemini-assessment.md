# Conversation Export: Lex-Ray-Inspired Puerto Rico Litigation Tool

- **Model:** Neon Gemini
- **Date:** November 26, 2026
- **Context:** Legal Quants Residency Cohort 4 — Demo Day (December 6, 2026)

---

## User

I’m a solo civil litigator in Puerto Rico and a member of Legal Quants Residency Cohort 4. I need to build something I can demo on December 6, 2026. I’m considering a tool inspired by Lex-Ray, and I want your candid assessment of whether this is the right project and what I should build for the demo.

Start by researching Lex-Ray. Here are two starting points:

- https://lexray.law
- https://www.artificiallawyer.com/2026/11/25/simmons-simmons-launches-lex-ray-legislation-tool/

What interests me about Lex-Ray is the way it makes legislation easier to navigate. I want to see how provisions relate to one another, where a term is defined, and what other provisions I need to read to understand the one in front of me. I also want to explore a workflow where the same material is usable by the agents I already work with, especially Claude Code and Codex. For example, an agent helping me research an issue or draft a motion should be able to retrieve the relevant provisions, follow their cross-references, and show me the source text it relied on.

One idea is a user-curated library. I could start with Puerto Rico’s Rules of Civil Procedure, the Civil Code, or another body of law relevant to my practice. Longer term, a lawyer in another jurisdiction could bring their own materials. I’ve considered MCP as the bridge to Claude Code and Codex, and CourtListener as a possible source for related case law. Treat these as ideas to evaluate. Another thing Im thinking is a workplace design for lawyers to regulary I regularly interact with the statutes and other case law corpus. Currently, for example, Westlaw and Lexis are just plain statutes, and it's difficult to work with them regularly since you have to look for the statute, look for the specific provision. It's not tailored for fast workflows and working with it easy when in a job. Their face and other features should work in this platform synchronously so that the lawyer is pleased to work in that platform for real legal. If I can demonstrate the same value with a curated set of documents, a simpler agent integration, or a smaller corpus, tell me what you’d choose and why.

I’d like you to answer three questions:

1. **Is there a real problem worth solving?** Identify specific points in Puerto Rico litigation where this would save a solo practitioner time or help catch something easy to miss. Walk through one or two realistic examples and compare the proposed workflow with how a lawyer would handle the same task today. Look into the tools and sources Puerto Rico lawyers can already use. Distinguish what the evidence supports from what you infer, and tell me separately whether this looks useful for my own practice and whether there’s evidence of broader demand.
2. **What would you build for December 6?** Recommend one workflow I can demo end to end. Pick the initial legal materials, describe what I’d do on screen and what the agent would do, and explain what would make the demo convincing to a practicing lawyer. Use your judgment about which features deserve to be in V1. If you recommend MCP or CourtListener, explain what each adds to the demo and verify that the relevant CourtListener coverage is sufficient for the workflow you propose. Flag any source or document-processing limitations that materially affect feasibility.
3. **Should I pursue it?** Give me a clear recommendation. If the idea is promising but too broad, tell me what you’d cut. If a narrower project would deliver more value or make for a stronger demo, describe that version.

Cite the sources that materially inform your assessment. Keep the response practical and focused on deciding what to build. I’m looking for an informed recommendation and a demo I can picture, with enough technical detail to judge feasibility.

---

## Assistant (Neon Gemini)

**Short verdict:** Yes, pursue the core idea—a **deterministic Puerto Rico statutory graph + MCP server + fast reading view** inspired by Lex-Ray—but **cut the "user-curated universal library" and the "all-in-one Westlaw/Lexis workplace replacement" before December 6.**

You have **10 days** (November 26 to December 6, 2026). Trying to build a general-purpose statutory ingestion engine *and* a full litigation workspace in 10 days will leave you demoing fragile PDF parsing and half-baked UI. Building a **surgical, verified V1 on one compact, high-stakes Puerto Rico corpus—the *Reglas de Procedimiento Civil de Puerto Rico* (2009, as amended)—wired synchronously into a keyboard-fast reader and your Claude Code / Codex MCP workflow** is both technically achievable and genuinely impressive to practicing lawyers.

---

### What Lex-Ray Actually Is (and the Hidden Premise You Must Account For)

Simmons & Simmons launched **Lex-Ray** on November 25, 2026 (`lexray.law`; *Artificial Lawyer*, Nov. 25, 2026) at £50/seat/month (free 30-day trial, free for law students). Its design rests on three pillars:

1. **Verbatim spine, additive structure:** The official statutory words are never AI-generated or paraphrased. Lex-Ray parses official texts into stable addresses and layers resolved inline definitions, cross-act definitions, clickable cross-references, version diffs, and commencement/application dates on top.
2. **Dense, keyboard-first reading UI:** Instant cached loading, keyboard jumps (`#a10`), definition filtering (`d:term`), and a **"Floodlight Bar"** that automatically surfaces every defined term used in the currently focused provision without leaving the page.
3. **Same ground truth for humans and AI agents over MCP:** Agents call deterministic tools (e.g., `get_article("gdpr", "22")`) and receive the enacted text *with definitions and references already resolved*, rather than reconstructing law probabilistically from model weights.

> **The critical structural difference:** Lex-Ray works at scale in the EU and UK because **EUR-Lex** (CELEX/ELI HTML & XML) and **legislation.gov.uk** (URI-addressed XML with point-in-time consolidation) provide official, machine-structured feeds. **Puerto Rico has no equivalent.** Official free consolidations live as flat PDFs with no version history, while the annotated statutory code (*Leyes de Puerto Rico Anotadas*, LPRA) is commercially published. That single fact shapes every scoping decision below.

---

### 1. Is There a Real Problem Worth Solving?

**Yes—specifically around cross-reference blindness and ungrounded AI drafting in Puerto Rico civil litigation.** However, you need to separate what the evidence actually shows from what is inferred, and separate *value for your own practice* from *evidence of a commercial market*.

#### What Puerto Rico Lawyers Use Today (and Where It Breaks Down)

| Tool / Source | What It Gives a PR Litigator | Where It Fails Your Workflow |
|---|---|---|
| **Microjuris** (`pr.microjuris.com`, ~$105/mo Plan Superior) | Updated LPRA, PR laws, TSPR & TA opinions, "¿Dónde es citado?" citator, AI-assisted search. | Flat document/section browsing; no bidirectional cross-reference graph, no inline dependency panel, and **no MCP/API bridge** into Claude Code or Codex. |
| **Westlaw / LexisNexis PR** | Commercial LPRA with editorial annotations, KeyCite / Shepard's, federal + PR case law. | Expensive for solos; slow section-by-section click-through; closed ecosystems that actively restrict scraping/programmatic agent access. |
| **LexJuris** (`lexjuris.com` / `.net`) | Broad paid archive of consolidated PR statutes and TSPR/TA opinions. | Dated HTML navigation; manual jumping across links; no structured API/MCP layer. |
| **vLex / Vincent AI** (`law.vlex.com`) | Includes Puerto Rico content plus an integrated multimodal legal AI assistant. | Walled garden—you work inside Vincent's UI rather than feeding structured statutory ground truth into your own local Claude Code/Codex workflows. |
| **Official Free Sources** (`poderjudicial.pr`, `bvirtualogp.pr.gov`) | Authoritative Spanish PDFs of the *Reglas de Procedimiento Civil* (Secretariado) and *Código Civil 2020* / major laws (OGP), plus TSPR/TA opinion PDFs (`dts.poderjudicial.pr`). | Flat PDFs (Ctrl+F only), **no version history**, explicit disclaimers that OGP consolidations are unofficial, and lagging translations (the Rama Judicial English Rules PDF explicitly omits amendments from 2016–2023+ and recent laws like Ley 178-2026). |

#### Two Realistic Puerto Rico Litigation Workflows: Today vs. Proposed

##### Example 1: Post-Judgment Motions & Appellate Tolling (*Reglas de Procedimiento Civil*)
You receive an adverse *Sentencia* from the Tribunal de Primera Instancia (TPI) and need to decide whether to file a motion under **Regla 47** (*Reconsideración*), **Regla 43.1** (*Determinaciones adicionales*), or **Regla 49.2** (*Relevo de sentencia*), while protecting your client's 30-day jurisdictional window to appeal under **Regla 52.2(a)**.

* **Today's workflow:** You open Regla 47 in Microjuris or the 130-page Rama Judicial PDF. Regla 47 mentions the 15-day filing term and simultaneous notification (strict compliance), and references appellate tolling—so you open a second tab for **Regla 52.2(e)** and **(g)** to verify which motions actually toll appeals vs. *certiorari* and check **Regla 52.2(h)** (tolling benefits all parties). Then you remember to open a third tab for **Regla 68.2** to verify which terms are jurisdictional and non-extendable (*Reglas 43.1, 44.1, 47, 48.2, 48.4, 49.2, y 52.2*)—and verify that **Regla 49.2 does *not* toll Regla 52.2**, unlike Reglas 43.1, 47, and 48. If you use Claude Code or Codex to draft the motion or build a post-judgment timeline, you manually copy-paste each rule into the prompt—or risk the model conflating PR's 2009 Rules with the 1979 Rules or Federal Rules of Civil Procedure.
* **Proposed workflow:** You press `#47` in your reader (or prompt Claude Code on your matter folder). Instantly, the system resolves **outbound links** (Regla 52.2) *and* **inbound backlinks**—surfacing **Regla 68.2** (flagging that Regla 47's 15-day term cannot be extended) and **Regla 52.2(e)/(g)/(h)** in a single side rail. When Claude Code drafts the motion or deadline memo over MCP, it calls `get_rule_with_dependencies("47")`, receives the exact Spanish verbatim text of Rules 47, 52.2, 68.1, and 68.2 with provenance metadata, and cites/quotes every provision with zero hallucination.

##### Example 2: Prescription & Transitory Provision Trap (*Código Civil de Puerto Rico 2020*, Ley 55-2020)
You are evaluating a breach-of-contract or fee-collection claim arising from events in 2019–2020, preparing affirmative defenses under **Regla 6.3(b)** or a **Regla 10.2** motion to dismiss.

* **Today's workflow:** You look up **Art. 1203** of the 2020 Civil Code (personal actions shortened from 15 years under the 1930 Code to **4 years**) and **Art. 1204** (1-year tort/extra-contractual actions). Unless you already know to jump 600 articles forward to the *Disposiciones Transitorias* at the end of the Code, it is dangerously easy to miss **Art. 1814**: prescriptive periods already running on November 28, 2020 keep the 1930 Code's duration—*unless* interrupted after the 2020 Code took effect, in which case the new shorter duration applies (a trap actively litigated in the Tribunal de Apelaciones, e.g., `KLAN202400205`). Flat statute databases show Art. 1203 in isolation; nothing warns you that Art. 1814 modifies it.
* **Proposed workflow:** Because your graph tracks **inbound cross-references and thematic/statutory links**, opening Art. 1203 immediately surfaces Art. 1814 in the dependency rail—and any agent analyzing prescription via MCP automatically retrieves both the substantive term and the transitory rule.

*(A third high-stakes PR example: **Regla 4.3(c)**'s unextendable 120-day summons deadline colliding with **Regla 39.1** voluntary dismissal—where the PR Supreme Court in Ross Valedón v. Hospital Dr. Susoni, 2024 TSPR 10, held plaintiffs cannot use Regla 39.1 to circumvent Regla 4.3(c).)*

#### Evidence vs. Inference

* **Supported by direct evidence:**
  1. **Acute risk of ungrounded AI drafting in PR courts:** On April 21, 2026, the Supreme Court of Puerto Rico issued its first disciplinary opinion on AI-hallucinated citations and fabricated quotations in a motion to dismiss (*In re María V. Irizarry Centeno; Anissa M. Bonilla Irizarry*, **2026 TSPR 41**), pointing the bar to the new **Rule 1.19** duty of technological competence and diligence. Verbatim grounding is no longer a nice-to-have; it is an ethical compliance problem.
  2. **Structural gap in PR's statutory infrastructure:** Public PR statutory texts exist as non-versioned, flat PDFs (`poderjudicial.pr`, `bvirtualogp.pr.gov`, confirmed by the recent open-source `lexifina/puerto-rico-law` repository), and no major PR commercial database (Microjuris, LexJuris, Westlaw, Lexis) offers an open MCP server for solo litigators' Claude Code/Codex workflows.
  3. **Validated architectural pattern:** Simmons & Simmons' launch of Lex-Ray proves that top-tier legal practitioners view deterministic statutory graphs + MCP delivery as a distinct product category from generic LLM chat.
* **Inferred (not yet proven by market data):**
  1. **Your own practice utility (High confidence):** Because you *already* use Claude Code and Codex in daily work and litigate under PR rules, a fast local reader + MCP server over the exact rules you cite weekly will save you real time immediately and cut your hallucination-checking burden.
  2. **Broader demand for a commercial product or "lawyer workplace" (Uncertain / Low current evidence):** There is **no direct evidence yet** that typical Puerto Rico solo practitioners—most of whom are not running Claude Code or Codex—want to curate their own statutory libraries or abandon Microjuris/Westlaw for a new daily reading workplace. Competing with incumbent legal workspaces requires citators, exhaustive case law, and guaranteed legislative updating—a massive operational moat. By contrast, there *is* plausible niche demand among **AI-native lawyers** (like the LegalQuants community) for an open-source or portable **statutory-graph + MCP pattern** they can point at their own jurisdiction's core rules.

---

### 2. What Would You Build for December 6?

With 10 days to Demo Day, optimize for **one airtight, end-to-end litigation workflow that looks unmistakably built by a practicing lawyer for a lawyer's standard**—zero fragile PDF uploads live on stage, zero hallucinated text, zero latency stalls.

#### Recommended Initial Corpus: *Reglas de Procedimiento Civil de Puerto Rico* (2009, as amended)

Choose the **entire Spanish *Reglas de Procedimiento Civil* (2009)** as your V1 corpus—**not** the full 1,820-article Civil Code and **not** a generic "upload any PDF" tool.

* **Why RPC 2009 is the ideal V1 slice:**
  1. **Manageable, verifiable size:** Roughly 73 numbered rules (~130 pages in the official Secretariado PDF at `poderjudicial.pr/Documentos/SecretariadoConf/Reglas-de-Proc-Civil.pdf`). Small enough that you can **parse 100% of it cleanly and hand-audit the cross-reference graph** before December 6.
  2. **Extreme cross-reference density:** Rules constantly point to one another (Regla 10.2 → Regla 36; Regla 47 → Regla 52.2; Regla 68.2 → 7 specific non-extendable rules; Regla 4.3 → Regla 4.6). Even better: **inbound backlinks** ("which rules restrict or reference the rule I'm reading?") immediately deliver an "aha!" moment that Westlaw, Lexis, and Microjuris don't show.
  3. **Universal resonance in LegalQuants:** Even non-PR lawyers in Cohort 4 immediately understand summary judgment, motions to dismiss, service deadlines, and appellate tolling traps. You don't have to explain civil-law property doctrine for the audience to feel the pain.
* **Optional stretch add-on (only if RPC 2009 is rock-solid by Day 6):** Add the **Prescripción + Disposiciones Transitorias** slice of the *Código Civil 2020* (Arts. 1188–1205 + Arts. 1811–1820) so you can demonstrate **cross-instrument linking** (e.g., Regla 6.3(b) affirmative defense of *prescripción* linking straight into Civil Code Arts. 1203/1204 and Art. 1814).

#### Evaluating MCP and CourtListener for the Demo

##### 1. MCP Server: **KEEP — Make It the Backbone**
* **What it adds:** Both **Claude Code** and **OpenAI Codex CLI** support MCP natively. One lightweight local MCP server (Python `FastMCP` or TypeScript `@modelcontextprotocol/sdk` over `stdio` or local HTTP) lets *both* your web UI and your coding/research agents read from the exact same SQLite/JSON canonical store.
* **Keep the tool surface crisp (5 deterministic tools):**
  * `get_rule(rule_id)` — returns exact verbatim Spanish text, title, chapter, source PDF revision date, and SHA-256 hash.
  * `get_rule_context(rule_id)` — returns the rule **plus** all outbound cited rules, all **inbound backlinking rules** (e.g., Regla 68.2), any deadline/jurisdictional flags, and your pinned practice notes.
  * `search_rules(query)` — SQLite FTS5 full-text search with Spanish accent normalization (`diacritic-insensitive`), returning exact rule matches with snippets.
  * `trace_dependencies(rule_id, depth=2)` — returns the dependency subgraph so the agent never misses a two-hop procedural rule.
  * `find_pr_cases(query, court="pr", limit=5)` — optional cached CourtListener wrapper (see below).

##### 2. CourtListener: **VERIFIED, BUT USE WITH STRICT GUARDRAILS**
Verified CourtListener Puerto Rico coverage:

* **What CourtListener *does* have:**
  * **Supreme Court of Puerto Rico (`court=pr`):** Includes both historical Harvard Caselaw Access Project (*P.R. Dec.*) volumes **and** actively updated Spanish TSPR opinions through **2026**—including *In re Irizarry Centeno*, **2026 TSPR 41** (April 2026).
  * **Tribunal de Apelaciones (`court=prapp`):** 10,528+ records spanning 1988–2026 (including late-2025/2026 decisions).
  * **Federal PR courts:** District of Puerto Rico (`prd`), Bankruptcy (`prb`, 1,512+ opinions), and First Circuit (`ca1`, 44,734+ opinions).
  * **API:** Free REST API v4 (~100 req/day unauthenticated; ~5,000 req/day with a free token).
* **Material coverage & technical limitations to flag:**
  * **No citator / negative-treatment status:** CourtListener does not tell you whether a TSPR case was overruled or distinguished.
  * **Incomplete `prapp` coverage & metadata quirks:** 10,528 TA records across nearly 40 years is a partial slice, and Spanish opinion headers occasionally parse strangely in automated scrapers.
  * **Search & latency friction:** CourtListener's API can take several seconds per query (risky in a live demo without local caching), and Spanish statutory queries (`"Regla 47"`, `"Regla 52.2"`) are noisier than Microjuris's editorial indexing.
* **Recommendation for CourtListener:** **Include it as a secondary, cached, explicitly labeled enrichment tool scoped to `court=pr` (TSPR only)—NOT as a core dependency.** Cache your demo queries locally in SQLite so they return instantaneously, display a clear UI/tool disclaimer (*"Sourced from CourtListener — verify current validity in Microjuris/Westlaw"*), and never claim CourtListener replaces a citator. Better yet, let the lawyer **pin 5–10 landmark TSPR PDFs** (from `dts.poderjudicial.pr`) directly onto specific rules as personal "Lex-Ray Resources" (e.g., pinning *Ross Valedón*, 2024 TSPR 10 onto Regla 4.3(c) and Regla 39.1).

#### The End-to-End Demo Workflow (5–7 Minutes on December 6)

Design the demo around **one realistic solo-litigator scenario**: *You just received a partial/final adverse judgment in TPI (or an opposition deadline on a Summary Judgment motion under Regla 36.3), and you have 15 days to decide your post-judgment move without blowing jurisdiction.*

1. **Part 1 — The Fast Lawyer Workspace (2 min, Browser UI):**
   * Open your local web app (clean split-pane UI, zero clutter). Press `#47` on the keyboard → instant jump to **Regla 47** (*Reconsideración*) in verbatim Spanish, with exact source provenance pinned in the header (*Secretariado Compilation + Ley 178-2026 status*).
   * Hover over **"Regla 52.2"** inline → a crisp popover shows the exact text of Regla 52.2(e) without leaving Regla 47.
   * Point to the **Right Context Rail (your version of Lex-Ray's Floodlight Bar):**
     * **Inbound Backlinks (the "catch what you'd miss" moment):** Automatically highlights **Regla 68.2** (*Prohibición de prórroga* — red badge: *Non-extendable / Jurisdictional*) and **Regla 52.2(e)/(g)/(h)** (*Appellate Tolling*).
     * **Contrast Check:** Click Regla 49.2 from the Regla 68.2 list → notice it has **no** inbound tolling link from Regla 52.2(e).
     * **Pinned Practice Notes & Cases:** Show a personal note you pinned to Regla 47 (e.g., simultaneous notification strict-compliance trap) plus a linked TSPR opinion fetched/cached via CourtListener (`court=pr`).
2. **Part 2 — The Synchronous Agent Workflow (3 min, Claude Code / Codex + Live Sync):**
   * Switch to **Claude Code** (split-screen alongside your reader). Give it a realistic solo-litigator prompt on a mock case file:
     > *"Opposing counsel just served notice of judgment on Nov 20. My client wants to ask for reconsideration and also wants 10 extra days to prepare a Rule 49.2 relief motion. Audit our post-judgment options, calculate the exact deadlines, flag any jurisdictional traps, and draft the legal-standard section of a Regla 47 motion in Spanish with verbatim citations."*
   * On screen, the audience watches Claude Code call your **MCP server**: `get_rule_context("47")`, `get_rule_context("49.2")`, `get_rule_context("52.2")`, `get_rule_context("68.2")`, `get_rule_context("68.1")`, and `find_pr_cases("Regla 47 moción de reconsideración interrupción", court="pr")`.
   * **The "synchronous" payoff:** Claude Code outputs the legal analysis and draft **with clickable deep links** (`http://localhost:3000/rpc/47`, `/rpc/68.2`, `/rpc/52.2#e`) and exact verbatim blockquotes. You click a citation in the output → your reader jumps directly to that exact rule with the quoted span highlighted so you can **verify in 2 seconds** that the agent didn't fabricate a word.
3. **Part 3 — The Closer (30 sec):**
   * Reference ***In re Irizarry Centeno*, 2026 TSPR 41** (PR's April 2026 AI hallucination opinion): *"This isn't a wrapper asking an LLM to remember Puerto Rico law. It's a deterministic statutory spine that makes me faster when I'm reading, catches the cross-reference traps I might miss at 10 p.m., and forces Claude Code to quote the exact law in force."*

#### What Makes This Convincing to Practicing Lawyers

* **Zero fabricated text:** Every rule shown in the UI or injected into Claude Code comes deterministically from the official Spanish text with a provenance badge (*source file, revision date, SHA hash*).
* **Inbound backlinks ("reverse dependencies"):** Lawyers already know how to follow an explicit link in front of them; what kills cases is the *other* rule (like **Regla 68.2** or **Art. 1814**) that silently restricts the rule you're reading.
* **Human-in-the-loop verification speed:** Deep-linking from the agent's draft straight to the highlighted span in your reader solves the real bottleneck of AI drafting—*checking the model's work*.
* **Honest boundaries:** Explicitly flagging that CourtListener results lack citator treatment and that recent legislative amendments (like Ley 178-2026) must be tracked builds instant credibility with senior litigators.

#### V1 Feature Cut: What's In vs. What's Out

| Feature | V1 (Dec 6) | Cut for Later | Why |
|---|---|---|---|
| **Full PR Rules of Civil Procedure (Spanish)** | **IN** | — | Compact (~73 rules), verifiable to 100%, dense cross-references. |
| **Bidirectional cross-reference graph (outbound + inbound)** | **IN** | — | Highest lawyer utility per line of code; solves real traps. |
| **Keyboard-first split reader (`#` jump, hover preview, Context Rail)** | **IN** | — | Delivers the Lex-Ray "fast daily tool" feel in a weekend of frontend work. |
| **Local MCP server (Claude Code + Codex)** | **IN** | — | Core differentiator; 150–250 lines of clean Python/TS. |
| **Personal pinned notes + deep-linked quote verification** | **IN** | — | Makes it a genuine personal practice tool, not just a static viewer. |
| **Cached CourtListener `court=pr` lookup** | **IN (Optional/Secondary)** | — | Nice bonus if scoped strictly to TSPR + clearly labeled unverified. |
| **User-curated arbitrary PDF upload / multi-jurisdiction parser** | — | **CUT** | Messy PDF layouts will eat 7 of your 10 days and fail unpredictably on stage. |
| **Historical version diffs & amendment timelines** | — | **CUT** | PR's free official sources don't store past versions; requires manual historical reconstruction. |
| **Full Civil Code (1,820 articles) or full LPRA** | — | **CUT** | Too large to QA in 10 days; add only a 25-article *Prescripción* slice if ahead of schedule. |
| **Semantic vector search / LLM-generated commentary** | — | **CUT** | SQLite FTS5 is faster, deterministic, and sufficient for 73 rules; follow Lex-Ray's rule of zero on-the-fly AI commentary. |

#### Source & Document-Processing Limitations to Plan Around

1. **Flat PDF parsing artifacts:** The Secretariado PDF (`poderjudicial.pr`) has running headers, page numbers, footnote markers, wrapped lines, and nested sub-paragraphs (`Regla 52.2(e)(1)`). Plan a **two-stage offline pipeline**: extract raw text (`pymupdf` / `pdfplumber`), split deterministically by regex on `Regla \d+(\.\d+)?`, then run an LLM pass *once offline* to propose cross-references and procedural metadata—followed by **your own manual QA of the resulting JSON** before demo day. (You can also inspect `github.com/lexifina/puerto-rico-law` to see how another builder recently normalized OGP PDFs into one-file-per-section Markdown, while pulling your actual RPC text directly from `poderjudicial.pr`.)
2. **Legislative currency lag:** Verify whether the current Secretariado PDF includes the latest amendments—for example, **Ley Núm. 178 de 13 de agosto de 2026** amended Reglas 25.2 and 40.6 (*LexJuris*, Aug. 2026). Showing an explicit **"Current through [date] / Pending amendment note"** indicator in your UI turns a source limitation into a trust-building feature.
3. **Bilingual reality (Spanish spine, bilingual prompts):** Keep the canonical text strictly in **official Spanish**—do not rely on the outdated English PDF on `poderjudicial.pr` (which explicitly states it lacks official translations for multiple 2016–2023+ amendments). Your MCP tool descriptions and search normalization should handle English queries from you or Claude Code (e.g., mapping "summary judgment" → *sentencia sumaria* / Regla 36) while always returning verbatim Spanish statutory text.
4. **Copyright boundaries:** Official statutory text and judicial opinions are public, but **never scrape LPRA annotations, Microjuris summaries, or LexJuris proprietary compilations**. Build strictly on official `poderjudicial.pr` / `bvirtualogp.pr.gov` texts and CourtListener's open data.

---

### 3. Should You Pursue It?

**Yes—pursue the narrower, sharper version: *"Lex-Ray for Puerto Rico Civil Procedure + MCP Grounding for Claude Code/Codex."***

Do **not** pitch or build it as *"a universal user-curated legal workplace that replaces Westlaw/Lexis."* That version is too broad for 10 days, runs headfirst into commercial data moats (citators, ongoing legislative updating), and dilutes your strongest unfair advantage: **you are an actual Puerto Rico civil litigator encoding the exact procedural trap-map you live inside every day.**

If you nail the RPC 2009 graph + fast reader + MCP server by December 6, you win on every axis:
* **On December 6 (Demo Day):** You show a crisp, zero-fluff tool that solves a real post-*2026 TSPR 41* problem, works live with Claude Code/Codex, and demonstrates an architecture any LegalQuants peer can fork for their own jurisdiction's procedural rules (Delaware Chancery Rules, FRCP, English CPR).
* **On December 7 (Your Practice):** You actually use it on real motions, pin your own litigation notes and favorite TSPR cases to the rules you touch every week, and then gradually add the *Reglas de Evidencia* and *Código Civil 2020* on your own timeline.

#### Realistic 10-Day Build Plan (Nov 26 – Dec 6)

| Days | Milestone | Deliverable |
|---|---|---|
| **Days 1–2** (Nov 26–27) | **Ingest & Verify Corpus** | Download official Secretariado RPC PDF (`poderjudicial.pr`), parse into canonical `rules.json` + SQLite FTS5, verify all ~73 rules have zero missing paragraphs or OCR/wrap glitches. |
| **Days 3–4** (Nov 28–29) | **Build & Audit the Graph** | Extract explicit cross-references (`Regla X.Y`), compute reverse **inbound backlinks**, tag Regla 68.2 non-extendable terms and key deadlines, hand-audit your demo rules (`4.3`, `10.2`, `36`, `39.1`, `43.1`, `47`, `49.2`, `52.2`, `68.1`, `68.2`). |
| **Days 5–6** (Nov 30–Dec 1) | **MCP Server + Agent Testing** | Build local `FastMCP` (or TS MCP) server exposing the 4 core statutory tools + optional cached CourtListener `court=pr` tool. Wire into Claude Code and Codex; run 10 adversarial PR litigation prompts to verify zero hallucinations. |
| **Days 7–8** (Dec 2–3) | **Keyboard-First Reader UI** | Build clean local Next.js/Vite split-pane reader: `#` jump palette, hover cross-reference popovers, right-hand Context Rail (outbound + inbound backlinks + notes), deep-link URL anchors (`/rpc/47?highlight=...`) that Claude Code outputs. |
| **Days 9–10** (Dec 4–5) | **Polish & Rehearse Demo** | Pin 5 real practice notes/TSPR links, cache CourtListener demo calls locally, script and time a 5-minute end-to-end live run (with a recorded backup video in case of Wi-Fi issues). |

---

#### Sources Informing This Assessment

* **Lex-Ray Platform & Documentation:** Simmons & Simmons Solutions Limited — [lexray.law](https://lexray.law), [About Lex-Ray](https://lexray.law/about), [Pricing & Features](https://lexray.law/pricing), and [AI Transparency](https://lexray.law/ai-transparency).
* **Lex-Ray Launch Coverage:** *Artificial Lawyer*, "Simmons & Simmons Launches Lex-Ray Legislation Tool" (Nov. 25, 2026) — [artificiallawyer.com](https://www.artificiallawyer.com/2026/11/25/simmons-simmons-launches-lex-ray-legislation-tool/).
* **Puerto Rico Statutory & Judicial Primary Sources:**
  * Rama Judicial de Puerto Rico (Secretariado), *Reglas de Procedimiento Civil de Puerto Rico (según enmendadas)* (Spanish) — [poderjudicial.pr PDF](https://poderjudicial.pr/Documentos/SecretariadoConf/Reglas-de-Proc-Civil.pdf) and English compilation noting missing 2016–2023+ translations — [poderjudicial.pr English PDF](https://poderjudicial.pr/Documentos/Leyes-Reglamentos/English/Rules-of-Civil-Procedure-as-amended.pdf).
  * *Ley Núm. 178 de 13 de agosto de 2026* (amending Reglas 25.2 & 40.6) — [LexJuris](https://www.lexjuris.com/lexlex/Leyes2026/lexl2026178.htm).
  * OGP Biblioteca Virtual statutory source documentation — [github.com/lexifina/puerto-rico-law](https://github.com/lexifina/puerto-rico-law).
  * Puerto Rico case law referenced: *In re María V. Irizarry Centeno; Anissa M. Bonilla Irizarry*, 2026 TSPR 41 (Apr. 21, 2026) (AI hallucination referral & Rule 1.19); *Ross Valedón v. Hospital Dr. Susoni*, 2024 TSPR 10 (Regla 4.3(c) vs. Regla 39.1); Tribunal de Apelaciones `KLAN202400205` (Civil Code 2020 Arts. 1203 & 1814 prescription transition).
* **Puerto Rico Commercial Legal Research Tools:** Microjuris ([pr.microjuris.com/productos/buscador](https://pr.microjuris.com/productos/buscador), [precios](https://pr.microjuris.com/precios)), LexJuris ([membresias](http://www.lexjuris.net/lexnet_info/membresias.aspx)), and vLex Vincent AI ([law.vlex.com/vincent-demo](https://law.vlex.com/vincent-demo)).
* **CourtListener Coverage & API:** Free Law Project — [Available Jurisdictions](https://www.courtlistener.com/help/api/jurisdictions/), [Data Coverage Wiki](https://wiki.free.law/c/courtlistener/help/data-coverage/case-law), and verified `pr` / `prapp` bulk & API records through 2026.