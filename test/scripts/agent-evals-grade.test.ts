// The mechanical grading of the agent tests (scripts/agent-evals-grade.ts).
// The agent tests are a script, not part of the tool, so neither agreed place
// (the Library build, the running tool) can observe them; these tests call the
// grading functions directly, with answers written by hand.

import { test } from "node:test";
import assert from "node:assert/strict";

import type { NumberedText } from "../../src/library/build.ts";
import { hasQuoteLink, inSomeProvision, mostWithNoFailures, quotationsIn, quoteLinksIn, rateWithRange, rulesNamed } from "../../scripts/agent-evals-grade.ts";

// Only its words are read by the quote check.
const RULE_47 = {
  text: [
    { depth: 0, words: "La parte adversamente afectada por una orden o resolución del Tribunal de Primera Instancia podrá presentar una moción." },
    { depth: 0, words: "La moción de reconsideración debe exponer los hechos." },
  ],
} as NumberedText;

test("quotations are read from every style of double mark and from block quotes, once each, cut at ellipses, without link lines or short terms", () => {
  const answer = [
    "El término “sentencia” incluye mucho. La regla dice: “La parte adversamente afectada por una orden […] podrá presentar una moción.”",
    'Also "four words or more here" and «otra cita de cuatro palabras».',
    'A 3" margin, then "the pairing would shift here" and on.',
    "> La moción de reconsideración",
    "> debe exponer los hechos.",
    "> [Check this quote](http://127.0.0.1:4317/provision?quote=x)",
    "",
    '> "Una cita con su enlace al final de la línea." — [ver cita](http://127.0.0.1:4317/provision?quote=y)',
    "> — [Ver cita en el Reader](http://127.0.0.1:4317/provision?quote=z)",
    "",
    "> ⚠️ Antes de usarla, hay proyectos de ley pendientes.",
    "",
    '> "Primer párrafo de una cita larga:"',
    ">",
    '> "(a) segundo párrafo de la cita."',
    "",
    "[Check it](http://127.0.0.1:4317/provision?quote=%22not%20a%20quotation%20at%20all%22)",
  ].join("\n");
  assert.deepEqual(quotationsIn(answer), [
    "La parte adversamente afectada por una orden",
    "podrá presentar una moción.",
    "otra cita de cuatro palabras",
    "four words or more here",
    "La moción de reconsideración\ndebe exponer los hechos.",
    "Una cita con su enlace al final de la línea.",
    "Primer párrafo de una cita larga:",
    "(a) segundo párrafo de la cita.",
  ]);
});

test("a quotation is exact only when the provision holds it word for word, line breaks aside", () => {
  assert.equal(inSomeProvision("La moción de reconsideración\ndebe exponer los hechos.", [RULE_47]), true);
  assert.equal(inSomeProvision("La moción de reconsideración debe exponer el derecho.", [RULE_47]), false);
  assert.equal(inSomeProvision("la parte adversamente afectada", [RULE_47]), false, "a capital counts");
  assert.equal(inSomeProvision("La moción de reconsideración debe exponer los hechos,", [RULE_47]), true, "a comma the sentence put inside the marks");
});

test("a quote link is matched to the quotation it carries", () => {
  const links = quoteLinksIn("See http://127.0.0.1:4317/provision?identity=rpc%2047&address=rpc%2047&quote=La%20mo%C3%A7%C3%A3o and (http://127.0.0.1:4317/provision?address=rpc%2047&quote=La%20parte%20adversamente%20afectada%20por%20una%20orden)");
  assert.deepEqual(links, ["La moção", "La parte adversamente afectada por una orden"]);
  assert.equal(hasQuoteLink("La parte adversamente afectada", links), true);
  assert.equal(hasQuoteLink("debe exponer los hechos", links), false);
});

test("a rule is named only by its whole number, after a word that names a rule", () => {
  assert.deepEqual(rulesNamed("Las Reglas 10.1 y 10.8, la Regla 4.3(c), rpc 47 y las Reglas 10.2(1); véase la Ley 22-2026 y el inciso (1)."), ["10.1", "10.8", "4.3", "47", "10.2"]);
  assert.deepEqual(rulesNamed("Según la Regla 52.2. Regla 52.2 y 60 días; Rule 47 or 30 days."), ["52.2", "47"]);
  for (const other of ["Regla 152.2", "Regla 52.21", "Regla 52.2.1", "Regla 52.2-1", "Regla 52.2a", "sesenta (60) días", "1 L.P.R.A."]) {
    assert.equal(rulesNamed(other).includes("52.2") || rulesNamed(other).includes("1"), false, other);
  }
});

test("a rate's range is Wilson's interval, and no failures in n tries bounds the failure rate at 3/n", () => {
  const { rate, low, high } = rateWithRange(8, 10);
  assert.equal(rate, 0.8);
  assert.equal(low.toFixed(3), "0.490");
  assert.equal(high.toFixed(3), "0.943");
  assert.equal(mostWithNoFailures(300), 0.01);
  assert.equal(mostWithNoFailures(2), 1);
});
