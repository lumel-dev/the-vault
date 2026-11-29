import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SagaCatalog } from "@/lib/sagas";
import { groupOf, siblingIndex } from "@/lib/siblings";

const item = (type: string, externalId: string | null, attributes: Record<string, string> = {}) => ({ type, externalId, attributes });
const season = (externalId: string, n: string) => item("series", externalId, { season: n });

describe("temporadas al lado de sus hermanas", () => {
  // Matrix, Friends T1, Friends T3, Lost T1
  const contents = [item("movie", "movie:603"), season("tv:1668", "1"), season("tv:1668", "3"), season("tv:4607", "1")];

  it("entra entre la anterior y la siguiente", () => {
    assert.equal(siblingIndex(contents, season("tv:1668", "2")), 2);
  });

  it("después de la última, y antes de la primera si es anterior a todas", () => {
    assert.equal(siblingIndex(contents, season("tv:1668", "4")), 3);
    assert.equal(siblingIndex(contents, season("tv:1668", "0")), 1);
  });

  it("sin hermanas, o sin catálogo, no dice nada", () => {
    assert.equal(siblingIndex(contents, season("tv:999", "1")), null);
    assert.equal(siblingIndex(contents, item("series", null, { season: "1" })), null);
  });

  it("otra copia de la misma película va al lado de la que hay", () => {
    assert.equal(siblingIndex(contents, item("movie", "movie:603")), 1);
  });
});

describe("películas al lado de su saga", () => {
  const sagas: SagaCatalog = {
    movies: { "movie:348": "8091", "movie:679": "8091", "movie:8077": "8091" },
    sagas: {
      "8091": {
        name: { es: "Alien" },
        parts: [
          { id: "movie:8077", year: "1992", title: { es: "Alien 3" } },
          { id: "movie:348", year: "1979", title: { es: "Alien" } },
          { id: "movie:679", year: "1986", title: { es: "Aliens" } },
        ],
      },
    },
  };
  // Matrix, Alien, Alien 3, Lost T1
  const contents = [item("movie", "movie:603"), item("movie", "movie:348"), item("movie", "movie:8077"), season("tv:4607", "1")];

  it("entra en orden de estreno, aunque TMDB las liste desordenadas", () => {
    assert.equal(siblingIndex(contents, item("movie", "movie:679"), sagas), 2);
  });

  it("sin saber de qué saga es, va donde cualquier cosa", () => {
    assert.equal(siblingIndex(contents, item("movie", "movie:679")), null);
  });

  it("el grupo de una película de saga es la saga; el de una serie, la serie", () => {
    assert.equal(groupOf(item("movie", "movie:679"), sagas)?.key, "saga:8091");
    assert.equal(groupOf(season("tv:4607", "2"), sagas)?.key, "tv:4607");
    assert.equal(groupOf(item("movie", "movie:603"), sagas)?.key, "movie:603");
  });
});
