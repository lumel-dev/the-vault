/** Cuántos resultados trae cada pedido a un catálogo externo (TMDB, Open Library, MusicBrainz). */
export const PAGE_SIZE = 12;

/** Una tanda de resultados de un catálogo, y si quedan más para la misma búsqueda ("Ver más"). */
export interface ResultsPage<T> {
  results: T[];
  hasMore: boolean;
}

export const emptyPage = { results: [], hasMore: false } as const satisfies ResultsPage<never>;
