# Sic

A private legal research tool for a Puerto Rico litigator. It keeps the law you litigate under on your own computer, lets you read it, and gives your AI agents (Claude Code, Codex) the **same exact words** to quote from, so they cannot make up or misquote a rule.

It runs only on your computer. Nothing is hosted online, and no AI model ever writes the law's text.

You add the statutes, rules and regulations you work with, from their official PDFs, and the tool keeps each one with the later laws that amend it. The full plan is in [issue #1](https://github.com/adrianjim25/sic/issues/1).

## How it works

The tool has three parts:

1. **The Library**: the bodies of law, built from official PDFs. Each provision becomes a card, with its incisos laid out as the PDF lays them out.
2. **The Reader**: a web page on your computer where you read and check the law, add your own notes and pinned cases, and approve amendments. Words the law defines are coloured wherever they appear and open their definition in a side panel; each body of law has a **Terms** page listing them.
3. **Agent access**: a connection your AI agents use to fetch a provision (`rpc 52.2(e)`), check a quotation against it, and search. Every answer carries the exact words and a link that opens the Reader at that provision.

### Why you can trust the text

The tool serves a body of law only when every link in this chain holds. If one breaks, it serves none of that law's text and tells you why.

- **You sign the PDF.** You set a passphrase once. With it, you sign the official PDF's fingerprint (a code that changes if even one byte of the file changes). An altered or swapped PDF is refused.
- **The words are checked twice.** At every start the tool reads the PDF a second, independent way and compares. If the two readings differ, nothing is served.
- **You sign the list of amendments.** Each body of law has an **amendment register**: the list of every law known to amend it. You sign it with your passphrase. An unsigned or edited register means nothing is served.
- **You approve each amendment's wording.** The wording of a later law is shown only after you read it against the law's scan and approve it.
- **An agent's reading is labelled as such.** Concepts and terms an agent reads into the law are marked "an agent's reading, not the text", each rests on quoted words, and you can dismiss any of them. They are never served as the law.

The passphrase is never saved anywhere. Only you can sign.

## What you need

- A computer running Linux or macOS, with a terminal.
- [Node.js](https://nodejs.org/) version 23.6 or later.
- **Poppler** (reads the PDFs). Arch: `poppler`. Debian/Ubuntu: `poppler-utils`. macOS: `brew install poppler`.
- **Tesseract with Spanish** (optional; reads scanned pages for the review page). Arch: `tesseract tesseract-data-spa`. Debian/Ubuntu: `tesseract-ocr tesseract-ocr-spa`. For a law whose official text is English, also its English data: `tesseract-data-eng` or `tesseract-ocr-eng`. macOS: `brew install tesseract tesseract-lang`. Without it, everything works except the page check on the review page.
- Access to this GitHub repository.

## Installation

```bash
git clone https://github.com/adrianjim25/sic.git
```

```bash
cd sic
```

```bash
npm install
```

## First-time setup: your passphrase

Do this once, at a terminal. It asks for a passphrase of at least 12 characters, twice, without showing it:

```bash
npm run passphrase -- setup
```

Type the passphrase at the prompt. Never pipe it in (for example with `echo`): that leaves it in the terminal's history. **If you lose it, it cannot be recovered**: run setup again with `--replace` and sign everything again.

Then, for each body of law, sign its base PDF. Below, `<short name>` is the name of its folder in `library/bodies/`. The command first shows the file's fingerprint; compare it with the one in the README beside the PDF, in `library/sources/<short name>/`, before you type the passphrase:

```bash
npm run passphrase -- sign library/sources/<short name>/<file>.pdf
```

Then sign its amendment register. It shows every law it lists before asking for the passphrase; read that list first:

```bash
npm run passphrase -- register <short name>
```

The signed files are saved in the repository and committed with git. You only redo these steps if you replace the passphrase or the files change.

## Daily use

### Start the tool

```bash
npm start
```

Then open <http://127.0.0.1:4317/> in your browser. Only your own computer can open that address. Leave the terminal open while you work; press `Ctrl+C` to stop.

Each start also writes [`library/check-report.md`](library/check-report.md), which says what was checked and when.

### Approve an amendment

When a later law's wording is waiting:

1. In the Reader, click **Review**.
2. Choose the law. Its wording is shown beside the pages of its scan.
3. Read one against the other, type your passphrase, and approve.

The approval applies the next time you start the tool. Any later edit to that wording withdraws the approval.

### Watch for new amendments

When you open the Reader and the last check is more than a day old, the tool checks the legislature's site (SUTRA) for bills and laws that touch each body of law, and shows what it finds. Press **Check now** to check sooner. It never changes the law's text or the register: a new law enters only when you add it to the register and sign it.

### Review your agents' suggestions

An agent may leave two kinds of suggestion, never anything else: a **case** to consider, or an **also-read link** to another provision. A card with suggestions shows a tray counting them. Each one is marked as unchecked. For a case, press **Open the opinion** to fetch and read the opinion before you accept or dismiss it; accept a link with your own reason for it.

## Connect your AI agent

Start the tool first (`npm start`). Agents reach it only while it is running.

**Claude Code**, run once from this folder:

```bash
claude mcp add --transport http sic http://127.0.0.1:4317/mcp
```

**Codex**, run once:

```bash
codex mcp add sic --url http://127.0.0.1:4317/mcp
```

Codex may say the server "may or may not require login"; it does not, so skip `codex mcp login`.

To confirm, type `/mcp` inside Claude Code or Codex: `sic` should be listed with eight tools. Then ask, for example: *"Quote Regla 52.2 from Sic."*

To disconnect: `claude mcp remove sic` or `codex mcp remove sic`.

To measure how reliably agents follow Sic's rules (exact quotes, no made-up answers, text status and more), run the [agent tests](evals/README.md).

## Add another body of law

A new body of law stays hidden in the Reader until its amendment register is signed and the tool is started again. Until then, the Reader lists it as **Not yet turned on**, with a **Finish setting up** button. The steps, in order:

1. **Put in the PDF.** Choose a short name for it: lowercase letters, digits and `-` (`lpau`, `ley-38`). It becomes every address of the law. Put the official PDF in `library/sources/<short name>/`.
2. **Sign the PDF**, at a terminal. Compare the fingerprint it shows with the one you expect before you type the passphrase:

   ```bash
   npm run passphrase -- sign library/sources/<short name>/<file>.pdf
   ```

3. **Ask your agent to "add a body of law"**, naming the short name. Claude Code or Codex follows [the recipe](docs/agents/add-a-body-of-law.md): it writes only a description of how the PDF is laid out, never the law's words, and runs a trial build until it passes.
4. **Open the law's review page**: **Review → Bodies of law**, where it is marked **Not turned on**, or **Finish setting up** in the Reader. A checklist at the top says what is done and what is left.
5. **Compare each flagged page.** The page check reads every page of the PDF and flags those where it sees words the split does not have. Open each one from the checklist, compare it by eye, and press **I have compared page N**. These marks are kept only while the tool runs: if you stop it, mark the pages again.
6. **Sign the amendment register** in the form at the foot of the review page, with your passphrase. Commit the register it writes.
7. **Restart the tool** (`Ctrl+C`, then `npm start`). The law is now in the Reader.
8. **Optionally, ask your agent to "read a body of law".** It follows [a second recipe](docs/agents/read-a-body-of-law.md) to list the words the law itself defines, in a file you never sign: the tool checks every item against the text.

## Where things are

| Folder or file | What it holds |
|---|---|
| [`library/`](library/) | The law itself: PDFs, signatures, amendments and registers. [Its README](library/README.md) explains each folder. |
| [`src/`](src/) | The tool's code. |
| [`test/`](test/) | Automatic tests. |
| [`GLOSSARY.md`](GLOSSARY.md) | What the project's terms mean (provision, register, addition, and so on). |
| [`docs/adr/`](docs/adr/) | Key decisions and why they were made. |
| [`docs/research/`](docs/research/) | Fact-checks behind the design. |

## For developers

Run every check (types, code rules and tests) before a change; GitHub runs the same on every pull request:

```bash
npm run check
```

To try the tool on an invented test body of law instead of the real one:

```bash
npm run start:fixture
```

To use a different port: `npm start -- --port 5000`. Rules for code reviews are in [`CODING_STANDARDS.md`](CODING_STANDARDS.md). Work is tracked as [GitHub issues](https://github.com/adrianjim25/sic/issues).
