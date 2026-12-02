## Agent skills

### Issue tracker

Specs and tickets are GitHub Issues on this repo, managed with `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels, unchanged. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

### Adding a body of law

To add a body of law to the Library, follow [the recipe](docs/agents/add-a-body-of-law.md). It names the only files you may write and when to stop and tell the lawyer.

### Reading a body of law

To write or redo the agent's reading of a body of law the Library holds (its defined and governed terms, concepts and implied meanings), follow [the recipe](docs/agents/read-a-body-of-law.md). `library/bodies/<short name>/reading.json` is the only file you may write; the recipe says when to stop and tell the lawyer.
