import { describe, expect, it } from "vitest";
import { MAX_SAVED_WORKS, SLOT_COUNT, buildSlots, type SampleWork, type SavedSummary } from "./slots";

const samples: SampleWork[] = ["a", "b", "c"].map((id) => ({
  id,
  name: id,
  document: { backgroundColor: "#111827", canvasRatio: "16:9", elements: [] },
}));
const saved = (count: number): SavedSummary[] =>
  Array.from({ length: count }, (_, i) => ({ id: `w${i}`, updatedAt: 1000 - i }));
const describeSlots = (slots: ReturnType<typeof buildSlots>) =>
  slots.map((slot) => (slot.kind === "saved" ? slot.id : `sample:${slot.sample.id}`));

describe("buildSlots", () => {
  it("exposes the agreed limits", () => {
    expect(SLOT_COUNT).toBe(3);
    expect(MAX_SAVED_WORKS).toBe(12);
  });

  it("shows all samples when nothing is saved", () => {
    expect(describeSlots(buildSlots([], samples))).toEqual(["sample:a", "sample:b", "sample:c"]);
  });

  it("puts saved works first and keeps the first remaining samples", () => {
    expect(describeSlots(buildSlots(saved(1), samples))).toEqual(["w0", "sample:a", "sample:b"]);
    expect(describeSlots(buildSlots(saved(2), samples))).toEqual(["w0", "w1", "sample:a"]);
  });

  it("shows no samples once three works are saved", () => {
    expect(describeSlots(buildSlots(saved(3), samples))).toEqual(["w0", "w1", "w2"]);
  });

  it("lists every saved work in the given order beyond three, up to the cap", () => {
    expect(describeSlots(buildSlots(saved(5), samples))).toEqual(["w0", "w1", "w2", "w3", "w4"]);
    expect(buildSlots(saved(MAX_SAVED_WORKS), samples)).toHaveLength(MAX_SAVED_WORKS);
  });
});
