# lex-workbench

Working name. A private legal research tool for one Puerto Rico litigator's own practice. It has a Library of the law they litigate under, a Reader for checking that law by eye, and agent access so their AI agents quote the same text.

**Status: the Rules' words pass the mechanical check ([issue #8](https://github.com/adrianjim25/lex-workbench/issues/8)).** Every provision of the Reglas de Procedimiento Civil, split from the Judiciary's March 2023 compilation, is in the Reader as a card, with its incisos indented as the PDF indents them. At every start the build compares the Library's words with a second, independent reading of the PDF, and serves no text of a body of law whose words do not match; the Reader shows the date of the last check. Before that, the build checks the PDF against the fingerprint the lawyer signed with their passphrase ([issue #9](https://github.com/adrianjim25/lex-workbench/issues/9)), and serves no text from a PDF that does not match. The lawyer signed the Rules' PDF on 28 November 2026. The Rules are also served only under their signed amendment register ([issue #11](https://github.com/adrianjim25/lex-workbench/issues/11)), which lists the five later laws; the lawyer signed it on 28 November 2026. The first version is specified in [issue #1](https://github.com/adrianjim25/lex-workbench/issues/1). It covers the Reglas de Procedimiento Civil de Puerto Rico and, as a second body of law, the Ley de Procedimiento Administrativo Uniforme (LPAU). Three parts of the spec are in sub-issues: [the LPAU](https://github.com/adrianjim25/lex-workbench/issues/3), [suggestions from agents](https://github.com/adrianjim25/lex-workbench/issues/4) and [English text](https://github.com/adrianjim25/lex-workbench/issues/5).

**Purpose:** use in practice. The Legal Quants Residency Cohort 4 Demo Day on December 6, 2026 shows whatever works by then; nothing is built only for it.

## Running it

You need Node 23.6 or later and poppler's `pdftotext` (on Arch, the `poppler` package; on Debian or Ubuntu, `poppler-utils`). The build reads the Rules' PDF through it at every start. A definition's review page also runs the page check, which reads every page of the base PDF with OCR, so it needs Tesseract and its Spanish data (on Arch, `tesseract` and `tesseract-data-spa`; on Debian or Ubuntu, `tesseract-ocr` and `tesseract-ocr-spa`). Without them the review page says so, and the rest of the Reader works as before. Install the tool's packages once (agent access uses the official MCP SDK):

```bash
npm install
```

### Before the first start: the passphrase

The tool serves text only from a base PDF whose fingerprint the lawyer signed with a passphrase only the lawyer knows (ADR 0004). Do this once, at a terminal:

```bash
npm run passphrase -- setup
```

It asks for a passphrase of at least 12 characters, twice, without showing it. Type it at the prompt; don't pipe it in with `echo`, which leaves it in the shell's history. The passphrase is never stored anywhere; if it is lost, run setup again with `--replace` and sign every base PDF again. Setup writes `library/verification-key.json`, which is committed.

Then sign each base PDF when it is added. The command shows the file's SHA-256 fingerprint first; compare it with the fingerprint of the file as you received it (for the Rules, the table in [`library/sources/rpc/README.md`](library/sources/rpc/README.md)) before typing the passphrase:

```bash
npm run passphrase -- sign library/sources/rpc/reglas-de-procedimiento-civil-marzo-2023.es.pdf
```

It writes the signed record beside the PDF (`….pdf.signature.json`), which is committed. A wrong passphrase is refused and nothing is signed. Until the Rules' PDF is signed, the tool starts but serves none of its text, and says so; that start also rewrites `library/library.json` without the Rules, which git shows and which the next start after signing writes back.

Each body of law is also served only under its **amendment register**, the list of every law known to amend it, signed with the passphrase ([issue #11](https://github.com/adrianjim25/lex-workbench/issues/11)). To create the register, or to sign it again after a law is added to its file, run:

```bash
npm run passphrase -- register rpc
```

It shows what it will sign before asking for the passphrase: the register's number, the base PDF's fingerprint, how many provision identities it holds, and every law with the provisions it touches and its link. Read that list before typing the passphrase. It writes `library/registers/rpc.json`, which is committed. A law is entered by editing the `laws` list in that file; until the register is signed again, it does not verify and none of the Rules' text is served. `library/registers/rpc.json` holds the five laws from issue #1, signed on 28 November 2026. Their transcribed wording is in `library/amendments/rpc/`, awaiting the lawyer's approval ([issue #16](https://github.com/adrianjim25/lex-workbench/issues/16)).

A register can also be signed on a definition's review page in the Reader (`/definition-review/<short name>`, [issue #90](https://github.com/adrianjim25/lex-workbench/issues/90)). There the signature also covers the definition, by the fingerprint of `definition.json`. The page takes the passphrase only once its page check has finished and every flagged page is marked as compared. If the definition, the base PDF or the register has changed since the page was opened, it signs nothing and asks for the page to be opened and reviewed again. The body of law is served at the next start. A register signed before this names no definition, and is served as before.

A later law's wording is served only after the lawyer approves it against the law's scan ([issue #12](https://github.com/adrianjim25/lex-workbench/issues/12)). The transcription is an **amendment record** in `library/amendments/<short name>/`, with the scan beside it (see [`library/README.md`](library/README.md)). Approve a record on the Reader's review page ([issue #13](https://github.com/adrianjim25/lex-workbench/issues/13)): with the tool running, open **Review amendments** in the masthead (`/review`) and choose the record. The page shows each wording beside the pages of the law's scan; read one against the other, type the passphrase and approve. If a second, independent draft is beside the record (`….json.second-draft.json`, such as an OCR draft beside a model's), the page shows it too and marks the words where the two differ. Neither draft is Library text, and approving signs only the record's own wording. The approval applies when the tool is next started. The page accepts an approval only from the Reader's own pages, so another website open in the browser cannot approve anything, and the passphrase is held only for that one approval and never written to disk or to the tool's output.

The same can be done at the terminal:

```bash
npm run passphrase -- approve library/amendments/rpc/ley-22-2026.json
```

It shows the law, its PDF's link, the scan's fingerprint and every wording in full before asking for the passphrase. Read each wording against the scan first. It writes the approval beside the record (`….json.approval.json`), which is committed. Any later edit to the record withdraws the approval, and the tool says so at start.

### Starting the tool

```bash
npm start
```

This builds the Library from [`library/`](library/) and serves the Reader at <http://127.0.0.1:4317/>. Only this computer can open that address. Each start also writes the check report ([`library/check-report.md`](library/check-report.md), with the signed fingerprint each PDF matched and the result and date of the mechanical check) and the list of every provision the build found ([`library/provisions/rpc.txt`](library/provisions/rpc.txt)), to review once against the PDF's headings. To see the invented test body of law instead:

```bash
npm run start:fixture
```

To run every check (types, the ban on `any` and `!`, and the tests):

```bash
npm run check
```

GitHub runs the same command on every pull request. [`CODING_STANDARDS.md`](CODING_STANDARDS.md) holds the rules a review checks by judgement.

### Connecting Claude Code

The same process that serves the Reader serves agent access at <http://127.0.0.1:4317/mcp>, over the Model Context Protocol ([issue #18](https://github.com/adrianjim25/lex-workbench/issues/18)). Add it to Claude Code once, from this folder:

```bash
claude mcp add --transport http lex-workbench http://127.0.0.1:4317/mcp
```

Then, with the tool running (`npm start`), type `/mcp` in Claude Code: `lex-workbench` should show as connected, with seven tools. An agent can fetch a provision by its address (`rpc 52.2`, `rpc 52.2(e)`), check a quotation against it, search by words, and list the bodies of law, their chapters and their provisions. Each answer has the exact words, the text status, the amendment register's number and signing date, and a link that opens the Reader at the provision. An unknown address or words not found return nothing, said plainly, and a provision whose amendment is not approved returns no wording, with the reason and a link to the law.

The only thing an agent can write is a suggestion ([issue #69](https://github.com/adrianjim25/lex-workbench/issues/69), [spec #4](https://github.com/adrianjim25/lex-workbench/issues/4)): with `leave_suggestion`, it leaves a suggested case on a provision or rule group, for you to consider. The instructions every agent receives tell it: before suggesting a case, find it through CourtListener, run CourtListener's citation check, and state its result on the suggestion; suggest only a case you have a link to the opinion for, on the Judiciary's site or CourtListener; say in one line why it matters to that provision; a suggestion is not an addition, the lawyer decides on it in the Reader, and you will not see it again. A suggestion with no link to the opinion on one of those two sites, a field missing or longer than one line, or an address the Library does not hold is refused, with the reason, and nothing is written; the check fetches nothing. Otherwise the agent is told only that it was received. Leaving one needs no passphrase.

Suggestions are kept in `library/suggestions/<short name>.json`, apart from your additions, one plain file for each body of law, to commit so git keeps their history. In the Reader, a card with suggestions waiting has a tray of its own, collapsed, which counts them; each is marked as an agent's and unchecked, with the agent's name and the time, and the citation check is shown as what the agent reports, never as something the tool checked. CourtListener's coverage of Puerto Rico has gaps, so "not found" does not show that a case is invented. The top of the Reader counts every suggestion waiting and leads to the first card with one. No agent ever receives a suggestion back: fetching a provision, listing, search and quote checks return exactly what they returned before.

To see the opinion before deciding, press **Open the opinion** on a suggested case ([issue #71](https://github.com/adrianjim25/lex-workbench/issues/71)). The tool fetches the opinion's PDF from the suggestion's link, on your computer and only at that click, from the Judiciary's site or CourtListener only, sending nothing but the opinion's address. It keeps the PDF beside the pinned cases' copies, in `library/additions/opinions/`, records on the suggestion where and when it came from and its fingerprint, and shows it beside the provision. Only a whole PDF is kept: one cut short, or whose last revision does not end as a PDF ends, is a failed fetch, and nothing from it is left on disk. Opening it again shows that copy without fetching again. A copy that no longer matches its fingerprint is not shown, and the tray says so. If the PDF cannot be fetched, the tray says why, and that the suggestion cannot be accepted until its opinion has been seen: try again, dismiss it, or read the opinion elsewhere and pin the case by hand.

Claude Code reaches the tool only while it is running; start it first. If you started it on another port with `--port`, use that port in the address. To remove it: `claude mcp remove lex-workbench`.

### Connecting Codex

Codex connects to the same running tool, at the same address ([issue #25](https://github.com/adrianjim25/lex-workbench/issues/25)). It gets the same seven tools and the same instructions for agents, so Codex and Claude Code quote the same words, with the same text status and the same Reader links. Add it to Codex once:

```bash
codex mcp add lex-workbench --url http://127.0.0.1:4317/mcp
```

This writes the entry to `~/.codex/config.toml`, so Codex has it in every folder, not only this one. Codex then says the server "may or may not require login"; it does not, since only programs on this computer can reach it, so skip `codex mcp login`. Then, with the tool running (`npm start`), type `/mcp` in Codex: `lex-workbench` should be listed with its seven tools. `codex mcp list` shows the entry from a terminal.

As with Claude Code, Codex reaches the tool only while it is running, and a tool started with `--port` needs that port in the address. To remove it: `codex mcp remove lex-workbench`.

## Where things are

- [`src/`](src/): the tool. `src/main.ts` starts it; `src/passphrase.ts` is the lawyer's passphrase command (setup, signing and approving); `src/library/` is the Library build; `src/reader/` is the Reader; `src/agent/` is agent access.
- [`library/`](library/): the bodies of law the tool holds, and the record of the last build.
- [`test/`](test/): tests of the Library build (`test/build/`), of the running tool over HTTP (`test/http/`, with agent access as Claude Code and as Codex reach it) and of the passphrase command as the lawyer runs it (`test/commands/`). The fixture body of law is in `test/fixtures/library/`; its key is set up from a test passphrase in `test/fixtures/passphrase.ts`.
- [`GLOSSARY.md`](GLOSSARY.md): the project's vocabulary. Use these terms.
- [`docs/adr/`](docs/adr/): decisions that would be costly to reverse, with the reasons.
- [`docs/research/2026-11-26-fact-check-gemini-assessment.md`](docs/research/2026-11-26-fact-check-gemini-assessment.md): a fact-check of the assessment below, against primary sources.
- [`docs/research/2026-11-27-fact-check-spec-changes.md`](docs/research/2026-11-27-fact-check-spec-changes.md): the facts behind the changes to the spec of 27 November: the LPAU, English text, CourtListener for agents, and prior art for rule-based linking.
- [`docs/brainstorm/2026-11-26-gemini-assessment.md`](docs/brainstorm/2026-11-26-gemini-assessment.md): an AI-generated assessment (Gemini) that started the discussion. It is background only. The fact-check found several of its factual and legal claims wrong.
