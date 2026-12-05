# Preparing an amendment

This is the one recipe an agent (Claude Code or Codex) follows to prepare the **amendment record** of a law that amends a body of law the Library holds: the law's dates, a link to its PDF, the fingerprint of the scan, and for each provision it touches what it does and its new wording, as a draft for the lawyer to approve. Claude Code reaches it through the `prepare-an-amendment` skill, Codex through `AGENTS.md`; both point here, and nothing else repeats these steps.

Read first: `GLOSSARY.md` (amendment record, approval, amendment register, provision identity, hand-applied text), ADR 0002 (no model writes primary-source text), ADR 0003 (additions follow provision identity), ADR 0004 (served text is rebuilt from signed sources) and ADR 0009 (what agents may write). The invented record `test/fixtures/amendments/ley-3-2026.json` is the worked example, with the records of any body of law the Library already holds; copy their shape, never their wording.

## What you do, and what you never do

The lawyer gives you a request copied from the Review page: a law that passed, touches a body of law the Library holds, and is "Not prepared yet". You write that one law's amendment record: a **draft**. Nothing in it is served until the lawyer reads each wording against the law's scan on its review page and approves it with the passphrase, and the law is in the body of law's signed amendment register.

Your wording is a model's draft, and the record says so: every operation you write has `"transcribedBy": "model draft"`. It is read against the scan and approved by the lawyer, word by word, before it is the Library's text (ADR 0002). So copy the law's new wording exactly as the law prints it: never correct, complete, modernise, translate or summarise it, and never fill a word you cannot read. Where you cannot read a word, stop (see below).

## The files you may write

Exactly two, in `library/amendments/<short name>/`, and nothing else:

- `<record name>.json`, the amendment record for the one law named in the request;
- `<record name>.pdf`, the law's PDF exactly as you downloaded it from the link the record names. You never change its bytes.

The record name is the law's name in lowercase with `-` between its parts: `Ley 245-2026` is `ley-245-2026`.

You never write or change the tool's code, an amendment register (`library/registers/`), an approval (`.approval.json`), a second draft (`.second-draft.json`), a signature or `.signature.json` file, a definition, an agent's reading, the watch file, `library/library.json`, `library/check-report.md`, the list of provisions (`library/provisions/`), the verification key or a base PDF. You never sign anything, never approve anything and never run `npm run passphrase`: signing and approving are the lawyer's acts.

## Before you start

- The body of law is in the Library and its base PDF's signature verifies: it is listed as "In force" on the Review page.
- No record for this law is in `library/amendments/<short name>/` yet.
- Run `npm ci` if `node_modules/` is missing.
- Record your work in the Library's own history, as `docs/library.md` says under "The Library's own history": at the start, anything left since the last run; at the end, your own work. Never commit a file of the Library to the tool's repository, never open a pull request for it, and never give the Library's history a remote (ADR 0010).

## The steps

### 1. Find the law and its PDF

Open the bill's page on the legislature's site, from the request. Find the law it became and the link to the law's PDF on SUTRA. Download that PDF, unchanged, to `library/amendments/<short name>/<record name>.pdf`, and take its fingerprint:

```bash
sha256sum library/amendments/<short name>/<record name>.pdf
```

### 2. Read the law

```bash
pdftotext -layout -enc UTF-8 library/amendments/<short name>/<record name>.pdf -
```

Read every page. If the reading has no text, read the page images. Find the day the law was approved, its effective-date clause as enacted, and each provision of the body of law it replaces, adds or renumbers.

### 3. Write the record

Write `library/amendments/<short name>/<record name>.json`, in the shape of the worked example:

- `bodyOfLaw`: the short name; `law`: the law as it is cited (`"Ley 245-2026"`); `lawApprovedOn`: the day, written as `2026-11-28`; `effectiveDate`: the effective-date clause, word for word; `pdf`: the link to the law's PDF; `scan`: `{ "file": "<record name>.pdf", "sha256": "<its fingerprint>" }`.
- `operations`: one for each provision the law touches, each with `"language": "es"` (or `"en"` for a law enacted in English) and `"transcribedBy": "model draft"`:
  - `"operation": "replace"` with the provision's `identity` and its new `wording`;
  - `"operation": "add"` with the new provision's `identity` (`"<short name> <number> from <record name>"`), the identity of the provision it follows in `after`, its `title` and its `wording`;
  - `"operation": "renumber"`, once for the whole law, with its `map`: each provision's `identity`, its `addressAtTheTime` and the address it `becomes`.
- A provision is named by its **identity**, never by its number alone: the identities are in the body of law's register, `library/registers/<short name>.json`, under `identities`, and in the records of earlier laws.
- `wording` is a list of paragraphs, each with its `words` and its `depth` (0 for the provision's own text, 1 for an inciso under it, and so on), and its `inciso` label where it has one, as the worked example shows.

### 4. Check that the tool reads the record

Start the tool (`npm start`) and open the Review page. The law must be listed under "Needs you" with "Open the record", not under "Problem". Open the record: every change must show its wording before and after, and the law's scan beside it. A record listed under "Problem", or a change the page says it cannot approve, is mended in the record and checked again.

### 5. Record your work, and report to the lawyer

Record the two files in the Library's own history (see "Before you start"). Say to the lawyer:

- the law, the bill it came from, and each provision it touches, by its number and title;
- that it is not in the amendment register yet, and the entry the register needs (each provision it touches and how), for the lawyer to enter and sign: until then nothing in the record applies;
- every place in the law you found hard to read, with its page, so the lawyer reads it first.

The lawyer approves the record on its review page; you approve nothing.

## When to stop and tell the lawyer

Stop, change nothing more, and tell the lawyer when:

- the body of law is not in force on the Review page, or a record for this law is already there;
- the law's PDF cannot be found or downloaded, or a word of the new wording cannot be read;
- the law touches a provision the Library does not hold, or does something a record cannot hold, such as repealing a provision: name the provision;
- anything in this recipe would need a change to any file other than the record and the law's PDF.
