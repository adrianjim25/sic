# The Library folder

This folder holds what the tool builds the Library from, plus the record of the last build.

```
library/
├── bodies/
│   └── <short name>/        one folder per body of law, named by its short name (rpc, lpau)
│       └── definition.ts    everything the build needs to know about this body of law,
│                            including the base text it names by a path relative to itself
├── sources/                 the base PDFs, kept so the build can be repeated
├── library.json             the record of the last build, for git
├── check-report.md          what the last build did to each base text
└── provisions/
    └── <short name>.txt     every heading the last build found, with its pages
```

It holds the Reglas de Procedimiento Civil (`rpc`), split from `sources/rpc/reglas-de-procedimiento-civil-marzo-2023.es.pdf`.

## The check report and the list of provisions

Every start writes both again from the build. Neither is ever read back.

- `check-report.md` says how each base text was read (for a PDF, the poppler version and options, because extraction can differ between versions), each declared rule that set lines aside (the table of contents, running headers, page numbers, front matter) with how many lines it took, and each inciso label that skips ahead in its sequence.
- `provisions/<short name>.txt` lists every structure heading, rule group and provision in order, with the PDF pages each came from. The lawyer reviews it once against the PDF's headings (issue #1, "Only the lawyer can do these").

## The record is a record, not a source

Every start of the tool runs the build again, and the tool serves only that result (ADR 0004). Then it compares `library.json` with the result. If they differ, it says which provisions differed and rewrites the file. Editing `library.json` changes nothing the Reader shows. The file exists so that git shows every change to a provision's words.

The build is deterministic: the same inputs give the same `library.json`, byte for byte. A start with unchanged inputs leaves the file untouched.
