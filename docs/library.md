# The Library folder

The `library/` folder at the root of your copy holds what the tool builds the Library from, plus the record of the last build. It is yours (ADR 0010): the tool's repository ignores the whole folder, so nothing in it is committed to the tool or sent anywhere, and the tool creates it when it first needs it. It keeps a local history of its own instead (see "The Library's own history" below). Pulling a new version of the tool leaves it untouched. One git command does reach it: a "clean everything" command with the option that also deletes ignored files, `git clean -x` (as in `git clean -fdx`), deletes the whole Library. Never run it in your copy.

```
library/
├── bodies/
│   └── <short name>/        one folder per body of law, named by its short name (rpc, lpau)
│       ├── definition.json  everything the build needs to know about this body of law, as data
│                            the build checks against a fixed schema and never runs (ADR 0007),
│                            including the base text it names by a path relative to itself
│       └── reading.json     the agent's reading: the body of law's defined terms. No signature
│                            covers it; the build checks each item against the text (ADR 0008)
├── sources/                 the base PDFs, kept so the build can be repeated, each with
│                            <file>.signature.json beside it: its fingerprint, signed by the lawyer
├── registers/
│   └── <short name>.json    the body of law's amendment register, signed by the lawyer
├── amendments/
│   └── <short name>/        one amendment record per later law (<name>.json), the law's scan
│                            beside it, and <name>.json.approval.json once the lawyer approves it
├── watch/
│   └── <short name>.json    the amendment watch's file: the bills it follows, its notices and its last check
├── verification-key.json    the lawyer's verification key, which every signature is checked against
├── additions/
│   ├── <short name>.json    the lawyer's additions: also-read links, pinned cases, notes, dismissals
│   └── opinions/            the kept copy of each pinned or suggested opinion, by its fingerprint
├── suggestions/
│   └── <short name>.json    what agents suggested, until the lawyer accepts or dismisses it
├── .page-marks/             the pages the lawyer marked compared, one file per base PDF; kept out of git
├── library.json             the record of the last build, kept so that the Library's history shows every change to a provision's words
├── check-report.md          what the last build did to each base text
├── provisions/
│   └── <short name>.txt     every heading the last build found, with its pages
└── trial/
    └── <short name>.md      the last trial build's report, for the agent; kept out of git, never read back
└── .gitignore               written by the ingestion recipe: keeps trial/ and .page-marks/ out of the Library's history
```

Each folder in `bodies/` is one body of law; its base PDF is in `sources/<short name>/`. A body of law is served only once its amendment register is in `registers/`: one without a register is held but not yet turned on, and the Reader sends the lawyer to its review page to finish (see the [README](../README.md#add-another-body-of-law)).

## Signed base PDFs

Before the build reads a base PDF, it checks the file's SHA-256 fingerprint against the signed record beside it, and the record's signature against `verification-key.json` (ADR 0004). A PDF with no record, a record that does not verify, or a fingerprint that does not match serves no text, and the tool says why; the other base PDFs are still served. The lawyer sets up the key once with `npm run passphrase -- setup`, and signs a new body of law's PDF on its review page, with its first amendment register, by one passphrase entry; a PDF put in by hand may also be signed as received on the Review page, or at the terminal (see the [README](../README.md)). The passphrase and the signing key are never written anywhere.

## Amendment registers

Each body of law is served only under its amendment register, `registers/<short name>.json` (ADR 0004, issue #11). The register lists every law known to amend the body of law: the provisions each touches (by provision identity), and whether each language's base text already includes it. It names the base PDF it speaks about by its fingerprint, and holds the identity history: the identities of the provisions found in the first base PDF. It carries a number that rises each time the lawyer signs it, and the day it was signed.

- A missing register, or one whose signature does not verify, serves no text of that body of law, and the tool says why.
- A base PDF that is not the one the register names serves no text, even if the PDF has a valid signature of its own.
- A law the base text does not include, with no approved operation (see below), is known but not approved: a provision it replaces shows its old wording under a "superseded" notice with a link to the law, and a provision it adds shows no wording.
- Every page of the Reader shows each register's number, signing date and latest law. The Reader remembers in the browser the newest register it has shown, and warns on every page if it is later shown an older one.

A register holding a character that a terminal could act on instead of showing (an escape sequence, a bidirectional override, an invisible character) is refused by the register command before it asks for the passphrase, and is not read by the build, so the lawyer always signs what was on the screen.

To add a law, enter it in the file's `laws` list, then sign the register again with `npm run passphrase -- register <short name>` (see the [README](../README.md)). Until then, the edited register does not verify, and no text of that body of law is served.

## Amendment records and approvals

A later law's wording enters the Library only through the approval gate (ADR 0002, issue #12). Its transcription is an **amendment record**, `amendments/<short name>/<name>.json`, which holds one law: its number (`law`), the day it was approved (`lawApprovedOn`), its effective-date clause, a link to its PDF on SUTRA (`pdf`), the scan the wording was read from with its SHA-256 fingerprint (`scan`), and its operations. A `replace` holds the provision identity and the new wording, which replaces the provision's words whole. An `add` holds the new provision's identity, the one it follows (`after`), its `title` and its wording. A `renumber` holds the law's whole renumbering `map`. Each operation also holds the language and how the wording was transcribed (`typed`, `OCR draft` or `model draft`). Wording is one entry per paragraph with its `depth` and any `inciso`.

A record starts as a draft, and the build never puts a draft's wording into the Library. The lawyer reads each wording against the scan on the Reader's review page (`/review`, issue #13) and approves the record there with the passphrase, or at the terminal with `npm run passphrase -- approve <record>`. Either writes `<record>.approval.json`: for each operation, the day and a fingerprint of exactly what was approved (the law, its PDF's link and the scan's fingerprint, the provision, the operation, the language, how it was transcribed, and the wording), signed with the passphrase. The build applies an operation only if:

- the law is in the register, as not in that language's base text, and the register enters the operation;
- an approval beside the record verifies against `verification-key.json`; and
- the approval's fingerprint is that of the operation as the record now holds it.

A provision so changed shows the law's wording, and its text status says it was applied by hand: the law, the link to its PDF, how it was transcribed and the day the lawyer approved it. Anything else is not applied, and the tool says why at start and in `check-report.md`: an approval that does not verify, one whose record has changed since (a stale approval), one copied from another provision, law or language, or a record for a law not in the register. The tool also says so when the scan beside a record is missing or is not the one the record names; the approval still counts, since it covers the fingerprint the record names. Any edit to a record withdraws its approvals, even one that changes only spacing. A record holding a character that a terminal or page could act on instead of showing (an escape sequence, a carriage return, a bidirectional override, an invisible character) is refused, by the approve command before it asks for the passphrase and by the build, so the lawyer always signs what was on the screen. Deleting a record and its approval leaves the provision known but not approved, as the register still enters the law; the old wording is never served as current.

## The amendment watch

The amendment watch (issue #27) checks the legislature's site, SUTRA, for measures that touch a body of law the Library holds. It runs when the Reader is opened and its last check is more than a day old, and when the lawyer presses "check now" on the Reader. There is no schedule. No model is in it (ADR 0002), and it sends nothing about a matter (ADR 0001): only the address of a measure's page, or the words a body of law is named by for the search by title.

It writes `watch/<short name>.json` and nothing else. It never changes a provision's words and never writes the amendment register: a law it sees enacted enters the register only when the lawyer signs it in. The file holds:

- `amendmentsCheckedThrough`: the day of the last check in which every read succeeded. A check with a failed read leaves it where it was.
- `lastCheck`: when the watch last checked (`at`), and why that check failed (`failed`), if it did. The Reader shows both.
- `pendingBills`: the bills the watch follows, each with its number as printed (`bill`, such as `P. de la C. 887`, or as SUTRA numbers it, such as `PC0887`; the watch compares it with the number on every page it reads, and takes nothing from a page it cannot compare), its page on SUTRA (`page`; when it is left out, the watch looks for the bill's number among the measures whose title names the body of law, and a bill it cannot find fails the check until its page is entered), where it stands (`stage`: `in the legislature`, `sent to the Governor`, `law` or `vetoed`), the day it went to the Governor (`sentToGovernor`), the law it became (`becameLaw`), and the provisions it would amend (`touches`, each by provision identity and address at the time). A bill flags its provisions once it is sent to the Governor, and again once it becomes law, until the law is in the signed register. A bill still in the legislature, or vetoed, flags nothing, though a vetoed bill's page is still read in case the veto is overridden. One entered by hand with no `stage` is taken to be awaiting signature. A page that no longer shows a bill sent to the Governor fails the check and leaves the bill as it was, because fixed rules may misread a page whose wording changed; if the bill really is back in the legislature, the lawyer sets its `stage` by hand.
- `notices`: the measure notices, measures the watch found whose title names the body of law, in the words its definition gives (`measureTitles`, or else its title and `citedAs`), that the file did not already know. The legislature's "amends" field is not always filled in, so the watch does not rely on it. A notice shows its number, title, filing date and where it stands; the watch does not know which provisions it touches. To follow one, the lawyer moves it to `pendingBills` with the provisions it touches, or adds `"dismissed": true` to a notice that touches none: the notice stays in the file, so it is not found again, and the Reader no longer shows it.

The watch keeps any field in the file it does not read. A file it cannot read is reported and never overwritten.

## The check report and the list of provisions

Every start writes both again from the build. Neither is ever read back.

- `check-report.md` says how each base text was read (for a PDF, the poppler version and options, because extraction can differ between versions), each declared rule that set lines aside (the table of contents, running headers, page numbers, front matter) with how many lines it took, and each inciso label that skips ahead in its sequence.
- `provisions/<short name>.txt` lists every structure heading, rule group and provision in order, with the PDF pages each came from. The lawyer reviews it once against the PDF's headings (issue #1, "Only the lawyer can do these").

## The trial build

An agent writing a body of law's definition runs the trial build as often as it needs, before the lawyer signs anything (issue #87):

    npm run trial -- <short name> [library folder]

It is the build itself, with that one body of law read without its amendment register, even one it has (no amendment is applied): the base text is read only once its signed fingerprint verifies, or when it has no signature yet (ADR 0010: the lawyer signs it with the register, on the review page; the report then says it is not signed yet, and a signature that does not verify is still refused), then split and checked as at every start, and its cross-references are found against the bodies of law the Library serves and itself. It vouches for nothing and serves nothing, and writes none of the files above but `trial/<short name>.md`, its report for the agent, which says at the top that it needs no register. The `trial/` folder keeps itself out of git, and nothing reads it back. The command ends with a failure when any check fails, each failure with its page and line where it is at one place (a mechanical check's line is counted in its second reading, which for a PDF keeps the order the content is drawn in). A PDF in which no page has words is refused, as by the build: it may be a scan, and scanned PDFs are not supported yet. A page without words is listed, here and in `check-report.md`.

## The record is a record, not a source

Every start of the tool runs the build again, and the tool serves only that result (ADR 0004). Then it compares `library.json` with the result. If they differ, it says which provisions differed and rewrites the file. Editing `library.json` changes nothing the Reader shows. The file exists so that git shows every change to a provision's words.

The build is deterministic: the same inputs give the same `library.json`, byte for byte. A start with unchanged inputs leaves the file untouched.

## The Library's own history

The Library is a git repository of its own, in `library/.git`, with no remote: it is never pushed or sent anywhere. The first recipe that records anything creates it, and every recipe records its work there twice: at its start, anything left since the last run (such as the lawyer's signatures), and at its end, its own work. The tool itself never runs git, and nothing checks the history: it is there so the lawyer can see every change to a provision's words, and go back.

An agent records the Library's state with this one command, run from the tool's folder, with a message saying what changed. Every recipe uses it, at its start and at its end. It creates the Library's own repository if there is none yet, and records nothing unless `library/` is a repository of its own with no remote, so nothing is ever recorded in the tool's repository by mistake:

```bash
mkdir -p library
[ -e library/.git ] || { git -C library init -q && printf 'trial/\n.page-marks/\n' > library/.gitignore; }
if [ "$(git -C library rev-parse --show-toplevel 2>/dev/null)" != "$(cd library && pwd -P)" ]; then echo "STOP: library/ is not a repository of its own. Nothing was recorded."
elif [ -n "$(git -C library remote)" ]; then echo "STOP: the Library's history has a remote. Nothing was recorded."
else git -C library add -A && { git -C library diff --cached --quiet || git -C library commit -q -m "<what changed>"; } && echo "The Library's own history is up to date."
fi
```

If it prints a line starting `STOP`, change nothing more and tell the lawyer what it printed.

If git answers that it does not know who is committing, the computer has no git identity set. Record it for this Library alone, with a name that is not a person's: `git -C library config user.name "Sic Library"` and `git -C library config user.email "library@localhost"`.

Never add a remote to it.

## Moving a Library out of the repository

Until issue #192 the tool's repository tracked the owner's Library. A commit that stops tracking files makes git delete them from the working folder when it is merged or checked out. So the move is done once, by hand, in this order:

1. With the tool stopped, copy the whole folder somewhere outside the repository: `cp -a library ../library-backup`.
2. Bring the change in (`git pull`, or merge it). Git deletes the tracked files in `library/`; files it never tracked stay.
3. Copy the Library back: `cp -a ../library-backup/. library/`. Check that nothing differs: `diff -r ../library-backup library` prints nothing.
4. Make it a repository of its own: run the command above, with the message "The Library, moved out of the tool's repository". It creates the repository, writes `library/.gitignore` and records the whole Library.
5. Start the tool and check that every body of law is served. Keep the backup until you have.

