"use client";

import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from "@dnd-kit/core";
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useDroppable } from "@dnd-kit/core";
import { CloudOff, CloudUpload, GripVertical, ListChecks, Moon, Plus, Search, Sun, X } from "lucide-react";
import dynamic from "next/dynamic";
import { Fragment, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { isItemType } from "@/lib/item-types";
import { applyOp } from "@/lib/offline/apply";
import { LAST, type Op } from "@/lib/offline/ops";
import { stickerFor } from "@/lib/stickers";
import type { VaultItem, VaultShelf } from "@/lib/queries";
import { prepareSearch, searchPrepared } from "@/lib/search";
import { isSortKey, SORT_KEYS, sortItems, type SortKey } from "@/lib/sort";
import { completeTranslations } from "@/lib/actions/items";
import { completeCredits } from "@/lib/actions/credits";
import { refreshSagas } from "@/lib/actions/sagas";
import { refreshSeriesSeasons } from "@/lib/actions/series";
import { setLocaleAction } from "@/lib/actions/auth";
import { LOCALES, type Locale, type Messages } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";
import { localize } from "@/lib/localized";
import type { SagaCatalog } from "@/lib/sagas";
import type { SeriesSeasons } from "@/lib/seasons";
import { currentTheme, setTheme, subscribeTheme, type Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { shelfSpots, whereabouts, whereLabel } from "@/lib/where";
import { ContainerDialog, type ContainerDialogMode } from "./ContainerDialog";
import { ContainerRail, DROP_PREFIX, RAIL_SHELF_PREFIX } from "./ContainerRail";
import { ContainerIcon } from "./ContainerIcon";
import { DENSITIES, isDensity, ItemCard, ItemCardBody, ItemGridTooltip, type Density } from "./ItemCard";
import { ItemDialog, type ItemDialogMode } from "./ItemDialog";
import { ItemPanel } from "./ItemPanel";
import { Sticker } from "./Sticker";
import { StickerDialog, type StickerDialogMode } from "./StickerDialog";
import { SeriesProvider } from "./SeriesContext";
import { StickersProvider, useStickers, type StickerWithCount } from "./StickersContext";
import { useVaultStore, VaultStoreProvider, type SyncStatus } from "./VaultStore";

// El 3D se baja aparte y sólo en el browser: la búsqueda y la grilla no lo esperan.
const VaultScene = dynamic(() => import("@/components/vault3d/VaultScene"), {
  ssr: false,
  loading: () => <SceneLoading />,
});

export type View = "mueble" | "grilla";

export interface Filters {
  q: string;
  type: string;
  shelf: string;
  view: View | null;
  sort: string;
}

/** Un bloque de la grilla con búsqueda: "En el título" o "En el elenco y otros datos". */
interface GridBlock {
  label: string;
  /** Por contenedor (sólo en "Toda la casa"); `null` = la lista va directa. */
  groups: { id: string | null; items: VaultItem[] }[] | null;
  items: VaultItem[];
}

interface Props {
  userId: string;
  /** Cuándo armó el server la colección (ms): decide si la guardada en el browser es más nueva. */
  renderedAt: number;
  items: VaultItem[];
  stickers: StickerWithCount[];
  shelves: VaultShelf[];
  /** Las temporadas de cada serie según TMDB (`series_seasons`): para saber cuáles están completas. */
  seriesSeasons: SeriesSeasons;
  /** De qué saga es cada película y cada saga (`movie_sagas`, `sagas`): las películas que van juntas. */
  sagas: SagaCatalog;
  filters: Filters;
  tmdbEnabled: boolean;
  userName: string;
  logout: React.ReactNode;
}

/* La vista preferida queda en el browser (no es un dato de la colección). Sin preferencia: el
 * mueble en pantallas anchas y la grilla en el celular, donde lo primero es "¿lo tengo?". */
const VIEW_KEY = "vault:view";
function subscribeView(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener("vault:view", cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener("vault:view", cb);
  };
}
function readView(): View {
  try {
    const saved = localStorage.getItem(VIEW_KEY);
    if (saved === "mueble" || saved === "grilla") return saved;
  } catch {}
  return window.matchMedia("(min-width: 768px)").matches ? "mueble" : "grilla";
}
function saveView(view: View) {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {}
  window.dispatchEvent(new Event("vault:view"));
}

/* Lo mismo con la densidad de la grilla: tapas, tapas chicas, lista o lomos. */
const DENSITY_KEY = "vault:density";
function subscribeDensity(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener("vault:density", cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener("vault:density", cb);
  };
}
function readDensity(): Density {
  try {
    const saved = localStorage.getItem(DENSITY_KEY);
    if (isDensity(saved)) return saved;
  } catch {}
  return "covers";
}
function saveDensity(density: Density) {
  try {
    localStorage.setItem(DENSITY_KEY, density);
  } catch {}
  window.dispatchEvent(new Event("vault:density"));
}

/* Y si el menú lateral está achicado (sólo en la compu). */
const RAIL_KEY = "vault:rail";
function subscribeRail(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener("vault:rail", cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener("vault:rail", cb);
  };
}
function readRailCollapsed(): boolean {
  try {
    return localStorage.getItem(RAIL_KEY) === "collapsed";
  } catch {
    return false;
  }
}
function saveRailCollapsed(collapsed: boolean) {
  try {
    localStorage.setItem(RAIL_KEY, collapsed ? "collapsed" : "expanded");
  } catch {}
  window.dispatchEvent(new Event("vault:rail"));
}

/** Sin orden en la URL, la grilla va alfabética: es como se busca algo con la vista. */
const DEFAULT_SORT: SortKey = "name";

function subscribeNarrow(cb: () => void) {
  const mq = window.matchMedia("(max-width: 767px)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

const GRID_DROP_PREFIX = "grid-shelf:";
const SORT_SHELF_PREFIX = "sort-shelf:";

const collision: CollisionDetection = (args) => {
  const activeId = String(args.active.id);
  if (activeId.startsWith(SORT_SHELF_PREFIX)) {
    return closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter((c) => String(c.id).startsWith(SORT_SHELF_PREFIX)),
    });
  }
  if (activeId.startsWith(RAIL_SHELF_PREFIX)) {
    return closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter((c) => String(c.id).startsWith(RAIL_SHELF_PREFIX)),
    });
  }
  const railHit = pointerWithin(args).find((c) => String(c.id).startsWith(DROP_PREFIX));
  if (railHit) return [railHit];

  const itemContainers = args.droppableContainers.filter((c) => {
    const id = String(c.id);
    return (
      !id.startsWith(DROP_PREFIX) &&
      !id.startsWith(GRID_DROP_PREFIX) &&
      !id.startsWith(SORT_SHELF_PREFIX) &&
      !id.startsWith(RAIL_SHELF_PREFIX)
    );
  });
  const itemPointerHits = pointerWithin({ ...args, droppableContainers: itemContainers });
  if (itemPointerHits.length > 0) {
    return closestCenter({ ...args, droppableContainers: itemContainers });
  }
  const gridShelfHit = pointerWithin(args).find((c) => String(c.id).startsWith(GRID_DROP_PREFIX));
  if (gridShelfHit) return [gridShelfHit];
  return closestCenter({ ...args, droppableContainers: itemContainers });
};

export function VaultApp({ userId, renderedAt, items: serverItems, stickers: serverStickers, shelves: serverShelves, seriesSeasons, sagas, filters, tmdbEnabled, userName, logout }: Props) {
  // La colección con los cambios que todavía no confirmó el server: todo se ve al instante, haya
  // señal o no, y cada cambio pasa por `mutate` (la cola de `src/lib/offline/`).
  const store = useVaultStore({ userId, renderedAt, items: serverItems, shelves: serverShelves, stickers: serverStickers, sagas });
  const { items, shelves, stickers, unshelved } = store.data;
  const { mutate } = store;
  const { locale, t } = useI18n();

  // Lo cargado desde TMDB antes de que la app fuera bilingüe se completa solo, de a tandas, en
  // segundo plano: cada tanda guarda los dos idiomas y el server manda la colección actualizada.
  const completing = useRef(false);
  const needsTranslations = serverItems.some((i) => i.externalSource === "tmdb" && Object.keys(i.translations ?? {}).length === 0);
  useEffect(() => {
    if (!needsTranslations || !tmdbEnabled || completing.current || !navigator.onLine) return;
    completing.current = true;
    void (async () => {
      try {
        for (let round = 0; round < 50; round++) {
          const res = await completeTranslations();
          if (!res.ok || res.data.remaining === 0 || res.data.done === 0) break;
        }
      } catch {
        // Sin señal: se completa la próxima vez que se abra con señal.
      }
      completing.current = false;
    })();
  }, [needsTranslations, tmdbEnabled]);

  // Las temporadas de cada serie se consultan en TMDB en segundo plano: al abrir (el server decide
  // cuáles hace falta volver a consultar) y cuando aparece una serie que todavía no se conoce.
  const refreshingSeries = useRef(false);
  const unknownSeries = [...new Set(items.filter((i) => i.type === "series" && i.externalId?.startsWith("tv:") && !seriesSeasons[i.externalId]).map((i) => i.externalId))].sort().join();
  useEffect(() => {
    if (!tmdbEnabled || refreshingSeries.current || !navigator.onLine) return;
    refreshingSeries.current = true;
    void (async () => {
      try {
        for (let round = 0; round < 50; round++) {
          const res = await refreshSeriesSeasons();
          if (!res.ok || res.data.remaining === 0 || res.data.done === 0) break;
        }
      } catch {
        // Sin señal: se consulta la próxima vez.
      }
      refreshingSeries.current = false;
    })();
  }, [unknownSeries, tmdbEnabled]);

  // Lo mismo con las sagas: de qué saga es cada película se consulta al abrir y cuando se carga una
  // película nueva (el server sabe cuáles faltan; las que no son de ninguna saga no vuelven).
  const refreshingSagas = useRef(false);
  const movieCount = items.filter((i) => i.type === "movie" && i.externalId?.startsWith("movie:")).length;
  useEffect(() => {
    if (!tmdbEnabled || refreshingSagas.current || !navigator.onLine || movieCount === 0) return;
    refreshingSagas.current = true;
    void (async () => {
      try {
        for (let round = 0; round < 50; round++) {
          const res = await refreshSagas();
          if (!res.ok || res.data.remaining === 0 || res.data.done === 0) break;
        }
      } catch {
        // Sin señal: se consulta la próxima vez.
      }
      refreshingSagas.current = false;
    })();
  }, [movieCount, tmdbEnabled]);

  // El elenco (y la creación de las series) de lo cargado antes de que se guardara, para buscar por
  // actor: una vez al abrir, de a tandas. El server sabe qué falta y qué ya consultó sin éxito.
  const completingCredits = useRef(false);
  const tmdbTitles = items.filter((i) => i.externalSource === "tmdb" && (i.type === "movie" || i.type === "series")).length;
  useEffect(() => {
    if (!tmdbEnabled || completingCredits.current || !navigator.onLine || tmdbTitles === 0) return;
    completingCredits.current = true;
    void (async () => {
      try {
        for (let round = 0; round < 50; round++) {
          const res = await completeCredits();
          if (!res.ok || res.data.remaining === 0 || res.data.done === 0) break;
        }
      } catch {
        // Sin señal: se completa la próxima vez.
      }
      completingCredits.current = false;
    })();
  }, [tmdbTitles, tmdbEnabled]);

  const narrow = useSyncExternalStore(subscribeNarrow, () => window.matchMedia("(max-width: 767px)").matches, () => false);
  const storedView = useSyncExternalStore(subscribeView, readView, () => "grilla" as View);
  const [urlView, setUrlView] = useState<View | null>(filters.view);
  const view = urlView ?? storedView;
  const [q, setQ] = useState(filters.q);
  // El filtro por sticker (su id). Un link viejo con un tipo ("?tipo=movie") elige el primero de ese tipo.
  const [type, setType] = useState(
    () => stickers.find((s) => s.id === filters.type)?.id ?? (isItemType(filters.type) ? stickers.find((s) => s.base === filters.type)?.id : undefined) ?? "all",
  );
  const [stickerDialog, setStickerDialog] = useState<StickerDialogMode | null>(null);
  const stickerRank = useMemo(() => {
    const order = new Map(stickers.map((s, i) => [s.id, i]));
    return (i: VaultItem) => order.get(stickerFor(i, stickers).id) ?? stickers.length;
  }, [stickers]);
  const [focus, setFocus] = useState(filters.shelf);
  const [sort, setSort] = useState<SortKey>(isSortKey(filters.sort) ? filters.sort : DEFAULT_SORT);
  const density = useSyncExternalStore(subscribeDensity, readDensity, () => "covers" as Density);
  const railCollapsed = useSyncExternalStore(subscribeRail, readRailCollapsed, () => false);
  const theme = useSyncExternalStore<Theme>(subscribeTheme, currentTheme, () => "light");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [multiSelectedIds, setMultiSelectedIds] = useState<Set<string>>(() => new Set());
  const [itemDialog, setItemDialog] = useState<ItemDialogMode | null>(null);
  const [containerDialog, setContainerDialog] = useState<ContainerDialogMode | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Set<string>>(new Set());
  const [gridDragIds, setGridDragIds] = useState<string[]>([]);
  const [shelfDragId, setShelfDragId] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const timers = useRef(new Map<string, number>());
  const shellRef = useRef<HTMLDivElement>(null);
  // Buscar deja una entrada en el historial: Atrás la borra (y en la PWA no cierra la app).
  // `searchEntry` marca que la entrada de arriba es una búsqueda nuestra; `skipPop` salta el
  // popstate del history.back() que hacemos al limpiar; `urlNonce` reescribe la URL después.
  const searchRef = useRef<HTMLInputElement>(null);
  const searchEntry = useRef(false);
  const skipPop = useRef(false);
  const lastQuery = useRef("");
  const [urlNonce, setUrlNonce] = useState(0);
  // Recién soltado un estante arrastrado desde la sidebar, el click que sigue no entra al estante.
  const dragEndAt = useRef(0);

  // La ficha abierta se cierra con un click afuera, no sólo con la cruz. No la cierran los clicks
  // que eligen otro objeto (tarjetas, coincidencias, el 3D, que tiene su `onPointerMissed`) ni los
  // de lo que vive en un portal fuera de la página, como el diálogo de editar o los avisos.
  useEffect(() => {
    if (!selectedId) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target || !shellRef.current?.contains(target)) return;
      if (target.closest("[data-keeps-selection], canvas")) return;
      setSelectedId(null);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [selectedId]);

  // Abierta sin señal, la página es la que guardó el service worker, con los filtros de cuando se
  // guardó: mandan los de la barra de direcciones. Va antes del efecto de abajo, que la reescribe.
  const readUrl = useEffectEvent(() => {
    const params = new URLSearchParams(window.location.search);
    const one = (k: string) => params.get(k) ?? "";
    if (one("q") !== filters.q) setQ(one("q").slice(0, 200));
    const tipo = one("tipo");
    const sticker = stickers.find((s) => s.id === tipo)?.id ?? (isItemType(tipo) ? stickers.find((s) => s.base === tipo)?.id : undefined);
    if (tipo !== filters.type) setType(sticker ?? "all");
    const estante = one("estante");
    if (estante !== filters.shelf) setFocus(estante === "none" || shelves.some((s) => s.id === estante) ? estante : "all");
    const vista = one("vista");
    if (vista !== (filters.view ?? "")) setUrlView(vista === "mueble" || vista === "grilla" ? vista : null);
    const orden = one("orden");
    if (orden !== filters.sort) setSort(isSortKey(orden) ? orden : DEFAULT_SORT);
  });
  // La URL es un sistema externo y sólo se lee al abrir: no hay forma de leerla al hidratar sin
  // que lo dibujado por el server y por el browser difieran.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => readUrl(), []);

  // La URL refleja lo que se está mirando (se puede compartir y sobrevive al refresh), sin
  // pedirle nada al server: buscar no espera la red.
  useEffect(() => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (type !== "all") params.set("tipo", type);
    if (focus !== "all") params.set("estante", focus);
    if (urlView) params.set("vista", urlView);
    if (sort !== DEFAULT_SORT) params.set("orden", sort);
    const qs = params.toString();
    const url = qs ? `?${qs}` : window.location.pathname;
    const hadSearch = lastQuery.current.trim() !== "";
    const hasSearch = q.trim() !== "";
    lastQuery.current = q;
    if (hasSearch && !hadSearch && !searchEntry.current) {
      // De búsqueda vacía a con texto: una entrada marcada. Lo que se sigue tipeando la reescribe.
      window.history.pushState({ ...(window.history.state ?? {}), vaultSearch: true }, "", url);
      searchEntry.current = true;
      return;
    }
    const state = { ...(window.history.state ?? {}) } as Record<string, unknown>;
    if (hasSearch) state.vaultSearch = true;
    else delete state.vaultSearch;
    window.history.replaceState(state, "", url);
    // `urlNonce` reescribe después de un history.back() cuyo popstate saltamos con skipPop.
  }, [q, type, focus, urlView, sort, urlNonce]);

  // Atrás/Adelante: volver a una entrada de búsqueda la restaura; salir de ella borra la búsqueda
  // y deja el cursor listo para escribir otra.
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      if (skipPop.current) {
        skipPop.current = false;
        setUrlNonce((n) => n + 1);
        return;
      }
      const st = e.state as { vaultSearch?: boolean } | null;
      searchEntry.current = Boolean(st?.vaultSearch);
      if (st?.vaultSearch) {
        setQ(new URLSearchParams(window.location.search).get("q")?.slice(0, 200) ?? "");
        return;
      }
      if (q.trim()) {
        setQ("");
        searchRef.current?.focus();
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [q]);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((t) => window.clearTimeout(t));
  }, []);

  // Lo que se ve, en el idioma elegido (título, sinopsis, género y tapa). \`items\` queda con los
  // datos tal cual para mover y guardar. Lo que se está por borrar sigue a la vista, tachado.
  const visibleItems = useMemo(() => items.map((i) => localize(i, locale)), [items, locale]);

  /** Escribir en el buscador: al vaciar una búsqueda que dejó entrada en el historial, Atrás la deshace. */
  function setQuery(value: string) {
    if (!value.trim() && q.trim() && searchEntry.current) {
      skipPop.current = true;
      searchEntry.current = false;
      window.history.back();
    }
    setQ(value);
  }

  /** El logo: "Toda la casa", sin búsqueda ni filtros, como recién llegada. */
  function resetAll() {
    setQuery("");
    setType("all");
    setFocus("all");
    setSort(DEFAULT_SORT);
    setUrlView(null);
    setSelectedId(null);
    setMultiSelectedIds(new Set());
    setSelecting(false);
  }

  /** Lo que coincide con la búsqueda y el filtro de tipo; `null` cuando no hay ninguno. */
  const preparedItems = useMemo(() => visibleItems.map((i) => prepareSearch(i)), [visibleItems]);
  const searchHits = useMemo(() => {
    const ofType = type === "all" ? preparedItems : preparedItems.filter((p) => stickerFor(p.item, stickers).id === type);
    const hits = searchPrepared(ofType, q);
    if (hits) return hits;
    if (type === "all") return null;
    return ofType.map((p, index) => ({ item: p.item, level: 0, index }));
  }, [q, type, preparedItems, stickers]);
  const matches = useMemo(() => (searchHits ? new Set(searchHits.map((h) => h.item.id)) : null), [searchHits]);
  /** El nivel de cada coincidencia (1 título … 5 sinopsis): ordena los bloques de la grilla. */
  const matchLevel = useMemo(() => new Map((searchHits ?? []).map((h) => [h.item.id, h.level])), [searchHits]);

  const hits = useMemo(() => {
    if (!matches) return null;
    const out = new Map<string | null, number>();
    for (const i of visibleItems) if (matches.has(i.id)) out.set(i.shelfId, (out.get(i.shelfId) ?? 0) + 1);
    return out;
  }, [matches, visibleItems]);

  /**
   * En "Toda la casa" la grilla va por contenedor, en el orden del riel y "Sin ubicar" al final, y
   * cada uno con el orden elegido. Con búsqueda va en dos bloques —"En el título" y "En el elenco y
   * otros datos"—, cada uno agrupado por contenedor; con un estante elegido, los dos bloques sin
   * subgrupos. `gridItems` es la concatenación: el orden en que se ven.
   */
  const { gridGroups, gridBlocks, gridItems } = useMemo(() => {
    const shown = visibleItems.filter(
      (i) => (!matches || matches.has(i.id)) && (focus === "all" || (focus === "none" ? i.shelfId === null : i.shelfId === focus)),
    );
    const group = (list: VaultItem[]) => {
      const sorted = sortItems(list, sort, stickerRank, sagas);
      if (focus !== "all") return [{ id: focus === "none" ? null : focus, items: sorted }];
      const known = new Set(shelves.map((s) => s.id));
      const order: (string | null)[] = [...shelves.map((s) => s.id), null];
      const draggingItems = gridDragIds.length > 0;
      return order
        .map((id) => ({ id, items: sorted.filter((i) => (id === null ? !i.shelfId || !known.has(i.shelfId) : i.shelfId === id)) }))
        .filter((g) => (g.id === null ? g.items.length > 0 || draggingItems : !matches || g.items.length > 0));
    };
    if (!q.trim()) {
      const groups = group(shown);
      return { gridGroups: groups, gridBlocks: null, gridItems: groups.flatMap((g) => g.items) };
    }
    const levelOf = (i: VaultItem) => matchLevel.get(i.id) ?? 0;
    const block = (label: string, keep: (level: number) => boolean): GridBlock | null => {
      const items = sortItems(
        shown.filter((i) => keep(levelOf(i))),
        sort,
        stickerRank,
        sagas,
      );
      if (!items.length) return null;
      if (focus === "all") {
        const groups = group(items).filter((g) => g.items.length > 0);
        return groups.length ? { label, groups, items: [] } : null;
      }
      return { label, groups: null, items };
    };
    const blocks = [block(t.search.inTitle, (l) => l <= 2), block(t.search.inData, (l) => l > 2)].filter(
      (b): b is GridBlock => b !== null,
    );
    return {
      gridGroups: [],
      gridBlocks: blocks.length ? blocks : null,
      gridItems: blocks.flatMap((b) => (b.groups ? b.groups.flatMap((g) => g.items) : b.items)),
    };
  }, [visibleItems, matches, matchLevel, focus, q, sort, stickerRank, sagas, shelves, gridDragIds.length, t]);

  const selected = selectedId ? visibleItems.find((i) => i.id === selectedId) ?? null : null;
  const total = items.length;

  function pickView(next: View) {
    setUrlView(null);
    setSelecting(false);
    saveView(next);
  }

  /**
   * Soltar un objeto en un lugar concreto (la vista 3D): estante y lugar en ese estante. Se guarda
   * como el lugar dentro de todo el mueble; los estantes se vuelven a repartir solos.
   */
  function place(itemId: string, containerId: string | null, level: number, index: number) {
    const moving = items.find((i) => i.id === itemId);
    if (!moving) return;
    const shelf = shelves.find((s) => s.id === containerId) ?? null;
    const rest = items.filter((i) => i.id !== itemId);
    const inside = rest.filter((i) => (shelf ? i.shelfId === shelf.id : !shelves.some((s) => s.id === i.shelfId)));
    const spots = shelfSpots(shelf, inside);
    // Lo de los estantes de arriba va antes; después, el lugar dentro del estante.
    const flat = Math.min(inside.length, index + inside.filter((i) => (spots.get(i.id)?.level ?? 0) < level).length);
    const op: Op = { kind: "placeItem", id: itemId, shelfId: containerId, index: flat };
    if (!mutate(op)) return;
    const next = applyOp({ items, shelves, stickers }, op).items;
    const shownName = visibleItems.find((i) => i.id === itemId)?.name ?? moving.name;
    const w = whereabouts({ ...moving, shelfId: containerId }, next, shelves, t);
    toast.success(t.toast.moved(shownName, [w.container, w.level].filter(Boolean).join(" · ")));
  }

  /** Llevar uno o varios objetos a un contenedor (o a "Sin ubicar"): a un mueble llegan al final; a "Sin ubicar", primero. */
  function moveManyTo(ids: string[], shelfId: string | null) {
    const toMove = ids.map((id) => items.find((i) => i.id === id)).filter((i): i is VaultItem => i !== undefined && i.shelfId !== shelfId);
    if (toMove.length === 0) return;
    let moved = 0;
    for (const item of toMove) {
      if (mutate({ kind: "placeItem", id: item.id, shelfId, index: shelfId ? LAST : 0 })) moved++;
    }
    if (moved === 0) return;
    setMultiSelectedIds(new Set());
    setSelecting(false);
    const place = shelves.find((s) => s.id === shelfId)?.name ?? t.where.unplaced;
    if (moved === 1) {
      const only = toMove[0];
      toast.success(t.toast.moved(visibleItems.find((i) => i.id === only.id)?.name ?? only.name, place));
    } else {
      toast.success(t.toast.movedMany(moved, place));
    }
  }

  /** Sacar de la bóveda: se tacha con fibrón y queda 5 segundos para deshacer. */
  function requestDelete(item: VaultItem) {
    setSelectedId(null);
    setPendingDelete((s) => new Set(s).add(item.id));
    const undo = () => {
      window.clearTimeout(timers.current.get(item.id));
      timers.current.delete(item.id);
      setPendingDelete((s) => {
        const n = new Set(s);
        n.delete(item.id);
        return n;
      });
    };
    toast(t.toast.leaving(item.name), { action: { label: t.toast.undo, onClick: undo }, duration: 5000 });
    const timer = window.setTimeout(() => {
      timers.current.delete(item.id);
      mutate({ kind: "deleteItem", id: item.id });
      setPendingDelete((s) => {
        const n = new Set(s);
        n.delete(item.id);
        return n;
      });
    }, 5000);
    timers.current.set(item.id, timer);
  }

  /**
   * Acomodar un contenedor con el orden elegido: es como ordenar el estante a mano, así que cambia
   * el orden guardado (cada estante queda ordenado; nada cambia de estante).
   */
  function arrange(containerId: string | null) {
    const inside = visibleItems.filter((i) => i.shelfId === containerId);
    if (inside.length < 2 || sort === "manual") return;
    const sorted = sortItems(inside, sort, stickerRank, sagas);
    if (!mutate({ kind: "reorderItems", ids: sorted.map((i) => i.id) })) return;
    const name = containerId ? shelves.find((s) => s.id === containerId)?.name : t.where.unplaced;
    toast.success(t.toast.arranged(name ?? "", t.sort[sort].toLowerCase()));
  }

  /* ---------------------------------------------------------- grilla: dnd-kit */
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
    }),
  );

  function onGridDragStart(activeId: string) {
    const shelfPrefix = activeId.startsWith(SORT_SHELF_PREFIX)
      ? SORT_SHELF_PREFIX
      : activeId.startsWith(RAIL_SHELF_PREFIX)
        ? RAIL_SHELF_PREFIX
        : null;
    if (shelfPrefix) {
      setShelfDragId(activeId.slice(shelfPrefix.length));
      return;
    }
    if (multiSelectedIds.has(activeId) && multiSelectedIds.size > 1) {
      const ordered = gridItems.filter((i) => multiSelectedIds.has(i.id)).map((i) => i.id);
      setGridDragIds(ordered.length ? ordered : [activeId]);
    } else {
      setMultiSelectedIds(new Set());
      setGridDragIds([activeId]);
    }
  }

  function onGridDragEnd({ active, over }: DragEndEvent) {
    dragEndAt.current = Date.now();
    const activeId = String(active.id);
    const shelfPrefix = activeId.startsWith(SORT_SHELF_PREFIX)
      ? SORT_SHELF_PREFIX
      : activeId.startsWith(RAIL_SHELF_PREFIX)
        ? RAIL_SHELF_PREFIX
        : null;
    if (shelfPrefix) {
      setShelfDragId(null);
      if (!over) return;
      const overId = String(over.id);
      if (!overId.startsWith(shelfPrefix)) return;
      const fromId = activeId.slice(shelfPrefix.length);
      const toId = overId.slice(shelfPrefix.length);
      if (fromId === toId) return;
      const from = shelves.findIndex((s) => s.id === fromId);
      const to = shelves.findIndex((s) => s.id === toId);
      if (from < 0 || to < 0) return;
      mutate({ kind: "reorderShelves", ids: arrayMove(shelves, from, to).map((s) => s.id) });
      return;
    }

    const draggedIds = gridDragIds.length ? gridDragIds : [activeId];
    setGridDragIds([]);
    if (!over) return;
    const overId = String(over.id);

    if (overId.startsWith(DROP_PREFIX) || overId.startsWith(GRID_DROP_PREFIX)) {
      const prefix = overId.startsWith(DROP_PREFIX) ? DROP_PREFIX : GRID_DROP_PREFIX;
      const key = overId.slice(prefix.length);
      const target = key === "none" ? null : key;
      moveManyTo(draggedIds, target);
      return;
    }
    if (sort !== "manual") return;
    const target = items.find((i) => i.id === overId);
    // Soltado sobre un objeto de otro contenedor (la grilla agrupada): va a ese contenedor.
    if (target && draggedIds.some((id) => items.find((i) => i.id === id)?.shelfId !== target.shelfId)) {
      moveManyTo(draggedIds, target.shelfId);
      return;
    }
    if (draggedIds.includes(overId)) return;
    const draggedSet = new Set(draggedIds);
    const moving = gridItems.filter((i) => draggedSet.has(i.id));
    const rest = gridItems.filter((i) => !draggedSet.has(i.id));
    const firstIndexInGrid = gridItems.findIndex((i) => i.id === draggedIds[0]);
    const overIndexInGrid = gridItems.findIndex((i) => i.id === overId);
    const targetIndexInRest = rest.findIndex((i) => i.id === overId);
    if (firstIndexInGrid < 0 || overIndexInGrid < 0 || targetIndexInRest < 0) return;
    const insertAt = firstIndexInGrid < overIndexInGrid ? targetIndexInRest + 1 : targetIndexInRest;
    const next = [...rest.slice(0, insertAt), ...moving, ...rest.slice(insertAt)];
    // Lo que no se ve en la grilla filtrada conserva su lugar en la colección.
    mutate({ kind: "reorderItems", ids: next.map((i) => i.id) });
    setMultiSelectedIds(new Set());
  }

  const gridDragItem = gridDragIds.length > 0 ? items.find((i) => i.id === gridDragIds[0]) ?? null : null;
  const shelfDragItem = shelfDragId ? shelves.find((s) => s.id === shelfDragId) ?? null : null;
  // El estante elegido en la sidebar manda; "Toda la casa" no elige (manda el nombre del sticker) y
  // "Sin ubicar" es una elección explícita que también gana.
  const createShelfId = focus === "all" ? undefined : focus === "none" ? null : focus;
  // Las coincidencias del 3D, en el mismo orden que la grilla: dos bloques cuando hay búsqueda.
  const matchBlocks = useMemo<VaultItem[][] | null>(() => {
    if (!matches || view !== "mueble") return null;
    if (!q.trim() || !searchHits) return [visibleItems.filter((i) => matches.has(i.id))];
    const byLevel = (keep: (level: number) => boolean) =>
      sortItems(
        searchHits.filter((h) => keep(h.level)).map((h) => h.item),
        sort,
        stickerRank,
        sagas,
      );
    return [byLevel((l) => l <= 2), byLevel((l) => l > 2)].filter((b) => b.length > 0);
  }, [matches, view, q, searchHits, visibleItems, sort, stickerRank, sagas]);
  const matchList = matchBlocks?.flat() ?? [];

  return (
    <VaultStoreProvider store={store}>
    <StickersProvider stickers={stickers}>
    <SeriesProvider items={items} seasons={seriesSeasons} sagas={sagas}>
    <DndContext
      id="vault-dnd"
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={(e) => onGridDragStart(String(e.active.id))}
      onDragEnd={onGridDragEnd}
      onDragCancel={() => {
        dragEndAt.current = Date.now();
        setGridDragIds([]);
        setShelfDragId(null);
      }}
      accessibility={{
        screenReaderInstructions: { draggable: t.grid.dragInstructions },
      }}
    >
      {/* `data-vault-shell`: el service worker guarda para abrir sin señal sólo la página que la trae. */}
      <div ref={shellRef} data-vault-shell="" className="flex min-h-dvh flex-col md:h-dvh md:min-h-0">
        <TopBar
          q={q}
          narrow={narrow}
          onQuery={setQuery}
          inputRef={searchRef}
          view={view}
          onView={pickView}
          onAdd={() => setItemDialog({ kind: "create", stickerId: type !== "all" ? type : undefined, shelfId: createShelfId })}
          onHome={resetAll}
          userName={userName}
          logout={logout}
          matchCount={matches && q.trim() ? matches.size : null}
          sync={store.status}
        />

        <div className={cn("grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)]", railCollapsed ? "md:grid-cols-[4rem_minmax(0,1fr)]" : "md:grid-cols-[16.5rem_minmax(0,1fr)]")}>
          <aside className={cn("min-w-0 border-border px-4 pt-4 pb-2 md:overflow-y-auto md:border-r md:bg-paper md:pt-3", railCollapsed ? "md:px-2" : "md:px-3")}>
            <ContainerRail
              shelves={shelves}
              unshelved={unshelved}
              total={total}
              current={focus}
              hits={hits}
              dragging={gridDragIds.length > 0}
              onPick={(s) => {
                // Recién soltado un estante arrastrado, el click que sigue no entra al estante.
                if (Date.now() - dragEndAt.current < 250) return;
                setFocus(s);
                setSelectedId(null);
                setMultiSelectedIds(new Set());
                setSelecting(false);
              }}
              onEdit={(s) => setContainerDialog({ kind: "edit", shelf: s })}
              onCreate={() => setContainerDialog({ kind: "create" })}
              type={type}
              onType={setType}
              onEditSticker={(s) => setStickerDialog({ kind: "edit", sticker: s })}
              onCreateSticker={() => setStickerDialog({ kind: "create" })}
              collapsed={railCollapsed}
              onCollapse={saveRailCollapsed}
            />
          </aside>

          <main className="relative min-h-0 min-w-0">
            {view === "mueble" ? (
              <>
              {/* En el celular el orden va arriba del 3D: abajo quedaba fuera de la pantalla, y
                  deslizar sobre el 3D gira la cámara en vez de bajar la página. */}
              <ArrangeControl
                className="flex justify-start px-4 pb-2 md:hidden"
                sort={sort}
                onSort={setSort}
                target={focus === "all" ? undefined : focus === "none" ? null : focus}
                targetName={focus === "none" ? t.where.unplaced : shelves.find((s) => s.id === focus)?.name}
                onArrange={arrange}
              />
              <div className="relative h-[68dvh] md:h-full">
                <VaultScene
                  shelves={shelves}
                  stickers={stickers}
                  items={visibleItems}
                  matches={matches}
                  selectedId={selectedId}
                  focusContainer={focus === "none" ? null : focus}
                  pendingDelete={pendingDelete}
                  onSelect={setSelectedId}
                  onSelectContainer={(id) => setFocus(id ?? "none")}
                  onPlace={place}
                  theme={theme}
                />
                {matchList.length > 0 && !selected && (
                  <MatchStrip blocks={matchBlocks ?? [matchList]} all={visibleItems} shelves={shelves} selectedId={selectedId} onPick={setSelectedId} />
                )}
                {matches && matchList.length === 0 && <NoMatch q={q} onClear={() => (setQuery(""), setType("all"))} />}
                {total === 0 && <EmptyVault onAdd={() => setItemDialog({ kind: "create" })} onContainer={() => setContainerDialog({ kind: "create" })} />}
                <ArrangeControl
                  className="absolute right-3 bottom-3 hidden rounded-lg bg-card/95 p-2 shadow-[0_10px_30px_-12px_rgb(28_27_25/55%)] md:flex"
                  sort={sort}
                  onSort={setSort}
                  target={focus === "all" ? undefined : focus === "none" ? null : focus}
                  targetName={focus === "none" ? t.where.unplaced : shelves.find((s) => s.id === focus)?.name}
                  onArrange={arrange}
                />
                <p className="pointer-events-none absolute bottom-3 left-4 hidden text-xs text-muted-foreground md:block">{t.scene.hint}</p>
              </div>
              </>
            ) : (
              <GridView
                items={gridItems}
                groups={gridBlocks ? null : focus === "all" ? gridGroups : null}
                blocks={gridBlocks}
                selecting={selecting}
                onSelectMode={() => {
                  setSelecting(true);
                  setSelectedId(null);
                }}
                onDoneSelecting={() => {
                  setSelecting(false);
                  setMultiSelectedIds(new Set());
                }}
                onMoveSelected={(shelfId) => moveManyTo([...multiSelectedIds], shelfId)}
                shelves={shelves}
                onFocus={(s) => {
                  setFocus(s);
                  setMultiSelectedIds(new Set());
                  setSelecting(false);
                }}
                density={density}
                onDensity={saveDensity}
                total={total}
                filtering={Boolean(matches)}
                pendingDelete={pendingDelete}
                selectedId={selectedId}
                multiSelectedIds={multiSelectedIds}
                onMultiSelect={setMultiSelectedIds}
                onClearSingleSelect={() => setSelectedId(null)}
                onOpen={(i, e) => {
                  if (selecting) {
                    setSelectedId(null);
                    setMultiSelectedIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(i.id)) next.delete(i.id);
                      else next.add(i.id);
                      return next;
                    });
                    return;
                  }
                  if (e && (e.ctrlKey || e.metaKey || e.shiftKey)) {
                    setSelectedId(null);
                    setMultiSelectedIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(i.id)) next.delete(i.id);
                      else next.add(i.id);
                      return next;
                    });
                    return;
                  }
                  setMultiSelectedIds(new Set());
                  setSelectedId(i.id === selectedId ? null : i.id);
                }}
                onAdd={() => setItemDialog({ kind: "create", stickerId: type !== "all" ? type : undefined, shelfId: createShelfId })}
                onContainer={() => setContainerDialog({ kind: "create" })}
                onClear={() => {
                  setQuery("");
                  setType("all");
                  setFocus("all");
                }}
                q={q}
                sort={sort}
                onSort={setSort}
                dragging={gridDragIds.length > 0 || shelfDragId !== null}
                draggingItems={gridDragIds.length > 0}
                draggedIds={new Set(gridDragIds)}
                title={focus === "all" ? t.rail.wholeHouse : focus === "none" ? t.rail.unplaced : shelves.find((s) => s.id === focus)?.name ?? t.rail.containers}
              />
            )}

            {selected && (
              <div data-keeps-selection="" className="pointer-events-none fixed inset-x-0 bottom-0 z-30 md:absolute md:inset-x-auto md:top-4 md:right-4 md:bottom-auto">
                <ItemPanel
                  item={selected}
                  collection={visibleItems}
                  where={whereabouts(selected, items, shelves, t)}
                  onClose={() => setSelectedId(null)}
                  onEdit={() => setItemDialog({ kind: "edit", item: selected })}
                  onDelete={() => requestDelete(selected)}
                />
              </div>
            )}
          </main>
        </div>
      </div>

      <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2, 0, 0, 1)" }}>
        {gridDragItem && (
          <div className="relative w-36 rotate-2 cursor-grabbing">
            <ItemCardBody item={gridDragItem} lifted />
            {gridDragIds.length > 1 && (
              <span className="absolute -top-2 -right-2 grid min-w-6 place-items-center rounded-full bg-marker px-1.5 py-0.5 text-xs font-bold text-on-marker shadow-md tabular-nums">
                {gridDragIds.length}
              </span>
            )}
          </div>
        )}
        {shelfDragItem && (
          <div className="inline-flex cursor-grabbing items-center gap-2 rounded-lg border-2 border-marker bg-card px-3 py-2 text-marker shadow-xl">
            <ContainerIcon kind={shelfDragItem.kind} className="size-4" />
            <span className="tape -rotate-1 px-2.5 py-0.5 text-base">{shelfDragItem.name}</span>
            <span className="text-xs text-muted-foreground tabular-nums">{shelfDragItem.count}</span>
          </div>
        )}
      </DragOverlay>

      <ItemDialog mode={itemDialog} items={items} shelves={shelves} tmdbEnabled={tmdbEnabled} onClose={() => setItemDialog(null)} />
      <ContainerDialog
        mode={containerDialog}
        onClose={() => setContainerDialog(null)}
        onDeleted={(id) => {
          if (focus === id) setFocus("all");
        }}
      />
      <StickerDialog
        mode={stickerDialog}
        onClose={() => setStickerDialog(null)}
        onDeleted={(id) => {
          if (type === id) setType("all");
        }}
      />
    </DndContext>
    </SeriesProvider>
    </StickersProvider>
    </VaultStoreProvider>
  );
}

/* -------------------------------------------------------------------- barra */

function TopBar({
  q,
  narrow,
  onQuery,
  inputRef,
  view,
  onView,
  onAdd,
  onHome,
  userName,
  logout,
  matchCount,
  sync,
}: {
  sync: SyncStatus;
  q: string;
  narrow: boolean;
  onQuery: (q: string) => void;
  inputRef?: React.Ref<HTMLInputElement>;
  view: View;
  onView: (v: View) => void;
  onAdd: () => void;
  /** El logo vuelve a "Toda la casa" y limpia todo: búsqueda, sticker, estante, orden y selección. */
  onHome: () => void;
  userName: string;
  logout: React.ReactNode;
  matchCount: number | null;
}) {
  const { t } = useI18n();
  return (
    <header className="sticky top-0 z-20 border-b-[3px] border-kraft-dark bg-kraft">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-2.5 md:h-16 md:flex-nowrap md:px-5 md:py-0">
        <h1 className="order-1">
          <button type="button" onClick={onHome} aria-label={t.top.home} className="block cursor-pointer rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-marker/40">
            <span aria-hidden>
              <LogoTape />
            </span>
          </button>
        </h1>

        <label className="relative order-3 w-full md:order-2 md:w-auto md:flex-1">
          <span className="sr-only">{t.top.searchLabel}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-[1.125rem] -translate-y-1/2 text-marker/70" />
          <input
            ref={inputRef}
            type="search"
            spellCheck={false}
            autoComplete="off"
            value={q}
            onChange={(e) => onQuery(e.target.value)}
            placeholder={narrow ? t.top.searchPlaceholderShort : t.top.searchPlaceholder}
            className="h-11 w-full rounded-md border-2 border-marker bg-card pr-24 pl-10 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-marker/30 [&::-webkit-search-cancel-button]:hidden"
          />
          <span className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">
            {matchCount !== null && (
              <span className={cn("rounded px-1.5 py-0.5 text-xs font-semibold tabular-nums", matchCount ? "bg-marker-red text-white" : "bg-muted text-muted-foreground")} aria-live="polite">
                {matchCount === 0 ? t.top.noMatch : matchCount === 1 ? t.top.oneMatch : t.top.matches(matchCount)}
              </span>
            )}
            {q && (
              <button type="button" onClick={() => onQuery("")} aria-label={t.top.clearSearch} className="grid size-7 place-items-center rounded text-marker/60 hover:text-marker">
                <X className="size-4" />
              </button>
            )}
          </span>
        </label>

        <div role="tablist" aria-label={t.top.view} className="order-4 flex h-11 md:order-3 overflow-hidden rounded-md border-2 border-marker text-sm font-semibold">
          {(["mueble", "grilla"] as const).map((v) => (
            <button
              key={v}
              role="tab"
              type="button"
              aria-selected={view === v}
              onClick={() => onView(v)}
              className={cn("px-3.5 transition-colors", view === v ? "bg-marker text-on-marker" : "bg-card/50 text-marker hover:bg-card")}
            >
              {v === "mueble" ? t.top.viewShelves : t.top.viewGrid}
            </button>
          ))}
        </div>

        <Button onClick={onAdd} className="order-5 h-11 rounded-md px-4 text-sm md:order-4">
          <Plus />
          {t.top.add}
        </Button>

        {/* Una sola vez: en el celular sube al lado del logo con order, en desktop queda al final. */}
        <div className="order-2 ml-auto flex items-center gap-2 md:order-6 md:ml-0">
          <SyncBadge status={sync} />
          <span className="hidden text-sm text-marker/80 md:inline">{userName}</span>
          <ThemeSwitch />
          <LocaleSwitch />
          {logout}
        </div>
      </div>
    </header>
  );
}

/**
 * Sin señal o con cambios por subir, lo dice; con todo subido, no muestra nada. En el celular,
 * sólo el ícono (el texto queda de título y para el lector de pantalla).
 */
function SyncBadge({ status }: { status: SyncStatus }) {
  const { t } = useI18n();
  if (status.online && !status.pending && !status.sessionExpired) return null;
  const text = status.sessionExpired
    ? t.offline.session
    : !status.online
      ? status.pending
        ? `${t.offline.offline} · ${t.offline.pending(status.pending)}`
        : t.offline.offline
      : t.offline.pending(status.pending);
  const Icon = status.online && !status.sessionExpired ? CloudUpload : CloudOff;
  return (
    <span role="status" title={text} className="flex h-8 items-center gap-1.5 rounded-md bg-marker/10 px-2 text-xs font-semibold text-marker">
      <Icon className={cn("size-4 shrink-0", status.online && status.pending > 0 && "animate-pulse")} aria-hidden />
      <span className="sr-only md:not-sr-only">{text}</span>
    </span>
  );
}

function LogoTape() {
  return <span className="tape inline-block -rotate-2 px-3.5 py-0.5 text-xl leading-tight tracking-wide whitespace-nowrap shadow-[0_1px_2px_rgb(0_0_0/18%)]">THE VAULT</span>;
}

/* ------------------------------------------------------------- vista 3D: extras */

/** Las coincidencias en texto, al instante, aunque el 3D todavía se esté armando. Con búsqueda, dos bloques separados por una línea. */
function MatchStrip({ blocks, all, shelves, selectedId, onPick }: { blocks: VaultItem[][]; all: VaultItem[]; shelves: VaultShelf[]; selectedId: string | null; onPick: (id: string) => void }) {
  const { t } = useI18n();
  const { of } = useStickers();
  return (
    <div data-keeps-selection="" className="absolute top-3 left-3 z-10 max-h-[30%] md:max-h-[45%] w-[min(22rem,calc(100%-1.5rem))] overflow-y-auto rounded-lg bg-card/95 p-1.5 shadow-[0_10px_30px_-12px_rgb(28_27_25/55%)] backdrop-blur-sm">
      <ul>
        {blocks.map((block, bi) => (
          <Fragment key={bi}>
            {bi > 0 && <li aria-hidden className="mx-2 my-1 border-t border-border" />}
            {block.slice(0, 30).map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  onClick={() => onPick(i.id)}
                  className={cn("flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted", selectedId === i.id && "bg-tape on-tape")}
                >
                  <Sticker color={of(i).color} className="size-2.5" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">
                      {i.name}
                      {i.type === "series" && i.attributes.season ? ` · ${t.seasonShort(i.attributes.season)}` : ""}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{whereLabel(whereabouts(i, all, shelves, t))}</span>
                  </span>
                </button>
              </li>
            ))}
          </Fragment>
        ))}
      </ul>
    </div>
  );
}

function NoMatch({ q, onClear }: { q: string; onClear: () => void }) {
  const { t } = useI18n();
  return (
    <div className="absolute top-3 left-3 z-10 rounded-lg bg-card p-4 shadow-[0_10px_30px_-12px_rgb(28_27_25/55%)]">
      <p className="font-semibold">{q ? t.scene.noMatch(q) : t.scene.noMatchType}</p>
      <button type="button" onClick={onClear} className="mt-1 text-sm underline underline-offset-4">
        {t.common.seeAll}
      </button>
    </div>
  );
}

function EmptyVault({ onAdd, onContainer }: { onAdd: () => void; onContainer: () => void }) {
  const { t } = useI18n();
  return (
    <div className="absolute inset-x-4 top-6 z-10 mx-auto max-w-md rounded-lg bg-card p-6 text-center shadow-[0_14px_40px_-16px_rgb(28_27_25/55%)]">
      <p className="text-lg font-bold">{t.scene.emptyTitle}</p>
      <p className="mt-1 text-sm text-muted-foreground">{t.scene.emptyBody}</p>
      <div className="mt-4 flex justify-center gap-2">
        <Button variant="outline" onClick={onContainer}>
          {t.rail.newContainer}
        </Button>
        <Button onClick={onAdd}>
          <Plus />
          {t.scene.addSomething}
        </Button>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------- grilla */

function GridContainerSection({
  id,
  name,
  kind,
  items,
  density,
  pendingDelete,
  selectedId,
  multiSelectedIds,
  draggedIds,
  onOpen,
  onFocus,
  sort,
  draggingItems,
  searching,
  selecting,
}: {
  id: string | null;
  name: string;
  kind: VaultShelf["kind"] | null;
  items: VaultItem[];
  density: Density;
  pendingDelete: Set<string>;
  selectedId: string | null;
  multiSelectedIds: Set<string>;
  draggedIds: Set<string>;
  onOpen: (i: VaultItem, e?: React.MouseEvent) => void;
  onFocus: (id: string) => void;
  sort: SortKey;
  draggingItems: boolean;
  searching: boolean;
  selecting: boolean;
}) {
  const { t } = useI18n();
  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: GRID_DROP_PREFIX + (id ?? "none"),
    disabled: !draggingItems,
  });
  const {
    attributes,
    listeners,
    setNodeRef: setSortRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: SORT_SHELF_PREFIX + (id ?? "none"),
    // Con búsqueda el orden que se ve no es el guardado: no se reordenan los contenedores.
    disabled: id === null || searching,
  });

  const setRef = (el: HTMLElement | null) => {
    setDropRef(el);
    setSortRef(el);
  };

  return (
    <section
      ref={setRef}
      aria-label={name}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        "rounded-xl border-2 border-transparent p-2 -m-2 transition-colors",
        draggingItems && "border-dashed border-marker/25",
        isOver && "border-solid border-marker bg-tape/20",
        isDragging && "opacity-40",
      )}
    >
      <h3 className="mb-3 flex items-center gap-1.5">
        {id !== null && (
          <button
            type="button"
            data-no-marquee=""
            aria-label={t.grid.dragContainerAria(name)}
            className="grid size-7 shrink-0 cursor-grab place-items-center rounded text-muted-foreground transition-colors hover:bg-card hover:text-marker active:cursor-grabbing"
            {...attributes}
            {...listeners}
          >
            <GripVertical className="size-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => onFocus(id ?? "none")}
          className="inline-flex items-center gap-2 text-left text-marker hover:opacity-80"
        >
          <ContainerIcon kind={kind} className="size-4" />
          <span className="tape -rotate-1 px-2.5 py-0.5 text-base">{name}</span>
          <span className="text-xs text-muted-foreground tabular-nums">{items.length}</span>
        </button>
      </h3>
      {items.length > 0 ? (
        <ItemList
          items={items}
          density={density}
          pendingDelete={pendingDelete}
          selectedId={selectedId}
          multiSelectedIds={multiSelectedIds}
          draggedIds={draggedIds}
          onOpen={onOpen}
          sort={sort}
          searching={searching}
          selecting={selecting}
        />
      ) : (
        <div
          className={cn(
            "rounded-lg border-2 border-dashed px-4 py-6 text-center text-sm text-muted-foreground transition-colors",
            isOver ? "border-marker text-marker" : "border-marker/20",
          )}
        >
          {draggingItems ? t.grid.dropHere : t.grid.nothingHere}
        </div>
      )}
    </section>
  );
}

function GridView({
  items,
  groups,
  blocks,
  shelves,
  onFocus,
  density,
  onDensity,
  total,
  filtering,
  pendingDelete,
  selectedId,
  multiSelectedIds,
  onMultiSelect,
  onClearSingleSelect,
  onOpen,
  onAdd,
  onContainer,
  onClear,
  q,
  sort,
  onSort,
  dragging,
  draggingItems,
  draggedIds,
  title,
  selecting,
  onSelectMode,
  onDoneSelecting,
  onMoveSelected,
}: {
  items: VaultItem[];
  /** Por contenedor ("Toda la casa"); `null` cuando se mira uno solo o hay bloques de búsqueda. */
  groups: { id: string | null; items: VaultItem[] }[] | null;
  /** Con búsqueda: "En el título" y "En el elenco y otros datos". `null` = la vista de siempre. */
  blocks: GridBlock[] | null;
  shelves: VaultShelf[];
  onFocus: (id: string) => void;
  density: Density;
  onDensity: (d: Density) => void;
  total: number;
  filtering: boolean;
  pendingDelete: Set<string>;
  selectedId: string | null;
  multiSelectedIds: Set<string>;
  onMultiSelect: (ids: Set<string>) => void;
  onClearSingleSelect: () => void;
  onOpen: (i: VaultItem, e?: React.MouseEvent) => void;
  onAdd: () => void;
  onContainer: () => void;
  onClear: () => void;
  q: string;
  sort: SortKey;
  onSort: (s: SortKey) => void;
  dragging: boolean;
  draggingItems: boolean;
  draggedIds: Set<string>;
  title: string;
  selecting: boolean;
  onSelectMode: () => void;
  onDoneSelecting: () => void;
  onMoveSelected: (shelfId: string | null) => void;
}) {
  const manual = sort === "manual";
  const searching = q.trim() !== "";
  const { t } = useI18n();
  const gridRef = useRef<HTMLElement>(null);
  const [marquee, setMarquee] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const multiRef = useRef(multiSelectedIds);
  useEffect(() => {
    multiRef.current = multiSelectedIds;
  }, [multiSelectedIds]);

  useEffect(() => {
    if (multiSelectedIds.size === 0 && !selecting) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDoneSelecting();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [multiSelectedIds.size, selecting, onDoneSelecting]);

  function onPointerDown(e: React.PointerEvent<HTMLElement>) {
    if (e.button !== 0 || e.pointerType === "touch" || dragging) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest("button, a, input, select, textarea, [data-grid-item-id], [data-no-marquee]")) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    const base = additive ? new Set(multiRef.current) : new Set<string>();
    let active = false;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!active && Math.hypot(dx, dy) > 5) {
        active = true;
        onClearSingleSelect();
      }
      if (!active) return;

      const left = Math.min(startX, ev.clientX);
      const top = Math.min(startY, ev.clientY);
      const right = Math.max(startX, ev.clientX);
      const bottom = Math.max(startY, ev.clientY);
      setMarquee({ left, top, width: right - left, height: bottom - top });

      const next = new Set(base);
      const els = gridRef.current?.querySelectorAll<HTMLElement>("[data-grid-item-id]") ?? [];
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.right >= left && r.left <= right && r.bottom >= top && r.top <= bottom) {
          const itemId = el.dataset.gridItemId;
          if (itemId) next.add(itemId);
        }
      }
      onMultiSelect(next);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      setMarquee(null);
      if (!active && !additive && multiRef.current.size > 0) {
        onMultiSelect(new Set());
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  const sortableShelfIds = groups ? groups.filter((g) => g.id !== null).map((g) => SORT_SHELF_PREFIX + g.id!) : [];

  return (
    <section
      ref={gridRef}
      aria-label={title}
      onPointerDown={onPointerDown}
      className={cn("px-4 pt-4 pb-40 md:h-full md:overflow-y-auto md:px-6 md:pt-5", marquee && "select-none")}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-bold tracking-tight">
            {title} <span className="ml-1 text-sm font-normal text-muted-foreground tabular-nums">{t.grid.objects(items.length)}</span>
          </h2>
          {multiSelectedIds.size > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-marker px-2.5 py-0.5 text-xs font-semibold text-on-marker tabular-nums">
              {t.grid.selectedCount(multiSelectedIds.size)}
              <button
                type="button"
                onClick={() => onMultiSelect(new Set())}
                aria-label={t.grid.clearSelection}
                className="rounded-full p-0.5 hover:bg-on-marker/20"
              >
                <X className="size-3" />
              </button>
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {!selecting && (
            <Button variant="outline" size="sm" onClick={onSelectMode} className="h-8">
              <ListChecks />
              {t.grid.select}
            </Button>
          )}
          <DensitySwitch density={density} onDensity={onDensity} />
          <SortSelect sort={sort} onSort={onSort} />
        </div>
      </div>
      {items.length === 0 && (!groups || groups.length === 0 || total === 0 || filtering) ? (
        total === 0 ? (
          <div className="rounded-lg border-2 border-dashed border-marker/25 px-6 py-16 text-center">
            <p className="text-lg font-bold">{t.grid.emptyTitle}</p>
            <p className="mt-1 text-sm text-muted-foreground">{t.grid.emptyBody}</p>
            <div className="mt-4 flex justify-center gap-2">
              <Button variant="outline" onClick={onContainer}>
                {t.rail.newContainer}
              </Button>
              <Button onClick={onAdd}>
                <Plus />
                {t.scene.addSomething}
              </Button>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border-2 border-dashed border-marker/25 px-6 py-14 text-center">
            <p className="font-semibold">{filtering ? (q ? t.scene.noMatch(q) : t.grid.nothingOfType) : t.grid.nothingHere}</p>
            <button type="button" onClick={onClear} className="mt-1 text-sm underline underline-offset-4">
              {t.grid.seeWholeHouse}
            </button>
          </div>
        )
      ) : (
        <ItemGridTooltip disabled={dragging || marquee !== null}>
          <SortableContext items={items.map((i) => i.id)} strategy={rectSortingStrategy}>
            {blocks ? (
              <div className="grid gap-7">
                {blocks.map((b) => {
                  const count = b.groups ? b.groups.reduce((n, g) => n + g.items.length, 0) : b.items.length;
                  return (
                    <div key={b.label}>
                      <h3 className="mb-3 flex items-center gap-2">
                        <span className="tape -rotate-1 px-2.5 py-0.5 text-base">{b.label}</span>
                        <span className="text-xs text-muted-foreground tabular-nums">{t.grid.objects(count)}</span>
                      </h3>
                      {b.groups ? (
                        <SortableContext items={b.groups.filter((g) => g.id !== null).map((g) => SORT_SHELF_PREFIX + g.id!)} strategy={verticalListSortingStrategy}>
                          <div className="grid gap-7">
                            {b.groups.map((g) => {
                              const shelf = g.id ? shelves.find((s) => s.id === g.id) : undefined;
                              return (
                                <GridContainerSection
                                  key={g.id ?? "none"}
                                  id={g.id}
                                  name={shelf?.name ?? t.rail.unplaced}
                                  kind={shelf?.kind ?? null}
                                  items={g.items}
                                  density={density}
                                  pendingDelete={pendingDelete}
                                  selectedId={selectedId}
                                  multiSelectedIds={multiSelectedIds}
                                  draggedIds={draggedIds}
                                  onOpen={onOpen}
                                  onFocus={onFocus}
                                  sort={sort}
                                  draggingItems={draggingItems}
                                  searching={searching}
                                  selecting={selecting}
                                />
                              );
                            })}
                          </div>
                        </SortableContext>
                      ) : (
                        <ItemList
                          items={b.items}
                          density={density}
                          pendingDelete={pendingDelete}
                          selectedId={selectedId}
                          multiSelectedIds={multiSelectedIds}
                          draggedIds={draggedIds}
                          onOpen={onOpen}
                          sort={sort}
                          searching={searching}
                          selecting={selecting}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            ) : groups ? (
              <SortableContext items={sortableShelfIds} strategy={verticalListSortingStrategy}>
                <div className="grid gap-7">
                  {groups.map((g) => {
                    const shelf = g.id ? shelves.find((s) => s.id === g.id) : undefined;
                    const name = shelf?.name ?? t.rail.unplaced;
                    return (
                      <GridContainerSection
                        key={g.id ?? "none"}
                        id={g.id}
                        name={name}
                        kind={shelf?.kind ?? null}
                        items={g.items}
                        density={density}
                        pendingDelete={pendingDelete}
                        selectedId={selectedId}
                        multiSelectedIds={multiSelectedIds}
                        draggedIds={draggedIds}
                        onOpen={onOpen}
                        onFocus={onFocus}
                        sort={sort}
                        draggingItems={draggingItems}
                        searching={searching}
                        selecting={selecting}
                      />
                    );
                  })}
                </div>
              </SortableContext>
            ) : (
              <ItemList
                items={items}
                density={density}
                pendingDelete={pendingDelete}
                selectedId={selectedId}
                multiSelectedIds={multiSelectedIds}
                draggedIds={draggedIds}
                onOpen={onOpen}
                sort={sort}
                searching={searching}
                selecting={selecting}
              />
            )}
          </SortableContext>
        </ItemGridTooltip>
      )}
      {marquee && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-40 rounded-sm border-2 border-marker bg-marker/15"
          style={marquee}
        />
      )}
      <p className="mt-6 text-xs text-muted-foreground">
        {manual ? t.grid.hintManual : t.grid.hintSorted(t.sort[sort].toLowerCase(), t.sort.manual)}
      </p>
      {selecting && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-kraft-dark bg-kraft px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2">
            <span className="tape -rotate-1 px-2.5 py-0.5 text-sm">{t.grid.selectedCount(multiSelectedIds.size)}</span>
            <span className="w-44">
              <NativeSelect
                value=""
                aria-label={t.grid.moveTo}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v) onMoveSelected(v === "none" ? null : v);
                }}
                className="h-9 bg-card"
              >
                <option value="">{t.grid.moveTo}</option>
                <option value="none">{t.rail.unplaced}</option>
                {shelves.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </span>
            <Button variant="outline" size="sm" className="h-9" onClick={() => onMultiSelect(new Set(items.map((i) => i.id)))}>
              {t.grid.selectAll}
            </Button>
            <Button size="sm" className="ml-auto h-9" onClick={onDoneSelecting}>
              {t.grid.done}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

const LIST_CLASS: Record<Density, string> = {
  covers: "grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-x-4 gap-y-5 sm:grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]",
  small: "grid grid-cols-[repeat(auto-fill,minmax(4.25rem,1fr))] gap-x-2.5 gap-y-3 sm:grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))]",
  list: "grid gap-0.5 md:grid-cols-2 md:gap-x-6",
  // Los lomos, parados sobre una tabla: cada renglón que se arma al envolver es un estante.
  spines: "flex flex-wrap items-end gap-y-3 [&>li]:border-b-[6px] [&>li]:border-[#4a3c30]",
};

function ItemList({
  items,
  density,
  pendingDelete,
  selectedId,
  multiSelectedIds,
  draggedIds,
  onOpen,
  sort,
  searching,
  selecting,
}: {
  items: VaultItem[];
  density: Density;
  pendingDelete: Set<string>;
  selectedId: string | null;
  multiSelectedIds: Set<string>;
  draggedIds: Set<string>;
  onOpen: (i: VaultItem, e?: React.MouseEvent) => void;
  sort: SortKey;
  searching: boolean;
  selecting: boolean;
}) {
  const { t } = useI18n();
  return (
    <ul className={LIST_CLASS[density]}>
      {items.map((item) => (
        <ItemCard
          key={item.id}
          item={item}
          onOpen={onOpen}
          striking={pendingDelete.has(item.id)}
          selected={selectedId === item.id || multiSelectedIds.has(item.id)}
          marked={selecting && multiSelectedIds.has(item.id)}
          dimmed={draggedIds.has(item.id)}
          sortable={sort === "manual" && !searching}
          caption={captionFor(item, sort, t)}
          density={density}
        />
      ))}
    </ul>
  );
}

function DensitySwitch({ density, onDensity }: { density: Density; onDensity: (d: Density) => void }) {
  const { t } = useI18n();
  return (
    <div role="radiogroup" aria-label={t.grid.density} className="flex h-8 overflow-hidden rounded-md border-2 border-marker text-xs font-semibold">
      {DENSITIES.map((d) => (
        <button
          key={d}
          type="button"
          role="radio"
          aria-checked={density === d}
          onClick={() => onDensity(d)}
          className={cn("px-2.5 transition-colors", density === d ? "bg-marker text-on-marker" : "bg-card/50 text-marker hover:bg-card")}
        >
          {t.grid.densities[d]}
        </button>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------- orden */

function captionFor(item: VaultItem, sort: SortKey, t: Messages): string | undefined {
  if (sort === "genre") return item.attributes.genre || t.grid.noGenre;
  if (sort === "year") return item.attributes.year || t.grid.noYear;
  return undefined;
}

function SortSelect({ sort, onSort }: { sort: SortKey; onSort: (s: SortKey) => void }) {
  const { t } = useI18n();
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-muted-foreground">{t.sort.label}</span>
      <span className="w-36">
        <NativeSelect value={sort} onChange={(e) => onSort(e.target.value as SortKey)} className="h-8 bg-card">
          {SORT_KEYS.map((k) => (
            <option key={k} value={k}>
              {t.sort[k]}
            </option>
          ))}
        </NativeSelect>
      </span>
    </label>
  );
}

/**
 * En el mueble el orden no se "mira": se aplica. Con un contenedor elegido y un orden distinto del
 * propio, ofrece acomodarlo así, como se ordena un estante a mano.
 */
function ArrangeControl({
  className,
  sort,
  onSort,
  target,
  targetName,
  onArrange,
}: {
  className?: string;
  sort: SortKey;
  onSort: (s: SortKey) => void;
  target: string | null | undefined;
  targetName: string | undefined;
  onArrange: (id: string | null) => void;
}) {
  const { t } = useI18n();
  return (
    <div className={cn("z-10 flex-wrap items-center justify-end gap-2", className)}>
      <SortSelect sort={sort} onSort={onSort} />
      {/* La pista sólo si se eligió un orden: con el de siempre (por nombre) no hay nada que acomodar. */}
      {sort !== "manual" &&
        (target === undefined ? (
          sort !== DEFAULT_SORT && <span className="text-xs text-muted-foreground">{t.scene.pickContainer}</span>
        ) : (
          <Button size="sm" onClick={() => onArrange(target)}>
            {t.scene.arrange(targetName ?? "")}
          </Button>
        ))}
    </div>
  );
}

/* -------------------------------------------------------------------- idioma */

function SceneLoading() {
  const { t } = useI18n();
  return (
    <div className="grid size-full place-items-center text-sm text-muted-foreground">
      <span className="tape -rotate-2 px-3 py-1 text-base">{t.scene.loading}</span>
    </div>
  );
}

/** Claro u oscuro: un solo botón que pasa al otro. En el server se dibuja vacío (no sabe el tema). */
function ThemeSwitch() {
  const { t } = useI18n();
  const theme = useSyncExternalStore<Theme | null>(subscribeTheme, currentTheme, () => null);
  const label = theme === "dark" ? t.theme.toLight : t.theme.toDark;
  return (
    <button
      type="button"
      onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
      aria-label={label}
      title={label}
      className="grid size-9 place-items-center rounded-md text-marker/80 transition hover:bg-marker/10 hover:text-marker"
    >
      {theme === "dark" ? <Sun className="size-4" /> : theme === "light" ? <Moon className="size-4" /> : null}
    </button>
  );
}

/**
 * ES / EN. Se guarda en la cuenta: cambia la interfaz y los títulos, sinopsis, géneros y tapas de lo
 * que vino de TMDB, sin volver a pedir nada (los dos idiomas ya están guardados).
 */
function LocaleSwitch() {
  const { locale, t } = useI18n();
  const [pending, startTransition] = useTransition();
  return (
    <div role="group" aria-label={t.locale.label} className={cn("flex h-9 overflow-hidden rounded-md border-2 border-marker text-xs font-bold", pending && "opacity-60")}>
      {LOCALES.map((l: Locale) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={locale === l}
          title={t.locale[l]}
          disabled={pending}
          onClick={() =>
            locale !== l &&
            startTransition(async () => {
              // Cambiar el idioma lo guarda el server: sin señal, se avisa y queda el que estaba.
              try {
                await setLocaleAction(l);
              } catch {
                toast.error(t.offline.offline);
              }
            })
          }
          className={cn("px-2 uppercase transition-colors", locale === l ? "bg-marker text-on-marker" : "bg-card/50 text-marker hover:bg-card")}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
