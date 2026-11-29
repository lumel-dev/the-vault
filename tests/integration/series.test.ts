import assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { crearUsuario, db, limpiar, sesionComo, sinBase } from "./base";

const { createItem } = await import("@/lib/actions/items");
const { refreshSeriesSeasons } = await import("@/lib/actions/series");
const { listSeriesSeasons } = await import("@/lib/queries");
const { seriesSeasons } = await import("@/lib/db/schema");
const { sql } = await import("drizzle-orm");

/** TMDB simulado: Lost con los especiales (temporada 0) y una temporada anunciada. Cuenta los pedidos de temporadas. */
let seasonCalls = 0;
function fakeTmdb() {
  seasonCalls = 0;
  globalThis.fetch = (async (url: URL) => {
    if (/\/tv\/4607$/.test(url.pathname)) seasonCalls++;
    return Response.json({
      name: "Lost",
      overview: "",
      genres: [],
      poster_path: "/lost.jpg",
      seasons: [
        { season_number: 0, name: "Especiales", air_date: "2004-09-01" },
        { season_number: 1, name: "Temporada 1", air_date: "2004-09-22" },
        { season_number: 2, name: "Temporada 2", air_date: "2005-09-21" },
        { season_number: 3, name: "Temporada 3", air_date: null },
      ],
    });
  }) as unknown as typeof fetch;
}

describe("temporadas de las series", { skip: sinBase }, () => {
  const realFetch = globalThis.fetch;
  let ana: string;

  const lost = (season: string) => ({
    type: "series",
    name: "Lost",
    attributes: { season },
    externalSource: "tmdb" as const,
    externalId: "tv:4607",
  });

  beforeEach(async () => {
    await limpiar();
    ana = await crearUsuario("ana@example.com");
    sesionComo(ana);
    process.env.TMDB_API_TOKEN = "t";
    fakeTmdb();
    assert.ok((await createItem(lost("1"))).ok);
    assert.ok((await createItem(lost("2"))).ok);
    seasonCalls = 0;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    delete process.env.TMDB_API_TOKEN;
  });

  after(() => sesionComo(null));

  it("consulta una vez cada serie y guarda número y año, sin los especiales", async () => {
    const res = await refreshSeriesSeasons();
    assert.deepEqual(res, { ok: true, data: { done: 1, remaining: 0 } });
    assert.equal(seasonCalls, 1);
    const known = await listSeriesSeasons(ana);
    assert.deepEqual(known["tv:4607"], [
      { n: 1, year: "2004" },
      { n: 2, year: "2005" },
      { n: 3, year: null },
    ]);
  });

  it("no vuelve a preguntar lo que consultó hace poco, sí lo de hace más de una semana", async () => {
    await refreshSeriesSeasons();
    assert.deepEqual(await refreshSeriesSeasons(), { ok: true, data: { done: 0, remaining: 0 } });
    assert.equal(seasonCalls, 1);

    await db.update(seriesSeasons).set({ checkedAt: sql`now() - interval '8 days'` });
    assert.deepEqual(await refreshSeriesSeasons(), { ok: true, data: { done: 1, remaining: 0 } });
    assert.equal(seasonCalls, 2);
  });

  it("cada usuario recibe sólo las series que tiene, aunque el catálogo sea compartido", async () => {
    await refreshSeriesSeasons();
    const bea = await crearUsuario("bea@example.com");
    assert.deepEqual(await listSeriesSeasons(bea), {});
  });

  it("con TMDB caído no falla: queda pendiente para la próxima", async () => {
    globalThis.fetch = (async () => new Response("caído", { status: 503 })) as unknown as typeof fetch;
    assert.deepEqual(await refreshSeriesSeasons(), { ok: true, data: { done: 0, remaining: 1 } });
    assert.deepEqual(await listSeriesSeasons(ana), {});
  });
});
