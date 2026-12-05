// The one command that starts the tool:
//
//   node src/main.ts [library folder] [--port N]
//
// It runs the Library build, then serves the result on the local machine only.
// The build runs at every start, and again after every signing in the browser;
// nothing served is read back from a stored file (ADR 0004).

import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

import { loadLibrary } from "./load.ts";
import { AmendmentWatch } from "./library/amendment-watch.ts";
import { Legislature, LEGISLATURE_OFF, LEGISLATURE_STAND_IN_VARIABLE } from "./library/legislature.ts";
import { STAND_IN_VARIABLE, standInOf } from "./library/opinions.ts";
import { serve } from "./server.ts";

const DEFAULT_LIBRARY = "library";
const DEFAULT_PORT = 4317;

async function main(args: string[]) {
  const { libraryDir, port } = parseArgs(args);

  // The Library is the user's own and is not in the repository (issue #192): a first start makes its folder.
  await mkdir(libraryDir, { recursive: true });
  const loaded = await loadLibrary(libraryDir);

  // Only tests set this: a stand-in on this machine answers for the Judiciary's site and CourtListener.
  const standInValue = process.env[STAND_IN_VARIABLE];
  const opinionStandIn = standInValue === undefined || standInValue === "" ? undefined : standInOf(standInValue);
  if (typeof opinionStandIn === "string") usage(opinionStandIn);
  if (opinionStandIn) console.log(`Opinions are fetched from the stand-in at ${opinionStandIn.origin}, not from the Judiciary's site or CourtListener.`);

  // Only tests set this too: a stand-in on this machine answers for the legislature's site, or "off" reads nothing.
  const legislatureValue = process.env[LEGISLATURE_STAND_IN_VARIABLE];
  const legislatureStandIn =
    legislatureValue === undefined || legislatureValue === "" ? undefined : legislatureValue === LEGISLATURE_OFF ? LEGISLATURE_OFF : standInOf(legislatureValue, LEGISLATURE_STAND_IN_VARIABLE);
  if (typeof legislatureStandIn === "string" && legislatureStandIn !== LEGISLATURE_OFF) usage(legislatureStandIn);
  if (legislatureStandIn === LEGISLATURE_OFF) console.log("The amendment watch reads nothing from the legislature's site in this run.");
  else if (legislatureStandIn) console.log(`The amendment watch reads the stand-in at ${legislatureStandIn.origin}, not the legislature's site.`);
  const amendmentWatch = new AmendmentWatch(libraryDir, loaded.build.library, loaded.watch, new Legislature(legislatureStandIn));

  const { server, url } = await serve(libraryDir, loaded, () => loadLibrary(libraryDir), amendmentWatch, port, { opinionStandIn });
  console.log(`Reader: ${url}`);

  const stop = () => server.close(() => process.exit(0));
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

function parseArgs(args: string[]): { libraryDir: string; port: number } {
  let libraryDir = DEFAULT_LIBRARY;
  let port = DEFAULT_PORT;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--port") {
      port = Number(args[++i]);
      if (!Number.isInteger(port) || port < 0 || port > 65535) usage(`not a port: ${args[i]}`);
    } else if (arg.startsWith("-")) {
      usage(`unknown option: ${arg}`);
    } else {
      libraryDir = arg;
    }
  }
  return { libraryDir: resolve(libraryDir), port };
}

function usage(problem: string): never {
  console.error(`${problem}\nUsage: node src/main.ts [library folder] [--port N]`);
  process.exit(2);
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : error);
  process.exit(1);
});

