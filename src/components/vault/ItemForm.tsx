"use client";

import { Check, ImageUp, Loader2, Search, X } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { searchCatalogAction } from "@/lib/actions/catalogs";
import { uploadCoverAction } from "@/lib/actions/covers";
import { shrinkImage } from "@/lib/shrink-image";
import type { ItemInput } from "@/lib/schemas";
import { useVault } from "./VaultStore";
import { movieDetailsAction, sagaMoviesAction, searchTmdbAction, tvSeasonsAction } from "@/lib/actions/tmdb";
import type { CatalogResult } from "@/lib/catalogs";
import { typeDef, type ItemType } from "@/lib/item-types";
import type { VaultItem, VaultShelf } from "@/lib/queries";
import type { SagaMovie, TmdbResult, TmdbSeason } from "@/lib/tmdb";
import { inventoryLabel } from "@/lib/containers";
import { findDuplicate } from "@/lib/duplicates";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/client";
import { useSeries } from "./SeriesContext";
import { useStickers } from "./StickersContext";
import { useLiveSearch } from "@/lib/use-live-search";
import { usePagedResults } from "@/lib/use-paged-results";
import { Cover } from "./Cover";

interface Props {
  item?: VaultItem;
  /** El sticker con el que arranca (el del filtro activo); si no, el primero de películas. */
  defaultStickerId?: string;
  defaultShelfId?: string | null;
  /** Lo que ya hay: una temporada nueva de una serie va, de entrada, a donde están las otras. */
  items?: VaultItem[];
  shelves: VaultShelf[];
  tmdbEnabled: boolean;
  onDone: () => void;
  onCancel: () => void;
}

interface CoverRef {
  source: string;
  ref: string;
}

export function ItemForm({ item, defaultStickerId, defaultShelfId = null, items = [], shelves, tmdbEnabled, onDone, onCancel }: Props) {
  const editing = Boolean(item);
  const { stickers, of: stickerOf, label: stickerName } = useStickers();
  // El sticker manda: el tipo (catálogo, campos, forma) es su `base`.
  const [stickerId, setStickerId] = useState<string>(
    () => (item ? stickerOf(item).id : defaultStickerId) || (stickers.find((s) => s.base === "movie") ?? stickers[0])?.id || "",
  );
  const sticker = stickers.find((s) => s.id === stickerId) ?? stickerOf(item ?? { stickerId: null, type: "movie" });
  const type = sticker.base;
  const [initialType] = useState(type);
  const [name, setName] = useState(item?.name ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [brand, setBrand] = useState(item?.brand ?? "");
  const [model, setModel] = useState(item?.model ?? "");
  const [shelfId, setShelfId] = useState<string | null>(item ? item.shelfId : defaultShelfId);
  // Si el lugar lo eligió la persona, elegir un título del catálogo no lo cambia.
  const [placeTouched, setPlaceTouched] = useState(false);
  // Lo nuevo arranca en DVD: es para lo que más se usa la app.
  const [attrs, setAttrs] = useState<Record<string, string>>(item?.attributes ?? { format: "DVD" });
  const [cover, setCover] = useState<CoverRef | null>(
    item?.coverSource && item.coverRef ? { source: item.coverSource, ref: item.coverRef } : null,
  );
  // De qué catálogo salió (TMDB, Open Library, MusicBrainz) y su id ahí.
  const [external, setExternal] = useState<{ source: string; id: string } | null>(
    item?.externalSource && item.externalId ? { source: item.externalSource, id: item.externalId } : null,
  );
  const { mutate } = useVault();
  const [uploading, setUploading] = useState(false);

  /**
   * Una tapa propia, para lo que no está en ningún catálogo o tiene otra tapa: se achica acá y se
   * sube. Sin señal no se puede, y se avisa; el objeto se carga igual, sin tapa.
   */
  async function uploadCover(file: File) {
    if (!navigator.onLine) return void toast.error(t.form.uploadOffline);
    setUploading(true);
    try {
      const form = new FormData();
      form.set("file", await shrinkImage(file));
      const res = await uploadCoverAction(form);
      if (!res.ok) return void toast.error(res.error);
      setCover({ source: "upload", ref: res.data.id });
    } catch {
      toast.error(t.form.uploadOffline);
    } finally {
      setUploading(false);
    }
  }
  const { sagas } = useSeries();

  const def = typeDef(type);
  const { t, locale } = useI18n();

  /**
   * Al cargar algo nuevo que ya tiene "hermanos" (otra temporada de la misma serie, otra película
   * de la misma saga), va con ellos.
   */
  function placeLikeSiblings(externalId: string, sagaId?: string) {
    if (editing || placeTouched) return;
    const siblings = items.filter((i) => i.externalId === externalId || (sagaId && i.type === "movie" && i.externalId && sagas.movies[i.externalId] === sagaId));
    if (!siblings.length) return;
    const season = (i: VaultItem) => Number(i.attributes.season) || 0;
    const last = siblings.reduce((a, b) => (season(b) > season(a) ? b : a));
    setShelfId(last.shelfId);
    // Y con el mismo sticker (si es del mismo tipo: "Anime" en vez de "Series").
    const theirs = stickerOf(last);
    if (theirs.id && theirs.base === type) setStickerId(theirs.id);
  }

  function setAttr(key: string, value: string) {
    setAttrs((a) => ({ ...a, [key]: value }));
  }

  const [round, setRound] = useState(0);
  const pickerKey = `${type}-${round}`;
  // Lo que se suma al agregar (otras temporadas, películas de la saga, libros). Es del buscador que
  // lo eligió: si el buscador se rearma (otro tipo, "cargar otro"), deja de valer.
  const [extrasOf, setExtrasOf] = useState<{ key: string; list: Extra[] }>({ key: "", list: [] });
  const extras = extrasOf.key === pickerKey ? extrasOf.list : [];
  const setExtras = (list: Extra[]) => setExtrasOf({ key: pickerKey, list });

  /** Lo que ya está en la bóveda, con la regla de `src/lib/duplicates.ts`. */
  const owns = (c: { name: string; externalId: string; attributes: Record<string, string> }) =>
    Boolean(findDuplicate({ type, name: c.name, externalId: c.externalId, attributes: c.attributes }, items));
  const twin = name.trim()
    ? findDuplicate({ type, name: name.trim(), externalId: external?.id ?? null, attributes: attrs }, items, item?.id)
    : null;
  // Lo escrito en el buscador de catálogo vive acá y no en el buscador: al cambiar de tipo, el
  // buscador se rearma y vuelve a buscar lo mismo en el catálogo del tipo nuevo.
  const [lookup, setLookup] = useState(item?.name ?? "");

  /** Después de "Agregar y cargar otro": queda el lugar, el tipo y el formato; lo demás se limpia. */
  function resetForNext() {
    setName("");
    setLookup("");
    setDescription("");
    setBrand("");
    setModel("");
    setAttrs(attrs.format ? { format: attrs.format } : {});
    setCover(null);
    setExternal(null);
    setRound((r) => r + 1);
  }

  /** Se desmarcó todo en el buscador: lo que había traído sale del formulario. */
  function unpick() {
    setName("");
    setDescription("");
    setAttrs(attrs.format ? { format: attrs.format } : {});
    setCover(null);
    setExternal(null);
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const again = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "again";
    const input: ItemInput = {
      type,
      stickerId: sticker.id || null,
      name,
      description,
      brand: def.brandModel ? brand : null,
      model: def.brandModel ? model : null,
      shelfId,
      attributes: attrs,
      coverSource: cover?.source ?? null,
      coverRef: cover?.ref ?? null,
      externalSource: (external?.source as ItemInput["externalSource"]) ?? null,
      externalId: external?.id ?? null,
    };
    // Se guarda en la cola y se ve al instante; el server lo confirma cuando hay señal.
    if (item) {
      if (!mutate({ kind: "updateItem", id: item.id, input, locale })) return;
      toast.success(t.toast.saved);
      return onDone();
    }
    if (!mutate({ kind: "createItem", id: crypto.randomUUID(), input })) return;
    // Lo que se marcó además: cada uno es un objeto propio, en el mismo lugar y con el mismo sticker.
    let added = 1;
    for (const x of extras) {
      const extraInput: ItemInput = {
        ...input,
        name: x.name,
        description: x.sameWork ? description : (x.overview ?? ""),
        attributes: x.sameWork ? { ...attrs, ...x.attributes } : { ...(attrs.format ? { format: attrs.format } : {}), ...x.attributes },
        coverSource: x.cover?.source ?? null,
        coverRef: x.cover?.ref ?? null,
        externalSource: x.external.source,
        externalId: x.external.id,
      };
      if (mutate({ kind: "createItem", id: crypto.randomUUID(), input: extraInput })) added++;
    }
    if (added > 1) toast.success(t.form.addedMany(added));
    // El número para el lomo llega con la confirmación del server (`VaultStore`); sin señal, se avisa
    // que quedó acá.
    else if (!navigator.onLine) toast.success(t.offline.savedHere(name.trim()));
    if (again) resetForNext();
    else onDone();
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {def.tmdb && (
        <TmdbPicker
          key={pickerKey}
          kind={def.tmdb}
          enabled={tmdbEnabled}
          query={lookup}
          onQueryChange={setLookup}
          searchOnMount={round > 0 || type !== initialType}
          onPick={(pick) => {
            setName(pick.name);
            setAttrs((a) => ({ ...a, ...pick.attributes }));
            if (pick.overview && !description.trim()) setDescription(pick.overview);
            setCover(pick.posterPath ? { source: "tmdb", ref: pick.posterPath } : null);
            setExternal({ source: "tmdb", id: pick.externalId });
            placeLikeSiblings(pick.externalId, pick.sagaId);
          }}
          onExtras={setExtras}
          owns={owns}
        />
      )}
      {def.catalog && (
        <CatalogPicker
          key={pickerKey}
          catalog={def.catalog}
          query={lookup}
          onQueryChange={setLookup}
          searchOnMount={round > 0 || type !== initialType}
          onPick={(r) => {
            setName(r.title);
            // Lo que trae el catálogo pisa lo que estaba; el formato elegido queda.
            setAttrs((a) => {
              // El formato elegido queda si vale para este tipo (el form arranca en DVD, que no es
              // un formato de música); si no, el primero de la lista (CD para un disco).
              const options = def.fields.find((f) => f.key === "format")?.options;
              const format = options ? (a.format && options.includes(a.format) ? a.format : options[0]) : undefined;
              return { ...(format ? { format } : {}), ...r.attributes };
            });
            setCover(r.cover);
            setExternal({ source: r.catalog, id: r.externalId });
            placeLikeSiblings(r.externalId);
          }}
          onUnpick={unpick}
          onExtras={setExtras}
          owns={owns}
        />
      )}

      <div className="grid gap-5 sm:grid-cols-[9.5rem_1fr]">
        <div className="mx-auto w-32 sm:mx-0 sm:w-auto">
          <Cover type={type} stickerColor={sticker.color} name={name || t.types[type as ItemType].label} coverSource={cover?.source} coverRef={cover?.ref} />
          <label
            className={cn(
              "mt-2 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring",
              uploading && "pointer-events-none opacity-60",
            )}
          >
            {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <ImageUp className="size-3.5" />}
            {uploading ? t.form.uploading : cover ? t.form.replaceCover : t.form.uploadCover}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/*"
              className="sr-only"
              disabled={uploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void uploadCover(file);
              }}
            />
          </label>
          {cover && (
            <button
              type="button"
              onClick={() => setCover(null)}
              className="mt-1 w-full text-center text-xs text-muted-foreground hover:text-foreground"
            >
              {t.form.removeCover}
            </button>
          )}
        </div>

        <div className="grid content-start gap-3.5">
          {/* El estante no se elige: lo nuevo va al último estante con lugar del mueble. */}
          <div className="grid grid-cols-2 gap-3">
            <Field label={t.form.sticker} htmlFor="f-type">
              <NativeSelect id="f-type" value={sticker.id} onChange={(e) => setStickerId(e.target.value)}>
                {stickers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {stickerName(s)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={t.form.where} htmlFor="f-shelf">
              <NativeSelect
                id="f-shelf"
                value={shelfId ?? ""}
                onChange={(e) => {
                  setShelfId(e.target.value || null);
                  setPlaceTouched(true);
                }}
              >
                <option value="">{t.where.unplaced}</option>
                {shelves.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>

          <Field label={t.form.name} htmlFor="f-name">
            <Input id="f-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} required />
          </Field>

          {(def.fields.length > 0 || def.brandModel) && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {def.brandModel && (
                <>
                  <Field label={t.panel.brand} htmlFor="f-brand">
                    <Input id="f-brand" value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={120} />
                  </Field>
                  <Field label={t.panel.model} htmlFor="f-model">
                    <Input id="f-model" value={model} onChange={(e) => setModel(e.target.value)} maxLength={120} />
                  </Field>
                </>
              )}
              {def.fields.map((f) => (
                <Field key={f.key} label={t.fields[f.key]} htmlFor={`f-${f.key}`}>
                  {f.kind === "select" ? (
                    <NativeSelect id={`f-${f.key}`} value={attrs[f.key] ?? ""} onChange={(e) => setAttr(f.key, e.target.value)}>
                      <option value="">—</option>
                      {f.options?.map((o) => (
                        <option key={o} value={o}>
                          {t.options[o] ?? o}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : (
                    <Input
                      id={`f-${f.key}`}
                      value={attrs[f.key] ?? ""}
                      onChange={(e) => setAttr(f.key, e.target.value)}
                      inputMode={f.kind === "number" ? "numeric" : undefined}
                      pattern={f.kind === "number" ? "\\d*" : undefined}
                      placeholder={f.placeholder ? (t.placeholders[f.placeholder as keyof typeof t.placeholders] ?? f.placeholder) : undefined}
                      maxLength={200}
                    />
                  )}
                </Field>
              ))}
            </div>
          )}

          <Field label={t.form.description} htmlFor="f-desc">
            <Textarea id="f-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={2000} />
          </Field>
        </div>
      </div>

      {twin && (
        <p role="alert" className="rounded-lg border border-marker-red/40 bg-marker-red/10 px-3 py-2 text-sm text-marker-red">
          {t.form.alreadyHave(twin.name, inventoryLabel(twin.inventoryNumber, t))}
        </p>
      )}
      {extras.length > 0 && !editing && (
        <p className="text-sm text-muted-foreground">{t.form.alsoAdding(extras.map((x) => (x.attributes.season && x.sameWork ? `${x.name} ${t.seasonShort(x.attributes.season)}` : x.name)).join(", "))}</p>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t.common.cancel}
        </Button>
        {!editing && (
          <Button type="submit" name="intent" value="again" variant="outline" disabled={!name.trim() || Boolean(twin)}>
            {t.form.addAnother}
          </Button>
        )}
        <Button type="submit" name="intent" value="done" disabled={!name.trim() || Boolean(twin)} className="sm:min-w-28">
          {editing ? t.common.save : extras.length ? t.form.addCount(extras.length + 1) : t.form.add}
        </Button>
      </div>
    </form>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={htmlFor} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}

interface Pick {
  name: string;
  attributes: Record<string, string>;
  overview: string | null;
  posterPath: string | null;
  externalId: string;
  /** La saga de TMDB de una película, cuando ya se sabe. */
  sagaId?: string;
}

/**
 * Lo que se carga además del objeto del formulario, en el mismo "Agregar": otras temporadas de la
 * serie, otras películas de la saga, otros libros o discos elegidos en los resultados.
 */
export interface Extra {
  key: string;
  name: string;
  attributes: Record<string, string>;
  overview: string | null;
  cover: CoverRef | null;
  external: { source: "tmdb" | "openlibrary" | "musicbrainz"; id: string };
  /**
   * Otra temporada de la misma serie: hereda lo que se cargó en el formulario (formato, género,
   * sinopsis) y sólo cambia la temporada, el año y la tapa.
   */
  sameWork?: boolean;
}

/** Si ya está en la bóveda (la misma regla que al guardar: `src/lib/duplicates.ts`). */
type Owns = (candidate: { name: string; externalId: string; attributes: Record<string, string> }) => boolean;

function OwnedMark() {
  const { t } = useI18n();
  return (
    <span className="absolute top-1.5 left-1.5 flex items-center gap-0.5 rounded bg-marker px-1 py-0.5 text-[10px] font-semibold text-on-marker">
      <Check className="size-3" strokeWidth={3} />
      {t.form.owned}
    </span>
  );
}

function SelectedMark() {
  return (
    <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground shadow">
      <Check className="size-3.5" strokeWidth={3} />
    </span>
  );
}

/**
 * Buscar el título en TMDB y traer nombre, año, tapa y sinopsis. En una serie, después de elegirla
 * se eligen las temporadas (una o varias): cada temporada tiene su propia tapa, que es la del DVD.
 * En una película de una saga, se pueden marcar también las otras películas de la saga.
 */
function TmdbPicker({
  kind,
  enabled,
  query,
  onQueryChange,
  searchOnMount,
  onPick,
  onExtras,
  owns,
}: {
  kind: "movie" | "tv";
  enabled: boolean;
  query: string;
  onQueryChange: (q: string) => void;
  searchOnMount: boolean;
  onPick: (pick: Pick) => void;
  onExtras: (extras: Extra[]) => void;
  owns: Owns;
}) {
  const { t } = useI18n();
  const paged = usePagedResults(
    (q, offset) => searchTmdbAction(kind, q, offset),
    (r) => String(r.id),
    (error) => toast.error(error || t.offline.search),
  );
  const results = paged.results;
  const [show, setShow] = useState<TmdbResult | null>(null);
  const [seasons, setSeasons] = useState<TmdbSeason[] | null>(null);
  const [selectedSeasons, setSelectedSeasons] = useState<number[]>([]);
  const [showGenre, setShowGenre] = useState<string | null>(null);
  const [loadingSeasons, startSeasons] = useTransition();
  const [saga, setSaga] = useState<{ name: string; movies: SagaMovie[] } | null>(null);
  const [selectedMovies, setSelectedMovies] = useState<string[]>([]);
  // Lo mismo en refs, para cuando llega la dirección y el género de una película marcada.
  const marked = useRef<string[]>([]);
  const movieDetails = useRef<Record<string, Record<string, string>>>({});
  const live = useLiveSearch(
    (q) => searchTmdbAction(kind, q).then((res) => ({ q, res })),
    ({ q, res }) => {
      if (!res.ok) return void toast.error(res.error);
      paged.show(q, res.data);
      setShow(null);
      setSeasons(null);
    },
    { initialQuery: searchOnMount && enabled ? query : "" },
  );

  if (!enabled) {
    return (
      <p className="rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
        {t.form.tmdbOff}
      </p>
    );
  }

  function seasonPick(r: TmdbResult, s: TmdbSeason | undefined, genre: string | null): Pick {
    return {
      name: r.title,
      attributes: { ...(s ? { season: String(s.seasonNumber), ...(s.year ? { year: s.year } : {}) } : {}), ...(genre ? { genre } : {}) },
      overview: r.overview,
      posterPath: s?.posterPath ?? r.posterPath,
      externalId: `tv:${r.id}`,
    };
  }

  function choose(r: TmdbResult) {
    setSelectedSeasons([]);
    setSelectedMovies([]);
    marked.current = [];
    setSaga(null);
    onExtras([]);
    if (kind === "movie") {
      setShow(r);
      const base: Pick = {
        name: r.title,
        attributes: r.year ? { year: r.year } : {},
        overview: r.overview,
        posterPath: r.posterPath,
        externalId: `movie:${r.id}`,
      };
      onPick(base);
      // Dirección, géneros y saga vienen en otra llamada; si falla, queda lo demás.
      void movieDetailsAction(r.id).then((res) => {
        if (!res.ok) return;
        const extra: Record<string, string> = {};
        if (res.data.director) extra.director = res.data.director;
        if (res.data.genre) extra.genre = res.data.genre;
        onPick({ ...base, attributes: { ...base.attributes, ...extra }, sagaId: res.data.sagaId ?? undefined });
        if (res.data.sagaId) {
          void sagaMoviesAction(Number(res.data.sagaId)).then((s) => {
            if (s.ok && s.data.movies.length > 1) setSaga(s.data);
          });
        }
      });
      paged.clear();
      return;
    }
    setShow(r);
    onPick(seasonPick(r, undefined, null));
    startSeasons(async () => {
      const res = await tvSeasonsAction(r.id);
      if (!res.ok) return void toast.error(res.error);
      setSeasons(res.data.seasons);
      setShowGenre(res.data.genre);
      if (res.data.genre) onPick(seasonPick(r, undefined, res.data.genre));
    });
  }

  /** Marcar o desmarcar una temporada: la primera marcada va al formulario, el resto se suma. */
  function toggleSeason(s: TmdbSeason) {
    if (!show || !seasons) return;
    const next = (selectedSeasons.includes(s.seasonNumber) ? selectedSeasons.filter((n) => n !== s.seasonNumber) : [...selectedSeasons, s.seasonNumber]).sort((a, b) => a - b);
    setSelectedSeasons(next);
    const chosen = next.map((n) => seasons.find((x) => x.seasonNumber === n)!);
    onPick(seasonPick(show, chosen[0], showGenre));
    onExtras(
      chosen.slice(1).map((x) => {
        const p = seasonPick(show, x, showGenre);
        return {
          key: `${p.externalId}#${x.seasonNumber}`,
          name: p.name,
          attributes: p.attributes,
          overview: p.overview,
          cover: p.posterPath ? { source: "tmdb", ref: p.posterPath } : null,
          external: { source: "tmdb", id: p.externalId },
          sameWork: true,
        };
      }),
    );
  }

  function sagaExtras(ids: string[]): Extra[] {
    return ids.flatMap((id) => {
      const m = saga?.movies.find((x) => x.externalId === id);
      if (!m) return [];
      return [
        {
          key: id,
          name: m.title,
          attributes: { ...(m.year ? { year: m.year } : {}), ...movieDetails.current[id] },
          overview: m.overview,
          cover: m.posterPath ? { source: "tmdb", ref: m.posterPath } : null,
          external: { source: "tmdb" as const, id },
        },
      ];
    });
  }

  function toggleMovie(m: SagaMovie) {
    const next = selectedMovies.includes(m.externalId) ? selectedMovies.filter((id) => id !== m.externalId) : [...selectedMovies, m.externalId];
    setSelectedMovies(next);
    marked.current = next;
    onExtras(sagaExtras(next));
    if (!next.includes(m.externalId) || movieDetails.current[m.externalId]) return;
    // Dirección y género llegan en otra llamada; si falla, se carga sin eso.
    void movieDetailsAction(Number(m.externalId.slice("movie:".length))).then((res) => {
      if (!res.ok) return;
      const extra: Record<string, string> = {};
      if (res.data.director) extra.director = res.data.director;
      if (res.data.genre) extra.genre = res.data.genre;
      movieDetails.current[m.externalId] = extra;
      if (marked.current.includes(m.externalId)) onExtras(sagaExtras(marked.current));
    });
  }

  const otherMovies = saga?.movies.filter((m) => m.externalId !== (show ? `movie:${show.id}` : "")) ?? [];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-xl border bg-background/40 p-3">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => {
              onQueryChange(e.target.value);
              live.schedule(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              live.now(query);
            }}
            placeholder={kind === "movie" ? t.form.tmdbMovie : t.form.tmdbTv}
            className="pr-8 pl-8"
            aria-label={t.form.tmdbAria}
          />
          {(live.searching || loadingSeasons) && (
            <Loader2 className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          )}
        </div>
      </div>

      {live.failed && <p className="text-xs text-muted-foreground">{t.offline.search}</p>}

      {results && (
        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
            <span>{results.length ? t.form.pick : t.form.nothingFound}</span>
            <button type="button" onClick={paged.clear} aria-label={t.form.closeResults} className="hover:text-foreground">
              <X className="size-4" />
            </button>
          </div>
          {results.length > 0 && (
            <ul className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto pr-1 sm:grid-cols-6">
              {results.map((r) => {
                // Una película que ya está no se elige; una serie sí (se le suman temporadas).
                const have = kind === "movie" && owns({ name: r.title, externalId: `movie:${r.id}`, attributes: {} });
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => choose(r)}
                      disabled={have}
                      className={cn(
                        "relative w-full rounded-md p-1 text-left transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:bg-transparent",
                        show?.id === r.id && "bg-accent ring-1 ring-primary",
                      )}
                    >
                      <Cover type={kind === "movie" ? "movie" : "series"} name={r.title} coverSource="tmdb" coverRef={r.posterPath} size="sm" />
                      {have && <OwnedMark />}
                      <p className="mt-1 line-clamp-2 text-[11px] leading-tight">{r.title}</p>
                      {r.year && <p className="text-[11px] text-muted-foreground">{r.year}</p>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <MoreResults paged={paged} />
        </div>
      )}

      {kind === "tv" && show && seasons && (
        <div>
          <p className="mb-1.5 text-xs text-muted-foreground">{t.form.whichSeason(show.title)}</p>
          <ul className="flex gap-2 overflow-x-auto pb-1">
            {seasons.map((s) => {
              const have = owns({ name: show.title, externalId: `tv:${show.id}`, attributes: { season: String(s.seasonNumber) } });
              const on = selectedSeasons.includes(s.seasonNumber);
              return (
                <li key={s.seasonNumber} className="w-20 shrink-0">
                  <button
                    type="button"
                    onClick={() => toggleSeason(s)}
                    disabled={have}
                    aria-pressed={on}
                    className={cn(
                      "relative w-full rounded-md p-1 text-left transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:bg-transparent",
                      on && "bg-accent ring-1 ring-primary",
                    )}
                  >
                    <Cover type="series" name={s.name} coverSource="tmdb" coverRef={s.posterPath ?? show.posterPath} size="sm" />
                    {have ? <OwnedMark /> : on && <SelectedMark />}
                    <p className="mt-1 truncate text-[11px]">{t.form.seasonChip(s.seasonNumber)}</p>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {kind === "movie" && saga && otherMovies.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs text-muted-foreground">{t.form.sagaOthers(saga.name)}</p>
          <ul className="flex gap-2 overflow-x-auto pb-1">
            {otherMovies.map((m) => {
              const have = owns({ name: m.title, externalId: m.externalId, attributes: {} });
              const on = selectedMovies.includes(m.externalId);
              return (
                <li key={m.externalId} className="w-20 shrink-0">
                  <button
                    type="button"
                    onClick={() => toggleMovie(m)}
                    disabled={have}
                    aria-pressed={on}
                    className={cn(
                      "relative w-full rounded-md p-1 text-left transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:bg-transparent",
                      on && "bg-accent ring-1 ring-primary",
                    )}
                  >
                    <Cover type="movie" name={m.title} coverSource="tmdb" coverRef={m.posterPath} size="sm" />
                    {have ? <OwnedMark /> : on && <SelectedMark />}
                    <p className="mt-1 line-clamp-2 text-[11px] leading-tight">{m.title}</p>
                    {m.year && <p className="text-[11px] text-muted-foreground">{m.year}</p>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * Buscar un libro en Open Library o un disco en MusicBrainz: trae título, autor o artista, año y
 * tapa (la tapa de los discos la sirve Cover Art Archive y a veces no existe: se ve la genérica).
 * Se pueden marcar varios, también de búsquedas distintas: el primero va al formulario y los demás
 * se suman al agregar.
 */
function CatalogPicker({
  catalog,
  query,
  onQueryChange,
  searchOnMount,
  onPick,
  onUnpick,
  onExtras,
  owns,
}: {
  catalog: "books" | "albums";
  query: string;
  onQueryChange: (q: string) => void;
  searchOnMount: boolean;
  onPick: (r: CatalogResult & { catalog: "openlibrary" | "musicbrainz" }) => void;
  /** Se desmarcó todo: el formulario vuelve a quedar vacío. */
  onUnpick: () => void;
  onExtras: (extras: Extra[]) => void;
  owns: Owns;
}) {
  const [selected, setSelected] = useState<CatalogResult[]>([]);
  const books = catalog === "books";
  const source = books ? "openlibrary" : "musicbrainz";
  const { t } = useI18n();
  const paged = usePagedResults(
    (q, offset) => searchCatalogAction(catalog, q, offset),
    (r) => r.externalId,
    (error) => toast.error(error || t.offline.search),
  );
  const results = paged.results;
  // MusicBrainz acepta un pedido por segundo: con discos se espera más a que se deje de tipear.
  const live = useLiveSearch(
    (q) => searchCatalogAction(catalog, q).then((res) => ({ q, res })),
    ({ q, res }) => {
      if (!res.ok) return void toast.error(res.error);
      paged.show(q, res.data);
    },
    { delay: books ? 350 : 700, initialQuery: searchOnMount ? query : "" },
  );

  function toggle(r: CatalogResult) {
    const on = selected.some((s) => s.externalId === r.externalId);
    const next = on ? selected.filter((s) => s.externalId !== r.externalId) : [...selected, r];
    setSelected(next);
    if (!next.length) onUnpick();
    else if (next[0].externalId !== selected[0]?.externalId) onPick({ ...next[0], catalog: source });
    onExtras(
      next.slice(1).map((s) => ({
        key: s.externalId,
        name: s.title,
        attributes: s.attributes,
        overview: null,
        cover: s.cover,
        external: { source, id: s.externalId },
      })),
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-xl border bg-background/40 p-3">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => {
              onQueryChange(e.target.value);
              live.schedule(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              live.now(query);
            }}
            placeholder={books ? t.form.booksPlaceholder : t.form.albumsPlaceholder}
            className="pr-8 pl-8"
            aria-label={books ? t.form.booksAria : t.form.albumsAria}
          />
          {live.searching && (
            <Loader2 className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          )}
        </div>
      </div>

      {live.failed && <p className="text-xs text-muted-foreground">{t.offline.search}</p>}

      {results && (
        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs text-muted-foreground">
            <span>{results.length ? t.form.pickMany : t.form.nothingFound}</span>
            <button type="button" onClick={paged.clear} aria-label={t.form.closeResults} className="hover:text-foreground">
              <X className="size-4" />
            </button>
          </div>
          {results.length > 0 && (
            <ul className="grid max-h-72 grid-cols-3 gap-2 overflow-y-auto pr-1 sm:grid-cols-6">
              {results.map((r) => {
                const have = owns({ name: r.title, externalId: r.externalId, attributes: {} });
                const on = selected.some((s) => s.externalId === r.externalId);
                return (
                  <li key={r.externalId}>
                    <button
                      type="button"
                      onClick={() => toggle(r)}
                      disabled={have}
                      aria-pressed={on}
                      className={cn(
                        "relative w-full rounded-md p-1 text-left transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:bg-transparent",
                        on && "bg-accent ring-1 ring-primary",
                      )}
                    >
                      <Cover type={books ? "book" : "music"} name={r.title} coverSource={r.cover?.source} coverRef={r.cover?.ref} size="sm" />
                      {have ? <OwnedMark /> : on && <SelectedMark />}
                      <p className="mt-1 line-clamp-2 text-[11px] leading-tight font-medium">{r.title}</p>
                      <p className="truncate text-[11px] text-muted-foreground">{[r.by, r.year].filter(Boolean).join(" · ")}</p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <MoreResults paged={paged} />
        </div>
      )}
    </div>
  );
}

/** "Ver más": la tanda siguiente de la misma búsqueda, abajo de lo que ya se ve. */
function MoreResults({ paged }: { paged: { hasMore: boolean; loadingMore: boolean; more: () => void } }) {
  const { t } = useI18n();
  if (!paged.hasMore) return null;
  return (
    <Button type="button" variant="outline" size="sm" onClick={paged.more} disabled={paged.loadingMore} className="mt-2 w-full">
      {paged.loadingMore && <Loader2 className="animate-spin" />}
      {t.form.moreResults}
    </Button>
  );
}
