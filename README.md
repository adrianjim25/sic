# lex-workbench

Working name. A private legal research tool for one Puerto Rico litigator's own practice. It has a Library of the law they litigate under, a Reader for checking that law by eye, and agent access so their AI agents quote the same text.

**Status: first thin path built ([issue #6](https://github.com/adrianjim25/lex-workbench/issues/6)).** An invented body of law goes from its definition, through the Library build, to provision cards in the Reader. No real body of law is held yet. The first version is specified in [issue #1](https://github.com/adrianjim25/lex-workbench/issues/1). It covers the Reglas de Procedimiento Civil de Puerto Rico and, as a second body of law, the Ley de Procedimiento Administrativo Uniforme (LPAU). Three parts of the spec are in sub-issues: [the LPAU](https://github.com/adrianjim25/lex-workbench/issues/3), [suggestions from agents](https://github.com/adrianjim25/lex-workbench/issues/4) and [English text](https://github.com/adrianjim25/lex-workbench/issues/5).

**Purpose:** use in practice. The Legal Quants Residency Cohort 4 Demo Day on December 6, 2026 shows whatever works by then; nothing is built only for it.

## Running it

You need Node 23.6 or later. Running the tool needs nothing installed.

```bash
npm start
```

This builds the Library from [`library/`](library/) and serves the Reader at <http://127.0.0.1:4317/>. Only this computer can open that address. `library/` holds no body of law yet, so for now the Reader is empty. To see the invented test body of law instead:

```bash
npm run start:fixture
```

To run every check (types, the ban on `any` and `!`, and the tests), install the development tools once with `npm install`, then:

```bash
npm run check
```

GitHub runs the same command on every pull request. [`CODING_STANDARDS.md`](CODING_STANDARDS.md) holds the rules a review checks by judgement.

## Where things are

- [`src/`](src/): the tool. `src/main.ts` is the one command; `src/library/` is the Library build; `src/reader/` is the Reader.
- [`library/`](library/): the bodies of law the tool holds, and the record of the last build.
- [`test/`](test/): tests of the Library build (`test/build/`) and of the running tool over HTTP (`test/http/`). The fixture body of law is in `test/fixtures/library/`.
- [`GLOSSARY.md`](GLOSSARY.md): the project's vocabulary. Use these terms.
- [`docs/adr/`](docs/adr/): decisions that would be costly to reverse, with the reasons.
- [`docs/research/2026-11-26-fact-check-gemini-assessment.md`](docs/research/2026-11-26-fact-check-gemini-assessment.md): a fact-check of the assessment below, against primary sources.
- [`docs/research/2026-11-27-fact-check-spec-changes.md`](docs/research/2026-11-27-fact-check-spec-changes.md): the facts behind the changes to the spec of 27 November: the LPAU, English text, CourtListener for agents, and prior art for rule-based linking.
- [`docs/brainstorm/2026-11-26-gemini-assessment.md`](docs/brainstorm/2026-11-26-gemini-assessment.md): an AI-generated assessment (Gemini) that started the discussion. It is background only. The fact-check found several of its factual and legal claims wrong.
