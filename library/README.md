# The Library folder

This folder holds what the tool builds the Library from, plus the record of the last build.

```
library/
├── bodies/
│   └── <short name>/        one folder per body of law, named by its short name (rpc, lpau)
│       ├── definition.ts    everything the build needs to know about this body of law
│       └── <base text>      the text the definition names
└── library.json             the record of the last build, for git
```

It holds no body of law yet. The Reglas de Procedimiento Civil come first (item 1 of the order of work in issue #1).

## The record is a record, not a source

Every start of the tool runs the build again, and the tool serves only that result (ADR 0004). Then it compares `library.json` with the result. If they differ, it says which provisions differed and rewrites the file. Editing `library.json` changes nothing the Reader shows. The file exists so that git shows every change to a provision's words.

The build is deterministic: the same inputs give the same `library.json`, byte for byte. A start with unchanged inputs leaves the file untouched.
