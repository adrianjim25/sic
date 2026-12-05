// Test place two: moving around the Reader over HTTP, on the fixture body of
// law (issue #17). Expected values are written by hand from the fixture's text
// (fixtures/library/bodies/huertos/texto.txt).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "../fixtures/copy.ts";
import { signChangedBaseText } from "../fixtures/passphrase.ts";
import { searchResults, visibleText } from "./search-results.ts";
import { startTool } from "./tool.ts";

const tool = await startTool(await copyOfFixture());
test.after(() => tool.stop());

/** Asks the tool for a path without following a redirect. */
function ask(path: string): Promise<Response> {
  return fetch(new URL(path, tool.url), { redirect: "manual" });
}

test("typing a provision's number jumps to its card on the Reader page", async () => {
  const response = await ask("/jump?to=4-A");
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/#huertos-4-A");

  const page = await (await ask("/")).text();
  assert.match(page, /<article\b[^>]*\bid="huertos-4-A"[^>]*\bdata-address="huertos 4-A"/);
});

test("the lawyer may type the provision word before the number", async () => {
  const response = await ask("/jump?to=" + encodeURIComponent("Artículo 5"));
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/#huertos-5");
});

test("an unknown number says so and does not jump to a near guess", async () => {
  // The fixture has 4 and 4-A, and nothing after 6. A jump with no body of law named looks in the first one held.
  for (const [typed, number] of [["4-B", "4-B"], ["4A", "4A"], ["7", "7"], ["4.1", "4.1"], ["Artículo 7", "7"]]) {
    const response = await ask("/jump?to=" + encodeURIComponent(typed));
    assert.equal(response.status, 404, `jumping to ${typed}`);
    assert.equal(response.headers.get("location"), null, `jumping to ${typed}`);
    const page = visibleText(await response.text());
    assert.ok(page.includes(`No provision is numbered “${number}” in Ley de Huertos Comunitarios de Villa Inventada. The Reader has not moved.`), page);
    assert.doesNotMatch(page, /Artículo 4-A|Artículo 6/, `no guess is offered for ${typed}`);
  }
});

test("a jump with no number says so", async () => {
  for (const path of ["/jump", "/jump?to=", "/jump?to=%20%20"]) {
    const response = await ask(path);
    assert.equal(response.status, 404, path);
    assert.ok(visibleText(await response.text()).includes("No number was typed. The Reader has not moved."), path);
  }
});

test("searching ignores accents and capital letters, and shows the matching words in their sentence", async () => {
  const response = await ask("/search?q=QUORUM");
  assert.equal(response.status, 200);
  assert.deepEqual(searchResults(await response.text()), [
    { link: "/#huertos-4-A", heading: "Artículo 4-A Quórum.", sentence: "[Quórum].", },
    { link: "/#huertos-4-A", heading: "Artículo 4-A Quórum.", sentence: "Tres miembros constituirán [quórum]." },
  ]);
});

test("searching without accents finds the words with them, in the order of the text", async () => {
  const results = searchResults(await (await ask("/search?q=proposito")).text());
  assert.deepEqual(results, [
    { link: "/#huertos-2", heading: "Artículo 2 Propósito.", sentence: "[Propósito]." },
    {
      link: "/#huertos-2",
      heading: "Artículo 2 Propósito.",
      sentence: "El [propósito] de esta Ley es fomentar el cultivo de alimentos en terrenos públicos en desuso.",
    },
  ]);
});

test("a search of several words finds them together, and marks every place in the sentence", async () => {
  assert.deepEqual(searchResults(await (await ask("/search?q=" + encodeURIComponent("junta   ASIGNA"))).text()), [
    {
      link: "/#huertos-3",
      heading: "Artículo 3 Definiciones.",
      sentence: "Para fines de esta Ley, “huerto” significa un terreno público que la [Junta asigna] a un grupo de vecinos para el cultivo.",
    },
  ]);
  assert.deepEqual(searchResults(await (await ask("/search?q=" + encodeURIComponent("huerto &"))).text()), [
    {
      link: "/#huertos-5",
      heading: "Artículo 5 Solicitud de permiso.",
      sentence: "Todo grupo de vecinos podrá solicitar a la Junta un permiso para cultivar un [huerto &] cuidarlo por un término de dos años.",
    },
  ]);
  const miembros = searchResults(await (await ask("/search?q=miembros")).text());
  assert.deepEqual(
    miembros.map((r) => r.sentence),
    [
      "Se crea la Junta de Huertos Comunitarios, compuesta por cinco [miembros] nombrados por el Alcalde.",
      "Tres [miembros] constituirán quórum.",
      "La Junta podrá revocar un permiso por voto unánime de sus [miembros] cuando el huerto quede abandonado por más de seis meses.",
    ],
  );
});

test("a search matches from the start of a word, not from inside one", async () => {
  assert.equal(searchResults(await (await ask("/search?q=huert")).text()).length, 5);
  assert.equal(searchResults(await (await ask("/search?q=orum")).text()).length, 0);
});

test("a search for a citation with periods in it finds it, and shows its whole sentence", async (t) => {
  // Artículo 2's second paragraph, in a copy, cites a law and an article with periods inside, then starts a second sentence.
  const library = await copyOfFixture();
  const baseText = join(library, "bodies", "huertos", "texto.txt");
  const before = "Se reconoce el derecho de los vecinos a organizarse para ese fin.";
  const after =
    "Se reconoce el derecho de los vecinos a organizarse para ese fin, según la Ley Núm. 235 de 12 de agosto de 1998 y el Art. 45 de la Ley Municipal. Los fondos ingresarán al Fondo Especial.";
  await writeFile(baseText, (await readFile(baseText, "utf8")).replace(before, after));
  await signChangedBaseText(library, "huertos", baseText);
  const cited = await startTool(library);
  t.after(() => cited.stop());
  const search = async (q: string) => searchResults(await (await fetch(new URL(`/search?q=${encodeURIComponent(q)}`, cited.url))).text()).map((r) => r.sentence);

  const first = "Se reconoce el derecho de los vecinos a organizarse para ese fin, según la Ley Núm. 235 de 12 de agosto de 1998 y el Art. 45 de la Ley Municipal.";
  assert.deepEqual(await search("ley num. 235"), [first.replace("Ley Núm. 235", "[Ley Núm. 235]")]);
  assert.deepEqual(await search("Art. 45"), [first.replace("Art. 45", "[Art. 45]")]);
  // A full stop before a capital ends the sentence, so the second one is shown alone.
  assert.deepEqual(await search("Fondo Especial"), ["Los fondos ingresarán al [Fondo Especial]."]);
});

test("a search that finds nothing says so plainly", async () => {
  const page = await (await ask("/search?q=zanahoria")).text();
  assert.equal(searchResults(page).length, 0);
  assert.ok(visibleText(page).includes("Nothing was found for “zanahoria”."), visibleText(page));

  for (const path of ["/search", "/search?q=", "/search?q=%20"]) {
    const response = await ask(path);
    assert.equal(response.status, 200, path);
    const text = visibleText(await response.text());
    assert.ok(text.includes("Nothing was found: no words were searched for."), `${path}: ${text}`);
  }
});

test("the Reader page has a box to jump to a number and a box to search", async () => {
  const page = await (await ask("/")).text();
  assert.match(page, /<form\b[^>]*action="\/jump"[^>]*>[\s\S]*?<input\b[^>]*name="to"/);
  assert.match(page, /<form\b[^>]*action="\/search"[^>]*>[\s\S]*?<input\b[^>]*name="q"/);
});

test("the rail lists the outermost units of structure and jumps to each one's heading", async () => {
  const page = await (await ask("/")).text();
  const rail = /<nav class="rail"[^>]*>([\s\S]*?)<\/nav>/.exec(page)?.[1] ?? "";
  const links = [...rail.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map(([, href, text]) => ({ href, text: visibleText(text) }));
  assert.deepEqual(links, [
    { href: "/", text: "Ley de Huertos Comunitarios de Villa Inventada" },
    // The terms page of the body of law being read (issue #162).
    { href: "/terms?in=huertos", text: "Terms" },
    { href: "#huertos-titulo-I", text: "Título I DISPOSICIONES GENERALES" },
    { href: "#huertos-titulo-II", text: "Título II ADMINISTRACIÓN DE LOS HUERTOS" },
    // The fixture Library also holds riego, the second fixture body of law, whose chapters are on its own page's rail (issue #58).
    { href: "/?body=riego", text: "Reglamento de Riego de los Huertos de Villa Inventada" },
  ]);
  assert.match(page, /<h2\b[^>]*\bid="huertos-titulo-I"[^>]*>[\s\S]*?DISPOSICIONES GENERALES/);
  assert.match(page, /<h2\b[^>]*\bid="huertos-titulo-II"[^>]*>[\s\S]*?ADMINISTRACIÓN DE LOS HUERTOS/);
});

test("the Reader page loads its small script for the keyboard from the tool itself", async () => {
  const page = await (await ask("/")).text();
  assert.match(page, /<script type="module" src="\/reader\.js"><\/script>/);
  assert.ok(visibleText(page).includes("Keys: j next provision, k previous, g go to a number, / search."));

  const script = await ask("/reader.js");
  assert.equal(script.status, 200);
  assert.match(script.headers.get("content-type") ?? "", /^text\/javascript/);
  // The page's own rules allow only scripts from the tool, never one written into the page.
  assert.equal(script.headers.get("content-security-policy"), "default-src 'self'; frame-ancestors 'none'");
});
