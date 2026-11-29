// Test place two: the Rules' defined terms in the Reader (issue #26), on the
// running tool started on a copy of the repository's own library folder.
// Regla 42.1 defines "sentencia" and "resolución" for the whole Rules, and
// Regla 20.6(a) defines "fondos sobrantes" "para propósitos de esta Regla".
// Expected values are read from the PDF by eye.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { signedCopyOfRepositoryLibrary } from "../fixtures/passphrase.ts";
import { cardOf, unescapeHtml, visibleText } from "./cards.ts";
import { startTool } from "./tool.ts";

const library = await signedCopyOfRepositoryLibrary();
const tool = await startTool(library);
test.after(() => tool.stop());
const page = await (await fetch(tool.url)).text();

/** The words coloured as defined terms in a card's words, in order. */
function colouredIn(card: string): string[] {
  const text = /<div class="text">([\s\S]*?)<\/div>/.exec(card)?.[1] ?? "";
  return [...text.matchAll(/<span\b[^>]*class="defined-term"[^>]*>([^<]*)<\/span>/g)].map(([, words]) => unescapeHtml(words));
}

/** Each definition in a card's side panel: its summary and its words, as visible text. */
function definitionsOn(card: string): { summary: string; words: string }[] {
  const panel = /<aside\b[^>]*class="side-panel"[^>]*>([\s\S]*?)<\/aside>/.exec(card)?.[1] ?? "";
  const inline = (html: string) => visibleText(html.replace(/<\/?(?:a|span)\b[^>]*>/g, ""));
  return [...panel.matchAll(/<details\b[^>]*class="definition"[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)].map(([, summary, words]) => ({
    summary: inline(summary),
    words: visibleText(words),
  }));
}

const RULE_42_1 = [
  "Según se usa en estas reglas, el término “sentencia” incluye cualquier determinación del Tribunal de Primera Instancia que resuelva finalmente la cuestión litigiosa y de la cual pueda apelarse. El término “resolución” incluye cualquier dictamen que pone fin a un incidente dentro del proceso judicial.",
  "El término “sentencia”, cuando es dictada por un tribunal de apelación, se refiere a la determinación final de ese tribunal en cuanto a la apelación ante sí o en cuanto al recurso discrecional en el cual el tribunal de apelación ha expedido el auto solicitado. La determinación final del tribunal de apelación cuando éste deniega discrecionalmente el auto solicitado se denomina \"resolución\". La determinación final del tribunal de apelación cuando éste desestima por cualquier causa o archiva por desistimiento un recurso de apelación, se denomina “sentencia”.",
].join(" ");

test("sentencia, sentencias, resolución and resoluciones are coloured across the Rules", () => {
  assert.deepEqual(colouredIn(cardOf(page, "rpc 46")), ["sentencias", "sentencia", "sentencia", "sentencia", "sentencia", "sentencia"]);
  assert.deepEqual(colouredIn(cardOf(page, "rpc 47")), ["resolución", "resolución", "resolución", "sentencia", "sentencia", "sentencia", "resolución"]);
  assert.deepEqual(colouredIn(cardOf(page, "rpc 52.2")).slice(0, 4), ["sentencias", "sentencia", "resoluciones", "sentencias"]);
  // "sentenciador" in 42.2 is another word: only its "sentencia" is coloured.
  assert.ok(!colouredIn(cardOf(page, "rpc 42.2")).includes("sentenciador"));
  assert.ok(cardOf(page, "rpc 42.2").includes("el tribunal sentenciador para juzgar"));
});

test("a defined term is coloured in a provision's title too, in the form the title prints", () => {
  const title = (card: string) =>
    [...(/<h3\b[^>]*>([\s\S]*?)<\/h3>/.exec(card)?.[1] ?? "").matchAll(/<span\b[^>]*class="defined-term"[^>]*>([^<]*)<\/span>/g)].map(([, words]) => unescapeHtml(words));
  assert.deepEqual(title(cardOf(page, "rpc 42.1")), ["Sentencia", "resolución"]);
  assert.deepEqual(title(cardOf(page, "rpc 45.2")), ["Sentencia"]);
  // A title's terms are in the side panel, as the words' are.
  assert.deepEqual(
    definitionsOn(cardOf(page, "rpc 45.2")).map((d) => d.summary),
    ["sentencia defined in Regla 42.1, for the whole body of law"],
  );
});

test("fondos sobrantes is coloured in Regla 20.6 and nowhere else", () => {
  assert.deepEqual(colouredIn(cardOf(page, "rpc 20.6")), ["fondos sobrantes", "sentencia"]);
  const everywhere = [...page.matchAll(/<span\b[^>]*class="defined-term"[^>]*data-term="fondos sobrantes"/g)];
  assert.equal(everywhere.length, 1, "only in 20.6");
});

test("Regla 42.1 is the source of the definitions of sentencia and resolución in the side panel", () => {
  assert.deepEqual(definitionsOn(cardOf(page, "rpc 47")), [
    { summary: "resolución defined in Regla 42.1, for the whole body of law", words: RULE_42_1 },
    { summary: "sentencia defined in Regla 42.1, for the whole body of law", words: RULE_42_1 },
  ]);
  assert.deepEqual(definitionsOn(cardOf(page, "rpc 20.6")), [
    {
      summary: "fondos sobrantes defined in Regla 20.6, for Regla 20.6 only",
      words:
        "(a) Para propósitos de esta Regla, la frase “fondos sobrantes\" significa dineros residuales que quedan luego del pago de todas las reclamaciones aprobadas a las personas integrantes de la clase, incluyendo gastos; costas, honorarios y otros desembolsos aprobados por el tribunal. Lo anterior no conlleva una prohibición al tribunal para aprobar acuerdos y transacciones en los cuales no se cree un sobrante o residual.",
    },
    { summary: "sentencia defined in Regla 42.1, for the whole body of law", words: RULE_42_1 },
  ]);
});

test("the check report lists the defined terms the build kept, with the provision that defines each", async () => {
  const report = await readFile(join(library, "check-report.md"), "utf8");
  assert.ok(report.includes('- "sentencia", defined in rpc 42.1, for the whole body of law'));
  assert.ok(report.includes('- "resolución", defined in rpc 42.1, for the whole body of law'));
  assert.ok(report.includes('- "fondos sobrantes", defined in rpc 20.6, for rpc 20.6 only'));
});
