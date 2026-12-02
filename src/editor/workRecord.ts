import { isHexColor } from "./color";
import { DEFAULT_FONT, FONTS } from "./fonts";
import {
  normalizeRotation,
  type EditorElement,
  type ImageElement,
  type TextElement,
  type ThumbnailDocument,
} from "./model";

/** What the work store keeps for one work. Image bytes live beside it, keyed by asset id. */
export type StoredWork = {
  id: string;
  updatedAt: number;
  document: ThumbnailDocument;
  preview?: Blob;
};

/** A new work needs at least one element; a work that already exists is always kept up to date. */
export function shouldSave(document: ThumbnailDocument, currentId: string | null): boolean {
  return currentId !== null || document.elements.length > 0;
}

export function imageAssetIds(document: ThumbnailDocument): string[] {
  const ids = new Set<string>();
  for (const element of document.elements) if (element.type === "image") ids.add(element.assetId);
  return [...ids];
}

const COORD_LIMIT = 10000;
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const num = (value: unknown, min: number, max: number): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : undefined;
const color = (value: unknown): string | undefined =>
  typeof value === "string" && isHexColor(value) ? value : undefined;
const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | undefined =>
  allowed.includes(value as T) ? (value as T) : undefined;

function parseText(raw: Record<string, unknown>, id: string): TextElement | null {
  const x = num(raw.x, -COORD_LIMIT, COORD_LIMIT);
  const y = num(raw.y, -COORD_LIMIT, COORD_LIMIT);
  const width = num(raw.width, 1, COORD_LIMIT);
  const fontSize = num(raw.fontSize, 8, 400);
  const textColor = color(raw.color);
  const align = oneOf(raw.align, ["left", "center", "right"] as const);
  if (
    typeof raw.text !== "string" || typeof raw.bold !== "boolean" ||
    x === undefined || y === undefined || width === undefined ||
    fontSize === undefined || textColor === undefined || align === undefined
  ) return null;
  const known = FONTS.some((font) => font.value === raw.fontFamily);
  return {
    id, type: "text", text: raw.text, x, y, width, fontSize, bold: raw.bold, color: textColor, align,
    fontFamily: known ? (raw.fontFamily as string) : DEFAULT_FONT.value,
  };
}

function parseImage(raw: Record<string, unknown>, id: string, available: ReadonlySet<string>): ImageElement | null {
  const x = num(raw.x, -COORD_LIMIT, COORD_LIMIT);
  const y = num(raw.y, -COORD_LIMIT, COORD_LIMIT);
  const width = num(raw.width, Number.MIN_VALUE, COORD_LIMIT);
  const height = num(raw.height, Number.MIN_VALUE, COORD_LIMIT);
  const outlineWidth = num(raw.outlineWidth, 1, 200);
  const outlineColor = color(raw.outlineColor);
  const outlineStyle = oneOf(raw.outlineStyle, ["none", "clean", "rough"] as const);
  const rotation = num(raw.rotation, -COORD_LIMIT, COORD_LIMIT);
  if (
    typeof raw.assetId !== "string" || !available.has(raw.assetId) ||
    x === undefined || y === undefined || width === undefined || height === undefined ||
    outlineWidth === undefined || outlineColor === undefined || outlineStyle === undefined ||
    rotation === undefined
  ) return null;
  return {
    id, type: "image", assetId: raw.assetId, x, y, width, height,
    rotation: normalizeRotation(rotation), outlineStyle, outlineWidth, outlineColor,
  };
}

/**
 * Turns whatever was stored into a safe document. A broken document yields null; a broken
 * element is dropped on its own, so one bad layer never costs the user the whole work.
 */
export function parseDocument(raw: unknown, availableImageIds: ReadonlySet<string>): ThumbnailDocument | null {
  if (!isObject(raw) || !Array.isArray(raw.elements)) return null;
  const backgroundColor = color(raw.backgroundColor);
  if (backgroundColor === undefined) return null;
  const seen = new Set<string>();
  const elements: EditorElement[] = [];
  for (const item of raw.elements) {
    if (!isObject(item) || typeof item.id !== "string" || item.id === "" || seen.has(item.id)) continue;
    const element =
      item.type === "text" ? parseText(item, item.id)
      : item.type === "image" ? parseImage(item, item.id, availableImageIds)
      : null;
    if (!element) continue;
    seen.add(element.id);
    elements.push(element);
  }
  // Works saved before ratios existed were all 16:9.
  const canvasRatio = raw.canvasRatio === "4:3" ? "4:3" : "16:9";
  return { backgroundColor, canvasRatio, elements };
}

/** How many stored elements were left out when the document was parsed (bad data or a missing image). */
export function droppedElementCount(raw: unknown, parsed: ThumbnailDocument): number {
  const stored = isObject(raw) && Array.isArray(raw.elements) ? raw.elements.length : 0;
  return Math.max(0, stored - parsed.elements.length);
}
