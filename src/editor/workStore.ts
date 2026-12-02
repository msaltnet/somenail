import type { SavedSummary } from "./slots";
import type { StoredWork } from "./workRecord";

export interface WorkStore {
  /** Newest first. Reads only the work records, never the image bytes. */
  list(): Promise<SavedSummary[]>;
  get(id: string): Promise<{ work: StoredWork; images: Map<string, Blob> } | undefined>;
  /** Replaces the work and all of its images in one transaction. */
  put(work: StoredWork, images: ReadonlyMap<string, Blob>): Promise<void>;
  /** Removes the work and its images together. */
  remove(id: string): Promise<void>;
}

const DB_NAME = "somenail-works";
const DB_VERSION = 1;
const WORKS = "works";
const IMAGES = "images";
const BY_WORK = "workId";

type ImageRecord = { key: string; workId: string; assetId: string; blob: Blob };

const imageKey = (workId: string, assetId: string) => `${workId}/${assetId}`;
const request = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
const finished = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });

function createStore(db: IDBDatabase): WorkStore {
  const deleteImagesOf = (tx: IDBTransaction, workId: string) =>
    new Promise<void>((resolve, reject) => {
      const cursorRequest = tx.objectStore(IMAGES).index(BY_WORK).openKeyCursor(workId);
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) return resolve();
        tx.objectStore(IMAGES).delete(cursor.primaryKey);
        cursor.continue();
      };
      cursorRequest.onerror = () => reject(cursorRequest.error);
    });

  return {
    async list() {
      const records = await request(db.transaction(WORKS).objectStore(WORKS).getAll());
      return records
        .filter(
          (record): record is StoredWork =>
            typeof record?.id === "string" && typeof record?.updatedAt === "number",
        )
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map(({ id, updatedAt, preview }) => ({ id, updatedAt, preview }));
    },

    async get(id) {
      const tx = db.transaction([WORKS, IMAGES]);
      const work = (await request(tx.objectStore(WORKS).get(id))) as StoredWork | undefined;
      if (!work) return undefined;
      const records = (await request(
        tx.objectStore(IMAGES).index(BY_WORK).getAll(id),
      )) as ImageRecord[];
      return { work, images: new Map(records.map((record) => [record.assetId, record.blob])) };
    },

    async put(work, images) {
      const tx = db.transaction([WORKS, IMAGES], "readwrite");
      const done = finished(tx);
      tx.objectStore(WORKS).put(work);
      await deleteImagesOf(tx, work.id);
      for (const [assetId, blob] of images) {
        const record: ImageRecord = { key: imageKey(work.id, assetId), workId: work.id, assetId, blob };
        tx.objectStore(IMAGES).put(record);
      }
      await done;
    },

    async remove(id) {
      const tx = db.transaction([WORKS, IMAGES], "readwrite");
      const done = finished(tx);
      tx.objectStore(WORKS).delete(id);
      await deleteImagesOf(tx, id);
      await done;
    },
  };
}

/** Opens the browser database, or resolves null when it is unavailable (private mode, blocked, no support). */
export async function openWorkStore(
  factory: IDBFactory | undefined = globalThis.indexedDB,
): Promise<WorkStore | null> {
  if (!factory) return null;
  try {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const opening = factory.open(DB_NAME, DB_VERSION);
      opening.onupgradeneeded = () => {
        const upgrade = opening.result;
        upgrade.createObjectStore(WORKS, { keyPath: "id" });
        upgrade.createObjectStore(IMAGES, { keyPath: "key" }).createIndex(BY_WORK, BY_WORK);
      };
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
      opening.onblocked = () => reject(new Error("IndexedDB open blocked"));
    });
    return createStore(db);
  } catch {
    return null;
  }
}
