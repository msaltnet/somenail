import { describe, expect, it } from "vitest";
import { getCanvasDimensions, getCropGuide, moveLayer, placeImage, normalizeRotation, type EditorElement } from "./model";

const element = (id: string): EditorElement => ({
  id, type: "text", text: id, x: 0, y: 0, width: 100,
  fontSize: 20, bold: false, align: "left", color: "#000000",
  fontFamily: "sans-serif",
});

describe("canvas dimensions", () => {
  it.each([
    ["large", "16:9", 1280, 720],
    ["large", "4:3", 1024, 768],
    ["small", "16:9", 640, 360],
    ["small", "4:3", 640, 480],
  ] as const)("resolves the %s %s canvas", (size, ratio, width, height) => {
    expect(getCanvasDimensions(size, ratio)).toEqual({ width, height });
  });
});

describe("image placement", () => {
  it("fits a landscape image without stretching", () => {
    expect(placeImage(1000, 500)).toEqual({ x: 320, y: 200, width: 640, height: 320 });
  });
  it("keeps smaller images at their natural size", () => {
    expect(placeImage(100, 100)).toEqual({ x: 590, y: 310, width: 100, height: 100 });
  });
  it("centers images within the selected aspect ratio", () => {
    expect(placeImage(100, 100, "4:3")).toEqual({ x: 590, y: 430, width: 100, height: 100 });
  });
  it("rejects invalid dimensions", () => {
    expect(() => placeImage(0, 500)).toThrow();
  });
});

describe("layer order", () => {
  const initial = [element("a"), element("b"), element("c")];
  it("moves an element one level toward the front", () => {
    expect(moveLayer(initial, "a", 1).map((item) => item.id)).toEqual(["b", "a", "c"]);
    expect(initial[0].id).toBe("a");
  });
  it("does not go past the edge", () => {
    expect(moveLayer(initial, "a", -1)).toBe(initial);
    expect(moveLayer(initial, "missing", 1)).toBe(initial);
  });
});

describe("image rotation normalization", () => {
  it("normalizes any angle to [-180, 180)", () => {
    expect(normalizeRotation(0)).toBe(0);
    expect(normalizeRotation(45)).toBe(45);
    expect(normalizeRotation(270)).toBe(-90);
    expect(normalizeRotation(-270)).toBe(90);
    expect(normalizeRotation(540)).toBe(-180);
    expect(normalizeRotation(Number.NaN)).toBe(0);
  });
});

describe("crop guide", () => {
  it("shows the 16:9 area centered in a 4:3 canvas", () => {
    expect(getCropGuide("4:3")).toEqual({ other: "16:9", x: 0, y: 120, width: 1280, height: 720 });
  });

  it("shows the 4:3 area centered in a 16:9 canvas", () => {
    expect(getCropGuide("16:9")).toEqual({ other: "4:3", x: 160, y: 0, width: 960, height: 720 });
  });
});
