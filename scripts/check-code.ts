// Fails on the two pieces of TypeScript that switch the type checker off at
// the point the code is least sure: `any`, and the `!` that asserts a value is
// there. Narrow the value with a check instead.
//
//   node scripts/check-code.ts

import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const FOLDERS = ["src", "test", "library", "scripts"];

const findings: string[] = [];
for (const folder of FOLDERS) {
  for (const file of await typeScriptFilesUnder(join(ROOT, folder))) {
    const source = ts.createSourceFile(file, await readFile(file, "utf8"), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      const problem =
        node.kind === ts.SyntaxKind.NonNullExpression
          ? "`!` asserts a value is there; check for it instead"
          : node.kind === ts.SyntaxKind.AnyKeyword
            ? "`any` turns the type checker off; name the type"
            : undefined;
      if (problem) {
        const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
        findings.push(`${relative(ROOT, file)}:${line + 1}:${character + 1} ${problem}: ${node.getText(source)}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
}

if (findings.length > 0) {
  console.error(findings.join("\n"));
  process.exitCode = 1;
}

async function typeScriptFilesUnder(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true, recursive: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  return entries
    .filter((e) => e.isFile() && e.name.endsWith(".ts") && !join(e.parentPath, e.name).includes("node_modules"))
    .map((e) => join(e.parentPath, e.name))
    .sort();
}
