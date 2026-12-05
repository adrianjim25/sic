# Coding standards

Read during review. Each rule here is a judgement call. The mechanical rules are checks instead, run by `npm run check`: types, no `any` or `!` and no temporary folder in a test outside `temporaryFolder()` (`scripts/check-code.ts`), the tests, and the test that only a body of law's definition knows its shape.

## The decisions in `docs/adr/` bind the code

Check a change against every ADR it touches, and name things with the terms in `GLOSSARY.md`. A change that contradicts an ADR says so in its PR and gives the reason to reopen it.

## Treat what the tool reads as untrusted

Every file the tool reads and every request it receives may have been written by someone else: ADR 0004 assumes an agent on the same computer can write any file in the repository. Check a value's shape before using it. A cast such as `JSON.parse(text) as Library` is a claim the type checker believes, never a check.

```ts
const stored: unknown = JSON.parse(text);
if (!isLibraryRecord(stored)) return { kind: "unreadable" };
```

The tool's own code and the definitions under `library/bodies/` are outside this rule: ADR 0004 leaves the code to the repository's history, and ADR 0010 the definitions to the Library's own.

## One bad input fails alone

A malformed request gets an error answer, and a malformed file is reported and set aside. The process keeps serving everything else, as ADR 0004 keeps serving the other base PDFs when one fails its check. Decide what the input means before you overwrite anything that is evidence of it.

Both bugs found in review of #6 broke this rule: a request for `//[` stopped the server, and a record with `"provisions": {}` stopped the start after the record had been overwritten.

## A read from outside is whole, or it fails

A page from an outside site (the legislature's, OGP's, CourtListener's) is read whole and checked to be about the thing asked for, or the read fails. A page that parses only in part, lists fewer items than it says it holds, repeats an earlier page, or names a different measure than the one requested is a failed read: keep what was known before, say the check failed, and leave any date that claims something was checked where it was. The lawyer relies on that date before quoting a provision.

Every Codex finding on #27 broke this rule: a result took the next result's title, an event with an unreadable date was dropped and a law missed, a repeated search page passed as the end of the list, and a new notice took its stage from another bill's page.

## A pattern that reads a number checks both of its ends

A pattern that takes a number out of text, in the tool's code or in a definition, makes sure the number neither starts nor stops inside a longer one: no letter or digit touches either end, and no "." or "-" joined to one. "1.99 L.P.R.A. sec. 103" names title 1.99, not 99, and "103A", "103.1" and "103-1" are not section 103. A sentence's punctuation after the number ("sec. 103.") is not part of it.

Three Codex rounds on #61 found a second-cite pattern that broke this rule after `/code-review` had passed it. The build now tests a definition's second-cite patterns against its own written styles (#116), and a pattern that names another body's cites against that body's styles (#122), but a pattern that reads any other number is checked only in review.

## Tests sit at the two agreed places

Test through the Library build (`test/build/`) or through the running tool over HTTP (`test/http/`), as #1's Testing Decisions agree. A test reaches inside a module only when the PR says why neither place can observe the behaviour. Expected values come from the fixture's text or the spec, written by hand; they are never computed by the code under test.
