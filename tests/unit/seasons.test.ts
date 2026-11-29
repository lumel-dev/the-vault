import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { missingSeasons, seriesProgress, storedSeasons } from "@/lib/seasons";

const season = (n: number, year: string | null) => ({ n, year });

describe("temporadas que faltan", () => {
  const all = [season(1, "2004"), season(2, "2005"), season(3, "2006"), season(4, "2030")];

  it("dice cuáles faltan entre las que ya salieron", () => {
    const { aired, missing } = missingSeasons(all, new Set([1, 3]), 2026);
    assert.deepEqual(aired.map((s) => s.n), [1, 2, 3]);
    assert.deepEqual(missing, [2]);
  });

  it("completa cuando están todas las que salieron", () => {
    assert.deepEqual(missingSeasons(all, new Set([1, 2, 3]), 2026).missing, []);
  });

  it("guarda sólo número y año de lo que trae TMDB", () => {
    assert.deepEqual(storedSeasons([{ seasonNumber: 2, year: "2005" }]), [season(2, "2005")]);
  });
});

describe("series completas", () => {
  const show = (externalId: string | null, s: string, type = "series") => ({ type, externalId, attributes: { season: s } });
  const catalog = {
    "tv:1": [season(1, "2004"), season(2, "2005"), season(3, "2030")],
    "tv:2": [season(1, "2010"), season(2, "2011"), season(3, "2012")],
  };

  it("completa con todas las salidas, aunque estén en contenedores distintos y repetidas", () => {
    const progress = seriesProgress([show("tv:1", "1"), show("tv:1", "2"), show("tv:1", "2")], catalog, 2026);
    assert.deepEqual(progress.get("tv:1"), { have: 2, total: 2, complete: true });
  });

  it("cuenta lo que tenés de una incompleta, sin contar temporadas que no existen", () => {
    const progress = seriesProgress([show("tv:2", "1"), show("tv:2", "3"), show("tv:2", "9")], catalog, 2026);
    assert.deepEqual(progress.get("tv:2"), { have: 2, total: 3, complete: false });
  });

  it("no dice nada de lo que no sabe: sin catálogo, sin vínculo, sin temporada o que no es serie", () => {
    const progress = seriesProgress([show("tv:9", "1"), show(null, "1"), show("tv:1", ""), show("tv:1", "1", "movie")], catalog, 2026);
    assert.equal(progress.size, 0);
  });
});
