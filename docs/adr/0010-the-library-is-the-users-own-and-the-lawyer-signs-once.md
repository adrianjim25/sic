---
status: accepted
date: 2026-12-05
---

# The Library is the user's own, kept off the repository, and the lawyer signs a new body of law once, at the end

Decided by the owner in issue #192. It changes ADR 0004 and ADR 0007 where they speak of committed files and of the order of signing, and one rule of issue #191.

## The Library leaves the repository

The tool's repository is public. Until now it also held the owner's Library: the bodies of law, their base PDFs, the signatures, the registers, the amendment records, the watch files and the verification key. Anyone who cloned the tool got the owner's Library, and anyone who added a body of law was told to commit it and open a pull request. A user's statutes should stay on that user's computer.

- **The repository holds the tool only.** Its git ignores the whole `library/` folder and tracks nothing in it; a test fails if it does. What each folder of the Library holds is explained in `docs/library.md`. The tool creates the folder when it first needs it.
- **The Library stays in `library/`, inside the user's copy of the tool**, so that Claude Code and Codex may write there without extra permissions, and every command keeps its default.
- **The Library keeps its own local git history, with no remote.** The ingestion recipe makes it a git repository the first time it runs, and every recipe records its work there at its start (anything left since, such as the lawyer's signatures) and at its end. The history shows every change to a provision's words and lets the lawyer go back. The tool itself never runs git, and nothing checks the history: it is a convenience, not a guard. It is never given a remote and never pushed.
- **The repository's past is not rewritten.** What its old commits hold is public law and a public verification key.
- **Moving the owner's Library is done once, with the owner.** A commit that stops tracking files deletes them from the working folder when it is merged or checked out, so the owner's Library is copied out of the repository before that commit reaches the owner's checkout, and copied back afterwards (`docs/library.md`, "Moving a Library out of the repository").

What this changes in earlier records:

- ADR 0004's last consequence and ADR 0007's say the tool's code and the **committed** verification key stay outside the signed sources, their changes visible in git history. The verification key is now in the user's Library, and its changes show in the Library's local history, where the recipes keep one. The tool's code stays in the repository's history.
- The recipes no longer tell an agent to work on a branch of the tool or open a pull request for a body of law. An agent records its work in the Library's local history instead.
- `CODING_STANDARDS.md` leaves the definitions under `library/bodies/` to git history: that is now the Library's own.

## Signing once, at the end

Adding a body of law took the lawyer to a terminal to sign the base PDF before an agent could start, and to the review page afterwards to sign the register. Issue #191 kept that order on purpose: a PDF was signed in the browser only before any agent had worked on it, so that the lawyer signed bytes no agent had touched. The cost was two visits, a wait between them, and a first step at the terminal.

Now an agent does all of its work first, on a base PDF that is not yet signed, and the lawyer signs once, on the review page:

- **The trial build reads a base PDF that has no signature yet.** It still serves nothing and vouches for nothing, and its report says the PDF is unsigned. A PDF whose signature does not verify is still refused. The Library build is unchanged: it serves only a base PDF whose signed fingerprint verifies (ADR 0004).
- **The review page of a body of law not yet turned on works on an unsigned base PDF**, and shows the PDF's fingerprint beside the passphrase box.
- **One passphrase entry signs the base PDF's fingerprint, then the first amendment register.** Only the bytes with the fingerprint the page showed are signed. If the register cannot be signed once the PDF is, the PDF's signature stays, the page says so, and it offers the register's signing alone.

What replaces #191's rule, so that the lawyer still signs the PDF they handed over:

- the agent reports the fingerprint of the file exactly as it was handed over, before it copies it into the Library;
- the review page shows the fingerprint it is about to sign, so the lawyer can compare the two;
- the page check makes the lawyer look at the PDF's own pages where OCR and the text disagree.

"Sign as received" on the Review page stays, for a PDF the lawyer put in the Library by hand.

No signature is removed, and no agent signs, types, sees or stores the passphrase. ADR 0002 is unchanged: no agent writes a provision's words.

## Accepted cost

An agent on the same computer could put a different PDF in the Library than the one the lawyer handed over. Before, the lawyer's signature came first and such a swap was refused at the next build. Now it is caught only if the lawyer compares the fingerprint the agent reported with the one the review page shows. The page check does not catch it: it compares the PDF's pages with the words read from the same PDF. ADR 0004 already assumes an agent on the computer can write any file, and the lawyer accepts this for one signing instead of two.

## Considered options

- **Keep signing the PDF first.** Rejected: two visits and a terminal step for each body of law, which is why adding one took seven steps.
- **Keep the Library outside the project folder.** Rejected: agents would need permission to write there, and every command would need its path.
- **Keep the Library in a private remote repository.** Rejected: the statutes stay on the user's computer; any backup or sync is the user's own choice.
- **An "ingest" button in the Reader.** Rejected: the tool holds no model (ADR 0001, ADR 0002), so a button could only copy the file and tell the user to ask an agent.
