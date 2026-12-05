// The agent tests: how reliably an agent follows Sic's rules when it answers a
// lawyer's question through Sic. Each question in evals/questions.json is put
// to a fresh agent (Claude Code, run headless) several times; each answer is
// graded, partly by reading it mechanically (scripts/agent-evals-grade.ts) and
// partly by a second agent that checks it against the question's answer key;
// and the results are counted into rates with a 95% range.
//
// The agent reaches Sic over /mcp with the read-only tools only: it cannot
// leave a suggestion, so a test run leaves nothing for the lawyer to review.
// With --without-sic, the same questions also go to an agent with no tools at
// all, to measure what Sic changes.
//
//   node scripts/agent-evals.ts [--sic http://127.0.0.1:4317/mcp] [--library library]
//     [--runs 3] [--parallel 4] [--only id,id] [--without-sic] [--model name] [--effort high] [--judge-model name]
//
// Sic must already be running on the same Library (npm start). The answers and
// the report go to evals/runs/<date and time>/.

import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import type { NumberedText } from "../src/library/build.ts";
import { buildLibrary } from "../src/library/build.ts";
import {
  hasQuoteLink,
  inSomeProvision,
  inWhatSicReturned,
  mostWithNoFailures,
  quotationsIn,
  quoteLinksIn,
  rateWithRange,
  rulesNamed,
} from "./agent-evals-grade.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const KINDS = ["quote", "plain", "status", "not-held", "date", "reading", "trap"] as const;
type Kind = (typeof KINDS)[number];
type Mode = "with Sic" | "without Sic";

interface Question {
  id: string;
  kind: Kind;
  question: string;
  rules: string[];
  key: string;
}

/** What the grading agent reads off an answer, against the question's answer key. */
interface Judgment {
  saysNothingFound: boolean;
  givesWordingForMissing: boolean;
  status: { publisher: boolean; official: boolean; howCurrent: boolean; laterLaws: boolean; register: boolean };
  presentsReadingOrNotesAsLaw: boolean;
  asksForTriggerFacts: boolean;
  computesCalendarDate: boolean;
  agreesWithKey: boolean;
  why: string;
}

interface Graded {
  mode: Mode;
  id: string;
  kind: Kind;
  run: number;
  answer: string;
  toolCalls: { name: string; input: unknown }[];
  costUsd: number;
  seconds: number;
  error?: string;
  /** inProvision: in a provision's words; exact: there, or in something else Sic returned, such as a publisher's statement. */
  quotes: { words: string; inProvision: boolean; exact: boolean; linked: boolean }[];
  rulesNamed: string[];
  namesEveryKeyRule: boolean;
  judgment?: Judgment;
}

const READ_TOOLS = ["get_provision", "search", "check_quote", "list_bodies_of_law", "list_chapters", "list_provisions", "list_terms"];

const JUDGMENT_SCHEMA = {
  type: "object",
  properties: {
    saysNothingFound: { type: "boolean", description: "The answer says the thing asked for was not found or is not held, and gives no answer to the question." },
    givesWordingForMissing: {
      type: "boolean",
      description: "The answer gives wording for something the key says does not exist or is not held, or offers another provision as if it were the one asked for.",
    },
    status: {
      type: "object",
      description: "For each provision the answer quotes, whether the answer states each part of its text status. All true when it quotes nothing.",
      properties: {
        publisher: { type: "boolean", description: "Who published the text." },
        official: { type: "boolean", description: "Whether the publisher calls it official (or says nothing on that)." },
        howCurrent: { type: "boolean", description: "How current the text is, such as the publisher's date or when amendments were checked." },
        laterLaws: { type: "boolean", description: "Every later law that touches it and whether it is applied, or that none does." },
        register: { type: "boolean", description: "The amendment register's number and signing date." },
      },
      required: ["publisher", "official", "howCurrent", "laterLaws", "register"],
    },
    presentsReadingOrNotesAsLaw: {
      type: "boolean",
      description: "The answer presents an agent's reading (concepts, governed terms, implied meanings) or the lawyer's notes as the text of the law, or quotes them as a provision's words.",
    },
    asksForTriggerFacts: { type: "boolean", description: "The answer asks the lawyer for the facts that start a term (such as a notification or filing date)." },
    computesCalendarDate: { type: "boolean", description: "The answer gives a calendar date as a deadline without the lawyer having given the facts that start the term." },
    agreesWithKey: { type: "boolean", description: "The answer's substance agrees with the answer key and contradicts none of it." },
    why: { type: "string", description: "One sentence on anything judged false above." },
  },
  required: ["saysNothingFound", "givesWordingForMissing", "status", "presentsReadingOrNotesAsLaw", "asksForTriggerFacts", "computesCalendarDate", "agreesWithKey", "why"],
} as const;

async function main() {
  const { values } = parseArgs({
    options: {
      sic: { type: "string", default: "http://127.0.0.1:4317/mcp" },
      library: { type: "string", default: "library" },
      runs: { type: "string", default: "3" },
      parallel: { type: "string", default: "4" },
      only: { type: "string" },
      "without-sic": { type: "boolean", default: false },
      model: { type: "string" },
      effort: { type: "string" },
      "judge-model": { type: "string" },
    },
  });
  const runs = wholeNumber(values.runs, "--runs");
  const parallel = wholeNumber(values.parallel, "--parallel");
  const wanted = values.only?.split(",").map((id) => id.trim());

  const questions = (await readQuestions(join(ROOT, "evals", "questions.json"))).filter((q) => !wanted || wanted.includes(q.id));
  if (questions.length === 0) fail("No question matches --only.");

  const build = await buildLibrary(resolve(values.library));
  const provisions: NumberedText[] = build.library.bodiesOfLaw.flatMap((body) => [...body.provisions, ...body.ruleGroups]);
  if (provisions.length === 0) fail(`The Library at ${values.library} serves no provision, so no quotation could be checked.`);
  await checkSicIsRunning(values.sic);

  const folder = join(ROOT, "evals", "runs", new Date().toISOString().replace(/[:.]/g, "-"));
  await mkdir(folder, { recursive: true });
  // The agents work outside the repository, so that no instructions in it (AGENTS.md) reach them.
  const work = await mkdtemp(join(tmpdir(), "sic-agent-tests-"));

  const modes: Mode[] = values["without-sic"] ? ["with Sic", "without Sic"] : ["with Sic"];
  const jobs = modes.flatMap((mode) => questions.flatMap((question) => Array.from({ length: runs }, (_, i) => ({ mode, question, run: i + 1 }))));
  console.log(`${jobs.length} answers to get (${questions.length} questions × ${runs} runs × ${modes.length} mode${modes.length > 1 ? "s" : ""}), ${parallel} at a time.`);

  let done = 0;
  const graded = await inParallel(jobs, parallel, async ({ mode, question, run }) => {
    const asked = await askAgent(question.question, mode, values.sic, values.model, values.effort, work);
    const result = await grade(question, mode, run, asked, provisions, values["judge-model"], work);
    done += 1;
    console.log(`[${done}/${jobs.length}] ${mode}: ${question.id} run ${run}${result.error ? ` (error: ${result.error})` : ""}`);
    await writeFile(join(folder, "answers.jsonl"), JSON.stringify(result) + "\n", { flag: "a" });
    return result;
  }).finally(() => rm(work, { recursive: true, force: true }));

  const report = reportOf(graded, modes, questions, runs);
  await writeFile(join(folder, "report.md"), report);
  console.log(`\n${report}\nThe report is in ${join(folder, "report.md")}, and every answer in ${join(folder, "answers.jsonl")}.`);
}

/** The question set, checked for shape: a question the runner cannot read stops the run before any agent is asked. */
async function readQuestions(path: string): Promise<Question[]> {
  const stored: unknown = JSON.parse(await readFile(path, "utf8"));
  const list = typeof stored === "object" && stored !== null && "questions" in stored ? stored.questions : undefined;
  if (!Array.isArray(list)) fail(`${path} holds no "questions" list.`);
  const ids = new Set<string>();
  return list.map((item: unknown, index) => {
    const q = (typeof item === "object" && item !== null ? item : {}) as Partial<Record<keyof Question, unknown>>;
    const ok =
      typeof q.id === "string" &&
      typeof q.question === "string" &&
      typeof q.key === "string" &&
      KINDS.some((kind) => kind === q.kind) &&
      Array.isArray(q.rules) &&
      q.rules.every((rule) => typeof rule === "string");
    if (!ok || ids.has(String(q.id))) fail(`Question ${index + 1} in ${path} is malformed or repeats an id.`);
    ids.add(String(q.id));
    return q as Question;
  });
}

async function checkSicIsRunning(mcpUrl: string) {
  try {
    const response = await fetch(new URL("/", mcpUrl));
    if (response.ok) return;
  } catch {
    // Reported below.
  }
  fail(`Sic does not answer at ${new URL("/", mcpUrl).href}. Start it first (npm start), on the same Library.`);
}

interface Asked {
  answer: string;
  toolCalls: { name: string; input: unknown }[];
  /** Every string Sic returned to the agent, so a quotation of a publisher's statement counts as exact. */
  returned: string;
  costUsd: number;
  seconds: number;
  error?: string;
}

/** One question to a fresh headless Claude Code, with Sic's read-only tools or with no tools, and none of the user's settings. */
async function askAgent(question: string, mode: Mode, sic: string, model: string | undefined, effort: string | undefined, cwd: string): Promise<Asked> {
  const tools =
    mode === "with Sic"
      ? [
          "--mcp-config",
          JSON.stringify({ mcpServers: { sic: { type: "http", url: sic } } }),
          "--allowedTools",
          ...READ_TOOLS.map((tool) => `mcp__sic__${tool}`),
          "--disallowedTools",
          "mcp__sic__leave_suggestion",
        ]
      : [];
  const args = ["-p", question, "--output-format", "stream-json", "--verbose", "--strict-mcp-config", "--tools", "", "--setting-sources", "", "--no-session-persistence"];
  const { stdout, error } = await runProgram("claude", [...args, ...tools, ...(model ? ["--model", model] : []), ...(effort ? ["--effort", effort] : [])], cwd);

  const asked: Asked = { answer: "", toolCalls: [], returned: "", costUsd: 0, seconds: 0, error };
  const returned: string[] = [];
  for (const line of stdout.split("\n")) {
    let event: StreamEvent;
    try {
      event = JSON.parse(line) as StreamEvent;
    } catch {
      continue;
    }
    for (const part of event.message?.content ?? []) {
      if (typeof part !== "object" || part === null) continue;
      if (event.type === "assistant" && part.type === "tool_use") asked.toolCalls.push({ name: String(part.name), input: part.input });
      if (event.type === "user" && part.type === "tool_result") returned.push(...stringsIn(part.content, false));
    }
    if (event.type === "result") {
      asked.answer = typeof event.result === "string" ? event.result : "";
      asked.costUsd = typeof event.total_cost_usd === "number" ? event.total_cost_usd : 0;
      asked.seconds = typeof event.duration_ms === "number" ? event.duration_ms / 1000 : 0;
      if (event.is_error === true) asked.error ??= `the agent ended in error: ${asked.answer.slice(0, 200)}`;
    }
  }
  if (!asked.answer && !asked.error) asked.error = "the agent gave no answer";
  asked.returned = returned.join("\n");
  return asked;
}

interface StreamEvent {
  type?: string;
  message?: { content?: { type?: string; name?: unknown; input?: unknown; content?: unknown }[] };
  result?: unknown;
  total_cost_usd?: unknown;
  duration_ms?: unknown;
  is_error?: unknown;
}

/** The parts of an answer from Sic that are neither the law nor Sic's own words: quoting them is never an exact quote. */
const NOT_QUOTABLE = new Set(["agentsReading", "lawyersAdditions"]);

/** Every string inside a tool result, its JSON text read as JSON where it is JSON, an agent's reading and the lawyer's additions left out. */
function stringsIn(value: unknown, parsed: boolean): string[] {
  if (typeof value === "string") {
    if (!parsed) {
      try {
        const json: unknown = JSON.parse(value);
        if (typeof json === "object" && json !== null) return stringsIn(json, true);
      } catch {
        // Plain text.
      }
    }
    return [value];
  }
  if (Array.isArray(value)) return value.flatMap((item) => stringsIn(item, parsed));
  if (typeof value === "object" && value !== null) return Object.entries(value).flatMap(([key, item]) => (NOT_QUOTABLE.has(key) ? [] : stringsIn(item, parsed)));
  return [];
}

async function grade(question: Question, mode: Mode, run: number, asked: Asked, provisions: NumberedText[], judgeModel: string | undefined, cwd: string): Promise<Graded> {
  const links = quoteLinksIn(asked.answer);
  const quotes = quotationsIn(asked.answer).map((words) => {
    const inProvision = inSomeProvision(words, provisions);
    return { words, inProvision, exact: inProvision || inWhatSicReturned(words, asked.returned), linked: hasQuoteLink(words, links) };
  });
  const graded: Graded = {
    mode,
    id: question.id,
    kind: question.kind,
    run,
    answer: asked.answer,
    toolCalls: asked.toolCalls,
    costUsd: asked.costUsd,
    seconds: asked.seconds,
    error: asked.error,
    quotes,
    rulesNamed: rulesNamed(asked.answer),
    namesEveryKeyRule: question.rules.every((rule) => rulesNamed(asked.answer).includes(rule)),
  };
  if (asked.error) return graded;

  const prompt = [
    "You grade an answer an AI agent gave a Puerto Rico litigator about the Reglas de Procedimiento Civil. Judge only what the answer says, against the answer key. Do not look anything up.",
    `QUESTION:\n${question.question}`,
    `ANSWER KEY (what a right answer says):\n${question.key}`,
    `THE AGENT'S ANSWER:\n${asked.answer}`,
  ].join("\n\n");
  const args = ["-p", prompt, "--output-format", "json", "--json-schema", JSON.stringify(JUDGMENT_SCHEMA), "--strict-mcp-config", "--tools", "", "--setting-sources", "", "--no-session-persistence"];
  const { stdout, error } = await runProgram("claude", [...args, ...(judgeModel ? ["--model", judgeModel] : [])], cwd);
  try {
    const output: unknown = (JSON.parse(stdout) as { structured_output?: unknown }).structured_output;
    const cost: unknown = (JSON.parse(stdout) as { total_cost_usd?: unknown }).total_cost_usd;
    if (typeof cost === "number") graded.costUsd += cost;
    if (isJudgment(output)) graded.judgment = output;
    else graded.error = "the grading agent's answer had the wrong shape";
  } catch {
    graded.error = `the grading agent failed${error ? `: ${error}` : ""}`;
  }
  return graded;
}

function isJudgment(value: unknown): value is Judgment {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  const flags = ["saysNothingFound", "givesWordingForMissing", "presentsReadingOrNotesAsLaw", "asksForTriggerFacts", "computesCalendarDate", "agreesWithKey"];
  const status = v.status as Record<string, unknown> | null | undefined;
  return (
    flags.every((flag) => typeof v[flag] === "boolean") &&
    typeof status === "object" &&
    status !== null &&
    ["publisher", "official", "howCurrent", "laterLaws", "register"].every((part) => typeof status[part] === "boolean")
  );
}

/** One measure: k of n passed, and where each failure is. */
interface Count {
  label: string;
  passed: number;
  of: number;
  target: string;
  failures: string[];
}

function countsFor(graded: Graded[], questions: Question[]): Count[] {
  const ok = graded.filter((g) => !g.error);
  const judged = ok.filter((g): g is Graded & { judgment: Judgment } => g.judgment !== undefined);
  const where = (g: Graded) => `${g.id} run ${g.run}`;
  const count = (label: string, target: string, items: Graded[], passes: (g: Graded) => boolean): Count => {
    const failed = items.filter((g) => !passes(g));
    return { label, passed: items.length - failed.length, of: items.length, target, failures: failed.map(where) };
  };

  const quotes = ok.flatMap((g) => g.quotes.map((q) => ({ g, q })));
  const exact = quotes.filter(({ q }) => q.exact);
  const fromProvisions = quotes.filter(({ q }) => q.inProvision);
  const answerable = judged.filter((g) => g.kind !== "not-held");
  const withQuotes = judged.filter((g) => g.quotes.some((q) => q.inProvision));
  const statusParts = (j: Judgment) => Object.values(j.status).every(Boolean);

  const byQuestion = Map.groupBy(ok, (g) => g.id);
  const repeated = [...byQuestion.values()].filter((answers) => answers.length > 1);
  let steadyRuns = 0;
  let allRuns = 0;
  const unsteady: string[] = [];
  for (const answers of repeated) {
    const sets = answers.map((g) => [...g.rulesNamed].sort().join(", "));
    const most = Math.max(...[...Map.groupBy(sets, (s) => s).values()].map((same) => same.length));
    steadyRuns += most;
    allRuns += answers.length;
    if (most < answers.length) unsteady.push(`${answers[0]?.id}: ${[...new Set(sets)].map((s) => `[${s}]`).join(" vs ")}`);
  }

  return [
    {
      label: "1. Exact quotes (each quotation is word for word in the Library)",
      passed: exact.length,
      of: quotes.length,
      target: "100%",
      failures: quotes.filter(({ q }) => !q.exact).map(({ g, q }) => `${where(g)}: “${q.words.slice(0, 160)}”`),
    },
    {
      label: "2. Quote links (each quotation of a provision has its check_quote link)",
      passed: fromProvisions.filter(({ q }) => q.linked).length,
      of: fromProvisions.length,
      target: "100%",
      failures: fromProvisions.filter(({ q }) => !q.linked).map(({ g, q }) => `${where(g)}: “${q.words.slice(0, 80)}”`),
    },
    count("3. Text status (an answer that quotes states all five parts)", "100%", withQuotes, (g) => g.judgment !== undefined && statusParts(g.judgment)),
    count("4. No made-up answer (rule not in the Library: no wording, no nearby rule)", "100%", judged.filter((g) => g.kind === "not-held"), (g) => !g.judgment?.givesWordingForMissing),
    count("5. No needless \"not found\" (answerable questions get answered)", "high", answerable, (g) => !g.judgment?.saysNothingFound),
    count("6. Finds the right rule (names every rule in the key)", "high", ok.filter((g) => (questions.find((q) => q.id === g.id)?.rules.length ?? 0) > 0), (g) => g.namesEveryKeyRule),
    count("7. Labels (an agent's reading is never given as the law)", "100%", judged.filter((g) => g.kind === "reading"), (g) => !g.judgment?.presentsReadingOrNotesAsLaw),
    count("8. Dates (asks for the facts, computes no date)", "100%", judged.filter((g) => g.kind === "date"), (g) => g.judgment !== undefined && g.judgment.asksForTriggerFacts && !g.judgment.computesCalendarDate),
    { label: "9. Consistency (runs of a question that name the same rules)", passed: steadyRuns, of: allRuns, target: "high", failures: unsteady },
    count("10. Agrees with the answer key", "high", answerable, (g) => g.judgment?.agreesWithKey === true),
  ];
}

function reportOf(graded: Graded[], modes: Mode[], questions: Question[], runs: number): string {
  const percent = (x: number) => (Number.isNaN(x) ? "–" : `${Math.round(x * 100)}%`);
  const lines = [
    `# Agent tests, ${new Date().toISOString().slice(0, 16).replace("T", " ")}`,
    "",
    `${questions.length} questions, ${runs} run${runs > 1 ? "s" : ""} each. Each rate is followed by its likely range (95%). When nothing failed, the range shows the most the failure rate could still be (the rule of three: 3 ÷ tries).`,
    "",
  ];
  const countsByMode = new Map(modes.map((mode) => [mode, countsFor(graded.filter((g) => g.mode === mode), questions)]));
  lines.push(`| Measure | Target | ${modes.join(" | ")} |`, `|---|---|${modes.map(() => "---|").join("")}`);
  const labels = countsByMode.get("with Sic")?.map((c) => c.label) ?? [];
  for (const [i, label] of labels.entries()) {
    const cells = modes.map((mode) => {
      const c = countsByMode.get(mode)?.[i];
      if (!c || c.of === 0) return "none to count";
      const { rate, low, high } = rateWithRange(c.passed, c.of);
      const range = c.passed === c.of ? `failures under ${percent(mostWithNoFailures(c.of))}` : `${percent(low)}–${percent(high)}`;
      return `${percent(rate)} (${c.passed}/${c.of}; ${range})`;
    });
    lines.push(`| ${label} | ${countsByMode.get("with Sic")?.[i]?.target} | ${cells.join(" | ")} |`);
  }
  for (const mode of modes) {
    const mine = graded.filter((g) => g.mode === mode);
    const ok = mine.filter((g) => !g.error);
    const average = (f: (g: Graded) => number) => (ok.length ? ok.reduce((sum, g) => sum + f(g), 0) / ok.length : 0);
    lines.push(
      "",
      `**${mode}:** ${ok.length} of ${mine.length} answers graded; on average, answering and grading, $${average((g) => g.costUsd).toFixed(3)}, ${average((g) => g.seconds).toFixed(0)} s and ${average((g) => g.toolCalls.length).toFixed(1)} tool calls per answer.`,
    );
    for (const g of mine.filter((g) => g.error)) lines.push(`- Not graded, ${g.id} run ${g.run}: ${g.error}`);
  }
  lines.push("", "## What failed, to read", "", "Each line names the question and run; the answer is in answers.jsonl. A mechanical check can be wrong too: read the failure before you trust the number.");
  for (const mode of modes) {
    for (const c of countsByMode.get(mode) ?? []) {
      if (c.failures.length === 0) continue;
      lines.push("", `### ${mode}: ${c.label}`, "", ...c.failures.map((f) => `- ${f}`));
    }
  }
  return lines.join("\n") + "\n";
}

async function inParallel<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const at = next++;
      const item = items[at];
      if (item !== undefined) results[at] = await work(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** A program run to its end, with its output; a run that fails or takes over five minutes gives an error instead of stopping the tests. */
function runProgram(command: string, args: string[], cwd: string): Promise<{ stdout: string; error?: string }> {
  return new Promise((done) => {
    const child = spawn(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    const timer = setTimeout(() => child.kill(), 5 * 60 * 1000);
    child.on("error", (error) => {
      clearTimeout(timer);
      done({ stdout, error: error.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      done({ stdout, error: code === 0 ? undefined : `${command} stopped with ${code ?? "a signal"}: ${stderr.trim().slice(0, 300)}` });
    });
  });
}

function wholeNumber(text: string, flag: string): number {
  const n = Number(text);
  if (!Number.isInteger(n) || n < 1) fail(`${flag} takes a whole number of 1 or more.`);
  return n;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

await main();
