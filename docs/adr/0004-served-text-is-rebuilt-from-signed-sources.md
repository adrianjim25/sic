---
status: accepted
date: 2026-11-27
updated: 2026-11-28
---

# Served text is rebuilt from signed sources, never read from a stored file

> Changed by ADR 0010 (2026-12-05): the verification key is in the user's own Library, not committed to the tool's repository; its changes show in the Library's local history.

An agent working on the lawyer's computer can write any file in this repository, including a built Library. So the tool does not trust one. Each time it starts or reloads, it rebuilds the Library from each body of law's base PDF in each language held, whose fingerprint the lawyer signed, from the lawyer's signed amendment registers, and from amendment operations carrying the lawyer's valid approval. It serves only that result. The stored Library is kept as a record for git and is reported when it differs. Loading the stored file would be simpler and faster, and it is deliberately not done.

## Consequences

- If a base PDF does not match its signed fingerprint, or its mechanical check fails, the tool serves no text from that PDF. Text from the other base PDFs is still served.
- A signed amendment register for each body of law names every known amending law, the provisions it touches, and whether each language's base text already includes it. A law needs an approved operation only in a language whose base text does not include it; where the base text includes the law, that language's text is served from the base. A deleted amendment therefore leaves its provisions marked as amended and not approved in that language, instead of restoring older wording.
- Each register names, for each language, the fingerprint of the base PDF it speaks about. The tool serves no text from a base PDF that its register does not name, so an older PDF the lawyer once signed cannot be paired with a newer register.
- Each register also carries the history of provision identities (ADR 0003). Identities are therefore rebuilt from signed sources too, and do not depend on which amendment operations are still on file.
- Rollback to an older, validly signed state is not prevented, because nothing on the same computer is out of an agent's reach. It is made visible: the register's number and signing date appear on every page and agent answer, and the Reader warns when it is shown an older register than before.
- Page images are rendered from the verified PDF on request, not stored.
- Two things remain outside this protection: the tool's own code and the committed verification key. Changes to either show in git history.
