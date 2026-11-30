import { describe, expect, it } from "vitest";
import { findFont } from "./fonts";
import { BACKGROUND_PRESETS, TEXT_PRESETS } from "./palette";
import { SAMPLE_WORKS, instantiateSample } from "./samples";

describe("SAMPLE_WORKS", () => {
  it("has exactly three samples with unique ids", () => {
    expect(SAMPLE_WORKS).toHaveLength(3);
    expect(new Set(SAMPLE_WORKS.map((sample) => sample.id)).size).toBe(3);
  });

  it("uses palette colors and known fonts", () => {
    const backgrounds: string[] = BACKGROUND_PRESETS.map((p) => p.value);
    const textColors: string[] = TEXT_PRESETS.map((p) => p.value);
    for (const sample of SAMPLE_WORKS) {
      expect(backgrounds).toContain(sample.document.backgroundColor);
      expect(sample.document.elements.length).toBeGreaterThan(0);
      for (const element of sample.document.elements) {
        if (element.type === "image") {
          expect(textColors).toContain(element.outlineColor);
          continue;
        }
        expect(textColors).toContain(element.color);
        expect(findFont(element.fontFamily)).toBeDefined();
      }
    }
  });

  it("gives every image layer a source, and every source a layer", () => {
    let withImages = 0;
    for (const sample of SAMPLE_WORKS) {
      const used = sample.document.elements.flatMap((element) => (element.type === "image" ? [element.assetId] : []));
      expect(Object.keys(sample.images ?? {}).sort()).toEqual([...used].sort());
      for (const url of Object.values(sample.images ?? {})) expect(url).toMatch(/\.png/);
      if (used.length > 0) withImages += 1;
    }
    expect(withImages).toBeGreaterThanOrEqual(2);
  });

  it("keeps image layers on the canvas", () => {
    for (const sample of SAMPLE_WORKS) {
      for (const element of sample.document.elements) {
        if (element.type !== "image") continue;
        expect(element.x).toBeGreaterThanOrEqual(0);
        expect(element.y).toBeGreaterThanOrEqual(0);
        expect(element.x + element.width).toBeLessThanOrEqual(1280);
        expect(element.y + element.height).toBeLessThanOrEqual(720);
      }
    }
  });
});

describe("instantiateSample", () => {
  it("copies the document with fresh element ids and leaves the sample untouched", () => {
    const sample = SAMPLE_WORKS[0];
    const originalIds = sample.document.elements.map((element) => element.id);
    const { document: copy } = instantiateSample(sample);
    expect(copy).not.toBe(sample.document);
    expect(copy.backgroundColor).toBe(sample.document.backgroundColor);
    expect(copy.elements).toHaveLength(originalIds.length);
    for (const element of copy.elements) expect(originalIds).not.toContain(element.id);
    expect(sample.document.elements.map((element) => element.id)).toEqual(originalIds);
  });

  it("gives image layers new asset ids and maps each one to the sample's picture", () => {
    const sample = SAMPLE_WORKS.find((candidate) => candidate.images)!;
    const originalIds = Object.keys(sample.images!);
    const { document: copy, imageSources } = instantiateSample(sample);
    const copied = copy.elements.flatMap((element) => (element.type === "image" ? [element] : []));
    expect(copied.length).toBe(originalIds.length);
    expect(imageSources.size).toBe(copied.length);
    for (const element of copied) {
      expect(originalIds).not.toContain(element.assetId);
      expect(Object.values(sample.images!)).toContain(imageSources.get(element.assetId));
    }
    expect(Object.keys(sample.images!)).toEqual(originalIds);
  });
});
