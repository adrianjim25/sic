---
status: accepted
date: 2026-11-26
updated: 2026-11-28
---

# The Library and Reader run on the lawyer's own computer, not on a hosted service

The lawyer asked whether to host the tool (Vercel or similar) to spare the computer's resources. We decided it runs locally for the first version. The Library is under a megabyte of text and costs the machine almost nothing, while hosting would conflict with three earlier decisions: the parsed text stays private and is not distributed (the Judiciary portal's terms, as summarized in the fact-check, limit reuse to personal or private use); the lawyer's additions are plain files in this repo with git history; and nothing about a matter, including the words an agent searches the Library for and the passages it quotes, leaves the machine.

## Considered options

- **Hosted site.** It buys access from a second device. It needs a login, a hosted database for the lawyer's additions, and it sends agent requests to an outside server.

## Consequences

- The tool makes two kinds of outside call, and neither carries anything about a matter.
  - When the lawyer opens a suggested case or pins a case, it fetches the opinion's file from the Judiciary's site or CourtListener. The request carries only the opinion's address.
  - The amendment watch reads the legislature's public record for the measures it tracks. It runs when the Reader opens after more than a day, or when the lawyer asks.
- The tool has no case search of its own. The lawyer's agents search through their own CourtListener connection.
- If access from a second device is wanted later, the first step is private access to this machine, not a public site.
