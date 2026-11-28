# The Library folder

This folder holds what the tool builds the Library from, plus the record of the last build.

```
library/
├── bodies/
│   └── <short name>/        one folder per body of law, named by its short name (rpc, lpau)
│       └── definition.ts    everything the build needs to know about this body of law,
│                            including the base text it names by a path relative to itself
├── sources/                 the base PDFs, kept so the build can be repeated, each with
│                            <file>.signature.json beside it: its fingerprint, signed by the lawyer
├── registers/
│   └── <short name>.json    the body of law's amendment register, signed by the lawyer
├── verification-key.json    the lawyer's verification key, which every signature is checked against
├── library.json             the record of the last build, for git
├── check-report.md          what the last build did to each base text
└── provisions/
    └── <short name>.txt     every heading the last build found, with its pages
```

It holds the Reglas de Procedimiento Civil (`rpc`), split from `sources/rpc/reglas-de-procedimiento-civil-marzo-2023.es.pdf`, under the amendment register `registers/rpc.json`.

## Signed base PDFs

Before the build reads a base PDF, it checks the file's SHA-256 fingerprint against the signed record beside it, and the record's signature against `verification-key.json` (ADR 0004). A PDF with no record, a record that does not verify, or a fingerprint that does not match serves no text, and the tool says why; the other base PDFs are still served. The lawyer sets up the key and signs each PDF with `npm run passphrase` (see the [README](../README.md)). The passphrase and the signing key are never written anywhere.

## Amendment registers

Each body of law is served only under its amendment register, `registers/<short name>.json` (ADR 0004, issue #11). The register lists every law known to amend the body of law: the provisions each touches (by provision identity), and whether each language's base text already includes it. It names the base PDF it speaks about by its fingerprint, and holds the identity history: the identities of the provisions found in the first base PDF. It carries a number that rises each time the lawyer signs it, and the day it was signed.

- A missing register, or one whose signature does not verify, serves no text of that body of law, and the tool says why.
- A base PDF that is not the one the register names serves no text, even if the PDF has a valid signature of its own.
- A law the base text does not include, with no approved operation (issue #12), is known but not approved: a provision it replaces shows its old wording under a "superseded" notice with a link to the law, and a provision it adds shows no wording.
- Every page of the Reader shows each register's number, signing date and latest law. The Reader remembers in the browser the newest register it has shown, and warns on every page if it is later shown an older one.

To add a law, enter it in the file's `laws` list, then sign the register again with `npm run passphrase -- register <short name>` (see the [README](../README.md)). Until then, the edited register does not verify, and no text of that body of law is served.

## The check report and the list of provisions

Every start writes both again from the build. Neither is ever read back.

- `check-report.md` says how each base text was read (for a PDF, the poppler version and options, because extraction can differ between versions), each declared rule that set lines aside (the table of contents, running headers, page numbers, front matter) with how many lines it took, and each inciso label that skips ahead in its sequence.
- `provisions/<short name>.txt` lists every structure heading, rule group and provision in order, with the PDF pages each came from. The lawyer reviews it once against the PDF's headings (issue #1, "Only the lawyer can do these").

## The record is a record, not a source

Every start of the tool runs the build again, and the tool serves only that result (ADR 0004). Then it compares `library.json` with the result. If they differ, it says which provisions differed and rewrites the file. Editing `library.json` changes nothing the Reader shows. The file exists so that git shows every change to a provision's words.

The build is deterministic: the same inputs give the same `library.json`, byte for byte. A start with unchanged inputs leaves the file untouched.
