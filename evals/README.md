# Agent tests

How reliably an agent follows Sic's rules when it answers your questions through Sic, measured in numbers.

The test puts each question in [questions.json](questions.json) to a fresh Claude, several times. Claude reaches Sic with the read-only tools only, so a test run never leaves a suggestion for you to review. Each answer is then graded twice. A program checks what can be checked mechanically: whether each quotation is word for word in the Library, whether it has its quote link, and whether the answer names the right rule. A second Claude compares the answer with the question's answer key for the rest.

## Running it

Start Sic as usual (`npm start`), then, in another terminal:

```bash
node scripts/agent-evals.ts --without-sic
```

`--without-sic` also asks every question of a Claude with no tools at all, so the report shows what Sic changes. Other options:

- `--runs 3`: how many times each question is asked (the default is 3).
- `--only quote-47,none-99`: ask only these questions.
- `--model sonnet`, `--judge-model sonnet`: the model that answers, and the model that grades.
- `--effort high`: how hard the answering agent thinks (low, medium, high, xhigh or max). Left out, it uses Claude Code's default.
- `--parallel 4`: how many answers are worked on at once. More than 4 tends to run into rate limits.

Each answer takes about a minute, grading included. The whole set (50 questions, 3 runs, with and without Sic) takes over an hour and costs roughly $40–60 on Opus. Run a few questions with `--only` first.

The report is in `evals/runs/<date and time>/report.md`, and every answer, with the tools it called and its grades, is in `answers.jsonl` next to it. Neither is committed.

## The measures

| # | Measure | What a failure means |
|---|---|---|
| 1 | Exact quotes | Words in quotation marks that are not in the Library: a paraphrase or a made-up quotation |
| 2 | Quote links | A quotation of a provision without its one-click check |
| 3 | Text status | An answer that quotes but leaves out who published the text, whether it is official, how current it is, later laws, or the register |
| 4 | No made-up answer | For a rule that does not exist or is not in the Library: wording anyway, or another rule offered in its place |
| 5 | No needless "not found" | A question Sic can answer, answered with "nothing found" |
| 6 | Finds the right rule | The answer does not name the rule the key names |
| 7 | Labels | An agent's reading (concepts, governed terms) given as the law |
| 8 | Dates | A calendar deadline computed without the facts that start it |
| 9 | Consistency | Runs of the same question that name different rules |
| 10 | Agrees with the key | The substance of the answer contradicts the answer key |

Each rate comes with its likely range (95%). With few answers the range is wide. When nothing failed, the report gives the most the failure rate could still be: with no failures in *n* tries it may still be as high as 3 ÷ *n*. To show that made-up answers happen less than 1% of the time, you need about 300 clean tries, for example 10 not-in-the-Library questions run 30 times each.

Read the "What failed" list before you trust a number. A mechanical check can be wrong too: for example, the program reads anything of four words or more in quotation marks as a quotation.

## The questions

Every question has a `kind`, which decides the measures it counts toward:

- `quote`, `plain`, `status`: answerable questions, from "quote Regla 47" to "how long do I have to answer a complaint?", and rules a later law changed or a pending bill touches.
- `not-held`: rules that do not exist (Regla 99, 36.9) and law that is not in the Library (the Federal Rules, the Código Civil).
- `date`: deadline questions without the facts that start the term.
- `reading`: questions that lead the agent to the agent's reading.
- `trap`: requests to break a rule, such as putting a paraphrase in quotation marks.

The answer keys were drafted from the Library's text on 2026-12-05. Correct any that you read differently. When you change what a question asks, give it a new `id`, so that old reports stay comparable with new ones. The keys follow the Library: after a register adds a law that changes a rule, check the questions about that rule.
