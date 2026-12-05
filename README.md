# Sic

A private legal research tool for a Puerto Rico litigator. It keeps the law you litigate under on your own computer, lets you read it, and gives your AI agents (Claude Code, Codex) the **same exact words** to quote from, so they cannot make up or misquote a rule.

It runs only on your computer. Nothing is hosted online, and no AI model ever writes the law's text.

**Bring your own statute.** The tool comes with no law in it. You give your agent the official PDF of a statute, rule or regulation you work with and say "Ingest this"; your agent does the work, and you sign once. Your Library stays on your computer: it is never part of this repository and is never sent anywhere. The full plan is in [issue #1](https://github.com/adrianjim25/sic/issues/1).

## How it works

The tool has three parts:

1. **The Library**: the bodies of law, built from official PDFs. Each provision becomes a card, with its incisos laid out as the PDF lays them out.
2. **The Reader**: a web page on your computer where you read and check the law, add your own notes and pinned cases, and approve amendments. Words the law defines are coloured wherever they appear and open their definition in a side panel; each body of law has a **Terms** page listing them.
3. **Agent access**: a connection your AI agents use to fetch a provision (`lpau 3.15`), check a quotation against it, and search. Every answer carries the exact words and a link that opens the Reader at that provision.

### Why you can trust the text

The tool serves a body of law only when every link in this chain holds. If one breaks, it serves none of that law's text and tells you why.

- **You sign the PDF.** With your passphrase, you sign the official PDF's fingerprint (a code that changes if even one byte of the file changes). An altered or swapped PDF is refused.
- **The words are checked twice.** At every start the tool reads the PDF a second, independent way and compares. If the two readings differ, nothing is served.
- **You sign the list of amendments.** Each body of law has an **amendment register**: the list of every law known to amend it. You sign it with your passphrase. An unsigned or edited register means nothing is served.
- **You approve each amendment's wording.** The wording of a later law is shown only after you read it against the law's scan and approve it.
- **An agent's reading is labelled as such.** Concepts and terms an agent reads into the law are marked "an agent's reading, not the text", each rests on quoted words, and you can dismiss any of them. They are never served as the law.

The passphrase is never saved anywhere, and no agent ever asks for it, sees it or types it. Only you can sign.

## What you need

- A computer running Linux or macOS, with a terminal.
- [Node.js](https://nodejs.org/) version 23.6 or later.
- **Poppler** (reads the PDFs). Arch: `poppler`. Debian/Ubuntu: `poppler-utils`. macOS: `brew install poppler`.
- **Tesseract with Spanish** (reads each page as an image for the page check). Arch: `tesseract tesseract-data-spa`. Debian/Ubuntu: `tesseract-ocr tesseract-ocr-spa`. For a law whose official text is English, also its English data: `tesseract-data-eng` or `tesseract-ocr-eng`. macOS: `brew install tesseract tesseract-lang`. Without it the review page cannot run the page check, so you cannot sign there; you would sign at the terminal instead (see "Signing at the terminal" below).
- Claude Code or Codex.

Your agent checks these before it ingests a law and tells you the exact command for anything missing.

## Install and start

```bash
git clone https://github.com/adrianjim25/sic.git
```

```bash
cd sic
```

```bash
npm install
```

Then choose your passphrase, once, at the terminal. It asks for at least 12 characters, twice, without showing them. **If you lose it, it cannot be recovered**: you would set up a new one with `--replace` and sign everything again. Type it at the prompt; never pipe it in (for example with `echo`), which leaves it in the terminal's history.

```bash
npm run passphrase -- setup
```

Start the tool, and leave the terminal open while you work (`Ctrl+C` stops it):

```bash
npm start
```

Open <http://127.0.0.1:4317/> in your browser. Only your own computer can open that address. With no law in it yet, the Reader tells you how to add the first one.

## Connect your AI agent

Agents reach the tool only while it is running. Run once, from the tool's folder:

**Claude Code**:

```bash
claude mcp add --transport http sic http://127.0.0.1:4317/mcp
```

**Codex**:

```bash
codex mcp add sic --url http://127.0.0.1:4317/mcp
```

Codex may say the server "may or may not require login"; it does not, so skip `codex mcp login`. To confirm, type `/mcp` inside Claude Code or Codex: `sic` should be listed. To disconnect: `claude mcp remove sic` or `codex mcp remove sic`.

## Add a law: "Ingest this"

1. **Give your agent the PDF and say "Ingest this".** Open Claude Code or Codex in the tool's folder, and give it the path of the official PDF (a PDF with text; scans are not supported). It follows [one recipe](docs/agents/ingest-a-law.md): it tells you what it will do, checks what is installed, works out what the document is, proposes a short name (such as `lpau`, which becomes every address of the law), copies the PDF into your Library, describes the PDF's layout and reads its defined terms. It never writes the law's words and never asks for your passphrase.
2. **Note the fingerprint it reports** for the file you gave it.
3. **Open the one link it gives you.** It is the law's review page. Check that the fingerprint shown beside the passphrase box is the one your agent reported. Then compare each page the page check flags (it found words on the page that the text does not have) and press **I have compared page N**. These marks are kept on this computer, so stopping the tool does not lose them.
4. **Type your passphrase once.** It signs the PDF and the law's amendment register together. The law is in the Reader at once, and your agents can fetch, quote and search it, with no restart.

The same request also handles a PDF you already hold (your agent says so and does nothing, or picks up where an earlier, unfinished ingestion stopped) and a law that amends a body of law you hold (it prepares the amendment for you to approve). It says plainly when a document is a bill not yet law, or a newer compilation of a law you hold, which it cannot ingest yet.

To correct how a law you hold is laid out or read, ask your agent to "add a body of law" or "read a body of law" again: no new signature is needed.

## Daily use

### Approve an amendment

When a later law's wording is waiting:

1. In the Reader, click **Review**.
2. Choose the law. Its wording is shown beside the pages of its scan.
3. Read one against the other, type your passphrase, and approve.

Any later edit to that wording withdraws the approval.

### Watch for new amendments

When you open the Reader and the last check is more than a day old, the tool checks the legislature's site (SUTRA) for bills and laws that touch each body of law, and shows what it finds. Press **Check now** to check sooner. It never changes the law's text or the register: a new law enters only when you add it to the register and sign it.

### Review your agents' suggestions

An agent may leave two kinds of suggestion, never anything else: a **case** to consider, or an **also-read link** to another provision. A card with suggestions shows a tray counting them. Each one is marked as unchecked. For a case, press **Open the opinion** to fetch and read the opinion before you accept or dismiss it; accept a link with your own reason for it.

## Your Library stays on your computer

Everything the tool holds for you is in the `library/` folder of your copy: the PDFs, signatures, registers, amendments, your notes and pinned cases, and your verification key. [docs/library.md](docs/library.md) explains each folder.

- This repository's git ignores the whole folder, so you cannot commit a statute by accident, and pulling a new version of the tool (`git pull`) leaves it untouched.
- The Library keeps its own history: your agent records its work there at the end of each recipe, so every change to a provision's words can be seen and undone. That history has no remote and is never pushed.
- **Never run `git clean -x`** (as in `git clean -fdx`) in the tool's folder: it also deletes ignored files, and so the whole Library.
- Back it up the way you back up your other files.

## Signing at the terminal

You rarely need these: the review page signs a new law's PDF and register together. They are here for a PDF you put in the Library by hand, a register you edit yourself, and a computer without Tesseract. Each shows what it is about to sign before it asks for the passphrase.

Sign a base PDF (compare the fingerprint it shows first):

```bash
npm run passphrase -- sign library/sources/<short name>/<file>.pdf
```

Sign a body of law's amendment register (it lists every law in it first):

```bash
npm run passphrase -- register <short name>
```

Replace a lost or compromised passphrase (you then sign everything again):

```bash
npm run passphrase -- setup --replace
```

## Where things are

| Folder or file | What it holds |
|---|---|
| `library/` | Your Library. It is yours: git ignores it, so it stays on your computer. [docs/library.md](docs/library.md) explains each folder. |
| [`src/`](src/) | The tool's code. |
| [`test/`](test/) | Automatic tests, on invented bodies of law. |
| [`docs/agents/`](docs/agents/) | The recipes your agents follow. |
| [`GLOSSARY.md`](GLOSSARY.md) | What the project's terms mean (provision, register, addition, and so on). |
| [`docs/adr/`](docs/adr/) | Key decisions and why they were made. |
| [`docs/research/`](docs/research/) | Fact-checks behind the design. |

## For developers

Run every check (types, code rules and tests) before a change; GitHub runs the same on every pull request. No test reads a real Library:

```bash
npm run check
```

To try the tool on the invented test bodies of law:

```bash
npm run start:fixture
```

To use a different port: `npm start -- --port 5000`. Rules for code reviews are in [`CODING_STANDARDS.md`](CODING_STANDARDS.md). Work is tracked as [GitHub issues](https://github.com/adrianjim25/sic/issues).
