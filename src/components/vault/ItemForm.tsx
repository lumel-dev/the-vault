"use client";

import { Check, ImageUp, Loader2, Search } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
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
import { movieDetailsAction, sagaMoviesAction, searchTmdbAction, searchTmdbPeopleAction, tvSeasonsAction } from "@/lib/actions/tmdb";
import type { CatalogResult } from "@/lib/catalogs";
import { displayFields, typeDef, type ItemType } from "@/lib/item-types";
import type { VaultItem, VaultShelf } from "@/lib/queries";
import type { PersonWork, SagaMovie, TmdbResult, TmdbSeason } from "@/lib/tmdb";
import { inventoryLabel } from "@/lib/containers";
import type { ActionResult } from "@/lib/action-result";
import type { ResultsPage } from "@/lib/results-page";
import { TypeIcon } from "./TypeIcon";
import { findDuplicate } from "@/lib/duplicates";
import { shelfForSticker } from "@/lib/stickers";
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
  /**
   * El estante abierto en la sidebar (`undefined` = "Toda la casa": ahí el lugar lo decide el
   * nombre del sticker; `null` = "Sin ubicar", que gana sobre el sticker).
   */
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

/** De dónde salió el lugar: manda sobre los que vienen después (mano > hermanos > sidebar > sticker). */
type PlaceFrom = "manual" | "siblings" | "sidebar" | "sticker" | "none";

export function ItemForm({ item, defaultStickerId, defaultShelfId, items = [], shelves, tmdbEnabled, onDone, onCancel }: Props) {
  const editing = Boolean(item);
  const { stickers, of: stickerOf, label: stickerName } = useStickers();
  // El sticker manda: el tipo (catálogo, campos, forma) es su `base`.
  const [stickerId, setStickerId] = useState<string>(
    () => (item ? stickerOf(item).id : defaultStickerId) || (stickers.find((s) => s.base === "movie") ?? stickers[0])?.id || "",
  );
  const sticker = stickers.find((s) => s.id === stickerId) ?? stickerOf(item ?? { stickerId: null, type: "movie" });
  const type = sticker.base;
  const [name, setName] = useState(item?.name ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [brand, setBrand] = useState(item?.brand ?? "");
  const [model, setModel] = useState(item?.model ?? "");
  // El lugar arranca en el estante de la sidebar si hay uno elegido ("Sin ubicar" incluido); en
  // "Toda la casa", en el estante que se llama como el sticker; si no, Sin ubicar.
  const [shelfId, setShelfId] = useState<string | null>(() => {
    if (item) return item.shelfId;
    if (defaultShelfId !== undefined) return defaultShelfId;
    return shelfForSticker(sticker, shelves)?.id ?? null;
  });
  const [placeFrom, setPlaceFrom] = useState<PlaceFrom>(() => {
    if (item) return "manual";
    if (defaultShelfId !== undefined) return "sidebar";
    return shelfForSticker(sticker, shelves) ? "sticker" : "none";
  });

  /**
   * Cambiar el sticker recalcula el lugar sólo si salió del sticker o quedó en nada: lo elegido a
   * mano, el de la sidebar y el de los hermanos no se pisan.
   */
  function pickSticker(id: string) {
    setStickerId(id);
    const next = stickers.find((s) => s.id === id);
    if (!next || editing || (placeFrom !== "sticker" && placeFrom !== "none")) return;
    const match = shelfForSticker(next, shelves);
    setShelfId(match?.id ?? null);
    setPlaceFrom(match ? "sticker" : "none");
  }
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
  function placeLikeSiblings(externalId: string, sagaId: string | undefined, forType: string) {
    if (editing || placeFrom === "manual") return;
    const siblings = items.filter((i) => i.externalId === externalId || (sagaId && i.type === "movie" && i.externalId && sagas.movies[i.externalId] === sagaId));
    if (!siblings.length) return;
    const season = (i: VaultItem) => Number(i.attributes.season) || 0;
    const last = siblings.reduce((a, b) => (season(b) > season(a) ? b : a));
    setShelfId(last.shelfId);
    setPlaceFrom("siblings");
    // Y con el mismo sticker (si es del mismo tipo: "Anime" en vez de "Series").
    const theirs = stickerOf(last);
    if (theirs.id && theirs.base === forType) setStickerId(theirs.id);
  }

  function setAttr(key: string, value: string) {
    setAttrs((a) => ({ ...a, [key]: value }));
  }

  const [round, setRound] = useState(0);
  const pickerKey = String(round);
  // Lo que se suma al agregar (otras temporadas, películas de la saga, libros). Es del buscador que
  // lo eligió: si el buscador se rearma ("cargar otro"), deja de valer.
  const [extrasOf, setExtrasOf] = useState<{ key: string; list: Extra[] }>({ key: "", list: [] });
  const extras = extrasOf.key === pickerKey ? extrasOf.list : [];
  const setExtras = (list: Extra[]) => setExtrasOf({ key: pickerKey, list });

  /** Lo que ya está en la bóveda, con la regla de `src/lib/duplicates.ts`. */
  const owns = (forType: ItemType, c: { name: string; externalId: string; attributes: Record<string, string> }) =>
    Boolean(findDuplicate({ type: forType, name: c.name, externalId: c.externalId, attributes: c.attributes }, items));
  const twin = name.trim()
    ? findDuplicate({ type, name: name.trim(), externalId: external?.id ?? null, attributes: attrs }, items, item?.id)
    : null;
  // Lo escrito en el buscador vive acá: "Agregar y cargar otro" lo limpia.
  const [lookup, setLookup] = useState(item?.name ?? "");

  /** El formato que queda al cambiar de tipo: el elegido si vale para el nuevo, si no el primero. */
  function formatFor(forType: ItemType, current: string | undefined): Record<string, string> {
    const options = typeDef(forType).fields.find((f) => f.key === "format")?.options;
    if (!options) return {};
    return { format: current && options.includes(current) ? current : options[0] };
  }

  /**
   * Lo elegido en el buscador completa el formulario, y su tipo manda: el sticker pasa al de ese
   * tipo (salvo que el elegido ya sea de ese tipo, como "Anime" para una serie).
   */
  function choose(c: Chosen) {
    const changed = c.type !== type;
    if (changed) pickSticker(stickers.find((s) => s.base === c.type)?.id ?? stickerId);
    setName(c.name);
    setAttrs((a) => (changed || c.replace ? { ...formatFor(c.type, a.format), ...c.attributes } : { ...a, ...c.attributes }));
    if (c.overview && (changed || !description.trim())) setDescription(c.overview);
    setCover(c.cover);
    setExternal(c.external);
    placeLikeSiblings(c.external.id, c.sagaId, c.type);
  }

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

  /**
   * Lo tipeado en el buscador va también al nombre mientras no se haya elegido nada del catálogo
   * ni escrito otro nombre a mano: si no está en ningún catálogo, no hay que tipearlo dos veces.
   */
  function search(q: string) {
    if (!editing && !external && name === lookup) setName(q);
    setLookup(q);
  }

  /** Se desmarcó todo en el buscador: lo que había traído sale del formulario (queda lo tipeado). */
  function unpick() {
    setName(editing ? "" : lookup);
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
      <CatalogSearch
        key={round}
        tmdbEnabled={tmdbEnabled}
        currentType={type as ItemType}
        query={lookup}
        onQueryChange={search}
        // Los grupos se montan cuando ya hay algo escrito: lo buscan al montarse, salvo que sea el
        // nombre con el que se abrió para editar. Si no, un título pegado de una vez no se buscaba.
        searchOnMount={round > 0 || lookup !== (item?.name ?? "")}
        onPick={choose}
        onUnpick={unpick}
        onExtras={setExtras}
        owns={owns}
      />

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
          {/* El lugar arranca en el estante de la sidebar o en el que se llama como el sticker. */}
          <div className="grid grid-cols-2 gap-3">
            <Field label={t.form.sticker} htmlFor="f-type">
              <NativeSelect id="f-type" value={sticker.id} onChange={(e) => pickSticker(e.target.value)}>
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
                  setPlaceFrom("manual");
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
              {displayFields(type).map((f) => (
                <Field key={f.key} label={t.fields[f.key]} htmlFor={`f-${f.key}`} className={f.wide ? "col-span-full" : undefined}>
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

function Field({ label, htmlFor, children, className }: { label: string; htmlFor: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={htmlFor} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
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
type Owns = (type: ItemType, candidate: { name: string; externalId: string; attributes: Record<string, string> }) => boolean;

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

/** Lo que se eligió en el buscador, ya con el tipo que le corresponde. */
export interface Chosen {
  type: ItemType;
  name: string;
  attributes: Record<string, string>;
  overview: string | null;
  cover: CoverRef | null;
  external: { source: "tmdb" | "openlibrary" | "musicbrainz"; id: string };
  sagaId?: string;
  /** Lo que trae pisa los atributos que había (libros y discos); si no, se suma (TMDB llega en dos pasos). */
  replace?: boolean;
}

type GroupKind = "movie" | "tv" | "people" | "books" | "albums";

// "people" mezcla películas y series: cada resultado lleva su tipo (`Tile.type`).
const GROUP_TYPE: Record<GroupKind, ItemType> = { movie: "movie", tv: "series", people: "movie", books: "book", albums: "music" };

/** Un resultado de cualquier catálogo, como lo dibuja el buscador. */
interface Tile {
  key: string;
  title: string;
  subtitle: string | null;
  cover: CoverRef | null;
  /** Para la tapa genérica, si no es el tipo del grupo. */
  type?: ItemType;
}

function tmdbTile(kind: "movie" | "tv", r: TmdbResult): Tile {
  return { key: `${kind}:${r.id}`, title: r.title, subtitle: r.year, cover: r.posterPath ? { source: "tmdb", ref: r.posterPath } : null, type: GROUP_TYPE[kind] };
}

function catalogTile(r: CatalogResult): Tile {
  return { key: r.externalId, title: r.title, subtitle: [r.by, r.year].filter(Boolean).join(" · ") || null, cover: r.cover };
}

/**
 * Una fuente del buscador (películas, series, libros o discos): busca sola, con su propia espera
 * (MusicBrainz acepta un pedido por segundo) y descartando lo que llega tarde, y tiene su "Ver más".
 * Lo que se tipea llega por `query`; Enter, por `submitted`.
 */
function ResultGroup<T>({
  kind,
  query,
  submitted,
  searchOnMount,
  fetchPage,
  keyOf,
  tile,
  isOwned,
  isOn,
  onClick,
  labelOf,
  hideEmpty = false,
}: {
  kind: GroupKind;
  query: string;
  submitted: number;
  searchOnMount: boolean;
  fetchPage: (q: string, offset: number) => Promise<ActionResult<ResultsPage<T>>>;
  keyOf: (r: T) => string;
  tile: (r: T) => Tile;
  isOwned: (r: T) => boolean;
  isOn: (r: T) => boolean;
  onClick: (r: T) => void;
  /** Un título que depende de lo encontrado ("Con Tom Hanks"). */
  labelOf?: (results: T[]) => string | null;
  /** Si no encuentra nada no se muestra (la búsqueda por persona casi nunca encuentra). */
  hideEmpty?: boolean;
}) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const paged = usePagedResults(fetchPage, keyOf, () => setFailed(true));
  const live = useLiveSearch(
    (q) => fetchPage(q, 0).then((res) => ({ q, res })),
    ({ q, res }) => {
      // Si falla, no quedan a la vista los resultados de lo buscado antes.
      if (!res.ok) return (setFailed(true), paged.clear());
      setFailed(false);
      paged.show(q, res.data);
    },
    { delay: kind === "albums" ? 700 : 350, initialQuery: searchOnMount ? query : "" },
  );

  // Lo escrito vive en el formulario; cada fuente busca cuando cambia. Es sincronizar con la red,
  // que es justo para lo que está un efecto.
  const typed = useRef(query);
  useEffect(() => {
    if (typed.current === query) return;
    typed.current = query;
    if (!query.trim()) paged.clear();
    live.schedule(query);
  }, [query, live, paged]);
  const lastSubmit = useRef(submitted);
  useEffect(() => {
    if (lastSubmit.current === submitted) return;
    lastSubmit.current = submitted;
    live.now(query);
  }, [submitted, query, live]);

  const results = paged.results;
  if (!results && !live.searching && !failed) return null;
  if (hideEmpty && !results?.length) return null;
  const label = (results && labelOf?.(results)) || t.form.group[kind];

  return (
    <section aria-label={label}>
      <h3 className="mb-1.5 flex items-center gap-2 text-xs font-semibold text-muted-foreground">
        <TypeIcon type={GROUP_TYPE[kind]} className="size-3.5" />
        {label}
        {live.searching && <Loader2 className="size-3 animate-spin" />}
        {results && !results.length && <span className="font-normal">· {t.form.nothingFound}</span>}
        {failed && <span className="font-normal">· {t.offline.search}</span>}
      </h3>
      {results && results.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {results.map((r) => {
            const tl = tile(r);
            const have = isOwned(r);
            const on = isOn(r);
            return (
              <li key={tl.key}>
                <button
                  type="button"
                  onClick={() => onClick(r)}
                  disabled={have}
                  aria-pressed={on}
                  className={cn(
                    "relative w-full rounded-md p-1 text-left transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:bg-transparent",
                    on && "bg-accent ring-1 ring-primary",
                  )}
                >
                  <Cover type={tl.type ?? GROUP_TYPE[kind]} name={tl.title} coverSource={tl.cover?.source} coverRef={tl.cover?.ref} size="sm" />
                  {have ? <OwnedMark /> : on && <SelectedMark />}
                  <p className="mt-1 line-clamp-2 text-[11px] leading-tight font-medium">{tl.title}</p>
                  {tl.subtitle && <p className="truncate text-[11px] text-muted-foreground">{tl.subtitle}</p>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {results && <MoreResults paged={paged} />}
    </section>
  );
}

/**
 * El buscador del formulario: lo que se tipea se busca en todos los catálogos a la vez (películas y
 * series en TMDB, libros en Open Library, discos en MusicBrainz) y los resultados vienen agrupados.
 * Elegir uno pone el tipo y el sticker solos. Primero va el grupo del tipo que ya está elegido.
 *
 * - Una película: trae dirección, género y su saga, para marcar también las otras de la saga.
 * - Una serie: se eligen una o varias temporadas (cada una con su tapa, la del DVD).
 * - Libros y discos: se marcan uno o varios, también de búsquedas distintas; el primero va al
 *   formulario y los demás se suman al agregar. Marcar algo de otro tipo empieza de nuevo.
 */
function CatalogSearch({
  tmdbEnabled,
  currentType,
  query,
  onQueryChange,
  searchOnMount,
  onPick,
  onUnpick,
  onExtras,
  owns,
}: {
  tmdbEnabled: boolean;
  currentType: ItemType;
  query: string;
  onQueryChange: (q: string) => void;
  searchOnMount: boolean;
  onPick: (chosen: Chosen) => void;
  onUnpick: () => void;
  onExtras: (extras: Extra[]) => void;
  owns: Owns;
}) {
  const { t } = useI18n();
  const [submitted, setSubmitted] = useState(0);
  // Después de elegir una película o una serie, los resultados se pliegan para dejar a la vista las
  // temporadas o la saga; tipear de nuevo (o "Ver resultados") los vuelve a mostrar.
  const [folded, setFolded] = useState(false);

  // Película o serie elegida.
  const [show, setShow] = useState<{ kind: "movie" | "tv"; r: TmdbResult } | null>(null);
  const [seasons, setSeasons] = useState<TmdbSeason[] | null>(null);
  const [selectedSeasons, setSelectedSeasons] = useState<number[]>([]);
  // Género, creación y elenco de la serie elegida: van en cada temporada que se marque.
  const [showInfo, setShowInfo] = useState<Record<string, string>>({});
  const [loadingSeasons, startSeasons] = useTransition();
  const [saga, setSaga] = useState<{ name: string; movies: SagaMovie[] } | null>(null);
  const [selectedMovies, setSelectedMovies] = useState<string[]>([]);
  // Lo mismo en refs, para cuando llega la dirección y el género de una película marcada.
  const marked = useRef<string[]>([]);
  const movieDetails = useRef<Record<string, Record<string, string>>>({});

  // Libros o discos marcados (de un solo catálogo a la vez).
  const [selected, setSelected] = useState<{ kind: "books" | "albums"; list: CatalogResult[] } | null>(null);

  function resetChoice() {
    setShow(null);
    setSeasons(null);
    setSelectedSeasons([]);
    setSaga(null);
    setSelectedMovies([]);
    marked.current = [];
    setSelected(null);
    onExtras([]);
  }

  function seasonPick(r: TmdbResult, s: TmdbSeason | undefined, info: Record<string, string>): Chosen {
    return {
      type: "series",
      name: r.title,
      attributes: { ...(s ? { season: String(s.seasonNumber), ...(s.year ? { year: s.year } : {}) } : {}), ...info },
      overview: r.overview,
      cover: (s?.posterPath ?? r.posterPath) ? { source: "tmdb", ref: (s?.posterPath ?? r.posterPath)! } : null,
      external: { source: "tmdb", id: `tv:${r.id}` },
    };
  }

  function chooseMovie(r: TmdbResult) {
    resetChoice();
    setShow({ kind: "movie", r });
    setFolded(true);
    const base: Chosen = {
      type: "movie",
      name: r.title,
      attributes: r.year ? { year: r.year } : {},
      overview: r.overview,
      cover: r.posterPath ? { source: "tmdb", ref: r.posterPath } : null,
      external: { source: "tmdb", id: `movie:${r.id}` },
    };
    onPick(base);
    // Dirección, géneros y saga vienen en otra llamada; si falla, queda lo demás.
    void movieDetailsAction(r.id).then((res) => {
      if (!res.ok) return;
      const extra: Record<string, string> = {};
      if (res.data.director) extra.director = res.data.director;
      if (res.data.cast) extra.cast = res.data.cast;
      if (res.data.genre) extra.genre = res.data.genre;
      onPick({ ...base, attributes: { ...base.attributes, ...extra }, sagaId: res.data.sagaId ?? undefined });
      if (res.data.sagaId) {
        void sagaMoviesAction(Number(res.data.sagaId)).then((s) => {
          if (s.ok && s.data.movies.length > 1) setSaga(s.data);
        });
      }
    });
  }

  function chooseShow(r: TmdbResult) {
    resetChoice();
    setShow({ kind: "tv", r });
    setFolded(true);
    setShowInfo({});
    onPick(seasonPick(r, undefined, {}));
    startSeasons(async () => {
      const res = await tvSeasonsAction(r.id);
      if (!res.ok) return void toast.error(res.error);
      setSeasons(res.data.seasons);
      const { genre, creator, cast } = res.data;
      const info: Record<string, string> = { ...(genre ? { genre } : {}), ...(creator ? { creator } : {}), ...(cast ? { cast } : {}) };
      setShowInfo(info);
      onPick(seasonPick(r, undefined, info));
    });
  }

  /** Marcar o desmarcar una temporada: la primera marcada va al formulario, el resto se suma. */
  function toggleSeason(s: TmdbSeason) {
    if (!show || show.kind !== "tv" || !seasons) return;
    const next = (selectedSeasons.includes(s.seasonNumber) ? selectedSeasons.filter((n) => n !== s.seasonNumber) : [...selectedSeasons, s.seasonNumber]).sort((a, b) => a - b);
    setSelectedSeasons(next);
    const chosen = next.map((n) => seasons.find((x) => x.seasonNumber === n)!);
    onPick(seasonPick(show.r, chosen[0], showInfo));
    onExtras(
      chosen.slice(1).map((x) => {
        const p = seasonPick(show.r, x, showInfo);
        return { key: `${p.external.id}#${x.seasonNumber}`, name: p.name, attributes: p.attributes, overview: p.overview, cover: p.cover, external: p.external, sameWork: true };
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
    void movieDetailsAction(Number(m.externalId.slice("movie:".length))).then((res) => {
      if (!res.ok) return;
      const extra: Record<string, string> = {};
      if (res.data.director) extra.director = res.data.director;
      if (res.data.cast) extra.cast = res.data.cast;
      if (res.data.genre) extra.genre = res.data.genre;
      movieDetails.current[m.externalId] = extra;
      if (marked.current.includes(m.externalId)) onExtras(sagaExtras(marked.current));
    });
  }

  function toggleCatalog(kind: "books" | "albums", r: CatalogResult) {
    const source = kind === "books" ? "openlibrary" : "musicbrainz";
    const type = GROUP_TYPE[kind];
    // Marcar algo de otro catálogo (o después de una película o serie) empieza de nuevo.
    const current = selected?.kind === kind ? selected.list : [];
    if (selected?.kind !== kind) resetChoice();
    const on = current.some((s) => s.externalId === r.externalId);
    const next = on ? current.filter((s) => s.externalId !== r.externalId) : [...current, r];
    setSelected(next.length ? { kind, list: next } : null);
    if (!next.length) onUnpick();
    else if (next[0].externalId !== current[0]?.externalId) {
      onPick({ type, name: next[0].title, attributes: next[0].attributes, overview: null, cover: next[0].cover, external: { source, id: next[0].externalId }, replace: true });
    }
    onExtras(next.slice(1).map((s) => ({ key: s.externalId, name: s.title, attributes: s.attributes, overview: null, cover: s.cover, external: { source, id: s.externalId } })));
  }

  const kinds: GroupKind[] = [...(tmdbEnabled ? (["movie", "tv", "people"] as const) : []), "books", "albums"];
  // El grupo del tipo elegido en el formulario va primero.
  const first = (k: GroupKind) => Number(k !== "people" && GROUP_TYPE[k] === currentType);
  const ordered = [...kinds].sort((a, b) => first(b) - first(a));
  const otherMovies = show?.kind === "movie" && saga ? saga.movies.filter((m) => m.externalId !== `movie:${show.r.id}`) : [];
  const hasQuery = Boolean(query.trim());

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-xl border bg-background/40 p-3">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => {
            onQueryChange(e.target.value);
            setFolded(false);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            setFolded(false);
            setSubmitted((n) => n + 1);
          }}
          placeholder={t.form.searchAll}
          className="pr-8 pl-8"
          aria-label={t.form.searchAllAria}
        />
        {loadingSeasons && <Loader2 className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
      </div>
      {!tmdbEnabled && <p className="text-xs text-muted-foreground">{t.form.tmdbOff}</p>}

      {hasQuery && (
        <div className={cn("grid max-h-[26rem] grid-cols-[minmax(0,1fr)] gap-4 overflow-y-auto pr-1", folded && "hidden")}>
          {ordered.map((kind) =>
            kind === "people" ? (
              <ResultGroup<PersonWork>
                key={kind}
                kind={kind}
                query={query}
                submitted={submitted}
                searchOnMount={searchOnMount}
                fetchPage={(q, offset) => searchTmdbPeopleAction(q, offset)}
                keyOf={(r) => `${r.kind}:${r.id}`}
                tile={(r) => tmdbTile(r.kind, r)}
                isOwned={(r) => r.kind === "movie" && owns("movie", { name: r.title, externalId: `movie:${r.id}`, attributes: {} })}
                isOn={(r) => show?.kind === r.kind && show.r.id === r.id}
                onClick={(r) => (r.kind === "movie" ? chooseMovie(r) : chooseShow(r))}
                labelOf={(results) => (results[0] ? t.form.groupPerson(results[0].person) : null)}
                hideEmpty
              />
            ) : kind === "movie" || kind === "tv" ? (
              <ResultGroup<TmdbResult>
                key={kind}
                kind={kind}
                query={query}
                submitted={submitted}
                searchOnMount={searchOnMount}
                fetchPage={(q, offset) => searchTmdbAction(kind, q, offset)}
                keyOf={(r) => String(r.id)}
                tile={(r) => tmdbTile(kind, r)}
                // Una película que ya está no se elige; una serie sí (se le suman temporadas).
                isOwned={(r) => kind === "movie" && owns("movie", { name: r.title, externalId: `movie:${r.id}`, attributes: {} })}
                isOn={(r) => show?.kind === kind && show.r.id === r.id}
                onClick={(r) => (kind === "movie" ? chooseMovie(r) : chooseShow(r))}
              />
            ) : (
              <ResultGroup<CatalogResult>
                key={kind}
                kind={kind}
                query={query}
                submitted={submitted}
                searchOnMount={searchOnMount}
                fetchPage={(q, offset) => searchCatalogAction(kind, q, offset)}
                keyOf={(r) => r.externalId}
                tile={catalogTile}
                isOwned={(r) => owns(GROUP_TYPE[kind], { name: r.title, externalId: r.externalId, attributes: {} })}
                isOn={(r) => selected?.kind === kind && selected.list.some((s) => s.externalId === r.externalId)}
                onClick={(r) => toggleCatalog(kind, r)}
              />
            ),
          )}
        </div>
      )}
      {hasQuery && folded && (
        <button type="button" onClick={() => setFolded(false)} className="justify-self-start text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
          {t.form.showResults}
        </button>
      )}

      {show?.kind === "tv" && seasons && (
        <div>
          <p className="mb-1.5 text-xs text-muted-foreground">{t.form.whichSeason(show.r.title)}</p>
          <ul className="flex gap-2 overflow-x-auto pb-1">
            {seasons.map((s) => {
              const have = owns("series", { name: show.r.title, externalId: `tv:${show.r.id}`, attributes: { season: String(s.seasonNumber) } });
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
                    <Cover type="series" name={s.name} coverSource="tmdb" coverRef={s.posterPath ?? show.r.posterPath} size="sm" />
                    {have ? <OwnedMark /> : on && <SelectedMark />}
                    <p className="mt-1 truncate text-[11px]">{t.form.seasonChip(s.seasonNumber)}</p>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {otherMovies.length > 0 && saga && (
        <div>
          <p className="mb-1.5 text-xs text-muted-foreground">{t.form.sagaOthers(saga.name)}</p>
          <ul className="flex gap-2 overflow-x-auto pb-1">
            {otherMovies.map((m) => {
              const have = owns("movie", { name: m.title, externalId: m.externalId, attributes: {} });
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
