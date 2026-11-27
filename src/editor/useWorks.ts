import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import type Konva from "konva";
import { createDebouncedSaver } from "./autosave";
import { loadImageBlob, releaseImage, type ImageAsset } from "./imageLoader";
import { initialDocument, type ThumbnailDocument } from "./model";
import { renderStageBlob } from "./renderStage";
import { SAMPLE_WORKS, instantiateSample } from "./samples";
import { loadSettings } from "./settings";
import { MAX_SAVED_WORKS, buildSlots, type SavedSummary, type Slot } from "./slots";
import { imageAssetIds, parseDocument, shouldSave } from "./workRecord";
import { openWorkStore, type WorkStore } from "./workStore";

const PREVIEW_PIXEL_RATIO = 0.25;

const MESSAGE = {
  unavailable: "이 브라우저에서는 작업을 저장할 수 없어요. 새로고침하면 작업이 사라집니다.",
  full: "저장 공간이 가득 찼어요. 저장된 작업을 삭제하면 이어서 저장돼요.",
  saveFailed: "작업을 저장하지 못했어요. 저장 공간을 확인해 주세요.",
  openFailed: "이 작업을 열 수 없어요.",
  removeFailed: "작업을 삭제하지 못했어요. 다시 시도해 주세요.",
} as const;

type Args = {
  documentValue: ThumbnailDocument;
  setDocumentValue: (document: ThumbnailDocument) => void;
  assetStoreRef: RefObject<Map<string, ImageAsset>>;
  stageRef: RefObject<Konva.Stage | null>;
  selectionLayerRef: RefObject<Konva.Layer | null>;
  resetSelection: () => void;
  onNotice: (message: string) => void;
};

export type Works = {
  slots: Slot[];
  currentId: string | null;
  /** False once the browser has refused to give us storage. */
  saveAvailable: boolean;
  openSlot: (slot: Slot) => Promise<void>;
  startNew: () => Promise<void>;
  removeWork: (id: string) => Promise<void>;
};

const blankDocument = (): ThumbnailDocument => ({
  ...initialDocument,
  backgroundColor: loadSettings().backgroundColor ?? initialDocument.backgroundColor,
});

/** Autosaves the open work to IndexedDB and opens, starts and deletes works. */
export function useWorks(args: Args): Works {
  const { documentValue, assetStoreRef, stageRef, selectionLayerRef } = args;
  // undefined: still opening · null: unavailable
  const [store, setStore] = useState<WorkStore | null | undefined>(undefined);
  const [saved, setSaved] = useState<SavedSummary[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);

  const argsRef = useRef(args);
  const currentIdRef = useRef<string | null>(null);
  // The document as it was when the current work was opened: until it changes, there is nothing to save.
  const baselineRef = useRef(documentValue);
  const latestRef = useRef(documentValue);
  const savedCountRef = useRef(0);
  const switchingRef = useRef(false);
  const toldRef = useRef({ full: false, saveFailed: false });

  useEffect(() => {
    argsRef.current = args;
  });
  useEffect(() => {
    savedCountRef.current = saved.length;
  }, [saved]);

  useEffect(() => {
    let cancelled = false;
    void openWorkStore().then(async (opened) => {
      if (cancelled) return;
      setStore(opened);
      if (!opened) return argsRef.current.onNotice(MESSAGE.unavailable);
      setSaved(await opened.list().catch(() => []));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const saver = useMemo(() => {
    if (!store) return null;
    const refresh = async () => setSaved(await store.list().catch(() => []));
    return createDebouncedSaver(
      async () => {
        const document = latestRef.current;
        if (document === baselineRef.current) return;
        if (!shouldSave(document, currentIdRef.current)) return;
        if (currentIdRef.current === null && savedCountRef.current >= MAX_SAVED_WORKS) {
          if (!toldRef.current.full) {
            toldRef.current.full = true;
            argsRef.current.onNotice(MESSAGE.full);
          }
          return;
        }
        // Decided before any await, so a second save never starts a second work.
        const id = (currentIdRef.current ??= crypto.randomUUID());
        setCurrentId(id);
        const stage = stageRef.current;
        const preview = stage
          ? await renderStageBlob(stage, selectionLayerRef.current, document.elements, {
              pixelRatio: PREVIEW_PIXEL_RATIO,
              mimeType: "image/jpeg",
            }).catch(() => null)
          : null;
        const images = new Map<string, Blob>();
        for (const assetId of imageAssetIds(document)) {
          const asset = assetStoreRef.current.get(assetId);
          if (asset) images.set(assetId, asset.blob);
        }
        await store.put({ id, updatedAt: Date.now(), document, preview: preview ?? undefined }, images);
        toldRef.current.saveFailed = false;
        await refresh();
      },
      {
        onError: () => {
          if (toldRef.current.saveFailed) return;
          toldRef.current.saveFailed = true;
          argsRef.current.onNotice(MESSAGE.saveFailed);
        },
      },
    );
  }, [store, assetStoreRef, stageRef, selectionLayerRef]);

  useEffect(() => {
    latestRef.current = documentValue;
    if (documentValue !== baselineRef.current) saver?.schedule();
  }, [documentValue, saver]);

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") void saver?.flush();
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, [saver]);

  /** Replaces the open work: frees the old images, adopts the new ones and resets what "unedited" means. */
  const swap = useCallback(
    (next: ThumbnailDocument, id: string | null, assets: Map<string, ImageAsset>) => {
      const store = assetStoreRef.current;
      for (const asset of store.values()) releaseImage(asset);
      store.clear();
      for (const [assetId, asset] of assets) store.set(assetId, asset);
      baselineRef.current = next;
      currentIdRef.current = id;
      toldRef.current.full = false;
      setCurrentId(id);
      argsRef.current.resetSelection();
      argsRef.current.setDocumentValue(next);
    },
    [assetStoreRef],
  );

  const exclusive = useCallback(async (action: () => Promise<void>) => {
    if (switchingRef.current) return;
    switchingRef.current = true;
    try {
      await action();
    } finally {
      switchingRef.current = false;
    }
  }, []);

  const openSlot = useCallback(
    (slot: Slot) =>
      exclusive(async () => {
        await saver?.flush();
        if (slot.kind === "sample") return swap(instantiateSample(slot.sample), null, new Map());
        const found = await store?.get(slot.id).catch(() => undefined);
        if (!found) return argsRef.current.onNotice(MESSAGE.openFailed);
        const assets = new Map<string, ImageAsset>();
        for (const [assetId, blob] of found.images) {
          try {
            assets.set(assetId, await loadImageBlob(blob, assetId));
          } catch {
            // That image is skipped; parseDocument drops the layers that needed it.
          }
        }
        const parsed = parseDocument(found.work.document, new Set(assets.keys()));
        if (!parsed) {
          for (const asset of assets.values()) releaseImage(asset);
          return argsRef.current.onNotice(MESSAGE.openFailed);
        }
        const used = new Set(imageAssetIds(parsed));
        for (const [assetId, asset] of assets) {
          if (used.has(assetId)) continue;
          releaseImage(asset);
          assets.delete(assetId);
        }
        swap(parsed, slot.id, assets);
      }),
    [exclusive, saver, store, swap],
  );

  const startNew = useCallback(
    () =>
      exclusive(async () => {
        await saver?.flush();
        swap(blankDocument(), null, new Map());
      }),
    [exclusive, saver, swap],
  );

  const removeWork = useCallback(
    (id: string) =>
      exclusive(async () => {
        if (!store) return;
        // Finish any write first, so nothing is written back after the delete.
        await saver?.flush();
        try {
          await store.remove(id);
        } catch {
          return argsRef.current.onNotice(MESSAGE.removeFailed);
        }
        if (id === currentIdRef.current) swap(blankDocument(), null, new Map());
        setSaved(await store.list().catch(() => []));
      }),
    [exclusive, saver, store, swap],
  );

  const slots = useMemo(() => buildSlots(store ? saved : [], SAMPLE_WORKS), [store, saved]);

  return { slots, currentId, saveAvailable: store !== null, openSlot, startNew, removeWork };
}
