"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { inventoryLabel } from "@/lib/containers";
import type { VaultItem, VaultShelf } from "@/lib/queries";
import { useI18n } from "@/lib/i18n/client";
import { ItemForm } from "./ItemForm";

export type ItemDialogMode =
  | { kind: "edit"; item: VaultItem }
  /** `shelfId` indefinido = "Toda la casa" (el lugar lo decide el sticker); `null` = "Sin ubicar". */
  | { kind: "create"; stickerId?: string; shelfId?: string | null };

interface Props {
  mode: ItemDialogMode | null;
  items: VaultItem[];
  shelves: VaultShelf[];
  tmdbEnabled: boolean;
  onClose: () => void;
}

/** Alta y edición. El detalle no es un diálogo: es el panel lateral (`ItemPanel`). */
export function ItemDialog({ mode, items, shelves, tmdbEnabled, onClose }: Props) {
  const { t } = useI18n();
  return (
    <Dialog open={mode !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        {mode?.kind === "edit" && (
          <>
            <DialogHeader>
              <DialogTitle>{t.dialog.editTitle(inventoryLabel(mode.item.inventoryNumber, t))}</DialogTitle>
              <DialogDescription className="sr-only">{t.dialog.editDescription(mode.item.name)}</DialogDescription>
            </DialogHeader>
            <ItemForm key={mode.item.id} item={mode.item} shelves={shelves} tmdbEnabled={tmdbEnabled} onDone={onClose} onCancel={onClose} />
          </>
        )}
        {mode?.kind === "create" && (
          <>
            <DialogHeader>
              <DialogTitle>{t.dialog.addTitle}</DialogTitle>
              <DialogDescription>{t.dialog.addDescription}</DialogDescription>
            </DialogHeader>
            <ItemForm defaultStickerId={mode.stickerId} defaultShelfId={mode.shelfId} items={items} shelves={shelves} tmdbEnabled={tmdbEnabled} onDone={onClose} onCancel={onClose} />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
