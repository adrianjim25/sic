// Fails on the two pieces of TypeScript that switch the type checker off at
// the point the code is least sure: `any`, and the `!` that asserts a value is
// there. Narrow the value with a check instead.
//
// Also fails if a test reaches the system's temporary directory itself, with
// mkdtemp or tmpdir, instead of through test/fixtures/temporary-folder.ts,
// which removes every folder it makes. Folders made the other way were left
// behind and once filled the temporary directory (#51).
//
//   node scripts/check-code.ts [folder to check, the repository by default]

import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = resolve(process.argv[2] ?? fileURLToPath(new URL("../", import.meta.url)));
const FOLDERS = ["src", "test", "library", "scripts"];
const TEMPORARY_FOLDER_HELPER = join(ROOT, "test", "fixtures", "temporary-folder.ts");
const TEMPORARY_DIRECTORY_CALLS = new Set(["mkdtemp", "mkdtempSync", "mkdtempDisposable", "mkdtempDisposableSync", "tmpdir"]);

const findings: string[] = [];
for (const folder of FOLDERS) {
  for (const file of await typeScriptFilesUnder(join(ROOT, folder))) {
    const source = ts.createSourceFile(file, await readFile(file, "utf8"), ts.ScriptTarget.Latest, true);
    const mustUseTemporaryFolder = folder === "test" && file !== TEMPORARY_FOLDER_HELPER;
    const visit = (node: ts.Node): void => {
      const problem =
        node.kind === ts.SyntaxKind.NonNullExpression
          ? "`!` asserts a value is there; check for it instead"
          : node.kind === ts.SyntaxKind.AnyKeyword
            ? "`any` turns the type checker off; name the type"
            : mustUseTemporaryFolder && namesTemporaryDirectoryCall(node)
              ? "code under test/ makes a temporary folder nothing removes; use temporaryFolder() from test/fixtures/temporary-folder.ts"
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

/**
 * Whether a node names mkdtemp, tmpdir or one of their kin: as a name, in
 * `import { mkdtemp as m }`, `fs.mkdtemp` or `{ mkdtemp: m } = fs`, or as a
 * string, in `fs["mkdtemp"]` or `{ "mkdtemp": m } = fs`.
 */
function namesTemporaryDirectoryCall(node: ts.Node): boolean {
  const named = ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
  return named && TEMPORARY_DIRECTORY_CALLS.has(node.text);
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
