import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import type { StoredWork } from "./workRecord";
import { openWorkStore } from "./workStore";

const work = (id: string, updatedAt: number, preview?: Blob): StoredWork => ({
  id,
  updatedAt,
  document: { backgroundColor: "#111827", canvasRatio: "16:9", elements: [] },
  preview,
});
const blob = (content: string, type = "image/png") => new Blob([content], { type });
const open = async () => {
  const store = await openWorkStore(new IDBFactory());
  if (!store) throw new Error("store did not open");
  return store;
};

describe("work store", () => {
  it("round-trips a work with its images and preview", async () => {
    const store = await open();
    await store.put(work("w1", 10, blob("pv", "image/jpeg")), new Map([["a1", blob("12345")]]));
    const saved = await store.get("w1");
    expect(saved?.work).toMatchObject({ id: "w1", updatedAt: 10, document: { backgroundColor: "#111827", canvasRatio: "16:9", elements: [] } });
    expect(saved?.work.preview?.type).toBe("image/jpeg");
    expect(saved?.images.get("a1")?.size).toBe(5);
    expect(saved?.images.get("a1")?.type).toBe("image/png");
  });

  it("lists newest first without reading image bytes", async () => {
    const store = await open();
    await store.put(work("old", 1), new Map([["a", blob("x")]]));
    await store.put(work("new", 2, blob("pv")), new Map());
    const list = await store.list();
    expect(list.map((item) => item.id)).toEqual(["new", "old"]);
    expect(list[0].preview?.size).toBe(2);
    expect(Object.keys(list[0]).sort()).toEqual(["id", "preview", "updatedAt"]);
  });

  it("drops images that a later save no longer includes", async () => {
    const store = await open();
    await store.put(work("w1", 1), new Map([["a1", blob("1")], ["a2", blob("2")]]));
    await store.put(work("w1", 2), new Map([["a2", blob("2")]]));
    expect([...(await store.get("w1"))!.images.keys()]).toEqual(["a2"]);
  });

  it("keeps images of different works apart", async () => {
    const store = await open();
    await store.put(work("w1", 1), new Map([["a", blob("one")]]));
    await store.put(work("w2", 2), new Map([["a", blob("three")]]));
    expect((await store.get("w1"))!.images.get("a")!.size).toBe(3);
    expect((await store.get("w2"))!.images.get("a")!.size).toBe(5);
  });

  it("removes a work together with its images", async () => {
    const store = await open();
    await store.put(work("w1", 1), new Map([["a1", blob("1")]]));
    await store.put(work("w2", 2), new Map([["a1", blob("2")]]));
    await store.remove("w1");
    expect(await store.get("w1")).toBeUndefined();
    expect((await store.get("w2"))!.images.size).toBe(1);
    expect((await store.list()).map((item) => item.id)).toEqual(["w2"]);
  });

  it("opens as null when IndexedDB is unavailable", async () => {
    expect(await openWorkStore(undefined)).toBeNull();
  });

  it("skips records that lack the required fields when listing", async () => {
    const factory = new IDBFactory();
    const store = await openWorkStore(factory);
    await store!.put(work("good", 5), new Map());
    await new Promise<void>((resolve, reject) => {
      const open = factory.open("somenail-works", 1);
      open.onsuccess = () => {
        const tx = open.result.transaction("works", "readwrite");
        tx.objectStore("works").put({ id: "broken" });
        tx.objectStore("works").put({ id: "stale", updatedAt: "yesterday" });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      };
    });
    expect((await store!.list()).map((item) => item.id)).toEqual(["good"]);
  });
});
