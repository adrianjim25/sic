// Agent access (issue #18): the Library exposed to the lawyer's agents over
// the Model Context Protocol, served at /mcp by the same local process as the
// Reader (issue #1, "One local process"). It reads the Library through the
// same functions as the Reader (library/served.ts, library/status.ts,
// library/query.ts) and keeps no copy of the text.
//
// Verbatim, or nothing: an unknown address or an empty search is answered
// with a plain statement that nothing was found, never a nearest guess; a
// provision whose amendment is known and not approved arrives with no wording,
// the reason, and a link to the law. Every answer carries the amendment
// register it is served under (ADR 0004). A fetched provision carries the
// lawyer's additions, labelled as the lawyer's judgment (issues #21, #23 and #24),
// and the definitions of the defined terms its words use (issue #26).
//
// One tool writes: leave_suggestion (issue #69, spec #4), which keeps a case,
// or an also-read link from one provision to another (issue #73), that an
// agent suggests for the lawyer to consider in the Reader. It is checked by
// form only, with no outside call, and the agent is told only that it was
// received, or why it was refused. No answer ever carries a suggestion back,
// so one agent's guess never reaches another as if it came from the Library.

import type { IncomingMessage, ServerResponse } from "node:http";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { formatAddress, formatIdentity, provisionLink, quoteLink, type Address } from "../library/address.ts";
import type { BuiltBodyOfLaw, CrossReference, LibraryBuild, NumberedText, RuleGroup, StructureUnit, Target } from "../library/build.ts";
import { unitsEntered } from "../library/build.ts";
import { findByAddress, searchWords } from "../library/query.ts";
import { citeNotHeld, findByCite } from "../library/second-cite.ts";
import { checkQuote } from "../library/quote.ts";
import { definitionOf, describeWhereItApplies, governedTermsUsedIn, membersOf, mentionsOf, provisionsUsingEach, termsUsedIn, withoutDismissed, type DefinedTerm, type GovernedTerm, type ReadingReport } from "../library/defined-terms.ts";
import { inferredOn, type Quoted } from "../library/inferred.ts";
import { flagOf, heldWithIdentity, inTextOrder, isAddedNotApproved, referredToByOf, registerOf, registersOf, statusOf, wholeOf, type AddedNotApproved, type RegisterLine, type Referring } from "../library/served.ts";
import { describeBill, describeLaterLaw, describeOfficial, describeStatus, formatPages, markOf, supersededBy, wordingNotApprovedBy, type TextStatus } from "../library/status.ts";
import type { Watch } from "../library/watch.ts";
import { NOT_VOUCHED_FOR, type Additions, type AlsoReadLink, type PinnedCase } from "../library/additions.ts";
import { suggestedCaseDetailsOf, suggestedAlsoReadDetailsOf, type SuggestedCase, type SuggestedCaseDetails, type SuggestedAlsoReadLink, type Suggestions } from "../library/suggestions.ts";
import type { Change } from "../library/plain-files.ts";

/** What the field that holds a provision's concepts and implied meanings says of itself (issue #163). */
const AGENTS_READING_SAYS = "An agent's reading, inferred by an agent: not the text of the law. Use it to find provisions; never quote or cite it as the law.";

/** The instructions every agent receives when it connects (issue #1, "Agent access"). */
export const AGENT_INSTRUCTIONS = `Sic serves the lawyer's Library: the text of the bodies of law the lawyer litigates under, the same text the lawyer reads in the Reader.

Rules for every answer that uses it:
- Quote a provision's words exactly as this tool returns them, character for character.
- Check every quotation with check_quote before you give it, and give the quote link it returns with the quotation, so the lawyer can check the quote in one click. When check_quote says the words are not in the provision, do not give them as a quotation.
- State the text status of every provision you quote: who published the text, whether that publisher calls it official, how current it is, and every later law, with whether it is applied. Give the amendment register's number and signing date.
- Verbatim, or nothing. When this tool returns nothing, or returns no wording for a provision, say so plainly. Never supply wording from memory or any other source, and never offer a nearest provision as if it were the one asked for.
- A fetched provision lists the defined terms its words use: words the body of law itself gives a meaning to, each with its definition in the defining provision's own words. Read the provision's words in that sense. A definition is the words of the provision that defines it: quote it as that provision's, with its own address.
- A fetched provision may carry an agentsReading: concepts it is placed under and meanings read into its words, each resting on quoted words. It is an agent's inference, not the text of the law and not the lawyer's: use it to find provisions, and never quote or cite it as the law. It also carries governedTerms: phrases an agent reads as governed by a provision, each with that governing provision, and, for a governing provision, mentionedIn: the provisions that use its terms by name. Never say the text names a governing provision. list_terms gives a body of law's defined terms, and its governed terms and concepts as an agent's reading, each with the provisions that use it or are under it.
- A fetched provision may carry the lawyer's own additions. Present the lawyer's also-read links, notes and pinned cases as the lawyer's judgment, never as the text of the law, and never quote a link's reason, a note or a pinned case's note on what it holds as words of a provision. A pinned case is the lawyer's choice: this tool does not know whether it is still good law or whether the court has corrected the opinion, so say that it must be checked elsewhere before you rely on it.
- Compute no date, deadline or term without the trigger facts. Ask the lawyer for them. This tool computes no dates.
- You may leave a suggestion with leave_suggestion: a case for the lawyer to consider on a provision or rule group, or an also-read link from one provision or rule group to another. Before suggesting a case, find it through CourtListener, run CourtListener's citation check, and state its result on the suggestion. Suggest only a case you have a link to the opinion for, on the Judiciary's site or CourtListener. Say in one line why it matters to that provision. For an also-read link, say in one line why the lawyer should read the two together. A suggestion is not an addition: the lawyer decides on it in the Reader, and you will not see it again. What the lawyer accepts comes back only as one of the lawyer's own additions: a pinned case, or an also-read link.
- The only thing you can write through this tool is a suggestion.`;

/** One request to /mcp, answered by a fresh server over the given build. Nothing is kept between requests. */
export function agentAccess(
  build: LibraryBuild,
  watch: Watch,
  additions: Additions,
  suggestions: Suggestions,
): (request: IncomingMessage, response: ServerResponse, origin: string) => Promise<void> {
  const library = new AgentLibrary(build, watch, additions, suggestions);
  return async (request, response, origin) => {
    // The lawyer's additions as the files hold them now: another copy of the tool may have changed one since (#77).
    // An unchanged file is not parsed again; a damaged one gives nothing, and every other answer is served.
    await additions.refresh();
    // Whether each kept opinion still matches its fingerprint, as of this request.
    await additions.keptCopies.check(additions.keptFingerprints());
    const server = library.serverFor(origin);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    response.once("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(request, response);
  };
}

/** Every tool but one says it only reads, and changes nothing. */
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

/** The one tool that writes keeps a suggestion, and changes nothing the Library vouches for. Leaving the same one again changes nothing. */
const LEAVES_A_SUGGESTION = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

class AgentLibrary {
  private readonly referredToBy: Map<string, Referring[]>;
  private readonly registers: RegisterLine[];
  /** Each provision and rule group by its address. */
  private readonly numbered = new Map<string, { body: BuiltBodyOfLaw; numbered: NumberedText }>();

  private readonly build: LibraryBuild;
  private readonly watch: Watch;
  private readonly additions: Additions;
  private readonly suggestions: Suggestions;

  constructor(build: LibraryBuild, watch: Watch, additions: Additions, suggestions: Suggestions) {
    this.build = build;
    this.watch = watch;
    this.additions = additions;
    this.suggestions = suggestions;
    this.referredToBy = referredToByOf(build.library.bodiesOfLaw);
    this.registers = registersOf(build);
    for (const body of build.library.bodiesOfLaw) {
      for (const numbered of [...body.ruleGroups, ...body.provisions]) this.numbered.set(formatAddress(numbered.address), { body, numbered });
    }
  }

  /** A server whose Reader links start at `origin`, "http://127.0.0.1:4317". */
  serverFor(origin: string): McpServer {
    const server = new McpServer({ name: "sic", version: "1.0.0" }, { instructions: AGENT_INSTRUCTIONS });
    const answers = new Answers(this, origin);

    server.registerTool(
      "get_provision",
      {
        title: "Fetch a provision",
        description:
          "Fetch a provision or rule group by its address, as a lawyer cites it: the body of law's short name and the number as currently printed, such as \"rpc 52.2\", or \"rpc 52.2(e)\" for an inciso. Returns its exact words, its text status, the provisions it refers to with their words, the provisions that refer to it, the definition of each defined term its words use, any concepts, implied meanings, governed terms and mentions of the agent's reading, marked as such and never part of the words, the amendment register, and a link that opens the Reader at it. A rule group, such as \"rpc 36\", also returns its members in order, each with its own words and text status. A provision whose heading prints a second cite, such as an L.P.R.A. cite, may be fetched by that cite instead, in a written style its body of law declares, such as \"3 L.P.R.A. sec. 9655\": the answer is exactly the one its address gives, and names it by its address. An unknown address, or a cite no provision carries, returns nothing.",
        // A very long address makes the inciso pattern in provision() run for seconds; no address is near 200 characters.
        inputSchema: { address: z.string().max(200).describe('The address: "rpc 52.2", "rpc 52.2(e)"; or a provision\'s second cite: "3 L.P.R.A. sec. 9655".') },
        annotations: READ_ONLY,
      },
      ({ address }) => answers.provision(address),
    );
    server.registerTool(
      "search",
      {
        title: "Search by words",
        description:
          "Every sentence of a provision's title or words where the given words appear together, starting at the start of a word, in one body of law or in all of them. Accents, capital letters and spacing are ignored; nothing else is. Each result has the provision's address, text status and Reader link. Words that are not found return nothing.",
        inputSchema: {
          words: z.string().describe("The words to find."),
          body_of_law: z.string().optional().describe('Only this body of law, by its short name as list_bodies_of_law gives it: "rpc". Without it, every body of law is searched.'),
        },
        annotations: READ_ONLY,
      },
      ({ words, body_of_law }) => answers.search(words, body_of_law),
    );
    server.registerTool(
      "check_quote",
      {
        title: "Check a quotation",
        description:
          "Check quoted words against a provision or rule group, by its address or its second cite, as get_provision takes them: by second cite the answer is exactly the one its address gives. Differences in whitespace and in the style of quotation marks are ignored; any other difference, a capital, an accent, a comma, means the words are not there. Words that are there return a quote link that opens the Reader with them highlighted. Words that are not there return a plain statement and no link.",
        inputSchema: {
          address: z.string().max(200).describe('The address: "rpc 52.2"; or a provision\'s second cite: "3 L.P.R.A. sec. 9655".'),
          words: z.string().describe("The quoted words, without the quotation marks around them."),
        },
        annotations: READ_ONLY,
      },
      ({ address, words }) => answers.quote(address, words),
    );
    server.registerTool(
      "list_bodies_of_law",
      {
        title: "List the bodies of law",
        description: "Every body of law the Library holds, with its short name and amendment register, and every one whose text is not served, with the reason.",
        annotations: READ_ONLY,
      },
      () => answers.bodiesOfLaw(),
    );
    server.registerTool(
      "list_chapters",
      {
        title: "List a body of law's chapters",
        description: "A body of law's units of structure , in the order of the text, each with the provisions directly in it.",
        inputSchema: { body_of_law: z.string().describe('The body of law\'s short name: "rpc".') },
        annotations: READ_ONLY,
      },
      ({ body_of_law }) => answers.chapters(body_of_law),
    );
    server.registerTool(
      "list_provisions",
      {
        title: "List a body of law's provisions",
        description:
          "A body of law's provisions and rule groups in the order of the text, each with its address, title, status mark and Reader link. With a chapter, exactly as list_chapters names it, only the provisions in that outermost unit of structure.",
        inputSchema: {
          body_of_law: z.string().describe('The body of law\'s short name: "rpc".'),
          chapter: z.string().optional().describe('An outermost unit of structure, exactly as list_chapters names it in its \"chapter\" field.'),
        },
        annotations: READ_ONLY,
      },
      ({ body_of_law, chapter }) => answers.provisions(body_of_law, chapter),
    );
    server.registerTool(
      "list_terms",
      {
        title: "List a body of law's terms",
        description:
          "A body of law's defined terms, each with its defining provision, where it applies, its definition in that provision's own words and the provisions that use it; and, marked as an agent's reading, its governed terms, each with its governing provision and the provisions that use it, and its concepts, each with the provisions under it.",
        inputSchema: { body_of_law: z.string().describe('The body of law\'s short name: "rpc".') },
        annotations: READ_ONLY,
      },
      ({ body_of_law }) => answers.terms(body_of_law),
    );
    // Every field but the kind is checked by the tool itself, so a suggestion missing one is refused with a plain reason.
    const field = (description: string) => z.string().optional().describe(description);
    // A very long address makes the inciso pattern in provision() slow; no address is near 200 characters.
    const addressField = (description: string) => z.string().max(200).optional().describe(description);
    server.registerTool(
      "leave_suggestion",
      {
        title: "Leave a suggestion for the lawyer",
        description:
          "Leave a suggestion for the lawyer to consider in the Reader: a case on a provision or rule group, or an also-read link from one provision or rule group to another. It is marked there as yours and unchecked; it is not an addition, and no answer of this tool will ever return it, to you or to any agent. For a case, give address, agent and every case field; the link must be to the opinion on CourtListener (courtlistener.com) or the Judiciary's site (poderjudicial.pr). For an also-read link, give address, to, agent and reason. Each field on one line. The answer says only that the suggestion was received, or why it was refused.",
        inputSchema: {
          kind: z.enum(["case", "also-read"]).describe('What is suggested: "case" or "also-read".'),
          address: addressField('The address of the provision or rule group the suggestion is left on, as get_provision takes it, without an inciso: "rpc 52.2", "rpc 36". An also-read link starts from it.'),
          agent: field('Your name, as the lawyer should see it: "Claude Code", "Codex".'),
          case_name: field("For a case: the case's name."),
          citation: field('For a case: its citation, "2026 TSPR 41".'),
          court: field("For a case: the court that decided it."),
          decided: field('For a case: the date of the decision, written as "2026-03-12".'),
          opinion_link: field("For a case: the link to the opinion on CourtListener or the Judiciary's site."),
          why_it_matters: field("For a case: one line on why it matters to that provision."),
          citation_check: field("For a case: what CourtListener's citation check returned for the citation, in one line."),
          to: addressField('For an also-read link: the address of the provision or rule group it leads to, without an inciso: "rpc 36.3".'),
          reason: field("For an also-read link: one line on why the lawyer should read the two together, up to 300 characters."),
        },
        annotations: LEAVES_A_SUGGESTION,
      },
      (args) => answers.leaveSuggestion(args),
    );
    return server;
  }

  get held() {
    return this.build.library;
  }

  registersFor(shortName?: string): RegisterLine[] {
    return shortName === undefined ? this.registers : this.registers.filter((r) => r.shortName === shortName);
  }

  statusOf(body: BuiltBodyOfLaw, numbered: NumberedText): TextStatus | undefined {
    return statusOf(this.build, this.watch, this.additions, body, numbered);
  }

  leaveCase(shortName: string, suggested: SuggestedCase): Promise<Change> {
    return this.suggestions.leaveCase(shortName, suggested);
  }

  leaveAlsoRead(shortName: string, suggested: SuggestedAlsoReadLink): Promise<Change> {
    return this.suggestions.leaveAlsoRead(shortName, suggested);
  }

  /** Whether the lawyer already has an also-read link from one provision to another, read again from the files, as another copy of the tool may have added it. */
  async hasAlsoRead(from: string, to: string): Promise<boolean> {
    await this.additions.refresh();
    return this.additions.alsoReadFrom(from).some((link) => link.to.identity === to);
  }

  alsoReadFrom(numbered: NumberedText): AlsoReadLink[] {
    return this.additions.alsoReadFrom(formatIdentity(numbered.identity));
  }

  pinnedTo(numbered: NumberedText): PinnedCase[] {
    return this.additions.pinnedTo(formatIdentity(numbered.identity));
  }

  keptCopyMatches(sha256: string): boolean {
    return this.additions.keptCopies.stateOf(sha256) === "matches";
  }

  isDismissed(shortName: string, fingerprint: string): boolean {
    return this.additions.isDismissed(shortName, fingerprint);
  }

  /** A body of law without the governed terms the lawyer dismissed (issue #169). */
  shown(body: BuiltBodyOfLaw): BuiltBodyOfLaw {
    return withoutDismissed(body, (fingerprint) => this.isDismissed(body.shortName, fingerprint));
  }

  noteOn(numbered: NumberedText): string | null {
    return this.additions.noteOn(formatIdentity(numbered.identity))?.text ?? null;
  }

  withIdentity(identity: string): { body: BuiltBodyOfLaw; numbered: NumberedText } | undefined {
    return heldWithIdentity(this.build, identity);
  }

  referringTo(numbered: NumberedText): Referring[] {
    return this.referredToBy.get(formatAddress(numbered.address)) ?? [];
  }

  at(address: Address): { body: BuiltBodyOfLaw; numbered: NumberedText } | undefined {
    return this.numbered.get(formatAddress(wholeOf(address)));
  }

  inTextOrder(body: BuiltBodyOfLaw): (NumberedText | AddedNotApproved)[] {
    const register = registerOf(this.build, body.shortName);
    return register ? inTextOrder(body, register) : [...body.provisions];
  }

  /** What the build did with a body of law's agent's reading. */
  readingOf(shortName: string): ReadingReport | undefined {
    return this.build.checkReport.bodiesOfLaw.find((r) => r.shortName === shortName)?.reading;
  }

  notServed(): { shortName: string; title: string; problem: string }[] {
    return this.build.checkReport.bodiesOfLaw.flatMap((r) => (r.problem === undefined ? [] : [{ shortName: r.shortName, title: r.title, problem: r.problem }]));
  }
}

/** What an agent sends to leave_suggestion, each field as the tool names it. */
interface SentSuggestion {
  kind?: string;
  address?: string;
  agent?: string;
  case_name?: string;
  citation?: string;
  court?: string;
  decided?: string;
  opinion_link?: string;
  why_it_matters?: string;
  citation_check?: string;
  to?: string;
  reason?: string;
}

const RECEIVED: CallToolResult = { content: [{ type: "text", text: "The suggestion was received." }] };

function refusedSuggestion(reason: string): CallToolResult {
  return { content: [{ type: "text", text: `The suggestion was refused: ${reason} Nothing was written.` }], isError: true };
}

/** What the agent is told of keeping a suggestion: received, or that the file could not be written, and never what the file holds. */
function answerToLeaving(change: Change, shortName: string): CallToolResult {
  if (change.kind === "made") return RECEIVED;
  // Why the file could not be written is the lawyer's to read, in the Reader; nothing of the file goes to the agent.
  const why =
    change.status === 409
      ? `the suggestions file for ${shortName} cannot be read, and the lawyer is shown why in the Reader.`
      : change.status === 413
        ? `the suggestions file for ${shortName} is full: it would grow larger than the most a plain file of the tool may hold. Tell the lawyer.`
        : `another copy of the tool has been writing the suggestions file for ${shortName} for too long. Try again.`;
  return { content: [{ type: "text", text: `The suggestion could not be kept: ${why} Nothing was written.` }], isError: true };
}

/** The answers to one request's tool calls, with Reader links that start at the given origin. */
class Answers {
  private readonly library: AgentLibrary;
  private readonly origin: string;

  constructor(library: AgentLibrary, origin: string) {
    this.library = library;
    this.origin = origin;
  }

  /**
   * Keeps a suggested case or a suggested also-read link, checked by form
   * only and with no outside call. The answer says only that it was
   * received, or why it was refused: never that it was accepted, and never
   * anything it holds.
   */
  async leaveSuggestion(sent: SentSuggestion): Promise<CallToolResult> {
    if (sent.kind === "also-read") return this.leaveAlsoRead(sent);
    // Each field as the tool's own name for it.
    const asSent: Record<keyof SuggestedCaseDetails, string | undefined> = {
      name: sent.case_name,
      citation: sent.citation,
      court: sent.court,
      decided: sent.decided,
      link: sent.opinion_link,
      whyItMatters: sent.why_it_matters,
      citationCheck: sent.citation_check,
      agent: sent.agent,
    };
    const details = suggestedCaseDetailsOf((name) => asSent[name]);
    if (typeof details === "string") return refusedSuggestion(details);
    const on = this.wholeAt(sent.address, "A suggestion needs the address of the provision or rule group it is left on, such as rpc 52.2.", "A suggestion is left on");
    if (typeof on === "string") return refusedSuggestion(on);
    const change = await this.library.leaveCase(on.body.shortName, {
      identity: formatIdentity(on.numbered.identity),
      addressAtTheTime: formatAddress(on.numbered.address),
      ...details,
      leftAt: new Date().toISOString(),
    });
    return answerToLeaving(change, on.body.shortName);
  }

  /**
   * Keeps an also-read link an agent suggests (issue #73), in the file of the
   * body of law it starts from. Refused when either address is not held by
   * the Library or both name the same provision. One for a link the lawyer
   * already has is received and not kept: it would never be shown.
   */
  private async leaveAlsoRead(sent: SentSuggestion): Promise<CallToolResult> {
    const details = suggestedAlsoReadDetailsOf(sent.agent, sent.reason);
    if (typeof details === "string") return refusedSuggestion(details);
    const from = this.wholeAt(sent.address, "A suggestion needs the address of the provision or rule group it is left on, such as rpc 52.2.", "A suggestion is left on");
    if (typeof from === "string") return refusedSuggestion(from);
    const to = this.wholeAt(sent.to, "A suggested also-read link needs the address of the provision or rule group it leads to, such as rpc 52.2.", "A suggested also-read link leads to");
    if (typeof to === "string") return refusedSuggestion(to);
    const fromIdentity = formatIdentity(from.numbered.identity);
    const toIdentity = formatIdentity(to.numbered.identity);
    if (fromIdentity === toIdentity) return refusedSuggestion("A provision or rule group cannot be linked to itself.");
    if (await this.library.hasAlsoRead(fromIdentity, toIdentity)) return RECEIVED;
    const change = await this.library.leaveAlsoRead(from.body.shortName, {
      from: { identity: fromIdentity, addressAtTheTime: formatAddress(from.numbered.address) },
      to: { identity: toIdentity, addressAtTheTime: formatAddress(to.numbered.address) },
      ...details,
      leftAt: new Date().toISOString(),
    });
    return answerToLeaving(change, from.body.shortName);
  }

  /**
   * The whole provision or rule group an agent names for a suggestion, or why
   * it cannot be used: `missing` when no address was given, and an address
   * with an inciso is refused, `saysWhatItIsFor` opening the reason.
   */
  private wholeAt(typed: string | undefined, missing: string, saysWhatItIsFor: string): { body: BuiltBodyOfLaw; numbered: NumberedText } | string {
    const address = (typed ?? "").trim();
    if (address === "") return missing;
    const found = findByAddress(this.library.held, address);
    if (!found) return `No provision or rule group has the address “${address}” in the Library.`;
    const whole = formatAddress(found.numbered.address);
    if (found.inciso !== undefined) return `${saysWhatItIsFor} a whole provision or rule group. Give the address ${whole}, without the inciso ${found.inciso}.`;
    return { body: found.body, numbered: found.numbered };
  }

  provision(asked: string): CallToolResult {
    // A second cite is answered exactly as its provision's address is (issue #61).
    const typed = this.addressFor(asked);
    if (typeof typed !== "string") return this.nothing(`${typed.notHeld} Nothing is returned, and no nearest provision is offered.`);
    // Whether a provision's words are current is decided first: nothing read
    // from superseded words, not its references nor whether it marks an
    // inciso, is given.
    const whole = findByAddress(this.library.held, typed.trim().replace(/(?:\([^\s()]+\))+$/u, ""));
    const superseded = whole !== undefined && this.withheld(whole.body, whole.numbered) !== undefined;
    const found = superseded ? whole : findByAddress(this.library.held, typed);
    if (found) {
      const { body, numbered, inciso } = found;
      return json({
        ...this.summary(body, numbered),
        ...(inciso === undefined ? {} : { inciso }),
        // Each member with its own words and text status, under the approval gate (issue #19).
        ...(isRuleGroup(numbered) ? { members: numbered.members.map((number) => this.memberOf(body, number)) } : {}),
        refersTo: superseded ? [] : this.refersTo(numbered),
        // Like its references, the terms superseded words use are not given (issue #26).
        definedTerms: superseded ? [] : this.definedTerms(body, numbered),
        referredToBy: this.library.referringTo(numbered).map((entry) => this.referring(entry)),
        lawyersAdditions: this.lawyersAdditions(numbered),
        ...this.agentsReading(body, numbered, superseded),
        register: this.registerLine(body),
      });
    }
    const added = this.addedAt(typed.trim());
    if (added) {
      return json({
        address: added.added.address,
        bodyOfLaw: added.body.title,
        words: null,
        wordingWithheld: withheldFromAdded(added.added),
        register: this.registerLine(added.body),
      });
    }
    return this.nothing(`No provision or rule group has the address “${typed.trim()}” in the Library. Nothing is returned, and no nearest provision is offered.`);
  }

  /**
   * The address an agent's words name: the words themselves when they are an
   * address the Library holds, or none it holds as a second cite either; the
   * address of the provision whose second cite they write, in a declared
   * style (issue #61); or what to say when they write a cite in a declared
   * style that no provision carries.
   */
  private addressFor(typed: string): string | { notHeld: string } {
    if (findByAddress(this.library.held, typed)) return typed;
    const cited = findByCite(this.library.held.bodiesOfLaw, typed);
    if (cited === undefined) return typed;
    if (cited.kind === "found") return formatAddress(cited.found.numbered.address);
    return { notHeld: citeNotHeld(cited.cite, cited.name) };
  }

  /** A word search, in the body of law with the short name `only` when it is given (issue #58), or in every one. */
  search(typed: string, only?: string): CallToolResult {
    const shortName = only?.trim();
    if (shortName !== undefined && !this.library.held.bodiesOfLaw.some((body) => body.shortName === shortName)) {
      // A body of law whose text is set aside says why; nothing from another body of law stands in for it.
      const setAside = this.library.notServed().find((body) => body.shortName === shortName);
      if (setAside) return this.nothing(`No text of ${setAside.title} is served: ${setAside.problem} Nothing was searched.`);
      return this.nothing(`The Library holds no body of law with the short name “${shortName}”. Nothing was searched, and no nearest body of law is offered.`);
    }
    const { words, hits } = searchWords(this.library.held, typed, shortName);
    if (words === "") return this.nothing("Nothing was found: no words were searched for.");
    if (hits.length === 0) return this.nothing(`Nothing was found for “${words}”. No nearest words are offered.`);
    return json({
      words,
      results: hits.map(({ body, numbered, sentence }) => {
        // A hit in words that are not current still names its provision, with the
        // reason and no words: the lawyer chose this (issue #18), so the agent
        // learns where to look and quotes nothing superseded.
        const withheld = this.withheld(body, numbered);
        return {
          address: formatAddress(numbered.address),
          heading: headingOf(body, numbered),
          title: withheld ? null : numbered.title,
          readerLink: this.linkTo(numbered),
          sentence: withheld ? null : sentence,
          ...(withheld ? { wordingWithheld: withheld } : {}),
          // The same text status a fetch gives: a sentence may be quoted from here.
          textStatus: this.textStatus(body, numbered),
        };
      }),
      registers: this.library.registersFor().map(describeRegister),
    });
  }

  quote(asked: string, quoted: string): CallToolResult {
    const typed = this.addressFor(asked);
    if (typeof typed !== "string") return this.nothing(`${typed.notHeld} No words were checked.`);
    const found = findByAddress(this.library.held, typed);
    const address = typed.trim();
    if (!found) {
      const added = this.addedAt(address);
      if (added) return this.nothing(`${address} has no wording, so no words can be checked against it. ${withheldFromAdded(added.added).reason}`);
      return this.nothing(`No provision or rule group has the address “${address}” in the Library. No words were checked.`);
    }
    const { body, numbered, inciso } = found;
    const at = formatAddress(numbered.address);
    // A quote link highlights words in a whole provision; words found elsewhere in it are not the inciso's.
    if (inciso !== undefined) return this.nothing(`check_quote checks a whole provision. Give the address ${at}, without the inciso ${inciso}. No words were checked.`);
    // Words that are not current are never confirmed as a quotation.
    const withheld = this.withheld(body, numbered);
    if (withheld) return this.nothing(`The words of ${at} are not given, so no quotation from them is confirmed. ${withheld.reason} ${withheld.link}`);
    const { words, places } = checkQuote(numbered, quoted);
    if (words === "") return this.nothing("No words were given to check.");
    if (places.length === 0) {
      return this.nothing(
        `The words “${words}” are not in ${at}. No quote link is given. Only differences in whitespace and in the style of quotation marks are ignored; check every other character against the provision's words.`,
      );
    }
    return json({
      address: at,
      quotedWords: words,
      quoteLink: `${this.origin}${quoteLink(numbered.identity, numbered.address, body.baseText.language, words)}`,
      textStatus: this.textStatus(body, numbered),
      register: this.registerLine(body),
    });
  }

  bodiesOfLaw(): CallToolResult {
    return json({
      bodiesOfLaw: this.library.held.bodiesOfLaw.map((body) => ({
        shortName: body.shortName,
        title: body.title,
        provisionWord: body.provisionWord,
        provisions: body.provisions.length,
        register: this.registerLine(body),
      })),
      notServed: this.library.notServed().map(({ shortName, title, problem }) => ({ shortName, title, statement: `No text of this body of law is served. ${problem}` })),
    });
  }

  chapters(shortName: string): CallToolResult {
    const body = this.bodyNamed(shortName);
    if (!body) return this.noBody(shortName);
    const units: { chapter?: string; level: string; number: string; name: string; depth: number; provisions: string[] }[] = [];
    let previous: StructureUnit[] = [];
    for (const provision of body.provisions) {
      for (const { unit, depth } of unitsEntered(previous, provision.structure)) {
        units.push({ ...(depth === 0 ? { chapter: chapterOf(unit) } : {}), level: unit.level, number: unit.number, name: unit.name, depth, provisions: [] });
      }
      previous = provision.structure;
      units.at(-1)?.provisions.push(formatAddress(provision.address));
    }
    return json({ bodyOfLaw: body.title, chapters: units, register: this.registerLine(body) });
  }

  provisions(shortName: string, chapter: string | undefined): CallToolResult {
    const body = this.bodyNamed(shortName);
    if (!body) return this.noBody(shortName);
    let order = this.library.inTextOrder(body);
    if (chapter !== undefined) {
      const wanted = chapter.trim();
      const outermost = (numbered: NumberedText) => numbered.structure[0] && chapterOf(numbered.structure[0]);
      // An added provision has no structure of its own; it sits in the chapter of the provision before it.
      let current: string | undefined;
      order = order.filter((item) => {
        if (!isAddedNotApproved(item)) current = outermost(item);
        return current === wanted;
      });
      if (order.length === 0) return this.nothing(`${body.title} has no chapter named “${wanted}”. Nothing is returned. list_chapters names its chapters.`);
    }
    return json({
      bodyOfLaw: body.title,
      ...(chapter === undefined ? {} : { chapter: chapter.trim() }),
      provisions: order.map((item) => {
        if (isAddedNotApproved(item)) {
          return {
            address: item.address,
            title: null,
            wordingWithheld: withheldFromAdded(item),
          };
        }
        const status = this.library.statusOf(body, item);
        const withheld = this.withheld(body, item);
        return {
          address: formatAddress(item.address),
          kind: isRuleGroup(item) ? "rule group" : "provision",
          heading: headingOf(body, item),
          title: withheld ? null : item.title,
          status: status && markOf(status),
          readerLink: this.linkTo(item),
          ...(withheld ? { wordingWithheld: withheld } : {}),
        };
      }),
      register: this.registerLine(body),
    });
  }

  /**
   * A body of law's terms (issue #162), with the same facts as its terms
   * page: the defined terms, then the governed terms and concepts in a field
   * marked as an agent's reading. A provision whose words are not current is
   * not listed as using a term.
   */
  terms(shortName: string): CallToolResult {
    const named = this.bodyNamed(shortName);
    if (!named) return this.noBody(shortName);
    const body = this.library.shown(named);
    const reading = this.library.readingOf(body.shortName);
    const using = provisionsUsingEach(body);
    const usedIn = (term: DefinedTerm | GovernedTerm) => (using.get(term) ?? []).filter((p) => this.withheld(body, p) === undefined).map((p) => formatAddress(p.address));
    const concepts = body.concepts.filter((c) => !this.library.isDismissed(body.shortName, c.fingerprint));
    return json({
      bodyOfLaw: body.title,
      ...(reading?.refused !== undefined
        ? { statement: `The agent's reading of ${body.title} is refused, so it has no terms. ${reading.refused}` }
        : reading?.written === undefined
          ? { statement: `${body.title} has no agent's reading, so it has no defined terms, governed terms or concepts.` }
          : {}),
      definedTerms: body.definedTerms.flatMap((term) => this.definedTerm(body, term, true).map((d) => ({ ...d, usedIn: usedIn(term) }))),
      agentsReading: {
        whose: AGENTS_READING_SAYS,
        governedTerms: body.governedTerms.map((term) => ({ term: term.term, governedBy: this.governing(body, term, true), usedIn: usedIn(term) })),
        concepts: concepts.map((c) => ({ name: c.name, description: c.description, provisions: c.provisions.map((q) => ({ address: this.addressOf(q), restsOn: q.quote })) })),
      },
      register: this.registerLine(body),
    });
  }

  /**
   * The concepts a provision is under and the meanings read into its words
   * (issue #163), in a field of their own marked as an agent's reading, never
   * inside its words; with the governed terms and mentions (issue #161) when
   * there are any. Nothing when there are none, or the lawyer dismissed them.
   */
  private agentsReading(body: BuiltBodyOfLaw, numbered: NumberedText, superseded: boolean) {
    const { concepts, impliedMeanings } = inferredOn(body, numbered, (fingerprint) => this.library.isDismissed(body.shortName, fingerprint));
    const { governedTerms, mentionedIn } = this.governedReading(body, numbered, superseded);
    if (concepts.length + impliedMeanings.length + governedTerms.length + mentionedIn.length === 0) return {};
    return {
      agentsReading: {
        whose: AGENTS_READING_SAYS,
        concepts: concepts.map((c) => ({ name: c.name, description: c.description, provisions: c.provisions.map((q) => ({ address: this.addressOf(q), restsOn: q.quote })) })),
        impliedMeanings: impliedMeanings.map((m) => ({
          words: m.words,
          meaning: m.meaning,
          appliesIn: m.appliesIn === "body of law" ? "the whole body of law" : "this provision",
          restsOn: m.quote,
        })),
        ...(governedTerms.length > 0 ? { governedTerms } : {}),
        ...(mentionedIn.length > 0 ? { mentionedIn } : {}),
      },
    };
  }

  /** A provision or rule group with its words and text status, or with no words and the reason, when a law's change to them is not approved. */
  private summary(body: BuiltBodyOfLaw, numbered: NumberedText) {
    const withheld = this.withheld(body, numbered);
    return {
      address: formatAddress(numbered.address),
      kind: isRuleGroup(numbered) ? "rule group" : "provision",
      bodyOfLaw: body.title,
      heading: headingOf(body, numbered),
      title: withheld ? null : numbered.title,
      // The second cite its heading prints, never its address (issue #59).
      ...(numbered.secondCite && body.secondCiteName !== undefined ? { secondCite: { name: body.secondCiteName, ...numbered.secondCite } } : {}),
      readerLink: this.linkTo(numbered),
      words: withheld ? null : numbered.text.map((p) => ({ ...(p.inciso === undefined ? {} : { inciso: p.inciso }), depth: p.depth, words: p.words })),
      ...(withheld ? { wordingWithheld: withheld } : {}),
      textStatus: this.textStatus(body, numbered),
    };
  }

  /** A provision's text status, with the register's latest law, as every answer gives it. */
  private textStatus(body: BuiltBodyOfLaw, numbered: NumberedText) {
    const status = this.library.statusOf(body, numbered);
    return status && { ...describeTextStatus(status), register: this.registerLine(body) };
  }

  /** Why a provision's words are not given, when a law changed them and the change is not approved. */
  private withheld(body: BuiltBodyOfLaw, numbered: NumberedText): { reason: string; law: string; link: string } | undefined {
    const status = this.library.statusOf(body, numbered);
    const law = status && wordingNotApprovedBy(status);
    if (!law) return undefined;
    return {
      // Words applied by hand from an earlier law are that law's, not the compilation's (issue #12).
      reason: `${law.law} ${supersededBy(law)}. The words ${status.handApplied === undefined ? `of the ${body.baseText.compilation}` : `of ${status.handApplied.law}, applied by hand,`} are not current, so none are given.`,
      law: law.law,
      link: law.link,
    };
  }

  /** Each reference the provision's words make, in the order of the text, with the words of each provision it names. */
  private refersTo(numbered: NumberedText) {
    const ordered = [...numbered.crossReferences].sort((a, b) => a.at.paragraph - b.at.paragraph || a.at.start - b.at.start);
    return ordered.flatMap((reference: CrossReference): object[] => {
      switch (reference.kind) {
        case "outside":
          return [{ namingWords: reference.words, statement: `Outside reference: the Library does not hold ${reference.body}.` }];
        case "body of law": {
          const named = this.library.held.bodiesOfLaw.find((body) => body.shortName === reference.bodyOfLaw);
          return [{ namingWords: reference.words, statement: `A reference to ${named ? `${named.title} (${named.shortName})` : reference.bodyOfLaw} as a whole.` }];
        }
        case "set aside": {
          // Its text is not served, so nothing of it is given; the reason is the check report's (issue #60).
          const setAside = this.library.notServed().find((body) => body.shortName === reference.bodyOfLaw);
          const named = setAside ? `${setAside.title} (${setAside.shortName})` : reference.bodyOfLaw;
          return [{ namingWords: reference.words, statement: `The Library holds ${named}, but its text is not served: ${setAside?.problem ?? "its base text was not checked."} What these words name cannot be looked up.` }];
        }
        case "points back":
          return [{ namingWords: reference.words, statement: "These words point back to an earlier reference." }];
        case "cite not held":
          return [{ namingWords: reference.words, statement: citeNotHeld(reference.cite) }];
        case "refers":
          break;
      }
      const seen = new Set<string>();
      // A provision a range covered when its words were written, which a renumbering moved out of it: named apart, since the range does not name it today.
      const leftOut = (reference.leftOut ?? []).map((out) => ({
        namingWords: reference.words,
        renumberingFlag: {
          statement: `“${reference.words}” was written before ${out.law} renumbered the provisions. It covered ${out.from}, which is ${formatAddress(out.now)} today and outside it.`,
          candidates: [formatAddress(out.now)],
        },
      }));
      const named = reference.targets.flatMap((target): object[] => {
        const key = formatAddress(target.address);
        if (seen.has(key)) return [];
        seen.add(key);
        if (target.status === "missing") {
          return [{ namingWords: reference.words, address: key, statement: `No provision has the address ${key} in the Library.`, ...renumberingFlagOf(reference.words, target) }];
        }
        const held = this.library.at(target.address);
        if (!held) return [];
        const flag = flagOf(target);
        // A rule group named is listed with its members, each with its Reader link (issue #19).
        const members = isRuleGroup(held.numbered) ? { members: held.numbered.members.map((number) => this.memberLink(held.body, number)) } : {};
        return [{ namingWords: reference.words, ...this.summary(held.body, held.numbered), ...members, address: key, ...(flag === undefined ? {} : { statement: flag }), ...renumberingFlagOf(reference.words, target) }];
      });
      return [...named, ...leftOut];
    });
  }

  /**
   * The definition of each defined term the words use, in the defining
   * provision's own words (issue #26). A rule group's answer holds its
   * members' words too, so their terms are given with it. A definition whose
   * words are not current is withheld, with the reason, like any other words.
   */
  private definedTerms(body: BuiltBodyOfLaw, numbered: NumberedText) {
    const members = isRuleGroup(numbered)
      ? numbered.members.flatMap((number) => {
          const member = this.library.at({ bodyOfLaw: body.shortName, number })?.numbered;
          return member && this.withheld(body, member) === undefined ? [member] : [];
        })
      : [];
    // A defined term inside a dismissed governed term's words is used there.
    const shown = this.library.shown(body);
    const terms = [...new Set([numbered, ...members].flatMap((n) => termsUsedIn(shown, n)))];
    return terms.flatMap((term) => this.definedTerm(body, term));
  }

  /**
   * A defined term with its definition in the defining provision's own words, withheld with the reason when they are not current; none without a definition.
   * `withStatus` adds the defining provision's text status, for an answer that does not already give it.
   */
  private definedTerm(body: BuiltBodyOfLaw, term: DefinedTerm, withStatus = false) {
    const definition = definitionOf(body, term);
    if (!definition) return [];
    const { source, paragraphs } = definition;
    const definedIn = formatAddress(source.address);
    const withheld = this.withheld(body, source);
    return [
      {
        term: term.term,
        definedIn,
        appliesIn: describeWhereItApplies(term, definedIn),
        readerLink: this.linkTo(source),
        definition: withheld
          ? null
          : paragraphs.map((p) => ({ ...(p.inciso === undefined ? {} : { inciso: p.inciso }), depth: p.depth, words: p.words })),
        ...(withheld ? { wordingWithheld: withheld } : {}),
        ...(withStatus ? { textStatus: this.textStatus(body, source) } : {}),
      },
    ];
  }

  /**
   * What an agent's reading says about a provision (issue #161), apart from
   * its words: the governed terms they use (a rule group's members' too), and,
   * for a governing provision, where its terms are mentioned by name. No term
   * is read from words not current, and no mention from a provision whose
   * words are not current.
   */
  private governedReading(wholeBody: BuiltBodyOfLaw, numbered: NumberedText, superseded: boolean) {
    const body = this.library.shown(wholeBody);
    const current = (n: NumberedText) => this.withheld(body, n) === undefined;
    const members = membersOf(body, numbered).filter(current);
    const terms = superseded ? [] : [...new Set([numbered, ...members].flatMap((n) => governedTermsUsedIn(body, n)))];
    return {
      governedTerms: terms.map((term) => ({ term: term.term, governedBy: this.governing(body, term) })),
      mentionedIn: mentionsOf(body, numbered)
        .map(({ term, provisions }) => ({ term: term.term, provisions: provisions.filter(current).map((p) => formatAddress(p.address)) }))
        .filter((m) => m.provisions.length > 0),
    };
  }

  /** Each provision or rule group governing a term, with its title and Reader link; with its text status when `withStatus` is set. */
  private governing(body: BuiltBodyOfLaw, term: GovernedTerm, withStatus = false) {
    return term.governedBy.flatMap((identity) => {
      const governing = [...body.ruleGroups, ...body.provisions].find((n) => formatIdentity(n.identity) === formatIdentity(identity));
      if (!governing) return [];
      // A title is the provision's words too: withheld, with the reason, when they are not current.
      const withheld = this.withheld(body, governing);
      return [{ address: formatAddress(governing.address), title: withheld ? null : governing.title, readerLink: this.linkTo(governing), ...(withheld ? { wordingWithheld: withheld } : {}), ...(withStatus ? { textStatus: this.textStatus(body, governing) } : {}) }];
    });
  }

  /** Where a quote of the agent's reading is, by its provision's address today. */
  private addressOf(q: Quoted): string {
    const held = this.library.withIdentity(formatIdentity(q.identity));
    return held ? formatAddress(held.numbered.address) : formatIdentity(q.identity);
  }

  /** The lawyer's also-read links from a provision, each naming the provision it leads to as it is numbered today, and the lawyer's note on it. */
  private lawyersAdditions(numbered: NumberedText) {
    return {
      statement: "These are the lawyer's additions: the lawyer's own judgment, not the text of the law. Present them as the lawyer's, and never quote a reason or a note as words of a provision.",
      alsoRead: this.library.alsoReadFrom(numbered).map((link) => {
        const held = this.library.withIdentity(link.to.identity);
        return held
          ? { address: formatAddress(held.numbered.address), heading: headingOf(held.body, held.numbered), readerLink: this.linkTo(held.numbered), reason: link.reason }
          : { address: null, addressAtTheTime: link.to.addressAtTheTime, statement: "The provision this link leads to is no longer in the Library.", reason: link.reason };
      }),
      note: this.library.noteOn(numbered),
      // A case the lawyer accepted from an agent's suggestion (issue #72) is given like any other pinned case: the lawyer's
      // judgment, with nothing of the suggestion it began as.
      pinnedCases: this.library.pinnedTo(numbered).map(({ identity: _identity, addressAtTheTime: _address, keptCopy, noCopyBecause, suggestedBy: _suggestedBy, ...details }) => ({
        ...details,
        keptCopy: keptCopy
          ? { ...keptCopy, matchesFingerprint: this.library.keptCopyMatches(keptCopy.sha256), readerLink: `${this.origin}/opinion/${keptCopy.sha256}.pdf` }
          : null,
        ...(noCopyBecause !== undefined ? { noCopyBecause } : {}),
        notVouchedFor: NOT_VOUCHED_FOR,
      })),
    };
  }

  private referring({ from, body, words }: Referring) {
    const withheld = this.withheld(body, from);
    return {
      address: formatAddress(from.address),
      bodyOfLaw: body.title,
      heading: headingOf(body, from),
      readerLink: this.linkTo(from),
      // The naming words are the referring provision's own words, given only where those are current.
      namingWords: withheld ? null : words,
      ...(withheld ? { wordingWithheld: withheld } : {}),
    };
  }

  /** A rule group's member, with its words and text status, or with no words and the reason. */
  private memberOf(body: BuiltBodyOfLaw, number: string) {
    const held = this.library.at({ bodyOfLaw: body.shortName, number });
    return held ? this.summary(held.body, held.numbered) : { address: `${body.shortName} ${number}` };
  }

  /** A rule group's member, named, with its Reader link. */
  private memberLink(body: BuiltBodyOfLaw, number: string) {
    const held = this.library.at({ bodyOfLaw: body.shortName, number });
    return { address: `${body.shortName} ${number}`, ...(held ? { readerLink: this.linkTo(held.numbered) } : {}) };
  }

  private addedAt(address: string): { body: BuiltBodyOfLaw; added: AddedNotApproved } | undefined {
    for (const body of this.library.held.bodiesOfLaw) {
      for (const item of this.library.inTextOrder(body)) {
        if (isAddedNotApproved(item) && item.address === address) return { body, added: item };
      }
    }
    return undefined;
  }

  private bodyNamed(shortName: string): BuiltBodyOfLaw | undefined {
    return this.library.held.bodiesOfLaw.find((b) => b.shortName === shortName.trim());
  }

  private noBody(shortName: string): CallToolResult {
    const held = this.library.held.bodiesOfLaw.map((b) => b.shortName).join(", ");
    return this.nothing(`The Library holds no body of law with the short name “${shortName.trim()}”. Nothing is returned. It holds: ${held || "none"}.`);
  }

  /** A plain statement that nothing is returned, with the registers the Library is served under. */
  private nothing(statement: string): CallToolResult {
    const registers = this.library.registersFor().map(describeRegister);
    return { content: [{ type: "text", text: [statement, ...registers].join("\n\n") }] };
  }

  /** The register a body of law is served under, as one sentence. */
  private registerLine(body: BuiltBodyOfLaw): string {
    return this.library.registersFor(body.shortName).map(describeRegister).join(" ");
  }

  /** The link that opens the Reader at a provision, even after a renumbering. */
  private linkTo(numbered: NumberedText): string {
    return `${this.origin}${provisionLink(numbered.identity, numbered.address)}`;
  }
}

/**
 * The renumbering flag on a reference a renumbering left behind (issue #15):
 * the provision that holds the number today and each that held it before.
 * The agent, like the lawyer, is told both and never which one is meant.
 */
function renumberingFlagOf(words: string, target: Target): { renumberingFlag?: { statement: string; candidates: string[] } } {
  const left = target.leftBehind ?? [];
  if (left.length === 0) return {};
  const today = formatAddress(wholeOf(target.address));
  const statements = left.map((l) => {
    const holder = target.status === "missing" ? "No provision holds the number today; it may name " : `It may name ${today}, which holds the number today, or `;
    return `“${words}” was written before ${l.law} renumbered the provisions. ${holder}${formatAddress(l.formerly)}, which held it before.`;
  });
  const candidates = [...(target.status === "missing" ? [] : [today]), ...left.map((l) => formatAddress(l.formerly))];
  return { renumberingFlag: { statement: statements.join(" "), candidates } };
}

function json(answer: object): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(answer, null, 2) }] };
}

/** How a provision or rule group is headed: its body of law's provision word, then its number. */
function headingOf(body: BuiltBodyOfLaw, numbered: NumberedText): string {
  return `${body.provisionWord} ${numbered.address.number}`;
}

/** Why a provision a law adds has no wording. */
function withheldFromAdded(added: AddedNotApproved): { reason: string; law: string; link: string } {
  return {
    reason: `${added.law} adds this provision, and its wording is not approved here. It has no wording until its wording is approved.`,
    law: added.law,
    link: added.link,
  };
}

function isRuleGroup(numbered: NumberedText): numbered is RuleGroup {
  return "members" in numbered;
}

/** How an outermost unit of structure is named to agents: its level and number, as the body of law prints them. */
function chapterOf(unit: StructureUnit): string {
  // A unit with no number is named by its line as printed.
  return unit.number === "" ? unit.name : `${unit.level} ${unit.number}`;
}

/** A register as one sentence, as every page shows it. */
function describeRegister({ title, number, signedOn, latestLaw }: RegisterLine): string {
  return `${title}: amendment register no. ${number}, signed on ${signedOn}; ${latestLaw === undefined ? "no law entered" : `latest law ${latestLaw}`}.`;
}

function describeTextStatus(status: TextStatus) {
  const { source, handApplied } = status;
  return {
    mark: markOf(status),
    language: status.language,
    // Hand-applied words come from the law the lawyer approved; the compilation's fields below say what they replace (issue #12).
    source: handApplied === undefined ? source.compilation : `${handApplied.law}, applied by hand`,
    ...(handApplied === undefined
      ? {}
      : { handApplied: { law: handApplied.law, pdf: handApplied.pdf, transcribedBy: handApplied.transcribedBy, approvedOn: handApplied.approvedOn, ...(status.addedBy === undefined ? { replaces: source.compilation } : { addedBy: status.addedBy }) } }),
    publisher: source.publisher,
    publisherSaysHowCurrent: source.upToDate,
    official: describeOfficial(source.official),
    pages: formatPages(source.pages),
    amendmentsCheckedThrough: status.amendmentsCheckedThrough ?? null,
    register: status.register,
    laterLaws: status.laterLaws.map((law) => ({ law: law.law, link: law.link, operation: law.touch.operation, statement: describeLaterLaw(law) })),
    pendingBills: status.pendingBills.map(describeBill),
    // The lawyer's own record, not the publisher's (issue #21).
    comparedWithPageByTheLawyer: status.comparedWithPage ?? null,
    statement: describeStatus(status),
  };
}
