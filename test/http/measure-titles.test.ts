// Test place two: the amendment watch, on the running tool started on a copy
// of the fixture library, reads the words a measure's title names a body of
// law by from its definition.json (issue #86). A stand-in on this machine
// answers for the legislature's site (test/fixtures/legislature.ts).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";

import { legislatureStandIn } from "../fixtures/legislature.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { visibleText } from "./cards.ts";
import { startTool } from "./tool.ts";

test("the amendment watch reads a body of law's measure titles from its definition.json, and finds a measure that names it only by those words", async (t) => {
  const site = await legislatureStandIn(t, [
    {
      // "Huertos Comunitarios" is huertos' measureTitles; neither its title nor the name it is cited by is in this title.
      id: 9501,
      code: "PC0501",
      kind: "Proyecto de la Cámara",
      title: "Para enmendar el Artículo 5 de la ley sobre Huertos Comunitarios, a fin de aclarar el término.",
      filed: "11/24/2026",
      events: [{ name: "Radicado", date: "11/24/2026" }],
    },
  ]);
  const library = await copyOfFixture();
  // The watch's file in the copy is left out, and so is every other body of law (#144), so the check reads nothing but what this test is about.
  await rm(join(library, "watch", "huertos.json"));
  for (const body of await readdir(join(library, "bodies"))) {
    if (body === "huertos") continue;
    await rm(join(library, "bodies", body), { recursive: true });
    await rm(join(library, "registers", `${body}.json`), { force: true });
    await rm(join(library, "watch", `${body}.json`), { force: true });
  }
  const tool = await startTool(library, { env: { LEX_WORKBENCH_LEGISLATURE_STAND_IN: site.origin } });
  t.after(() => tool.stop());

  const page = await (await fetch(tool.url)).text();
  const form = /<form\b[^>]*class="check-now"[^>]*action="([^"]*)"/.exec(page)?.[1];
  assert.ok(form, "the Reader has a check now button");
  const pressed = await fetch(new URL(form, tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: new URL(tool.url).origin, "sec-fetch-site": "same-origin" },
    body: "",
    redirect: "manual",
  });
  assert.equal(pressed.status, 303);

  const searched = site.requests.filter((r) => r.startsWith("/medidas?")).map((r) => new URL(r, site.origin).searchParams.get("frase_titulo"));
  assert.deepEqual([...new Set(searched)], ["Huertos Comunitarios"], "the watch searched for the words the definition gives, and only those");
  const huertos = /<section\b[^>]*data-body-of-law="huertos"[^>]*>([\s\S]*?)<article\b/.exec(await (await fetch(tool.url)).text())?.[1] ?? "";
  assert.ok(visibleText(huertos).includes("P. de la C. 501 , filed on 2026-11-24 ; in the legislature."), visibleText(huertos));
});
