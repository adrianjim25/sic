# Reading a body of law

This is the one recipe an agent (Claude Code or Codex) follows to write the **agent's reading** of a body of law the Library holds: what the text says beyond its words, starting with its defined terms. Claude Code reaches it through the `read-a-body-of-law` skill, Codex through `AGENTS.md`; both point here, and nothing else repeats these steps.

Read first: `GLOSSARY.md` (agent's reading, defined term), ADR 0002 (no model writes primary-source text) and ADR 0008 (agents do everything around the text). `library/bodies/rpc/reading.json` is the worked example; copy its shape, never its terms.

Running it again on a body of law already read is this same recipe from its first step.

## What you do, and what you never do

You write one file. It says which words the body of law itself gives a meaning to, where each is defined and where the meaning applies. The tool then finds every use of those words by fixed rules, colours them, and shows each definition in the defining provision's own words.

**No agent ever writes a provision's words (ADR 0002).** A definition shown to the lawyer is always the Library's text, never yours. The only words of the law you copy are a term's forms and a sentence you explain (step 3), exactly as printed, and the build checks each against the text.

The lawyer does not sign your file, and approves nothing in it one by one. So nothing in it is taken on trust: at every build the tool checks each item against the text, leaves out any that fails, and reports why.

## The one file you may write

`library/bodies/<short name>/reading.json`, and nothing else.

You never write or change the definition (`definition.json`) under this recipe: it decides how the text is split, and changing it is the work of `docs/agents/add-a-body-of-law.md`. You never write the tool's code, an amendment register, a signature, an approval, an amendment record, `library/library.json`, `library/check-report.md`, the list of provisions, the watch file, the verification key or a base PDF. The trial build's report (`library/trial/`) is written by the tool. You never sign anything and never run `npm run passphrase`.

## The steps

### 1. Run the trial build, and read the whole text

```bash
npm run trial -- <short name>
```

It needs no passphrase and no register, and serves nothing. Its report is `library/trial/<short name>.md`. If it fails, stop and tell the lawyer what it printed: a body of law is read only once its definition passes.

Then read the body of law from its first provision to its last, in order, in the reading the build works from:

```bash
pdftotext -layout -enc UTF-8 library/sources/<short name>/<base PDF> -
```

Read every provision, not a sample. Keep the output out of the repository. For a long body of law you may split the work by chapter among sub-agents, each returning entries for the one file.

### 2. Write the defined terms

A **defined term** is a word or phrase the text gives a meaning to in a sentence: "el término “sentencia” incluye…", "se denominará “tercero demandado”", "un estudio de título reciente significa…". Something the body of law only regulates, without a sentence that says what it means, is not a defined term.

`reading.json` is data checked against a fixed schema (`src/library/definition-file.ts`); a field it does not know refuses the whole file. It holds:

- `writtenBy` and `writtenOn`: who you are ("Claude Code", "Codex") and today's date, as `2026-12-02`.
- `definedTerms`: one entry per term.
  - `term`: the term as its defining provision prints it. It must be one of its `forms`.
  - `forms`: every form the text prints, each exactly as printed: singular and plural, masculine and feminine, and with a capital where the term opens a sentence or a heading. Capitals and accents count. Give only forms that name the same thing wherever they appear; a form that is also an ordinary word elsewhere colours every use.
  - `definedIn`: the defining provision's number ("42.1"). Where one inciso defines the term, add its full label ("34.2(b)", "58.3(c)(2)").
  - `appliesIn`: where the text says the meaning holds. `"body of law"` ("según se usa en estas reglas"), `"defining provision"` ("para propósitos de esta Regla") or `"defining inciso"` ("para los propósitos de este inciso"), which needs an inciso in `definedIn`. When the text does not say, or you are not sure, choose the narrower: a term is never coloured more widely than the text says.
  - `note`, optional: the words of the text that make it a definition and set its scope, for the people who read the file.
- `notDefinitions`: sentences that look like a definition and define no term (step 3). It may be empty (`[]`).

Any object may carry a `note`. Your own words (`writtenBy`, each `reason`) are one line of at most 300 characters.

Write nothing about dates, deadlines or whether a provision is in force.

### 3. Run the trial build, and account for every sentence it lists

```bash
npm run trial -- <short name>
```

In the report, under "The agent's reading" and "Defined terms", read:

- **Each term kept**, with the number of provisions that use it. A count far larger than you expect means a form is an ordinary word; a count of 1 for a term that applies to the body of law means a form is missing.
- **Each item left out**, with the reason: a provision that does not exist, an inciso the provision does not have, a defining provision whose words do not use the term. Correct each.
- **Sentences that look like definitions and are not declared.** The tool searches the text for the strong defining phrases of its language ("significa", "se denomina", "el término “", "la palabra", "la frase", "según se usa"; in English "means", "shall mean", "the term “", "as used in"). Each sentence listed is one of two things:
  - a definition you missed: declare its term;
  - not a definition: add it to `notDefinitions` with its `provision` (the number), its `words` copied from the report exactly, and a one-line `reason` that says what the sentence does instead.

The list is a check of your reading, not the reading itself: many definitions use none of those phrases ("incluye", "se considerará"), and only reading the text finds them.

If the command prints `The agent's reading is not used:`, the file is refused; the line names the field. Correct it.

Run it again until nothing is left out and the list of sentences says `None.` One case may stay listed: a real definition whose term you cannot declare, because the text prints the same word for other things too (the Reglamento del Tribunal Supremo defines “Tribunal”, and also prints "Tribunal de Apelaciones"). Never explain it away as not a definition. Leave it listed, say why in the file's `note`, and tell the lawyer.

### 4. Open a pull request, and report to the lawyer

Commit only `reading.json`, on your own branch cut from a fresh `origin/main`, and open a pull request. Say in it and to the lawyer:

- how many defined terms the reading declares, and each one's provision and scope;
- each sentence you explained as not a definition, with your reason, and any sentence still listed;
- any scope you were unsure of, and any meaning the text gives that the file cannot describe.

The lawyer signs nothing: the terms are served at the tool's next start.

## When to stop and tell the lawyer

Stop, change nothing more, and tell the lawyer when:

- the trial build fails for any reason other than your `reading.json`;
- an item can pass only by changing any file other than `reading.json`;
- the text gives a meaning in a way the file cannot describe: name the provision.
