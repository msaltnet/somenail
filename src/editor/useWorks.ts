import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import type Konva from "konva";
import { loadImageBlob, releaseImage, type ImageAsset } from "./imageLoader";
import { initialDocument, type ThumbnailDocument } from "./model";
import { renderStageBlob } from "./renderStage";
import { SAMPLE_WORKS, instantiateSample } from "./samples";
import { loadSettings } from "./settings";
import { buildSlots, type SavedSummary, type Slot } from "./slots";
import { droppedElementCount, imageAssetIds, parseDocument } from "./workRecord";
import { createWorkSession } from "./workSession";
import { openWorkStore, type WorkStore } from "./workStore";

const PREVIEW_PIXEL_RATIO = 0.25;

const MESSAGE = {
  unavailable: "이 브라우저에서는 작업을 저장할 수 없어요. 새로고침하면 작업이 사라집니다.",
  openFailed: "이 작업을 열 수 없어요.",
  sampleImage: "샘플 이미지를 불러오지 못했어요.",
  partlyOpened: "일부 레이어를 불러오지 못했어요. 이어서 편집하면 빠진 상태로 저장돼요.",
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

/** Connects the editor to the work session: opens, starts and deletes works and swaps the images they use. */
export function useWorks(args: Args): Works {
  const { documentValue, assetStoreRef, stageRef, selectionLayerRef } = args;
  // undefined: still opening · null: unavailable
  const [store, setStore] = useState<WorkStore | null | undefined>(undefined);
  const [saved, setSaved] = useState<SavedSummary[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);

  const argsRef = useRef(args);
  const baselineRef = useRef(documentValue);
  const switchingRef = useRef(false);

  useEffect(() => {
    argsRef.current = args;
  });

  useEffect(() => {
    let cancelled = false;
    void openWorkStore().then((opened) => {
      if (cancelled) return;
      setStore(opened);
      if (!opened) argsRef.current.onNotice(MESSAGE.unavailable);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const session = useMemo(() => {
    if (!store) return null;
    return createWorkSession(
      {
        store,
        renderPreview: async (document) => {
          const stage = stageRef.current;
          if (!stage) return null;
          return renderStageBlob(stage, selectionLayerRef.current, document.elements, {
            pixelRatio: PREVIEW_PIXEL_RATIO,
            mimeType: "image/jpeg",
          });
        },
        collectImages: (document) => {
          const images = new Map<string, Blob>();
          for (const assetId of imageAssetIds(document)) {
            const asset = assetStoreRef.current.get(assetId);
            if (asset) images.set(assetId, asset.blob);
          }
          return images;
        },
        isHidden: () => document.visibilityState === "hidden",
        onNotice: (message) => argsRef.current.onNotice(message),
        onSaved: setSaved,
        onCurrentId: setCurrentId,
      },
      baselineRef.current,
    );
  }, [store, assetStoreRef, stageRef, selectionLayerRef]);

  useEffect(() => {
    void session?.refresh();
  }, [session]);

  useEffect(() => {
    session?.edit(documentValue);
  }, [documentValue, session]);

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") void session?.flush();
    };
    document.addEventListener("visibilitychange", onHidden);
    document.addEventListener("pagehide", onHidden);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      document.removeEventListener("pagehide", onHidden);
    };
  }, [session]);

  /** Replaces the open work: frees the old images, adopts the new ones and resets what "unedited" means. */
  const swap = useCallback(
    (next: ThumbnailDocument, id: string | null, assets: Map<string, ImageAsset>) => {
      const images = assetStoreRef.current;
      for (const asset of images.values()) releaseImage(asset);
      images.clear();
      for (const [assetId, asset] of assets) images.set(assetId, asset);
      baselineRef.current = next;
      session?.adopt(next, id);
      setCurrentId(id);
      argsRef.current.resetSelection();
      argsRef.current.setDocumentValue(next);
    },
    [assetStoreRef, session],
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
        await session?.flush();
        if (slot.kind === "sample") {
          const { document: sample, imageSources } = instantiateSample(slot.sample);
          const assets = new Map<string, ImageAsset>();
          try {
            for (const [assetId, source] of imageSources) {
              const response = await fetch(source);
              if (!response.ok) throw new Error(String(response.status));
              assets.set(assetId, await loadImageBlob(await response.blob(), assetId));
            }
          } catch {
            for (const asset of assets.values()) releaseImage(asset);
            return argsRef.current.onNotice(MESSAGE.sampleImage);
          }
          // Edits made while the pictures were loading belong to the work being left: save them there first.
          await session?.flush();
          return swap(sample, null, assets);
        }
        const found = await store?.get(slot.id).catch(() => undefined);
        if (!found) return argsRef.current.onNotice(MESSAGE.openFailed);
        const assets = new Map<string, ImageAsset>();
        let imageFailed = false;
        for (const [assetId, blob] of found.images) {
          try {
            assets.set(assetId, await loadImageBlob(blob, assetId));
          } catch {
            imageFailed = true; // parseDocument drops the layers that needed it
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
        // Edits made while the images were decoding belong to the work being left: save them there first.
        await session?.flush();
        swap(parsed, slot.id, assets);
        if (imageFailed || droppedElementCount(found.work.document, parsed) > 0) {
          argsRef.current.onNotice(MESSAGE.partlyOpened);
        }
      }),
    [exclusive, session, store, swap],
  );

  const startNew = useCallback(
    () =>
      exclusive(async () => {
        await session?.flush();
        swap(blankDocument(), null, new Map());
      }),
    [exclusive, session, swap],
  );

  const removeWork = useCallback(
    (id: string) =>
      exclusive(async () => {
        if (!session) return;
        const blank = blankDocument();
        if (await session.remove(id, blank)) swap(blank, null, new Map());
      }),
    [exclusive, session, swap],
  );

  const slots = useMemo(() => buildSlots(store ? saved : [], SAMPLE_WORKS), [store, saved]);

  return { slots, currentId, saveAvailable: store !== null, openSlot, startNew, removeWork };
}
