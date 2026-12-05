# 0009. The lawyer signs the PDF only

Date: 2026-12-02. Decided by the lawyer. It reverses one part of ADR 0007.

## Context

ADR 0007 made the amendment register's signature cover the definition: any change to `definition.json` stopped the body of law from being served until the lawyer went through the review page and its page check again. Moving the defined terms out of the definition (ADR 0008) needed exactly that signing, and it cost the lawyer a wait and a review of headings, spacing fixes and cross-reference patterns that the lawyer does not want to verify.

## Decision

The lawyer signs the base PDF and the amendment register. A changed definition never stops a body of law from being served and never asks for a signature.

- The build no longer compares `definition.json` with the fingerprint the register names. A register still records that fingerprint when it is signed, as a record of what the definition was that day; nothing checks it.
- The review page is no longer offered "because the definition is new", and the terminal's register command signs whether or not the definition changed.
- Agents may write the definition as well as the agent's reading, and the amendment record of a law, by the recipe `docs/agents/prepare-an-amendment.md`: a model's draft, marked `"transcribedBy": "model draft"`, that applies only once the lawyer has approved each wording against the law's scan and the signed register enters the law. The base text, the registers, the approvals and every signature file stay closed to them.

Corrected on 2026-12-05 (issue #191): this record first said the amendment records stay closed to agents, while every record in the Library was already an agent's draft. Agents prepare them by the recipe; only the lawyer approves and signs.

## What still guards the text

- The base PDF's signed fingerprint: the words come from the bytes the lawyer signed (ADR 0004).
- The mechanical check: the words of the split are compared with a second reading of the same PDF, so a split that drops or changes words fails.
- The identity history in the signed register: a split that adds, loses or renames a provision does not match it and is not served.

## Accepted cost

A mistaken definition can still change what is shown without changing a word the mechanical check counts: a line wrongly set aside as a page header, a heading attached to the wrong provision, a spacing fix, a cross-reference pattern that links wrongly. Nothing stops such a change from being served. The lawyer accepts this: the check report and the trial build's report show what was set aside and found, and the lawyer notices the rest by using the tool.
