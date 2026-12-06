# Sic

A legal research tool for one Puerto Rico litigator's own practice. It holds the text of the bodies of law they litigate under, so that the lawyer and the lawyer's agents read the same text.

## Language

### What is held

**Library**:
The stored text of every body of law the lawyer holds, with each provision's text status and links. It is the one thing the lawyer and the lawyer's agents both read. It is the user's own: it stays on their computer, in the `library/` folder, with a local history of its own, and is never part of the tool's repository (ADR 0010).
_Avoid_: platform, corpus, database, store

**Body of law**:
One instrument held in full, such as the Reglas de Procedimiento Civil de Puerto Rico.
_Avoid_: corpus, code, statute (as a general name)

**Ingesting**:
Bringing a PDF into the Library by handing it to an agent with "Ingest this". The agent works out whether it is a new body of law, a newer compilation of one held, or a law that amends one, files it, writes the definition and the agent's reading, and ends with one link where the lawyer signs once.
_Avoid_: upload, import, onboarding

**Definition**:
What the tool is told about one body of law's base text: how its headings and numbers are printed, which lines are no part of its provisions, and how its text names other provisions. It decides the text and nothing else: defined terms are in the agent's reading. An agent may write it; the lawyer's signature on the amendment register covers it.
_Avoid_: config, template, parser, layout file

**Provision**:
A numbered unit of a body of law that has text of its own and is cited by its number, such as Regla 47, Regla 52.2 or Sección 3.15 of the LPAU.
_Avoid_: section, rule entry, article (as a general name)

**Rule group**:
A rule heading with numbered provisions beneath it, cited as a whole, such as Regla 36 over 36.1 to 36.7.
_Avoid_: grouping, parent rule, section

**Inciso**:
A lettered or numbered sub-part of a provision where the text marks one, such as 52.2(e). An unlettered paragraph is not an inciso and has no address of its own.
_Avoid_: subsection, subdivision, paragraph (for this meaning)

**Primary source**:
The official text of a law, bill or opinion, as published by the body that issued it.
_Avoid_: source material, official text (used loosely)

**Compilation**:
A body of law's text with its amendments worked in, put together by a named publisher. It is official only when the body that issued the law publishes it.
_Avoid_: consolidated text, codification, official text (used loosely)

**Compiler's note**:
Words a compilation's publisher added inside the text, such as OGP's bracketed notes. They are shown apart and are never part of a provision's text.
_Avoid_: annotation, editor's note, comment

**Front matter**:
Text of a body of law that comes before its first provision, such as an Exposición de Motivos. It can be read, and it has no address.
_Avoid_: preamble (as a general name), introduction

**Governing text**:
The language version of a body of law that prevails when versions differ. For Puerto Rico law it is the Spanish; for a law officially enacted in English, such as a United States federal statute, it is the English, its only text (ADR 0006, addendum).
_Avoid_: original, official version, authoritative text

**Translation**:
An English text of a body of law published by a government body. It is a second text of each provision and never the governing text.
_Avoid_: English version (used loosely), official English, machine translation

**Text status**:
What is vouched for about one text of a provision, in one language: who published it and whether that publisher calls it official, the date it is checked through, and each known later amendment with whether it has been applied. It also flags any bill awaiting signature that would amend the provision, and any such bill that became a law the amendment register does not hold yet.
_Avoid_: currency, "in force", verified (on its own)

**Amendment watch**:
The check of the legislature's record for measures that touch a body of law held in the Library. It raises flags on provisions and never changes their words.
_Avoid_: scraper, cron job, monitor

**Measure notice**:
A measure the amendment watch found whose title names a body of law the Library holds, shown with its number, title and stage until the lawyer follows it or dismisses it. It flags no provision: the watch does not know which ones it touches.
_Avoid_: alert, new bill (a measure may be a joint resolution)

**Address**:
What a lawyer cites to name a provision or an inciso: the body of law, the provision's number as currently printed, and the inciso's label where there is one. A law that renumbers a provision changes its address.
_Avoid_: ID, key, permalink

**L.P.R.A. cite**:
The section of Leyes de Puerto Rico Anotadas under which a provision of a statute is codified, such as 3 L.P.R.A. § 9655. It is a second way to name the provision and is not its address.
_Avoid_: alias, code section, alternate ID

**Second cite**:
A cite a body of law's base text prints in a provision's heading besides its address, such as the L.P.R.A. cite. The definition names it and gives the pattern of the printed cite. A provision can be reached by it, but the tool always names the provision by its address.
_Avoid_: alias, alternate address

**Written style**:
One way a second cite is written, declared in the definition with the places of its numbers, such as "{title} L.P.R.A. § {section}" or "{title} LPRA sec. {section}". A cite reaches a provision only in a declared written style, with its numbers exactly; spacing may differ.
_Avoid_: format, variant

**Provision identity**:
What stays the same about a provision when a law renumbers it: the body of law, the number it had when it first entered the Library, and the source that brought it in.
_Avoid_: ID, key, internal identifier

**Defined term**:
A word or phrase that a body of law itself gives a meaning to in a sentence, such as "sentencia" in Regla 42.1. It applies in the whole body of law, in its defining provision or in its defining inciso, as the text says.
_Avoid_: keyword

**Agent's reading**:
What an agent says about a body of law's text beyond its definition, kept in a file of its own (`reading.json`), checked against the text at every build and never signed. It holds the defined terms, the governed terms, the sentences that look like a definition and define no term, and the concepts and implied meanings. The lawyer may dismiss a governed term, a concept or an implied meaning, but never a defined term; the dismissal is kept with the lawyer's additions.
_Avoid_: annotations, metadata, enrichment

**Concept**:
A name an agent gives to what several provisions are about, with a one-line description in its own words and, for each provision under it, words quoted from it. It is the agent's reading, shown labelled as such, never as the text. Provisions under the same concept are how related provisions are shown.
_Avoid_: topic, tag, category

**Implied meaning**:
A meaning an agent reads into words the text uses without defining them, resting on words quoted from one provision, and holding in that provision or in the whole body of law. It is the agent's reading, never a defined term.
_Avoid_: interpretation, gloss

**Governed term**:
A phrase a body of law regulates in a provision or rule group of its own without defining it in a sentence, such as "sentencia sumaria", which Regla 36 governs. Which provision governs it is an agent's reading, so it is shown in its own colour and never as the text's.
_Avoid_: defined term (it has no definition), keyword

**Governing provision**:
The provision or rule group an agent's reading says governs a governed term. Its title or words, or a rule group's members' words, must use the term.

**Mention**:
A place where a provision's words use a governed term. A governing provision's card lists them under "Mentioned by name in".
_Avoid_: cross-reference, which names a number

**Amendment register**:
The lawyer's signed list of every law known to amend a body of law, with the provisions each one touches and whether each language's text includes it. It also keeps the history of provision identities.
_Avoid_: manifest, inventory, changelog

**Amendment record**:
One later law's transcribed wording, for each provision it touches, with the law's dates, a link to its PDF and the fingerprint of the scan it was read from. It is a draft, never served, until the lawyer approves it.
_Avoid_: patch, diff, amendment file

### What vouches for the text

**Passphrase**:
The secret only the lawyer knows, which the signing key is made from each time the lawyer signs. It is never stored, so no agent or other program on the computer can sign.
_Avoid_: password, PIN

**Signed fingerprint**:
A base PDF's fingerprint, signed with the passphrase: on the body of law's review page, in the same act as its first amendment register, or when the lawyer puts the PDF in by hand. The tool serves no text from a PDF that does not match its signed fingerprint.
_Avoid_: hash, checksum (as a name for the signed record)

**Approval**:
The lawyer's signature, made with the passphrase, over a fingerprint of exactly one operation in an amendment record: the law, the scan, the provision, the operation, the language and the wording. Any change to what it covers withdraws it.
_Avoid_: sign-off, review (for the record itself), acceptance

**Hand-applied text**:
A provision's words taken from an approved amendment record instead of the base text. The lawyer's approval is its only check.
_Avoid_: patched text, manual edit

**Trial build**:
A run of the build for one body of law that is not yet served, before its amendment register is signed, and on a base PDF that may not be signed yet. It vouches for nothing and serves nothing; it shows whether the definition splits the base text and passes the checks.
_Avoid_: dry run, preview, test build

**Broken word**:
A word a PDF prints in two pieces, the first ending its line with a hyphen ("pro-" and "ceedings"). Where the definition declares `lineEndHyphens`, the Library serves it whole, with its hyphen or without it, as the definition declares or as the base text prints it whole elsewhere; a break neither settles fails the build (ADR 0011).
_Avoid_: hyphenation, soft hyphen

**Page check**:
A comparison, in order, of what OCR sees on each page of a base PDF with the words read from it, which flags the pages the lawyer must compare by eye. A flagged page that an exclusion sets aside whole serves nothing, so it is shown apart and not compared. The lawyer marks each other flagged page as compared, or as not matching, which blocks signing until the mark is withdrawn. The OCR's words are never the Library's text.
_Avoid_: OCR check, coverage check, visual check

### Where it is read

**Reader**:
The visual place where the lawyer reads and checks the Library with their own eyes.
_Avoid_: platform, workplace, viewer

**Quote link**:
A link the tool makes to quoted words, once it has checked they are in a provision: it carries the provision identity, the address at the time, the language and the words, and opens the Reader with the words highlighted. Only differences in whitespace and in the style of quotation marks are ignored when checking.
_Avoid_: citation, pin cite

### Links between provisions

**Cross-reference**:
A place where the text of one provision names another, in the same body of law or in another one the Library holds. It comes from the text itself and reads in both directions: refers to, and referred to by.
_Avoid_: citation, backlink, dependency, inbound link

**Outside reference**:
A place where a provision names a body of law the Library does not hold. It is marked as such and leads nowhere inside the Library.
_Avoid_: external link, dangling reference, missing target

**Also-read link**:
A link the lawyer adds between two provisions whose texts do not name each other, with a one-line reason. It is the lawyer's judgment, never the text's.
_Avoid_: thematic link, related rule, trap link

### What the lawyer adds, and what agents suggest

**Addition**:
An also-read link, a pinned case or a note. It is the lawyer's own and is kept apart from the text.
_Avoid_: annotation, user data, metadata

**Suggestion**:
A case or an also-read link that an agent leaves on a provision for the lawyer to consider. It is marked as the agent's and becomes an addition only when the lawyer accepts it.
_Avoid_: recommendation, proposal, draft addition

### Opinions

**Pinned case**:
An opinion the lawyer attaches to a provision, with a one-line note on what it holds and a kept copy of the opinion as the lawyer saw it. It is the lawyer's choice; nothing is vouched for about the opinion's text or whether it is still good law.
_Avoid_: annotation, resource, related case

### Notes

**Note**:
Free text the lawyer attaches to a provision. It is the lawyer's own and never part of the text.
_Avoid_: comment, annotation

### Authorities in a draft

**Citation**:
What a draft or an opinion does when it relies on an authority by name. Never used for a link between provisions.
_Avoid_: reference (for this meaning)
