"use client";

import { useDroppable } from "@dnd-kit/core";
import { rectSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Layers, PanelLeftClose, PanelLeftOpen, Pencil, Plus } from "lucide-react";
import type { VaultShelf } from "@/lib/queries";
import { useI18n } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { ContainerIcon } from "./ContainerIcon";
import { Sticker } from "./Sticker";
import { useStickers, type StickerWithCount } from "./StickersContext";

export const DROP_PREFIX = "shelf:";
/** Los estantes de la sidebar también se arrastran para reordenarlos (VaultApp los reordena). */
export const RAIL_SHELF_PREFIX = "rail-shelf:";

interface Props {
  shelves: VaultShelf[];
  unshelved: number;
  total: number;
  current: string;
  /** Contenedores donde hay algo que coincide con la búsqueda. */
  hits: Map<string | null, number> | null;
  dragging: boolean;
  onPick: (shelf: string) => void;
  onEdit: (shelf: VaultShelf) => void;
  onCreate: () => void;
  /** El sticker por el que se filtra (su id) o "all". */
  type: string;
  onType: (type: string) => void;
  onEditSticker: (sticker: StickerWithCount) => void;
  onCreateSticker: () => void;
  /** En la compu el menú se puede achicar a una columna de íconos; en el celular no cambia. */
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
}

function Row({
  id,
  active,
  droppable,
  dragging,
  icon,
  label,
  count,
  hits,
  onPick,
  onEdit,
  collapsed,
  sortableId,
}: {
  collapsed: boolean;
  id: string;
  active: boolean;
  droppable: boolean;
  dragging: boolean;
  icon: React.ReactNode;
  label: string;
  count: number;
  hits?: number;
  onPick: () => void;
  onEdit?: () => void;
  /** Con id, la fila se puede arrastrar para reordenar los estantes (sólo los estantes). */
  sortableId?: string;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: DROP_PREFIX + id, disabled: !droppable });
  const {
    attributes,
    listeners,
    setNodeRef: setSortRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: sortableId ?? `row:${id}`, disabled: !sortableId });
  const setRef = (el: HTMLElement | null) => {
    setNodeRef(el);
    setSortRef(el);
  };
  const { t } = useI18n();
  return (
    <li
      ref={setRef}
      style={transform ? { transform: CSS.Translate.toString(transform), transition } : undefined}
      className={cn("group/row relative shrink-0", isDragging && "z-10 opacity-40")}
    >
      <button
        type="button"
        onClick={onPick}
        {...(sortableId ? { ...attributes, ...listeners } : {})}
        aria-current={active ? "true" : undefined}
        title={collapsed ? (hits ? `${label} · ${t.rail.hits(hits)}` : label) : undefined}
        className={cn(
          "flex w-full items-center gap-2.5 rounded-md border border-transparent px-2.5 py-2 text-left text-sm whitespace-nowrap transition-colors md:pr-9",
          active ? "bg-card font-semibold shadow-[0_1px_3px_rgb(28_27_25/16%)]" : "text-foreground/80 hover:bg-card/60 hover:text-foreground",
          dragging && droppable && "border-dashed border-marker/30",
          isOver && "border-solid border-marker bg-tape on-tape",
          active && onEdit && "max-md:pr-9",
          collapsed && "md:relative md:justify-center md:px-0 md:pr-0",
        )}
      >
        {icon}
        <span className={cn("truncate", collapsed && "md:sr-only")}>{label}</span>
        {/* Achicado, lo que coincide con la búsqueda queda como un punto rojo sobre el ícono. */}
        {collapsed && hits ? <span aria-hidden className="absolute top-1 right-1.5 hidden size-2 rounded-full bg-marker-red md:block" /> : null}
        <span className={cn("ml-auto flex items-center gap-1.5 pl-2 text-xs tabular-nums", collapsed && "md:hidden")}>
          {hits ? (
            <span className="rounded-full bg-marker-red px-1.5 py-px font-semibold text-white" title={t.rail.hits(hits)}>
              {hits}
            </span>
          ) : null}
          <span className="text-muted-foreground">{count}</span>
        </span>
      </button>
      {/* En el celular no hay "pasar el mouse": el lápiz aparece en el contenedor elegido, como en los stickers. */}
      {onEdit && (
        <button
          type="button"
          onClick={onEdit}
          aria-label={t.rail.editContainer(label)}
          className={cn(
            "absolute top-1/2 right-1.5 size-6 -translate-y-1/2 place-items-center rounded text-muted-foreground transition hover:bg-background hover:text-foreground md:grid md:opacity-0 md:group-hover/row:opacity-100 md:focus-visible:opacity-100",
            active ? "grid" : "hidden",
            collapsed && "md:hidden!",
          )}
        >
          <Pencil className="size-3.5" />
        </button>
      )}
    </li>
  );
}

/**
 * Los contenedores de la casa: elegirlos lleva la cámara (o filtra la grilla), y en la grilla
 * reciben lo que se suelta encima. En el celular es una fila que se desliza.
 */
export function ContainerRail({
  shelves,
  unshelved,
  total,
  current,
  hits,
  dragging,
  onPick,
  onEdit,
  onCreate,
  type,
  onType,
  onEditSticker,
  onCreateSticker,
  collapsed,
  onCollapse,
}: Props) {
  const { t } = useI18n();
  const { stickers, label } = useStickers();
  const heading = cn("mb-1.5 hidden px-2.5 text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase md:block", collapsed && "md:sr-only");
  return (
    <nav aria-label={t.rail.containers} className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <button
        type="button"
        onClick={() => onCollapse(!collapsed)}
        aria-expanded={!collapsed}
        aria-label={collapsed ? t.rail.expand : t.rail.collapse}
        title={collapsed ? t.rail.expand : t.rail.collapse}
        className={cn(
          "-mb-3 hidden size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-card/60 hover:text-foreground md:grid",
          collapsed ? "justify-self-center" : "justify-self-end",
        )}
      >
        {collapsed ? <PanelLeftOpen className="size-4.5" /> : <PanelLeftClose className="size-4.5" />}
      </button>
      <div>
        <h2 className={heading}>{t.rail.containers}</h2>
        <ul className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-col md:gap-0.5 md:overflow-visible md:px-0">
          <Row
            id="all"
            active={current === "all"}
            droppable={false}
            dragging={dragging}
            icon={<Layers className="size-5 shrink-0" strokeWidth={1.75} />}
            label={t.rail.wholeHouse}
            count={total}
            onPick={() => onPick("all")}
            collapsed={collapsed}
          />
          {/* Los estantes se reordenan arrastrando la fila (en el celular, la fila se desliza:
              `rectSortingStrategy` ordena por donde quedó cada una). */}
          <SortableContext items={shelves.map((s) => RAIL_SHELF_PREFIX + s.id)} strategy={rectSortingStrategy}>
            {shelves.map((s) => (
              <Row
                key={s.id}
                id={s.id}
                active={current === s.id}
                droppable
                dragging={dragging}
                icon={<ContainerIcon kind={s.kind} />}
                label={s.name}
                count={s.count}
                hits={hits?.get(s.id)}
                onPick={() => onPick(s.id)}
                onEdit={() => onEdit(s)}
                sortableId={RAIL_SHELF_PREFIX + s.id}
                collapsed={collapsed}
              />
            ))}
          </SortableContext>
          {/* Vacío no se muestra, salvo mientras se arrastra (es donde se suelta para desubicar algo). */}
          {(unshelved > 0 || dragging || current === "none") && (
            <Row
              id="none"
              active={current === "none"}
              droppable
              dragging={dragging}
              icon={<ContainerIcon kind={null} />}
              label={t.rail.unplaced}
              count={unshelved}
              hits={hits?.get(null)}
              onPick={() => onPick("none")}
              collapsed={collapsed}
            />
          )}
          <li className="shrink-0 md:mt-1">
            <button
              type="button"
              onClick={onCreate}
              title={collapsed ? t.rail.newContainer : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:bg-card/60 hover:text-foreground",
                collapsed && "md:w-full md:justify-center md:px-0",
              )}
            >
              <Plus className="size-5" strokeWidth={1.75} />
              <span className={cn(collapsed && "md:sr-only")}>{t.rail.newContainer}</span>
            </button>
          </li>
        </ul>
      </div>

      <div>
        <h2 className={heading}>{t.rail.stickers}</h2>
        <ul className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4 md:mx-0 md:flex-col md:gap-0 md:px-0" aria-label={t.rail.filterByType}>
          {stickers.map((s) => {
            const active = type === s.id;
            const name = label(s);
            return (
              <li key={s.id} className="group/row relative flex shrink-0 items-center">
                <button
                  type="button"
                  onClick={() => onType(active ? "all" : s.id)}
                  aria-pressed={active}
                  title={collapsed ? name : undefined}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap transition-colors md:py-1 md:pr-9",
                    active ? "bg-card font-semibold" : "text-foreground/75 hover:text-foreground",
                    "max-md:rounded-full max-md:border max-md:border-border max-md:px-3",
                    active && "max-md:pr-9",
                    collapsed && "md:justify-center md:px-0 md:py-1.5 md:pr-0",
                  )}
                >
                  <Sticker color={s.color} />
                  <span className={cn("truncate", collapsed && "md:sr-only")}>{name}</span>
                  <span className={cn("ml-auto hidden pl-2 text-xs text-muted-foreground tabular-nums md:inline", collapsed && "md:hidden")}>{s.count}</span>
                </button>
                {/* En el celular el lápiz aparece en el sticker elegido; en la compu, al pasar. */}
                <button
                  type="button"
                  onClick={() => onEditSticker(s)}
                  aria-label={t.rail.editSticker(name)}
                  className={cn(
                    "absolute top-1/2 right-1.5 size-6 -translate-y-1/2 place-items-center rounded text-muted-foreground transition hover:bg-background hover:text-foreground",
                    active ? "grid md:opacity-0 md:group-hover/row:opacity-100" : "hidden md:grid md:opacity-0 md:group-hover/row:opacity-100 md:focus-visible:opacity-100",
                    collapsed && "md:hidden!",
                  )}
                >
                  <Pencil className="size-3.5" />
                </button>
              </li>
            );
          })}
          <li className="shrink-0 md:mt-1">
            <button
              type="button"
              onClick={onCreateSticker}
              title={collapsed ? t.rail.newSticker : undefined}
              className={cn(
                "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:bg-card/60 hover:text-foreground md:py-1",
                collapsed && "md:w-full md:justify-center md:px-0",
              )}
            >
              <Plus className="size-4" strokeWidth={1.75} />
              <span className={cn(collapsed && "md:sr-only")}>{t.rail.newSticker}</span>
            </button>
          </li>
        </ul>
      </div>
    </nav>
  );
}
