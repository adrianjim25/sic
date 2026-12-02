// A stand-in for the legislature's site, SUTRA (sutra.oslpr.org), on this
// machine, for the amendment watch's tests (issue #27). Tests never reach the
// real site. Its pages copy the parts of SUTRA's markup the watch reads, as
// SUTRA served them on 2026-11-28: the search by a phrase in the title,
// /medidas?frase_titulo=…, which lists each measure as a link to its page with
// its number, filing date and title, or says "No se encontró información";
// and a measure's page, /medidas/<id>, with its number in the heading and one
// entry per event, each with its date. The measures themselves are invented.

import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { TestContext } from "node:test";

/** One event on a measure's page, as SUTRA prints it: "Enviado a la Gobernadora", "06/17/2025". */
export interface StandInEvent {
  name: string;
  /** Written as SUTRA writes it: month, day, year. */
  date: string;
}

/** An invented measure on the stand-in. */
export interface StandInMeasure {
  /** The number in SUTRA's page address, /medidas/<id>. */
  id: number;
  /** The measure's number as SUTRA writes it: "PC0300". */
  code: string;
  /** Its heading on its page: "Proyecto de la Cámara". */
  kind: string;
  title: string;
  /** Written as SUTRA writes it: month, day, year. */
  filed: string;
  events: StandInEvent[];
}

export interface LegislatureStandIn {
  origin: string;
  /** Every path asked for, in order, with its query. */
  requests: string[];
  /** The measures it holds. Tests change them between checks, as the legislature does. */
  measures: StandInMeasure[];
  /** While true, it answers every request with a server error. */
  failing: boolean;
  /** Pages it answers with markup that is not SUTRA's, by measure id. */
  garbled: Set<number>;
  /** Attributes it writes on a search result's link before its address, by measure id, as `class="result"`. */
  linkAttributes: Map<number, string>;
  /** Addresses it writes for a search result's link in place of /medidas/<id>, by measure id. */
  linkAddresses: Map<number, string>;
  /** Another measure's page it sends in place of a measure's own, by the id asked for, as a site that mixes up its pages would. */
  wrongPages: Map<number, StandInMeasure>;
  /** While true, its search sends the first page whatever page is asked for, as a site that ignores the page asked for, or a stale cache, would. */
  ignoresPage: boolean;
  /** When set, its search lists this many measures to a page whatever per_page asks for, as a site that ignores per_page would. */
  perPage?: number;
  /** Search pages it cuts short, by page number: it sends the page's shell, with the filter form, and nothing streamed in below it. */
  cutShort: Set<number>;
  /** Measures whose page it writes as the measure stands when asked for, but sends only once the promise settles, as a slow site would, by measure id. */
  slowPages: Map<number, Promise<void>>;
}

/** Starts a stand-in holding these measures, stopped when the test ends. */
export async function legislatureStandIn(t: TestContext, measures: StandInMeasure[]): Promise<LegislatureStandIn> {
  const site: LegislatureStandIn = { origin: "", requests: [], measures, failing: false, garbled: new Set(), linkAttributes: new Map(), linkAddresses: new Map(), wrongPages: new Map(), ignoresPage: false, slowPages: new Map(), cutShort: new Set() };
  const server = createServer((request, response) => {
    const target = new URL(request.url ?? "/", "http://stand-in");
    site.requests.push(`${target.pathname}${target.search}`);
    const html = (body: string) => response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(body);
    if (site.failing) return void response.writeHead(500, { "content-type": "text/plain" }).end("Error interno\n");
    if (target.pathname === "/medidas") {
      const phrase = folded(target.searchParams.get("frase_titulo") ?? "");
      const page = site.ignoresPage ? 1 : Number(target.searchParams.get("page") ?? "1");
      const perPage = site.perPage ?? Number(target.searchParams.get("per_page") ?? "10");
      // SUTRA matches the phrase loosely; the stand-in matches any one of its words, so it also lists measures the watch must pass over.
      const words = phrase.split(" ").filter((w) => w.length > 3);
      const found = site.measures.filter((m) => words.some((w) => folded(m.title).includes(w)));
      const sent = searchPage(found.slice((page - 1) * perPage, page * perPage), site.linkAttributes, site.linkAddresses, { total: found.length, page, perPage });
      return html(site.cutShort.has(page) ? sent.slice(0, sent.indexOf("</form>") + "</form>".length) : sent);
    }
    const measure = /^\/medidas\/(\d+)$/.exec(target.pathname);
    const held = measure && (site.wrongPages.get(Number(measure[1])) ?? site.measures.find((m) => m.id === Number(measure[1])));
    if (held) {
      const page = site.garbled.has(held.id) ? "<html><body><h1>Mantenimiento</h1></body></html>" : measurePage(held);
      const slow = site.slowPages.get(Number(measure[1]));
      return slow ? void slow.then(() => html(page)) : html(page);
    }
    response.writeHead(404, { "content-type": "text/plain" }).end("No encontrado\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  assert.ok(typeof address === "object" && address);
  site.origin = `http://127.0.0.1:${address.port}`;
  return site;
}

function folded(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

function escaped(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const HEAD = `<!DOCTYPE html><html lang="en"><head><meta charSet="utf-8"/><title>Sistema Único de Trámite Legislativo</title><script src="/_next/static/chunks/app.js" async=""></script></head><body>`;
const FOOT = `<footer class="hidden bg-zinc-100 mt-2 sm:block"><p>Sistema Único de Trámite Legislativo</p><p>Oficina de Servicios Legislativos de Puerto Rico</p></footer></body></html>`;

/** SUTRA's search page, with its filter form and the measures found streamed in below it. */
function searchPage(found: StandInMeasure[], linkAttributes: Map<number, string>, linkAddresses: Map<number, string>, count: { total: number; page: number; perPage: number }): string {
  const form = `<form><input name="frase_titulo" type="text"/><input name="num_medida" type="text"/><select name="per_page"><option>10</option><option>50</option></select><button type="button">Buscar </button></form>`;
  const results =
    found.length === 0
      ? // As SUTRA does (checked on 2026-12-02), a page past the last lists nothing and does not say so.
        count.page > 1 ? "" : `<div class="text-center">No se encontró información</div>`
      : found
          .map(
            (m) =>
              `<a ${linkAttributes.has(m.id) ? `${linkAttributes.get(m.id)} ` : ""}href="${linkAddresses.get(m.id) ?? `/medidas/${m.id}`}"><li class="relative border border-zinc-400 shadow-md"><div class="flex flex-col px-4 pb-5"><div class=" flex justify-between"><div class="flex min-w-0 gap-x-4"><div class="min-w-0 flex-auto"><span class="max-w-prose"><span class="absolute inset-x-0 -top-px bottom-0"></span><h1 class="block text-sm"><span class="font-bold">Medida:</span> <!-- -->${m.code}</h1></span></div></div><div class="flex items-center gap-x-4"><button type="button"><svg viewBox="0 0 24 24"><path d="M7.875 1.5"></path></svg><span>Detalle</span></button></div></div><div class="flex"><p data-slot="text" class="text-sm"><strong>Radicada</strong>${m.filed}</p><p data-slot="text"><strong>Autor(es): </strong><span>Persona  Inventada</span></p></div><div><span><p data-slot="text" class="text-sm"><strong>Título: </strong> <!-- -->${escaped(m.title)}</p></span></div></div><div><nav aria-label="Progress"><ol role="list"><li><span>Radicado</span></li></ol></nav></div></li></a>`,
          )
          .join("");
  return `${HEAD}<main><div class="filters">${form}</div><div><!--$?--><template id="B:0"></template><!--/$--></div></main>${FOOT}<script>self.__next_f.push([1,"22:[\\"$\\",\\"$L24\\",null,{\\"total\\":${count.total},\\"page\\":${count.page},\\"perPage\\":${count.perPage}}]\\n"])</script><div hidden id="S:0"><ul>${results}</ul></div>`;
}

/** SUTRA's page for one measure: its heading, filing date and title, then its events in order. */
function measurePage(m: StandInMeasure): string {
  const events = m.events
    .map(
      (e) =>
        `<li class="relative flex justify-between gap-x-6 py-5"><div class="flex min-w-0 gap-x-4"><div class="min-w-0 flex-auto"><h2 class="font-semibold leading-6 text-gray-900"><span class="absolute inset-x-0 -top-px bottom-0"></span><span class="text-sutra-primary">${escaped(e.name)} </span></h2><p class="mt-1 flex text-xs leading-5 text-gray-500"><span class="relative truncate"><span class="font-bold">Fecha: </span>${e.date}</span></p></div></div></li>`,
    )
    .join("");
  return `${HEAD}<main><div class="mt-4 lg:mt-6"><div class="flex items-center gap-4"><h1 class="text-2xl/8 font-semibold"><span class="text-sutra-secondary"> </span>${escaped(m.kind)} (${m.code})</h1></div><span class="text-base text-sutra-secondary"><strong>Fecha de Radicación:</strong></span><span class="text-xs sm:text-sm">${m.filed}</span><div class="flex flex-row"><span class="text-sutra-secondary mr-4"><strong>Título:</strong></span><span class="text-balance">${escaped(m.title)}</span></div></div><div><span>Eventos (${m.events.length})</span><ul role="list" class="divide-y divide-gray-100">${events}</ul></div></main>${FOOT}`;
}
