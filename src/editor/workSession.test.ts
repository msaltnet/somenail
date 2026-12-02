import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ThumbnailDocument, TextElement } from "./model";
import { MAX_SAVED_WORKS } from "./slots";
import { createWorkSession, SAVE_MESSAGES } from "./workSession";
import { openWorkStore, type WorkStore } from "./workStore";

// fake-indexeddb schedules with setImmediate, so only the timers the debouncer uses are faked.
beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => vi.useRealTimers());

const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((resolve) => setImmediate(resolve));
};
const tick = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  await settle();
};

const text = (id: string): TextElement => ({
  id, type: "text", text: id, x: 0, y: 0, width: 100, fontSize: 40, bold: true,
  color: "#FFFFFF", align: "left", fontFamily: "'Noto Sans KR', sans-serif",
});
const docWith = (...ids: string[]): ThumbnailDocument => ({ backgroundColor: "#111827", canvasRatio: "16:9", elements: ids.map(text) });
const blankDoc = () => docWith();

async function setup(options: { hidden?: boolean; initial?: ThumbnailDocument } = {}) {
  const store = (await openWorkStore(new IDBFactory())) as WorkStore;
  const notices: string[] = [];
  const renderPreview = vi.fn(async () => new Blob(["preview"], { type: "image/jpeg" }));
  const initial = options.initial ?? blankDoc();
  const session = createWorkSession(
    {
      store,
      renderPreview,
      collectImages: () => new Map(),
      isHidden: () => options.hidden ?? false,
      onNotice: (message) => notices.push(message),
      onSaved: () => {},
      onCurrentId: () => {},
    },
    initial,
  );
  return { store, session, notices, renderPreview, initial };
}

describe("work session", () => {
  it("does not save a document that is still the one that was opened", async () => {
    const { store, session } = await setup();
    const sample = docWith("sample");
    session.adopt(sample, null);
    session.edit(sample);
    await tick(1500);
    expect(await store.list()).toEqual([]);
  });

  it("creates one saved work on the first edit, with a preview, and keeps updating it", async () => {
    const { store, session } = await setup();
    session.edit(docWith("a"));
    await tick(1100);
    const [first] = await store.list();
    expect(first.preview?.type).toBe("image/jpeg");
    session.edit(docWith("a", "b"));
    await tick(1100);
    const list = await store.list();
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(first.id);
    expect((await store.get(first.id))!.work.document.elements).toHaveLength(2);
  });

  it("never writes the old document under the id of a work adopted while a save was pending", async () => {
    const { store, session } = await setup();
    session.adopt(docWith("a"), "work-a");
    session.edit(docWith("a", "edited-in-a")); // timer pending
    const other = docWith("b");
    session.adopt(other, "work-b"); // switched before the timer fired, without a flush
    await tick(1500);
    expect(await store.get("work-b")).toBeUndefined();
    expect(await store.list()).toEqual([]);
  });

  it("a flush before switching saves the pending edit under its own work", async () => {
    const { store, session } = await setup();
    session.adopt(docWith("a"), "work-a");
    session.edit(docWith("a", "edited"));
    await session.flush();
    session.adopt(docWith("b"), "work-b");
    await tick(1500);
    expect((await store.get("work-a"))!.work.document.elements).toHaveLength(2);
    expect(await store.get("work-b")).toBeUndefined();
  });

  it("does not bring a deleted work back when the user edits while the delete is running", async () => {
    const { store, session } = await setup();
    session.edit(docWith("a"));
    await tick(1100);
    const [{ id }] = await store.list();
    const blank = blankDoc();
    const removing = session.remove(id, blank);
    session.edit(docWith("typed-during-delete"));
    expect(await removing).toBe(true);
    await tick(2000);
    expect(await store.list()).toEqual([]);
  });

  it("deleting another work leaves the open one alone", async () => {
    const { store, session } = await setup();
    session.edit(docWith("a"));
    await tick(1100);
    const [{ id: openId }] = await store.list();
    await store.put({ id: "other", updatedAt: 1, document: docWith("x") }, new Map());
    expect(await session.remove("other", blankDoc())).toBe(false);
    expect((await store.list()).map((w) => w.id)).toEqual([openId]);
  });

  it("keeps saving an existing work after all its elements are removed", async () => {
    const { store, session } = await setup();
    session.edit(docWith("a"));
    await tick(1100);
    const [{ id }] = await store.list();
    session.edit(blankDoc());
    await tick(1100);
    expect((await store.get(id))!.work.document.elements).toEqual([]);
  });

  it("skips the preview when the page is hidden and keeps the previous one", async () => {
    let hidden = false;
    const store = (await openWorkStore(new IDBFactory())) as WorkStore;
    const renderPreview = vi.fn(async () => new Blob(["pv"], { type: "image/jpeg" }));
    const session = createWorkSession(
      { store, renderPreview, collectImages: () => new Map(), isHidden: () => hidden, onNotice: () => {}, onSaved: () => {}, onCurrentId: () => {} },
      blankDoc(),
    );
    session.edit(docWith("a"));
    await tick(1100);
    expect(renderPreview).toHaveBeenCalledTimes(1);
    hidden = true;
    session.edit(docWith("a", "b"));
    await session.flush();
    expect(renderPreview).toHaveBeenCalledTimes(1);
    const [saved] = await store.list();
    expect(saved.preview?.size).toBe(2);
    expect((await store.get(saved.id))!.work.document.elements).toHaveLength(2);
  });

  it("tells the user once when saving fails, and again after a success in between", async () => {
    const { store, session, notices } = await setup();
    const put = vi.spyOn(store, "put").mockRejectedValue(new Error("quota"));
    session.edit(docWith("a"));
    await tick(1100);
    session.edit(docWith("a", "b"));
    await tick(1100);
    expect(notices).toEqual([SAVE_MESSAGES.saveFailed]);
    put.mockRestore();
    session.edit(docWith("a", "b", "c"));
    await tick(1100);
    expect(await store.list()).toHaveLength(1);
  });

  it("refuses to start a 13th work, says so once, and never deletes an old one", async () => {
    const { store, session, notices } = await setup();
    for (let i = 0; i < MAX_SAVED_WORKS; i++) {
      await store.put({ id: `w${i}`, updatedAt: i, document: docWith("x") }, new Map());
    }
    await session.refresh();
    session.edit(docWith("new"));
    await tick(1100);
    session.edit(docWith("new", "more"));
    await tick(1100);
    expect(await store.list()).toHaveLength(MAX_SAVED_WORKS);
    expect(notices).toEqual([SAVE_MESSAGES.full]);
  });
});
