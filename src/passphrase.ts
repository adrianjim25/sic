// The lawyer's passphrase command (issue #9):
//
//   node src/passphrase.ts setup [library folder] [--replace]
//   node src/passphrase.ts sign <base text> [library folder]
//   node src/passphrase.ts register <short name> [library folder]
//   node src/passphrase.ts approve <amendment record> [library folder]
//
// `setup` sets up the keys from a passphrase the lawyer chooses and types
// twice. `sign` signs a base text's fingerprint, and `register` signs a body
// of law's amendment register (issue #11), and `approve` approves an amendment
// record's wording against its scan (issue #12); each is refused unless the
// passphrase is the one the keys were set up with.
//
// The passphrase is typed at the terminal and not shown. When standard input
// is not a terminal, it is read from there, one line per question. It is never
// taken from the command line, where other programs can see it, and neither it
// nor the signing key is written to disk or printed.

import { createInterface } from "node:readline";
import { relative, resolve } from "node:path";

import { fingerprintOf, signBaseText } from "./library/signed-base-text.ts";
import { readBodyOfLawForRegister } from "./library/build.ts";
import { describeLaw, lastSignedRegister, readThroughHistory, readRegisterDraft, registerToSign, reviewPageFor, signRegister } from "./library/register.ts";
import { readVerificationKey, setUpKeys, SHORTEST_PASSPHRASE, KEY_FILE } from "./library/keys.ts";
import { calendarDate } from "./library/calendar.ts";
import { isShortName } from "./library/review.ts";
import { notAShortName } from "./library/trial.ts";
import { approveRecord, readAmendmentRecord, scanFingerprintOf } from "./library/amendments.ts";
import { visible } from "./library/showable.ts";

const DEFAULT_LIBRARY = "library";

const USAGE = `Usage:
  node src/passphrase.ts setup [library folder] [--replace]
  node src/passphrase.ts sign <base text> [library folder]
  node src/passphrase.ts register <short name> [library folder]
  node src/passphrase.ts approve <amendment record> [library folder]`;

async function main(args: string[]): Promise<number> {
  const [command, ...rest] = args;
  const options = rest.filter((arg) => arg.startsWith("-"));
  const operands = rest.filter((arg) => !arg.startsWith("-"));
  const input = new PassphraseInput();
  try {
    if (command === "setup") {
      const unknown = options.filter((o) => o !== "--replace");
      if (unknown.length > 0 || operands.length > 1) return usage(`not understood: ${[...unknown, ...operands.slice(1)].join(" ")}`);
      return await setup(input, resolve(operands[0] ?? DEFAULT_LIBRARY), options.includes("--replace"));
    }
    if (command === "sign") {
      if (options.length > 0 || operands.length < 1 || operands.length > 2) return usage("sign needs the base text's file, and may name the library folder");
      return await signFile(input, resolve(operands[0]), resolve(operands[1] ?? DEFAULT_LIBRARY));
    }
    if (command === "register") {
      if (options.length > 0 || operands.length < 1 || operands.length > 2) return usage("register needs the body of law's short name, and may name the library folder");
      return await signRegisterOf(input, operands[0], resolve(operands[1] ?? DEFAULT_LIBRARY));
    }
    if (command === "approve") {
      if (options.length > 0 || operands.length < 1 || operands.length > 2) return usage("approve needs the amendment record's file, and may name the library folder");
      return await approveRecordAt(input, resolve(operands[0]), resolve(operands[1] ?? DEFAULT_LIBRARY));
    }
    return usage(command === undefined ? "no command given" : `unknown command: ${command}`);
  } finally {
    input.close();
  }
}

async function setup(input: PassphraseInput, libraryDir: string, replace: boolean): Promise<number> {
  console.error(`Choose a passphrase of at least ${SHORTEST_PASSPHRASE} characters. It is never stored: if it is lost, keys are set up again and every base text is signed again.`);
  const passphrase = await input.ask("Passphrase: ");
  const again = await input.ask("The same passphrase again: ");
  if (passphrase !== again) return refuse("The two passphrases differ. Nothing was set up.");

  const outcome = await setUpKeys(libraryDir, passphrase, { replace });
  if (outcome.kind === "refused") return refuse(`${outcome.reason} Nothing was set up.`);
  console.log(`Set up the keys. The verification key is in ${relative(process.cwd(), outcome.path) || KEY_FILE}; commit it.`);
  return 0;
}

async function signFile(input: PassphraseInput, file: string, libraryDir: string): Promise<number> {
  const fingerprint = await fingerprintOf(file);
  if (fingerprint.kind === "problem") return refuse(fingerprint.problem);
  // The lawyer compares this with the fingerprint of the file as received before typing the passphrase.
  console.error(`Signing ${relative(process.cwd(), file)}\n  SHA-256 fingerprint: ${fingerprint.sha256}`);
  const passphrase = await input.ask("Passphrase: ");

  const outcome = await signBaseText(libraryDir, file, fingerprint.sha256, passphrase);
  if (outcome.kind === "refused") return refuse(`${outcome.reason} Nothing was signed.`);
  console.log(`Signed the fingerprint of ${relative(process.cwd(), file)}. The signed record is in ${relative(process.cwd(), outcome.path)}; commit it.`);
  return 0;
}

/**
 * Signs a body of law's amendment register again: the laws in its file as it
 * now stands, over the definition and base text the last signed register
 * names, with its identity history and the next number. A new register, or
 * one over a new or changed definition or base text, is signed only on the
 * review page (ADR 0007, issue #92). Everything signed is shown before the
 * passphrase is asked for.
 */
async function signRegisterOf(input: PassphraseInput, shortName: string, libraryDir: string): Promise<number> {
  if (!isShortName(shortName)) return usage(notAShortName(shortName));
  const body = await readBodyOfLawForRegister(libraryDir, shortName);
  if (body.kind === "problem") return refuse(`${body.problem} Nothing was signed.`);
  const read = await readRegisterDraft(libraryDir, shortName, body.language);
  if (read.kind === "problem") return refuse(`${read.problem} Nothing was signed.`);
  const { draft } = read;
  // The terminal signs only the pair the lawyer already reviewed: the definition and base text the last signed register
  // names. A new or changed one is reviewed, and the register signed, on the review page (ADR 0007, issue #92).
  const last = await lastSignedRegister(await readVerificationKey(libraryDir), libraryDir, shortName);
  const onReviewPage = `Review the definition and base text, and sign the register, on the review page: ${reviewPageFor(shortName)} in the Reader. Nothing was signed.`;
  const refusal = `The register command signs only a register whose definition and base text are both the ones the last signed register names.`;
  if (last.kind === "problem") return refuse(`${refusal} ${last.problem} ${onReviewPage}`);
  const signed = last.register;
  if (signed.definition === undefined) {
    return refuse(`${refusal} The last signed register (no. ${signed.number}) names no definition, so definition.json is new to it. ${onReviewPage}`);
  }
  if (signed.definition.sha256 !== body.definitionSha256) {
    return refuse(
      `${refusal} definition.json has changed since the last signed register (no. ${signed.number}): its SHA-256 fingerprint is ${body.definitionSha256}, and the register names ${signed.definition.sha256}. ${onReviewPage}`,
    );
  }
  const signedBaseText = signed.baseTexts[body.language];
  if (signedBaseText?.sha256 !== body.sha256) {
    const named = signedBaseText ? `the register names ${signedBaseText.sha256}` : `the register names no ${body.language} base text`;
    return refuse(
      `${refusal} The base text ${body.file} is not the one the last signed register (no. ${signed.number}) names: its SHA-256 fingerprint is ${body.sha256}, and ${named}. ${onReviewPage}`,
    );
  }

  // The number, the identity history and the definition come from the last signing, never from fields edited since.
  const register = {
    ...registerToSign({ ...draft, number: signed.number, identities: signed.identities }, shortName, body, calendarDate(new Date())),
    definition: signed.definition,
  };
  const history = readThroughHistory(register, body.language, body.addresses, body.source);
  if (history.kind === "problem") return refuse(`${history.problem} Nothing was signed.`);

  const laws = register.laws.map((law) => {
    const { touches, link } = describeLaw(law, body.language);
    return `    ${touches}\n      ${link}`;
  });
  console.error(
    [
      `Signing the amendment register of ${shortName} (${body.title})`,
      `  Register number: ${register.number}, signed on ${register.signedOn}`,
      `  Base text (${body.language}): ${body.file}, SHA-256 fingerprint ${body.sha256}, as the last signed register names it`,
      `  Definition: ${register.definition.file}, SHA-256 fingerprint ${register.definition.sha256}, as the last signed register names it`,
      `  Provision identities: ${register.identities.length}, kept from the register`,
      laws.length === 0 ? "  Laws: none" : `  Laws (${laws.length}), latest last:\n${laws.join("\n")}`,
    ]
      .join("\n")
      .split("\n")
      // The register was refused if it held a character that could hide what is shown; this makes sure of it.
      .map(visible)
      .join("\n"),
  );
  const passphrase = await input.ask("Passphrase: ");
  const outcome = await signRegister(libraryDir, register, passphrase);
  if (outcome.kind === "refused") return refuse(`${outcome.reason} Nothing was signed.`);
  console.log(`Signed amendment register no. ${register.number} of ${shortName}. It is in ${relative(process.cwd(), outcome.path)}; commit it.`);
  return 0;
}

/**
 * Approves every operation in an amendment record: the lawyer has read each
 * wording against the law's scan. Everything approved is shown in full before
 * the passphrase is asked for. The Reader's review page (issue #13) approves
 * the same way; this command is the way to approve at the terminal, and the
 * way tests set up an approved record.
 */
async function approveRecordAt(input: PassphraseInput, recordPath: string, libraryDir: string): Promise<number> {
  const read = await readAmendmentRecord(recordPath);
  if (read.kind === "problem") return refuse(`${relative(process.cwd(), recordPath)} could not be read as an amendment record: ${read.problem} Nothing was approved.`);
  const { record } = read;
  for (const skip of read.skipped) console.error(visible(`Not approved: ${skip}`));
  if (record.operations.length === 0) return refuse("The record has no operation to approve. Nothing was approved.");
  // The lawyer approves against the scan that is there, and its fingerprint is part of what is approved.
  const scan = await scanFingerprintOf(recordPath, record);
  if (scan !== record.scan.sha256) {
    return refuse(
      scan === undefined
        ? `The scan the record names, ${record.scan.file}, is not beside the record. Nothing was approved.`
        : `The scan beside the record, ${record.scan.file}, is not the one the record names: its SHA-256 fingerprint is ${scan}, and the record names ${record.scan.sha256}. Nothing was approved.`,
    );
  }
  // The record was refused if it held a character that could hide what is shown; printing through visible() makes sure of it.
  console.error(
    [
      `Approving ${record.law} for ${record.bodyOfLaw}, as read against its scan`,
      `  Approved on ${record.lawApprovedOn}. Effective date: ${record.effectiveDate}`,
      `  PDF on SUTRA: ${record.pdf}`,
      `  Scan: ${record.scan.file}, SHA-256 fingerprint ${record.scan.sha256}`,
      ...record.operations.flatMap((operation) => {
        if (operation.operation === "renumber") {
          // The whole map is shown, since the approval covers the whole map.
          return [
            `  Renumbers, in ${operation.language}, ${operation.transcribedBy}, all at once:`,
            ...operation.map.map((e) => `    ${e.addressAtTheTime} [${e.identity}] becomes ${e.becomes}${e.after === undefined ? "" : `, placed after [${e.after}]`}`),
          ];
        }
        const paragraphs = operation.wording.map((p) => `    ${"  ".repeat(p.depth)}${p.inciso === undefined ? "" : `${p.inciso} `}${p.words}`);
        return operation.operation === "replace"
          ? [`  Replaces the wording of ${operation.identity}, in ${operation.language}, ${operation.transcribedBy}:`, ...paragraphs]
          : [`  Adds ${operation.identity} after ${operation.after}, in ${operation.language}, ${operation.transcribedBy}, headed “${operation.title}”:`, ...paragraphs];
      }),
    ]
      .map(visible)
      .join("\n"),
  );
  const passphrase = await input.ask("Passphrase: ");
  const outcome = await approveRecord(libraryDir, recordPath, record, passphrase);
  if (outcome.kind === "refused") return refuse(`${outcome.reason} Nothing was approved.`);
  console.log(`Approved ${record.law}. The approval is in ${relative(process.cwd(), outcome.path)}; commit it.`);
  return 0;
}

function refuse(reason: string): number {
  console.error(reason);
  return 1;
}

function usage(problem: string): number {
  console.error(`${problem}\n${USAGE}`);
  return 2;
}

/** Reads passphrases: at a terminal without showing them, otherwise one line per question from standard input. */
class PassphraseInput {
  private lines: AsyncIterator<string> | undefined;

  async ask(prompt: string): Promise<string> {
    process.stderr.write(prompt);
    if (process.stdin.isTTY) return this.askTerminal();
    this.lines ??= createInterface({ input: process.stdin, crlfDelay: Infinity })[Symbol.asyncIterator]();
    const next = await this.lines.next();
    process.stderr.write("\n");
    return next.done ? "" : next.value;
  }

  close() {
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
    process.stdin.pause();
    process.stdin.unref();
  }

  /** Each key the lawyer presses, kept in memory and never echoed, until Enter. */
  private askTerminal(): Promise<string> {
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.resume();
    return new Promise((resolvePassphrase) => {
      let typed = "";
      const onData = (chunk: string) => {
        for (const character of chunk) {
          if (character === "\r" || character === "\n") {
            stdin.off("data", onData);
            stdin.setRawMode(false);
            stdin.pause();
            process.stderr.write("\n");
            resolvePassphrase(typed);
            return;
          }
          if (character === "\u0003") {
            // Ctrl-C: stop without doing anything.
            stdin.setRawMode(false);
            process.stderr.write("\n");
            process.exit(130);
          }
          if (character === "\u007f" || character === "\b") typed = [...typed].slice(0, -1).join("");
          else if (character >= " ") typed += character;
        }
      };
      stdin.on("data", onData);
    });
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error instanceof Error ? `${error.name}: ${error.message}` : "The command failed.");
    process.exitCode = 1;
  },
);
