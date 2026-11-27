# Lex Workbench

A legal research tool for one Puerto Rico litigator's own practice. It holds the text of the bodies of law they litigate under, so that the lawyer and the lawyer's agents read the same text.

## Language

### What is held

**Library**:
The stored text of every body of law the lawyer holds, with each provision's text status and links. It is the one thing the lawyer and the lawyer's agents both read.
_Avoid_: platform, corpus, database, store

**Body of law**:
One instrument held in full, such as the Reglas de Procedimiento Civil de Puerto Rico.
_Avoid_: corpus, code, statute (as a general name)

**Provision**:
A numbered unit of a body of law that has text of its own and is cited by its number, such as Regla 47 or Regla 52.2.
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

**Text status**:
What is vouched for about a provision's text: where it came from, the date it is checked through, and each known later amendment with whether it has been applied. It also flags any bill awaiting signature that would amend the provision.
_Avoid_: currency, "in force", verified (on its own)

**Amendment watch**:
The check of the legislature's record for measures that touch a body of law held in the Library. It raises flags on provisions and never changes their words.
_Avoid_: scraper, cron job, monitor

**Address**:
What a lawyer cites to name a provision or an inciso: the body of law, the provision's number as currently printed, and the inciso's label where there is one. A law that renumbers a provision changes its address.
_Avoid_: ID, key, permalink

**Provision identity**:
What stays the same about a provision when a law renumbers it: the body of law, the number it had when it first entered the Library, and the source that brought it in.
_Avoid_: ID, key, internal identifier

**Defined term**:
A word or phrase that a body of law itself gives a meaning to, such as "sentencia" in Regla 42.1.
_Avoid_: keyword, concept

**Amendment register**:
The lawyer's signed list of every law known to amend a body of law, with the provisions each one touches.
_Avoid_: manifest, inventory, changelog

### Where it is read

**Reader**:
The visual place where the lawyer reads and checks the Library with their own eyes.
_Avoid_: platform, workplace, viewer

### Links between provisions

**Cross-reference**:
A place where the text of one provision names another. It comes from the text itself and reads in both directions: refers to, and referred to by.
_Avoid_: citation, backlink, dependency, inbound link

**Also-read link**:
A link the lawyer adds between two provisions whose texts do not name each other, with a one-line reason. It is the lawyer's judgment, never the text's.
_Avoid_: thematic link, related rule, trap link

### Opinions

**Pinned case**:
An opinion the lawyer attaches to a provision, with a one-line note on what it holds. It is the lawyer's choice; nothing is vouched for about the opinion's text or whether it is still good law.
_Avoid_: annotation, resource, related case

### Notes

**Note**:
Free text the lawyer attaches to a provision. It is the lawyer's own and never part of the text.
_Avoid_: comment, annotation

### Authorities in a draft

**Citation**:
What a draft or an opinion does when it relies on an authority by name. Never used for a link between provisions.
_Avoid_: reference (for this meaning)
