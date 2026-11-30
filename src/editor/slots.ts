import type { ThumbnailDocument } from "./model";

export const SLOT_COUNT = 3;
export const MAX_SAVED_WORKS = 12;

export type SavedSummary = { id: string; updatedAt: number; preview?: Blob };
export type SampleWork = { id: string; name: string; document: ThumbnailDocument };
export type Slot = ({ kind: "saved" } & SavedSummary) | { kind: "sample"; sample: SampleWork };

/** Saved works first (given order, newest first); samples fill whatever is left of the three visible slots. */
export function buildSlots(saved: readonly SavedSummary[], samples: readonly SampleWork[]): Slot[] {
  const sampleCount = Math.max(0, SLOT_COUNT - saved.length);
  return [
    ...saved.map((work): Slot => ({ kind: "saved", ...work })),
    ...samples.slice(0, sampleCount).map((sample): Slot => ({ kind: "sample", sample })),
  ];
}
