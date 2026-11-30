import { describe, expect, it } from "vitest";
import { findFont } from "./fonts";
import { BACKGROUND_PRESETS, TEXT_PRESETS } from "./palette";
import { SAMPLE_WORKS, instantiateSample } from "./samples";

describe("SAMPLE_WORKS", () => {
  it("has exactly three samples with unique ids", () => {
    expect(SAMPLE_WORKS).toHaveLength(3);
    expect(new Set(SAMPLE_WORKS.map((sample) => sample.id)).size).toBe(3);
  });

  it("is text only, using palette colors and known fonts", () => {
    const backgrounds: string[] = BACKGROUND_PRESETS.map((p) => p.value);
    const textColors: string[] = TEXT_PRESETS.map((p) => p.value);
    for (const sample of SAMPLE_WORKS) {
      expect(backgrounds).toContain(sample.document.backgroundColor);
      expect(sample.document.elements.length).toBeGreaterThan(0);
      for (const element of sample.document.elements) {
        expect(element.type).toBe("text");
        if (element.type !== "text") continue;
        expect(textColors).toContain(element.color);
        expect(findFont(element.fontFamily)).toBeDefined();
      }
    }
  });
});

describe("instantiateSample", () => {
  it("copies the document with fresh element ids and leaves the sample untouched", () => {
    const sample = SAMPLE_WORKS[0];
    const originalIds = sample.document.elements.map((element) => element.id);
    const copy = instantiateSample(sample);
    expect(copy).not.toBe(sample.document);
    expect(copy.backgroundColor).toBe(sample.document.backgroundColor);
    expect(copy.elements).toHaveLength(originalIds.length);
    for (const element of copy.elements) expect(originalIds).not.toContain(element.id);
    expect(sample.document.elements.map((element) => element.id)).toEqual(originalIds);
  });
});
