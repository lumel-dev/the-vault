import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { releasedParts, sagaProgress, type SagaCatalog } from "@/lib/sagas";
import { sortItems } from "@/lib/sort";

const sagas: SagaCatalog = {
  movies: { "movie:85": "84", "movie:87": "84", "movie:89": "84", "movie:217": "84" },
  sagas: {
    "84": {
      name: { es: "Indiana Jones" },
      parts: [
        { id: "movie:89", year: "1989", title: { es: "Indiana Jones y la última cruzada" } },
        { id: "movie:85", year: "1981", title: { es: "Los cazadores del arca perdida" } },
        { id: "movie:87", year: "1984", title: { es: "Indiana Jones y el templo de la perdición" } },
        { id: "movie:217", year: "2008", title: { es: "Indiana Jones y el reino de la calavera de cristal" } },
        { id: "movie:335977", year: null, title: { es: "Indiana Jones 6" } },
      ],
    },
  },
};

const movie = (name: string, externalId: string | null, year?: string) => ({ name, type: "movie", externalId, attributes: year ? { year } : ({} as Record<string, string>) });

describe("sagas", () => {
  it("las estrenadas, en orden; las anunciadas sin fecha no cuentan", () => {
    assert.deepEqual(releasedParts(sagas.sagas["84"], 2026).map((p) => p.year), ["1981", "1984", "1989", "2008"]);
  });

  it("completa cuando están todas las estrenadas", () => {
    const owned = ["movie:85", "movie:87", "movie:89", "movie:217"].map((id) => movie("x", id));
    assert.deepEqual(sagaProgress(owned, sagas, 2026).get("84"), { have: 4, total: 4, complete: true });
    assert.deepEqual(sagaProgress(owned.slice(0, 2), sagas, 2026).get("84"), { have: 2, total: 4, complete: false });
  });

  it("al ordenar por nombre van juntas, por estreno, donde cae la primera", () => {
    const list = [
      movie("Indiana Jones y la última cruzada", "movie:89"),
      movie("Matrix", "movie:603"),
      movie("Los cazadores del arca perdida", "movie:85"),
      movie("Duro de matar", "movie:562"),
      movie("Indiana Jones y el templo de la perdición", "movie:87"),
      movie("Amélie", "movie:194"),
    ];
    // La saga se ubica en la C ("cazadores", sin el artículo), y las demás la siguen por estreno.
    assert.deepEqual(
      sortItems(list, "name", undefined, sagas).map((i) => i.name),
      [
        "Amélie",
        "Los cazadores del arca perdida",
        "Indiana Jones y el templo de la perdición",
        "Indiana Jones y la última cruzada",
        "Duro de matar",
        "Matrix",
      ],
    );
    // Sin sagas, cada una por su nombre.
    assert.deepEqual(
      sortItems(list, "name").map((i) => i.name),
      ["Amélie", "Los cazadores del arca perdida", "Duro de matar", "Indiana Jones y el templo de la perdición", "Indiana Jones y la última cruzada", "Matrix"],
    );
  });
});
