import type { ThumbnailDocument } from "./model";
import { createDebouncedSaver } from "./autosave";
import { MAX_SAVED_WORKS, type SavedSummary } from "./slots";
import { shouldSave } from "./workRecord";
import type { WorkStore } from "./workStore";

export const SAVE_MESSAGES = {
  full: "저장 공간이 가득 찼어요. 저장된 작업을 삭제하면 이어서 저장돼요.",
  saveFailed: "작업을 저장하지 못했어요. 저장 공간을 확인해 주세요.",
  removeFailed: "작업을 삭제하지 못했어요. 다시 시도해 주세요.",
} as const;

export type SessionDeps = {
  store: WorkStore;
  /** A small picture of the document for the slot; null when it cannot be made. */
  renderPreview: (document: ThumbnailDocument) => Promise<Blob | null>;
  /** The image bytes the document uses, keyed by asset id. */
  collectImages: (document: ThumbnailDocument) => Map<string, Blob>;
  /** True while the tab is going away: saving then must not wait for anything slow. */
  isHidden: () => boolean;
  onNotice: (message: string) => void;
  onSaved: (works: SavedSummary[]) => void;
  onCurrentId: (id: string | null) => void;
  delayMs?: number;
};

export type WorkSession = {
  /** The editor's document changed. */
  edit(document: ThumbnailDocument): void;
  /** Another work (or a blank/sample one) is now open. Takes effect at once, so nothing pending can leak into it. */
  adopt(document: ThumbnailDocument, id: string | null): void;
  flush(): Promise<void>;
  refresh(): Promise<void>;
  /** Removes a work; resolves true when it was the open one, which is replaced by `blank`. */
  remove(id: string, blank: ThumbnailDocument): Promise<boolean>;
};

/**
 * The state behind autosave: which work is open, what counts as "not edited yet", and when to write.
 * Free of React so the ordering rules (switching, deleting, closing) can be tested.
 */
export function createWorkSession(deps: SessionDeps, initial: ThumbnailDocument): WorkSession {
  const { store } = deps;
  let latest = initial;
  // The document as it was when the current work was opened: until it changes there is nothing to save.
  let baseline = initial;
  let currentId: string | null = null;
  let saved: SavedSummary[] = [];
  const told = { full: false, saveFailed: false };

  const refresh = async () => {
    try {
      saved = await store.list();
    } catch {
      return; // keep what we showed before
    }
    deps.onSaved(saved);
  };

  const save = async () => {
    const document = latest;
    if (document === baseline || !shouldSave(document, currentId)) return;
    if (currentId === null && saved.length >= MAX_SAVED_WORKS) {
      if (!told.full) {
        told.full = true;
        deps.onNotice(SAVE_MESSAGES.full);
      }
      return;
    }
    // Decided before any await, so a second save never starts a second work.
    const id = (currentId ??= crypto.randomUUID());
    deps.onCurrentId(id);
    const previous = saved.find((work) => work.id === id)?.preview;
    const preview = deps.isHidden() ? previous : ((await deps.renderPreview(document).catch(() => null)) ?? previous);
    await store.put({ id, updatedAt: Date.now(), document, preview }, deps.collectImages(document));
    told.saveFailed = false;
    await refresh();
  };

  const saver = createDebouncedSaver(save, {
    delayMs: deps.delayMs,
    onError: () => {
      if (told.saveFailed) return;
      told.saveFailed = true;
      deps.onNotice(SAVE_MESSAGES.saveFailed);
    },
  });

  const adopt = (document: ThumbnailDocument, id: string | null) => {
    latest = document;
    baseline = document;
    currentId = id;
    told.full = false;
    deps.onCurrentId(id);
  };

  return {
    edit(document) {
      latest = document;
      if (document !== baseline) saver.schedule();
    },
    adopt,
    flush: () => saver.flush(),
    refresh,
    async remove(id, blank) {
      // Finish any write first, then leave the work *before* deleting it, so an edit made
      // while the delete runs can never write it back.
      await saver.flush();
      const wasCurrent = id === currentId;
      if (wasCurrent) adopt(blank, null);
      try {
        await store.remove(id);
      } catch {
        deps.onNotice(SAVE_MESSAGES.removeFailed);
      }
      await refresh();
      return wasCurrent;
    },
  };
}
