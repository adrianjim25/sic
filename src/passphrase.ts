// The lawyer's passphrase command (issue #9):
//
//   node src/passphrase.ts setup [library folder] [--replace]
//   node src/passphrase.ts sign <base text> [library folder]
//
// `setup` sets up the keys from a passphrase the lawyer chooses and types
// twice. `sign` signs a base text's fingerprint, and is refused unless the
// passphrase is the one the keys were set up with.
//
// The passphrase is typed at the terminal and not shown. When standard input
// is not a terminal, it is read from there, one line per question. It is never
// taken from the command line, where other programs can see it, and neither it
// nor the signing key is written to disk or printed.

import { createInterface } from "node:readline";
import { relative, resolve } from "node:path";

import { setUpKeys, SHORTEST_PASSPHRASE, KEY_FILE } from "./library/keys.ts";
import { fingerprintOf, signBaseText } from "./library/signed-base-text.ts";

const DEFAULT_LIBRARY = "library";

const USAGE = `Usage:
  node src/passphrase.ts setup [library folder] [--replace]
  node src/passphrase.ts sign <base text> [library folder]`;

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
