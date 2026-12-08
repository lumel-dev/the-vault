"use client";

import { Pencil, Trash2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { inventoryLabel } from "@/lib/containers";
import { displayFields, typeDef } from "@/lib/item-types";
import { cn } from "@/lib/utils";
import type { VaultItem } from "@/lib/queries";
import { useI18n } from "@/lib/i18n/client";
import { movieDetailsAction, sagaMoviesAction, tvSeasonsAction } from "@/lib/actions/tmdb";
import type { ItemInput } from "@/lib/schemas";
import { partTitle, sagaOf, type SagaPart } from "@/lib/sagas";
import type { StoredSeason } from "@/lib/seasons";
import type { Whereabouts } from "@/lib/where";
import { Cover } from "./Cover";
import { SagaCheck } from "./SagaCheck";
import { SeasonsCheck } from "./SeasonsCheck";
import { useSeries } from "./SeriesContext";
import { Sticker } from "./Sticker";
import { useStickers } from "./StickersContext";
import { useVault } from "./VaultStore";

interface Props {
  item: VaultItem;
  /** Toda la colección: para saber qué otras temporadas de la serie tenés. */
  collection: VaultItem[];
  where: Whereabouts;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/**
 * El objeto elegido: dónde está, en cinta de papel, y sus datos. No es un diálogo: queda al costado
 * mientras se sigue mirando el mueble (abajo, en el celular).
 */
export function ItemPanel({ item, collection, where, onClose, onEdit, onDelete }: Props) {
  const tvId = item.type === "series" && item.externalSource === "tmdb" && item.externalId?.startsWith("tv:") ? Number(item.externalId.slice(3)) : null;
  const owned = new Set(
    collection.filter((i) => i.type === "series" && i.externalId === item.externalId && i.attributes.season).map((i) => Number(i.attributes.season)),
  );
  const def = typeDef(item.type);
  const { t, locale } = useI18n();
  const sticker = useStickers().of(item);
  const series = useSeries();
  const saga = item.type === "movie" ? sagaOf(item.externalId, series.sagas) : null;
  const ownedMovies = new Set(
    saga ? collection.filter((i) => i.type === "movie" && i.externalId && series.sagas.movies[i.externalId] === saga.id).map((i) => i.externalId!) : [],
  );
  const { mutate } = useVault();
  const [addingSeasons, setAddingSeasons] = useState<Set<number>>(new Set());
  const [addingMovies, setAddingMovies] = useState<Set<string>>(new Set());

  /**
   * Cargar lo que falta sin abrir el formulario: es lo mismo que este objeto (sticker, lugar,
   * formato) con lo propio de la temporada o la película. La tapa se pide a TMDB; sin señal va con
   * la de este objeto, y el server pone la correcta al subirlo. Se puede deshacer desde el aviso.
   */
  function add(input: ItemInput, label: string) {
    const id = crypto.randomUUID();
    if (!mutate({ kind: "createItem", id, input })) return;
    toast.success(t.toast.added(label), { action: { label: t.toast.undo, onClick: () => mutate({ kind: "deleteItem", id }) } });
  }

  const base: ItemInput = {
    type: item.type,
    stickerId: item.stickerId,
    name: item.name,
    description: item.description,
    brand: item.brand,
    model: item.model,
    shelfId: item.shelfId,
    attributes: item.attributes,
    coverSource: item.coverSource,
    coverRef: item.coverRef,
    externalSource: item.externalSource as ItemInput["externalSource"],
    externalId: item.externalId,
  };

  function done<T>(set: React.Dispatch<React.SetStateAction<Set<T>>>, key: T) {
    set((a) => {
      const n = new Set(a);
      n.delete(key);
      return n;
    });
  }

  async function addSeason(s: StoredSeason) {
    if (!tvId) return;
    setAddingSeasons((a) => new Set(a).add(s.n));
    const res = await tvSeasonsAction(tvId).catch(() => null);
    const season = res?.ok ? res.data.seasons.find((x) => x.seasonNumber === s.n) : undefined;
    const poster = season?.posterPath ?? (res?.ok ? res.data.posterPath : null) ?? item.coverRef;
    const rest = Object.fromEntries(Object.entries(item.attributes).filter(([k]) => k !== "year"));
    const year = season?.year ?? s.year;
    add(
      { ...base, attributes: { ...rest, season: String(s.n), ...(year ? { year } : {}) }, coverSource: poster ? "tmdb" : null, coverRef: poster },
      `${item.name} ${t.seasonShort(s.n)}`,
    );
    done(setAddingSeasons, s.n);
  }

  async function addMovie(part: SagaPart) {
    if (!saga) return;
    setAddingMovies((a) => new Set(a).add(part.id));
    const movieId = Number(part.id.slice("movie:".length));
    const [movies, details] = await Promise.all([sagaMoviesAction(Number(saga.id)).catch(() => null), movieDetailsAction(movieId).catch(() => null)]);
    const movie = movies?.ok ? movies.data.movies.find((m) => m.externalId === part.id) : undefined;
    const title = movie?.title || partTitle(part, locale);
    const attributes: Record<string, string> = {};
    if (item.attributes.format) attributes.format = item.attributes.format;
    if (part.year) attributes.year = part.year;
    if (details?.ok && details.data.director) attributes.director = details.data.director;
    if (details?.ok && details.data.cast) attributes.cast = details.data.cast;
    if (details?.ok && details.data.genre) attributes.genre = details.data.genre;
    add(
      {
        ...base,
        name: title,
        description: movie?.overview ?? null,
        attributes,
        coverSource: movie?.posterPath ? "tmdb" : null,
        coverRef: movie?.posterPath ?? null,
        externalId: part.id,
      },
      title,
    );
    done(setAddingMovies, part.id);
  }

  const facts: [string, string, boolean?][] = [];
  if (def.brandModel) {
    if (item.brand) facts.push([t.panel.brand, item.brand]);
    if (item.model) facts.push([t.panel.model, item.model]);
  }
  for (const f of displayFields(item.type)) {
    const v = item.attributes[f.key];
    if (v) facts.push([t.fields[f.key], f.kind === "select" ? (t.options[v] ?? v) : v, f.wide]);
  }

  return (
    <aside
      aria-label={t.panel.aria(item.name)}
      className="pointer-events-auto max-h-[min(70dvh,44rem)] w-full overflow-y-auto rounded-t-xl bg-card p-5 shadow-[0_-8px_30px_-10px_rgb(28_27_25/45%)] md:w-80 md:rounded-xl md:shadow-[0_18px_40px_-16px_rgb(28_27_25/55%)]"
    >
      <div className="flex items-start gap-4">
        <Cover type={item.type} stickerColor={sticker.color} name={item.name} coverSource={item.coverSource} coverRef={item.coverRef} size="sm" className="w-20 shrink-0 shadow-[0_6px_14px_-6px_rgb(28_27_25/60%)]" />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg leading-tight font-bold text-balance">
            {item.name}
            {item.type === "series" && item.attributes.season ? ` · ${t.seasonShort(item.attributes.season)}` : ""}
          </h2>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Sticker color={sticker.color} className="size-2.5" />
            {sticker.label} · <span className="tabular-nums">{inventoryLabel(item.inventoryNumber, t)}</span>
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label={t.common.close} className="-mt-1 -mr-1 grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
          <X className="size-4" />
        </button>
      </div>

      <p className="tape mt-4 inline-block -rotate-1 px-3 py-1 text-base leading-snug">
        {where.container.toUpperCase()}
        {where.level && ` · ${where.level.toUpperCase()}`}
        <span className="block text-sm">{where.place}</span>
      </p>

      {facts.length > 0 && (
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          {facts.map(([label, value, wide]) => (
            <div key={label} className={cn("min-w-0", wide && "col-span-2")}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className={cn("font-medium", !wide && "truncate")}>{value}</dd>
            </div>
          ))}
        </dl>
      )}

      {tvId ? (
        <SeasonsCheck tvId={tvId} owned={owned} known={series.seasons[item.externalId!]} onAdd={(s) => void addSeason(s)} adding={addingSeasons} />
      ) : item.type === "series" ? (
        <p className="mt-4 text-xs text-muted-foreground">{t.panel.linkSeries}</p>
      ) : saga ? (
        <SagaCheck saga={saga.saga} owned={ownedMovies} current={item.externalId!} onAdd={(p) => void addMovie(p)} adding={addingMovies} />
      ) : null}

      {item.description && <p className="mt-4 line-clamp-6 text-sm leading-relaxed text-muted-foreground">{item.description}</p>}

      <div className="mt-5 flex gap-2">
        <Button variant="secondary" onClick={onEdit}>
          <Pencil />
          {t.common.edit}
        </Button>
        <Button variant="ghost" onClick={onDelete}>
          <Trash2 />
          {t.panel.remove}
        </Button>
      </div>
    </aside>
  );
}
