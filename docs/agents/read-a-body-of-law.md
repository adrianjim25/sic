# Reading a body of law

This is the one recipe an agent (Claude Code or Codex) follows to write the **agent's reading** of a body of law the Library holds: what the text says beyond its words: its defined terms and governed terms, and the concepts and implied meanings an agent reads in it. Claude Code reaches it through the `read-a-body-of-law` skill, Codex through `AGENTS.md`; both point here, and nothing else repeats these steps.

Read first: `GLOSSARY.md` (agent's reading, defined term, governed term, governing provision, mention, concept, implied meaning), ADR 0002 (no model writes primary-source text) and ADR 0008 (agents do everything around the text). The worked example is the invented `test/fixtures/library/bodies/huertos/reading.json`, and the reading of any body of law the Library already holds; copy their shape, never their terms.

Record your work in the Library's own history, as `docs/library.md` says under "The Library's own history": at the start, anything left since the last run; at the end, your own work. Never commit a file of the Library to the tool's repository, never open a pull request for it, and never give the Library's history a remote (ADR 0010).

Running it again on a body of law already read is this same recipe from its first step.

## What you do, and what you never do

You write one file. It says which words the body of law itself gives a meaning to, where each is defined and where the meaning applies. The tool then finds every use of those words by fixed rules, colours them, and shows each definition in the defining provision's own words. It also holds what you infer, each item resting on words you quote: the concepts provisions fall under, and meanings the words imply. The Reader shows those apart from the text, labelled as the agent's reading; the lawyer may dismiss any of them.

**No agent ever writes a provision's words (ADR 0002).** A definition shown to the lawyer is always the Library's text, never yours. The only words of the law you copy are a term's forms, a sentence you explain (step 4) and the words a concept or implied meaning rests on (step 3), exactly as printed, and the build checks each against the text.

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

Read every provision, not a sample. Keep the output out of the Library and the repository. For a long body of law you may split the work by chapter among sub-agents, each returning entries for the one file.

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
- `governedTerms`, optional: one entry per governed term (step 2b).
- `notDefinitions`: sentences that look like a definition and define no term (step 4). It may be empty (`[]`).
- `concepts` and `impliedMeanings`, optional: step 3.

Any object may carry a `note`. Your own words (`writtenBy`, each `reason`, a concept's `name` and `description`, an implied meaning's `words` and `meaning`) are one line of at most 300 characters.

Write nothing about dates, deadlines or whether a provision is in force.

### 2b. Write the governed terms

A **governed term** is a phrase the body of law regulates in a provision or rule group of its own, without a sentence that says what it means: "sentencia sumaria", which Regla 36 governs. The tool colours it wherever it is printed, in a colour of its own, and its side panel names the governing provision as your reading, never as the text's. The governing provision's card lists every provision that uses it, under "Mentioned by name in". The lawyer may dismiss it: written again as it was, it stays dismissed, so do not write it again.

- Take a phrase only when it names the same thing wherever it appears. "Embargo" in the Rules is a provisional remedy in Regla 56 and a step of execution in Regla 51: leave it out.
- Leave ordinary words out ("procedimiento", "notificación", "el tribunal"), however often a title uses them.
- The trial build's report lists, under "Titles other provisions use", each title whose words other provisions use, with counts. It is a starting list, never a rule: read each, and declare none you would not declare without it.

Each entry holds:

- `term`: the phrase as the text prints it. It must be one of its `forms`.
- `forms`: every form the text prints, exactly as printed, as for a defined term. No form may also be a form of another term of either kind. Where a governed term holds a defined one ("sentencia sumaria" holds "sentencia"), the longer is coloured, and the panel still gives the defined term's definition.
- `governedBy`: the number of each provision or rule group that governs it (`["36"]`). Its title or words, or a rule group's members' words, must use one of the forms.
- `note`, optional: why you read that provision as governing it.

### 3. Write the concepts and implied meanings

These are your inferences, not the text: the Reader labels them as the agent's reading and shows each with the words it rests on, highlighted in the provision.

- `concepts`: one entry per concept, the thing several provisions are about though no sentence names it so ("Sentencia sumaria", "Rebeldía").
  - `name`: a short name, in the language of the text.
  - `description`: one line, in your own words, saying what the provisions under it have in common.
  - `provisions`: each provision under it, as `{ "provision": "36.1", "quote": "…" }`, the quote copied exactly from that provision's words.
- `impliedMeanings`: one entry per meaning the text implies and does not state.
  - `words`: the word or phrase, exactly as the provision prints it.
  - `meaning`: one line, in your own words.
  - `provision` and `quote`: the provision it is read from, and the words of it that bear the meaning out, copied exactly. The quote must be in that provision's words, and so must `words`.
  - `appliesIn`: `"its provision"`, or `"body of law"` when the text uses the words in the same sense throughout. When you are not sure, choose `"its provision"`.

What to write:

- **Quote exactly.** The build checks each quote as a quote link is checked: only spacing and the style of quotation marks may differ. One changed word, or a provision that does not exist, and the whole item is left out.
- **Prefer few well-grounded items to many.** Write a concept only when its provisions plainly belong together, and an implied meaning only when the quoted words bear it out on their own. An item the lawyer dismisses is not shown again, even when you write it again: do not write it again.
- **Write nothing about dates, deadlines or whether a provision is in force.**

When a law changes a provision's words, items quoting the old words are left out at the next build, and the Reader tells the lawyer to run this recipe again.

### 4. Run the trial build, and account for every sentence it lists

```bash
npm run trial -- <short name>
```

In the report, under "The agent's reading", "Defined terms" and "Governed terms", read:

- **Each term kept**, with the number of provisions that use it. A count far larger than you expect means a form is an ordinary word; a count of 1 for a term that applies to the body of law means a form is missing.
- **Each item left out**, with the reason: a provision that does not exist, an inciso the provision does not have, a defining or governing provision whose words do not use the term. Correct each.
- **Concepts and implied meanings kept, and each one left out**, with the reason: a provision that does not exist, or a quote that is not in its words. Correct each.
- **Sentences that look like definitions and are not declared.** The tool searches the text for the strong defining phrases of its language ("significa", "se denomina", "el término “", "la palabra", "la frase", "según se usa", "definido como" and its forms; in English "means", "shall mean", "the term “", "as used in", "defined as"). Each sentence listed is one of two things:
  - a definition you missed: declare its term;
  - not a definition: add it to `notDefinitions` with its `provision` (the number), its `words` copied from the report exactly, and a one-line `reason` that says what the sentence does instead.

The list is a check of your reading, not the reading itself: many definitions use none of those phrases ("incluye", "se considerará"), and only reading the text finds them.

If the command prints `The agent's reading is not used:`, the file is refused; the line names the field. Correct it.

Run it again until nothing is left out and the list of sentences says `None.` One case may stay listed: a real definition whose term you cannot declare, because the text prints the same word for other things too (the Reglamento del Tribunal Supremo defines “Tribunal”, and also prints "Tribunal de Apelaciones"). Never explain it away as not a definition. Leave it listed, say why in the file's `note`, and tell the lawyer.

### 5. Record your work, and report to the lawyer

Record `reading.json` in the Library's own history (see above). Say to the lawyer:

- how many defined terms the reading declares, and each one's provision and scope;
- each governed term, with its governing provision, and any phrase you left out because it names different things in different places;
- each sentence you explained as not a definition, with your reason, and any sentence still listed;
- how many concepts and implied meanings it holds;
- any scope you were unsure of, and any meaning the text gives that the file cannot describe.

The lawyer signs nothing: the reading is served once the Library is built again (the **Build the Library again** button on the Review page, or the tool's next start).

## When to stop and tell the lawyer

Stop, change nothing more, and tell the lawyer when:

- the trial build fails for any reason other than your `reading.json`;
- an item can pass only by changing any file other than `reading.json`;
- the text gives a meaning in a way the file cannot describe: name the provision.
