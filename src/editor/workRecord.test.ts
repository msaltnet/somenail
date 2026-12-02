import { describe, expect, it } from "vitest";
import { DEFAULT_FONT, FONTS } from "./fonts";
import type { ImageElement, TextElement, ThumbnailDocument } from "./model";
import { droppedElementCount, imageAssetIds, parseDocument, shouldSave } from "./workRecord";

const text = (over: Partial<TextElement> = {}): TextElement => ({
  id: "t1", type: "text", text: "제목", x: 90, y: 122, width: 830, fontSize: 88,
  bold: true, color: "#FFFFFF", align: "left", fontFamily: FONTS[1].value, ...over,
});
const image = (over: Partial<ImageElement> = {}): ImageElement => ({
  id: "i1", type: "image", assetId: "a1", x: 10, y: 20, width: 300, height: 200, rotation: 0,
  outlineStyle: "clean", outlineWidth: 12, outlineColor: "#FFFFFF", ...over,
});
const doc = (...elements: unknown[]) => ({ backgroundColor: "#111827", canvasRatio: "16:9", elements });
const ids = (...values: string[]) => new Set(values);

describe("shouldSave", () => {
  it("does not create a work for an empty document", () => {
    expect(shouldSave({ backgroundColor: "#111827", canvasRatio: "16:9", elements: [] }, null)).toBe(false);
  });
  it("creates a work once there is an element", () => {
    expect(shouldSave({ backgroundColor: "#111827", canvasRatio: "16:9", elements: [text()] }, null)).toBe(true);
  });
  it("keeps saving an existing work even after every element is removed", () => {
    expect(shouldSave({ backgroundColor: "#111827", canvasRatio: "16:9", elements: [] }, "abc")).toBe(true);
  });
});

describe("imageAssetIds", () => {
  it("lists each referenced asset once", () => {
    const d: ThumbnailDocument = {
      backgroundColor: "#111827", canvasRatio: "16:9",
      elements: [image({ id: "i1", assetId: "a1" }), image({ id: "i2", assetId: "a1" }), text(), image({ id: "i3", assetId: "a2" })],
    };
    expect(imageAssetIds(d)).toEqual(["a1", "a2"]);
  });
});

describe("parseDocument", () => {
  it("round-trips a valid document", () => {
    const d = doc(text(), image());
    expect(parseDocument(JSON.parse(JSON.stringify(d)), ids("a1"))).toEqual(d);
  });

  it("rejects anything that is not a document", () => {
    for (const raw of ["x", [], null, undefined, 3]) expect(parseDocument(raw, ids())).toBeNull();
    expect(parseDocument({ backgroundColor: "red", elements: [] }, ids())).toBeNull();
    expect(parseDocument({ backgroundColor: "#111827" }, ids())).toBeNull();
  });

  it("drops only the element with a non-finite number", () => {
    const parsed = parseDocument(doc(text({ id: "bad", x: Number.NaN }), text({ id: "ok" })), ids());
    expect(parsed?.elements.map((e) => e.id)).toEqual(["ok"]);
  });

  it("falls back to the default font and keeps the element", () => {
    const parsed = parseDocument(doc(text({ fontFamily: "'Gone', sans-serif" })), ids());
    expect(parsed?.elements[0]).toMatchObject({ fontFamily: DEFAULT_FONT.value });
  });

  it("drops an image whose blob is missing but keeps the rest", () => {
    const parsed = parseDocument(doc(image({ assetId: "missing" }), text()), ids("a1"));
    expect(parsed?.elements.map((e) => e.type)).toEqual(["text"]);
  });

  it("drops the second element that reuses an id", () => {
    const parsed = parseDocument(doc(text({ id: "same", text: "first" }), text({ id: "same", text: "second" })), ids());
    expect(parsed?.elements).toHaveLength(1);
    expect(parsed?.elements[0]).toMatchObject({ text: "first" });
  });

  it("drops out-of-range values, bad colors, unknown types and enums", () => {
    const parsed = parseDocument(
      doc(
        text({ id: "big", fontSize: 9999 }),
        text({ id: "color", color: "blue" }),
        text({ id: "align", align: "justify" as never }),
        image({ id: "wide", width: 0 }),
        image({ id: "style", outlineStyle: "wavy" as never }),
        { id: "shape", type: "shape" },
        text({ id: "ok" }),
      ),
      ids("a1"),
    );
    expect(parsed?.elements.map((e) => e.id)).toEqual(["ok"]);
  });

  it("normalizes rotation", () => {
    const parsed = parseDocument(doc(image({ rotation: 270 })), ids("a1"));
    expect(parsed?.elements[0]).toMatchObject({ rotation: -90 });
  });
});

describe("droppedElementCount", () => {
  it("counts the stored elements that did not survive parsing", () => {
    const raw = doc(text({ id: "ok" }), text({ id: "bad", x: Number.NaN }), image({ assetId: "gone" }));
    const parsed = parseDocument(raw, ids())!;
    expect(droppedElementCount(raw, parsed)).toBe(2);
  });
  it("is zero for an intact document", () => {
    const raw = doc(text());
    expect(droppedElementCount(raw, parseDocument(raw, ids())!)).toBe(0);
  });
});
