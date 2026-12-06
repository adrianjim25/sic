# Ingesting a law

This is the one recipe an agent (Claude Code or Codex) follows when the lawyer hands it a PDF and says "Ingest this". It is the only entry point the lawyer needs to know. Claude Code reaches it through the `ingest-a-law` skill, Codex through `AGENTS.md`; both point here.

It does the whole run, from the PDF to one link, and the lawyer does one thing at the end: on the body of law's review page, compare the pages the page check flags and type the passphrase once. That one entry signs the base PDF and the first amendment register together (ADR 0010).

Read first: `GLOSSARY.md`, ADR 0002 (no model writes primary-source text), ADR 0009 (the lawyer signs the PDF only) and ADR 0010 (the Library is the user's own, and the lawyer signs once). `docs/library.md` says what each folder of the Library holds.

## What you do, and what you never do

You work out what the document is, file it, and then follow the two recipes that already say how to describe and read a body of law: `docs/agents/add-a-body-of-law.md` (the definition) and `docs/agents/read-a-body-of-law.md` (the agent's reading). Their steps are written there only; this recipe does not repeat them.

- **No agent ever writes a provision's words (ADR 0002).** The words come from the PDF, read by the tool.
- **You never ask for the passphrase, type it, see it or store it**, and never run `npm run passphrase`. If the lawyer offers it to you, tell them not to: it is typed only on the review page.
- **The Library stays on this computer.** It is ignored by the tool's repository and keeps its own local history with no remote. You never add a remote to it, never push it, and never commit a file of the Library to the tool's repository or open a pull request for it.

## The files you may write

- the copy of the PDF in `library/sources/<short name>/`, written once, by copying the file the lawyer gave you, and never changed afterwards;
- the files the two recipes above allow: `library/bodies/<short name>/definition.json`, `library/sources/<short name>/README.md` and `library/bodies/<short name>/reading.json`;
- the Library's own local history (step 3 and step 10), only through the command in `docs/library.md`, which also writes its `.gitignore` the first time.

Nothing else. Above all: no signature or `.signature.json` file, no amendment register, no approval and no verification key.

## Before anything: tell the lawyer what will happen

Say, in two or three plain sentences: you will check what is installed, file the PDF in the Library, describe its layout and read it, and at the end give one link. The one thing you will need from them is at that link: compare the pages it flags and type their passphrase once. You will never ask for the passphrase.

## The steps

### 1. Check what is installed

Run these from the tool's folder:

```bash
node --version
pdftotext -v
tesseract --list-langs
```

- Node must be 23.6 or later. If it is missing or older, stop and give the lawyer the link <https://nodejs.org/>.
- `pdftotext -v` must print a version (poppler). If not, stop and give the command: Arch `sudo pacman -S poppler`, Debian or Ubuntu `sudo apt install poppler-utils`, macOS `brew install poppler`.
- If `node_modules/` is missing, run `npm ci` yourself.
- Tesseract must list `spa` for a Spanish text (and `eng` for one officially enacted in English). If it is missing, tell the lawyer what they lose and the command, and go on: without it the review page cannot run the page check, and so cannot take their signature; they would have to sign at a terminal instead (the README's "Signing at the terminal"). The command: Arch `sudo pacman -S tesseract tesseract-data-spa`, Debian or Ubuntu `sudo apt install tesseract-ocr tesseract-ocr-spa`, macOS `brew install tesseract tesseract-lang`.

### 2. Work out what the document is

Take the fingerprint of the file exactly as the lawyer handed it over, before you copy or open it with anything else:

```bash
sha256sum "<the file the lawyer gave>"
```

Keep that fingerprint: it goes in your report, and the lawyer compares it with the one the review page shows before signing.

Then compare it with every base PDF the Library holds:

```bash
find library -name '*.pdf' -exec sha256sum {} + 2>/dev/null
```

(On an empty Library it prints nothing.)

If one has the same fingerprint, the Library already holds this very file. That does not mean it was ingested: an earlier run may have stopped after copying it, or the lawyer may have put it in by hand. Find how far it got before you decide. If several files have that fingerprint, decide by the one furthest along, a signed body of law first, and name the others to the lawyer:

- **Under `library/amendments/`**: it is an amending law's scan the Library already holds. Tell the lawyer which law it is, from its path, and stop: do nothing.
- **A body of law's definition names it.** List which file each definition names, as a path from the tool's folder:

  ```bash
  for d in library/bodies/*/definition.json; do node -e 'const p=require("node:path"),f=process.argv[1];console.log(p.basename(p.dirname(f)), p.relative(".", p.resolve(p.dirname(f), JSON.parse(require("node:fs").readFileSync(f,"utf8")).baseText.file)))' "$d"; done
  ```

  If `library/registers/<short name>.json` exists, that body of law has been turned on: it is held. Tell the lawyer which one, and stop: do nothing. If this PDF has no `.signature.json` beside it, also tell them it replaced the PDF that body of law was signed with, which is not supported yet. If not, its preparation is unfinished or waits for the lawyer's signature: **resume it** (below), with that short name.
- **No definition names it, and it is in `library/sources/<folder>/`**: the lawyer put it there, or a run stopped after copying it. **Resume it** (below), with `<folder>` as the short name. If `<folder>` is not a valid short name (step 4), or `library/bodies/<folder>/` holds a definition that names another file, ask the lawyer instead.
- **Anywhere else**: tell the lawyer where it is, and ask what to do.

**Resuming** is this recipe with the PDF already in place, which you still never change: run step 3, take the title from the PDF's own title page, leave out steps 4 and 5, and go on from step 6. Steps 6 and 7 start from whatever files are already there: a definition and a reading that already pass are kept as they are. In your report, say that you resumed an earlier ingestion and what was already done.

If no file in the Library has that fingerprint, read the first pages (`pdftotext -layout -enc UTF-8 -l 5 "<file>" -`) and the titles of the bodies of law the Library holds (`"title"` in each `library/bodies/*/definition.json`), and decide which of these the document is:

- **a new body of law**: a law, code of rules or regulation held in full, which the Library does not hold. Go on with step 3.
- **a newer compilation** of a body of law the Library holds: the same instrument, in a later version. Stop and tell the lawyer that replacing a held body of law's base PDF is not supported yet, and that nothing was done.
- **a law that amends** a body of law the Library holds. Stop this recipe and follow `docs/agents/prepare-an-amendment.md` instead.
- **a bill that is not yet law.** Say plainly that a bill is not ingested as law, since its text would be served as if in force, and that the amendment watch follows bills that touch a body of law the Library holds. Stop.

If the reading has no text (blank pages, or only page numbers), the PDF is a scan. Stop and tell the lawyer: scanned PDFs are not supported.

If you cannot tell which it is, ask the lawyer before you do anything else, and say what made you unsure.

### 3. Record what is already in the Library

Run the command in `docs/library.md`, "The Library's own history", with the message "Before ingesting". The first time, it also creates the Library's own repository, with no remote. If it prints a line starting `STOP`, stop and tell the lawyer what it printed.

### 4. Choose the short name and the title

Propose them yourself, from the PDF's own title page:

- the **title** as the PDF prints it, such as "Ley de Procedimiento Administrativo Uniforme del Gobierno de Puerto Rico";
- a **short name**: lowercase letters, digits and `-`, starting with a letter or digit, at most 100 characters, short and the way lawyers abbreviate it (`lpau`, `ley-38-2017`). It becomes every address of the body of law, and cannot change later without moving everything.

If `library/bodies/<short name>/` or `library/sources/<short name>/` already exists, the name is taken: ask the lawyer for another, offering one. Otherwise go on without waiting, and say which you chose in your report.

### 5. Copy the PDF into the Library

```bash
mkdir -p library/sources/<short name>
cp -n "<the file the lawyer gave>" library/sources/<short name>/<file name>.pdf
sha256sum library/sources/<short name>/<file name>.pdf
```

Name the file after the document, in lowercase letters, digits and `-`. The copy's fingerprint must be the one from step 2. If it is not, stop and tell the lawyer. From here on you never change this file. It has no signature yet, and that is expected: the lawyer signs it at the end.

### 6. Write the definition

Follow `docs/agents/add-a-body-of-law.md` from its step 1 to its step 6, until the trial build passes and every set-aside rule is checked. Its trial build reads the unsigned PDF and says in its report that the PDF is not signed yet; that is expected. Leave out that recipe's own report and history steps: you report once, in step 10.

If that recipe tells you to stop, stop here too, record your work (step 10, its last command) and tell the lawyer why, with the page.

### 7. Write the agent's reading

Follow `docs/agents/read-a-body-of-law.md` from its step 1 to its step 4. Leave out its own report and history steps.

### 8. Make sure the Reader is running

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:4317/
```

If it does not print `200`, start the tool so that it keeps running after you finish (Claude Code: run `npm start` as a background command; Codex or a shell: `nohup npm start >/dev/null 2>&1 &`), wait a few seconds, and check again. If it still does not answer, tell the lawyer to run `npm start` in a terminal in the tool's folder before opening the link.

### 9. Check that the lawyer's agents are connected

Run `claude mcp list` (Claude Code) or `codex mcp list` (Codex). If `sic` is not listed, give the lawyer the one command that connects it, to run once from the tool's folder:

- Claude Code: `claude mcp add --transport http sic http://127.0.0.1:4317/mcp`
- Codex: `codex mcp add sic --url http://127.0.0.1:4317/mcp`

### 10. Record your work, and report

Record your work in the Library's own history, as `docs/library.md` says, with a message naming the body of law ("Ingested lpau: definition and agent's reading").

Then report to the lawyer, in this order and in plain words:

1. **What was ingested**: its title and short name, and that it is a new body of law.
2. **The fingerprint of the file as handed over**, from step 2, in full. The review page shows the fingerprint it is about to sign; they must be the same.
3. **The link**: `http://127.0.0.1:4317/definition-review/<short name>`.
4. **What you are least sure of**: the set-aside rules you are least sure of, and whether you reused a definition, or part of one, from anywhere, and from where. Then every limit of the tool you met, found in one pass over the whole PDF and each with its page, put as a decision, never as a page to look at: what the tool cannot do, what the lawyer would be signing if they sign anyway, and the choices (sign knowing it, do not sign, or ask for a change to the tool).
5. **The one thing left**, in one sentence: "Open the link, compare each page the page check flags and mark it compared, check that the fingerprint matches, then type your passphrase once: that signs the PDF and the amendment register together, and the law is then in the Reader and available to your agents."

Add the connection command from step 9 if it is needed, and the Tesseract command from step 1 if it is missing.

## When to stop and tell the lawyer

Stop, change nothing more, record what you did (step 10's history command) and tell the lawyer when:

- something the tool needs is not installed (step 1);
- the file is a body of law the Library already holds and the lawyer has signed, or an amending law's scan it holds, a newer compilation, a law that amends a held body of law (follow that recipe instead), or a bill (step 2);
- the PDF is a scan with no text;
- you cannot tell what the document is;
- the short name you would choose is taken;
- either recipe you follow tells you to stop: name the reason and the page.

## Redoing a body of law the Library holds

A correction to the definition or to the agent's reading of a body of law the Library holds needs no new signature (ADR 0009). That is not an ingestion: follow `docs/agents/add-a-body-of-law.md` or `docs/agents/read-a-body-of-law.md` directly.
