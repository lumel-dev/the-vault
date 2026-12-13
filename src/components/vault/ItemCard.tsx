"use client";

import { Tooltip } from "@base-ui/react/tooltip";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Check } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { inventoryLabel } from "@/lib/containers";
import { subtitle } from "@/lib/item-types";
import type { VaultItem } from "@/lib/queries";
import { itemShape } from "@/lib/scene-layout";
import { isLight, spineColor } from "@/lib/spines";
import { useI18n } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { Cover } from "./Cover";
import { useSeries, type Progress } from "./SeriesContext";
import { Sticker } from "./Sticker";
import { useStickers } from "./StickersContext";

/** Cómo se ve la grilla: tapas grandes, tapas chicas, una lista o los lomos en un estante. */
export const DENSITIES = ["covers", "small", "list", "spines"] as const;
export type Density = (typeof DENSITIES)[number];

export function isDensity(value: unknown): value is Density {
  return typeof value === "string" && (DENSITIES as readonly string[]).includes(value);
}

function Strike() {
  return (
    <svg aria-hidden viewBox="0 0 100 150" preserveAspectRatio="none" className="absolute inset-0 size-full text-marker-red">
      <path d="M8 10 92 140M90 8 10 142" stroke="currentColor" strokeWidth="7" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/** Cómo se lee una serie o saga completa para un lector de pantalla. */
function useCompleteLabel(progress: Progress) {
  const { t } = useI18n();
  return progress.kind === "saga" ? t.series.sagaCompleteAria : t.series.completeAria;
}

const CORNER = {
  md: { box: "size-[74px]", strip: "top-[15px] -right-[30px] w-[120px] py-1 text-xs" },
  sm: { box: "size-[46px]", strip: "top-2 -right-6 w-[84px] py-0.5 text-[0.5625rem]" },
  thumb: { box: "size-[22px]", strip: "top-[3px] -right-3.5 w-11 h-[7px]" },
} as const;

/**
 * Serie o saga completa: la caja se cerró. Una tira de cinta de embalar cruza la esquina de la
 * tapa, con lo que hay escrito con fibrón ("5/5"). En la miniatura de la lista va sin texto.
 */
function ClosedCorner({ progress, size, className }: { progress: Progress; size: keyof typeof CORNER; className?: string }) {
  const { t } = useI18n();
  const label = useCompleteLabel(progress);
  const { box, strip } = CORNER[size];
  return (
    <span title={label} className={cn("pointer-events-none absolute top-0 right-0 overflow-hidden rounded-tr-[3px]", box, className)}>
      <span
        aria-hidden
        className={cn(
          "absolute rotate-45 bg-tape text-center font-marker leading-none text-tape-ink shadow-[0_1px_3px_rgb(0_0_0/35%)] [clip-path:polygon(0_4%,100%_0,100%_100%,0_96%)]",
          strip,
        )}
      >
        {size !== "thumb" && t.series.progress(progress.have, progress.total)}
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** En modo selección, el tilde que marca lo elegido: círculo de marcador con un check. */
function MarkBadge({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("pointer-events-none absolute z-10 grid place-items-center rounded-full bg-marker text-on-marker shadow", className)}>
      <Check className="size-[62%]" strokeWidth={3.5} />
    </span>
  );
}

/** En la lista: un pedazo de cinta con "5/5" escrito con fibrón. */
function ClosedTape({ progress, className }: { progress: Progress; className?: string }) {
  const { t } = useI18n();
  const label = useCompleteLabel(progress);
  return (
    <span title={label} className={cn("tape inline-block -rotate-3 px-2 pt-[3px] pb-0.5 text-xs leading-none shadow-[0_1px_2px_rgb(0_0_0/25%)]", className)}>
      <span aria-hidden>{t.series.progress(progress.have, progress.total)}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Serie o saga incompleta: cuántas temporadas o películas de las que salieron tenés ("3/5"). */
function SeasonCount({ progress, className }: { progress: Progress; className?: string }) {
  const { t } = useI18n();
  const { have, total } = progress;
  const label = progress.kind === "saga" ? t.series.sagaProgressAria(have, total) : t.series.progressAria(have, total);
  return (
    <span title={label} className={cn("shrink-0 tabular-nums", className)}>
      <span aria-hidden>{t.series.progress(have, total)}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

/**
 * La tarjeta de la grilla. Nombre y datos van al mismo tamaño: la jerarquía la dan el peso y el
 * color, así la grilla densa se lee pareja (lo que el mundo tomó del horario de bolsillo).
 */
export function ItemCardBody({
  item,
  lifted = false,
  striking = false,
  selected = false,
  marked = false,
  caption,
  small = false,
}: {
  item: VaultItem;
  lifted?: boolean;
  striking?: boolean;
  selected?: boolean;
  /** En modo selección: el tilde de la esquina. */
  marked?: boolean;
  caption?: string;
  /** Tapas chicas: el nombre en una línea y sin la línea de datos. */
  small?: boolean;
}) {
  const { t } = useI18n();
  const sticker = useStickers().of(item);
  const progress = useSeries().progressOf(item);
  // Con la grilla ordenada por género o año, la línea chica muestra eso: así se ve el agrupamiento.
  const sub = caption ?? subtitle(item.type, item.attributes, t, item.brand, item.model);
  return (
    <div className="group/card relative">
      <div className="relative">
        <Cover
          type={item.type}
          stickerColor={sticker.color}
          name={item.name}
          coverSource={item.coverSource}
          coverRef={item.coverRef}
          size={small ? "sm" : "md"}
          className={cn(
            "shadow-[0_6px_14px_-6px_rgb(28_27_25/55%)] transition duration-200 ease-out",
            lifted ? "shadow-[0_22px_40px_-12px_rgb(28_27_25/70%)]" : "group-hover/card:-translate-y-1",
            selected && "ring-3 ring-marker ring-offset-2 ring-offset-background",
          )}
        />
        {progress?.complete && (
          // Se mueve con la tapa al pasar el mouse: la cinta está pegada a la caja.
          <ClosedCorner
            progress={progress}
            size={small ? "sm" : "md"}
            className={cn("transition duration-200 ease-out", !lifted && "group-hover/card:-translate-y-1")}
          />
        )}
        {marked && <MarkBadge className={small ? "top-1 left-1 size-4" : "top-1.5 left-1.5 size-5"} />}
        {striking && <Strike />}
      </div>
      <div className={cn("grid gap-0.5 leading-snug", small ? "mt-1 text-[0.6875rem]" : "mt-2 text-[0.8125rem]", striking && "line-through decoration-marker-red decoration-2")}>
        <p className={cn("font-semibold", small ? "truncate" : "line-clamp-2")}>
          {item.name}
          {small && item.attributes.season ? ` · T${item.attributes.season}` : ""}
        </p>
        {!small && (
          <p className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
            <Sticker color={sticker.color} className="size-2.5" />
            <span className="truncate">{sub || inventoryLabel(item.inventoryNumber, t)}</span>
            {progress && !progress.complete && <SeasonCount progress={progress} className="ml-auto pl-1 font-semibold text-foreground/70" />}
          </p>
        )}
      </div>
    </div>
  );
}

/** Una fila de la lista: tapa chiquita, nombre, datos y número de inventario. */
function ItemRowBody({ item, striking, selected, marked, caption }: { item: VaultItem; striking: boolean; selected: boolean; marked?: boolean; caption?: string }) {
  const { t } = useI18n();
  const sticker = useStickers().of(item);
  const progress = useSeries().progressOf(item);
  const sub = caption ?? subtitle(item.type, item.attributes, t, item.brand, item.model);
  return (
    <div className={cn("flex items-center gap-3 rounded-md px-2 py-1.5 transition-colors hover:bg-card/70", selected && "bg-card ring-2 ring-marker")}>
      <div className="relative w-8 shrink-0">
        {item.coverSource && item.coverRef ? (
          <Cover type={item.type} stickerColor={sticker.color} name={item.name} coverSource={item.coverSource} coverRef={item.coverRef} size="sm" className="shadow-[0_3px_8px_-4px_rgb(28_27_25/55%)]" />
        ) : (
          // Sin tapa, a este tamaño el rótulo no se lee: la caja negra con su sticker alcanza.
          <div className="flex aspect-[2/3] items-start rounded-[2px] bg-[#161617] p-1 shadow-[0_3px_8px_-4px_rgb(28_27_25/55%)]">
            <Sticker color={sticker.color} className="size-2" />
          </div>
        )}
        {progress?.complete && <ClosedCorner progress={progress} size="thumb" />}
        {marked && <MarkBadge className="top-0.5 left-0.5 size-3.5" />}
        {striking && <Strike />}
      </div>
      <div className={cn("grid min-w-0 flex-1 text-sm leading-snug", striking && "line-through decoration-marker-red decoration-2")}>
        <p className="truncate font-semibold">{item.name}</p>
        <p className="flex min-w-0 items-center gap-1.5 text-[0.8125rem] text-muted-foreground">
          <Sticker color={sticker.color} className="size-2.5" />
          <span className="truncate">{sub || sticker.label}</span>
        </p>
      </div>
      {progress?.complete ? (
        <ClosedTape progress={progress} className="shrink-0" />
      ) : progress ? (
        <SeasonCount progress={progress} className="text-xs font-semibold text-foreground/70" />
      ) : null}
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{inventoryLabel(item.inventoryNumber, t)}</span>
    </div>
  );
}

/**
 * Milímetros del objeto real a píxeles de la vista de lomos. El ancho va exagerado (un DVD mide
 * 14 mm: a escala no entra el título) y el alto a escala, para que se note qué es un VHS, un libro
 * o un vinilo.
 */
const WIDTH_PX_PER_MM = 2.2;
const HEIGHT_PX_PER_MM = 0.8;

/**
 * Un lomo, como se ve en el estante: el ancho y el alto salen de las medidas reales del objeto
 * (`itemShape`), el color y el título de abajo hacia arriba, igual que en la vista 3D.
 */
function SpineBody({ item, striking, selected, marked }: { item: VaultItem; striking: boolean; selected: boolean; marked?: boolean }) {
  const { shape, dims } = itemShape(item);
  const sticker = useStickers().of(item);
  const progress = useSeries().progressOf(item);
  const { t } = useI18n();
  const parcel = shape === "parcel";
  const width = Math.min(64, Math.max(20, dims.t * 1000 * WIDTH_PX_PER_MM));
  const height = Math.min(220, Math.max(90, dims.h * 1000 * HEIGHT_PX_PER_MM));
  const bg = parcel ? "#c4935c" : spineColor(shape, item.name);
  const ink = isLight(bg) ? "#1c1b19" : "#f4f2ec";
  const label = item.type === "series" && item.attributes.season ? `${item.name}  T${item.attributes.season}` : item.name;
  return (
    <div
      className={cn(
        "relative flex flex-col items-center overflow-hidden rounded-t-[2px] pt-1.5 pb-1 shadow-[inset_-2px_0_0_rgb(0_0_0/22%),inset_1px_0_0_rgb(255_255_255/12%)] transition-transform duration-150 group-hover/spine:-translate-y-1.5",
        selected && "-translate-y-2 ring-3 ring-marker",
      )}
      style={{ width, height, background: bg, color: ink } as CSSProperties}
    >
      {marked && <MarkBadge className="top-0.5 left-0.5 size-3.5" />}
      {!parcel && <Sticker color={sticker.color} className="size-2.5 shrink-0" />}
      {progress?.complete && (
        // La cinta que cierra la caja, cruzando el lomo de lado a lado.
        <span
          title={progress.kind === "saga" ? t.series.sagaCompleteAria : t.series.completeAria}
          // El borde la separa de los lomos claros, que son casi del color de la cinta.
          className="absolute inset-x-[-2px] top-[21px] h-3.5 -rotate-[4deg] border-y border-black/25 bg-tape shadow-[0_1px_3px_rgb(0_0_0/45%)]"
        >
          <span className="sr-only">{progress.kind === "saga" ? t.series.sagaCompleteAria : t.series.completeAria}</span>
        </span>
      )}
      <span
        className={cn(
          "mt-1.5 min-h-0 flex-1 overflow-hidden text-[0.6875rem] font-bold tracking-wide text-ellipsis whitespace-nowrap uppercase [writing-mode:vertical-rl] rotate-180",
          parcel && "font-marker text-sm normal-case",
        )}
      >
        {label}
      </span>
      {striking && <Strike />}
    </div>
  );
}

const itemTooltipHandle = Tooltip.createHandle<string>();

/**
 * Tooltip compartido para todas las tarjetas de la grilla: un único portal y un único delay
 * compartido al pasar el puntero de una tarjeta a otra.
 */
export function ItemGridTooltip({ disabled = false, children }: { disabled?: boolean; children: ReactNode }) {
  return (
    <Tooltip.Provider delay={250} closeDelay={0}>
      <Tooltip.Root handle={itemTooltipHandle} disabled={disabled}>
        {({ payload }) => (
          <Tooltip.Portal>
            <Tooltip.Positioner side="top" sideOffset={6} collisionPadding={8} className="z-50">
              <Tooltip.Popup className="max-w-xs rounded-md bg-marker px-2.5 py-1.5 text-xs font-medium break-words text-on-marker shadow-md duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
                {payload}
              </Tooltip.Popup>
            </Tooltip.Positioner>
          </Tooltip.Portal>
        )}
      </Tooltip.Root>
      {children}
    </Tooltip.Provider>
  );
}

/** Lo que tienen en común todas las formas: se abre con click y se arrastra a otro contenedor. */
function SortableShell({
  item,
  onOpen,
  sortable,
  dimmed = false,
  className,
  children,
}: {
  item: VaultItem;
  onOpen: (item: VaultItem, e?: React.MouseEvent) => void;
  sortable: boolean;
  dimmed?: boolean;
  className?: string;
  children: ReactNode;
}) {
  // Con un orden por criterio (nombre, año…) no se reordena a mano, pero se sigue pudiendo
  // arrastrar a otro contenedor del riel: el objeto se arrastra; lo que no recibe es el reorden.
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: { draggable: false, droppable: !sortable },
  });
  const { t } = useI18n();
  const tooltipLabel = item.type === "series" && item.attributes.season ? `${item.name} · T${item.attributes.season}` : item.name;
  return (
    <li
      ref={setNodeRef}
      data-grid-item-id={item.id}
      data-keeps-selection=""
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn("touch-manipulation list-none", (isDragging || dimmed) && "opacity-30", className)}
    >
      <Tooltip.Trigger
        handle={itemTooltipHandle}
        payload={tooltipLabel}
        render={
          <button
            type="button"
            onClick={(e) => onOpen(item, e)}
            className="block w-full cursor-pointer rounded-[3px] text-left outline-none focus-visible:ring-3 focus-visible:ring-marker active:cursor-grabbing"
            aria-label={t.grid.cardAria(item.name)}
            {...attributes}
            {...listeners}
          />
        }
      >
        {children}
      </Tooltip.Trigger>
    </li>
  );
}

/** Un objeto de la grilla, en la forma que pida la vista. */
export function ItemCard({
  item,
  onOpen,
  striking,
  selected,
  marked = false,
  dimmed = false,
  sortable = true,
  caption,
  density = "covers",
}: {
  item: VaultItem;
  onOpen: (item: VaultItem, e?: React.MouseEvent) => void;
  striking: boolean;
  selected: boolean;
  /** En modo selección: el tilde de la esquina. */
  marked?: boolean;
  dimmed?: boolean;
  sortable?: boolean;
  caption?: string;
  density?: Density;
}) {
  return (
    <SortableShell item={item} onOpen={onOpen} sortable={sortable} dimmed={dimmed} className={density === "spines" ? "group/spine" : undefined}>
      {density === "list" ? (
        <ItemRowBody item={item} striking={striking} selected={selected} marked={marked} caption={caption} />
      ) : density === "spines" ? (
        <SpineBody item={item} striking={striking} selected={selected} marked={marked} />
      ) : (
        <ItemCardBody item={item} striking={striking} selected={selected} marked={marked} caption={caption} small={density === "small"} />
      )}
    </SortableShell>
  );
}
