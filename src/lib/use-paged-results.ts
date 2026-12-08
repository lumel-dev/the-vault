"use client";

import { useRef, useState } from "react";
import type { ActionResult } from "@/lib/action-result";
import type { ResultsPage } from "@/lib/results-page";

/**
 * Los resultados de un buscador de catálogo con "Ver más": `show` pone la primera tanda de una
 * búsqueda y `more` agrega la siguiente de esa misma búsqueda. Si mientras llega se buscó otra
 * cosa (o se cerraron los resultados), la tanda tardía se descarta en vez de mezclarse.
 */
export function usePagedResults<T>(
  fetchPage: (query: string, offset: number) => Promise<ActionResult<ResultsPage<T>>>,
  keyOf: (item: T) => string,
  onError: (message: string) => void,
) {
  const [results, setResults] = useState<T[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const query = useRef("");
  const generation = useRef(0);

  function show(q: string, page: ResultsPage<T>) {
    generation.current++;
    query.current = q;
    setResults(page.results);
    setHasMore(page.hasMore);
    setLoadingMore(false);
  }

  function clear() {
    generation.current++;
    setResults(null);
    setHasMore(false);
    setLoadingMore(false);
  }

  function more() {
    if (!results || loadingMore) return;
    const id = generation.current;
    setLoadingMore(true);
    void fetchPage(query.current, results.length)
      .then((res) => {
        if (id !== generation.current) return;
        if (!res.ok) return onError(res.error);
        // Si el catálogo cambió entre pedidos, una tanda puede repetir alguno: no se muestra dos veces.
        setResults((prev) => {
          const seen = new Set((prev ?? []).map(keyOf));
          return [...(prev ?? []), ...res.data.results.filter((r) => !seen.has(keyOf(r)))];
        });
        setHasMore(res.data.hasMore);
      })
      .catch(() => {
        if (id === generation.current) onError("");
      })
      .finally(() => {
        if (id === generation.current) setLoadingMore(false);
      });
  }

  return { results, hasMore, loadingMore, show, clear, more };
}
