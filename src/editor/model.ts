export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

import type { OutlineStyle } from "./outline";

export type CanvasSize = "large" | "small";
export type CanvasRatio = "16:9" | "4:3";

const EDITOR_WIDTH = 1280;
const CANVAS_WIDTHS = {
  "16:9": { large: EDITOR_WIDTH, small: 640 },
  "4:3": { large: 1024, small: 640 },
} as const;

export function getCanvasDimensions(size: CanvasSize, ratio: CanvasRatio) {
  return dimensionsForWidth(CANVAS_WIDTHS[ratio][size], ratio);
}

export function getEditorDimensions(ratio: CanvasRatio) {
  return dimensionsForWidth(EDITOR_WIDTH, ratio);
}

/**
 * The area that survives when the work is center-cropped to the other ratio (a 4:3 work shown as 16:9,
 * or the reverse), in editor coordinates. `other` is that ratio; the rest of the canvas is cut off.
 */
export function getCropGuide(ratio: CanvasRatio): { other: CanvasRatio; x: number; y: number; width: number; height: number } {
  const canvas = getEditorDimensions(ratio);
  if (ratio === "4:3") {
    const height = canvas.width / 16 * 9;
    return { other: "16:9", x: 0, y: (canvas.height - height) / 2, width: canvas.width, height };
  }
  const width = canvas.height / 3 * 4;
  return { other: "4:3", x: (canvas.width - width) / 2, y: 0, width, height: canvas.height };
}

function dimensionsForWidth(width: number, ratio: CanvasRatio) {
  const height = ratio === "16:9" ? width / 16 * 9 : width / 4 * 3;
  return { width, height };
}

export type Align = "left" | "center" | "right";

/** Normalize angles after wheel/Transformer rotations. */
export function normalizeRotation(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0;
  const normalized = ((degrees + 180) % 360 + 360) % 360 - 180;
  return Math.round(normalized * 10) / 10;
}

export type ImageElement = {
  id: string;
  type: "image";
  assetId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  outlineStyle: OutlineStyle;
  outlineWidth: number;
  outlineColor: string;
};

export type TextElement = {
  id: string;
  type: "text";
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  bold: boolean;
  color: string;
  align: Align;
  fontFamily: string;
};

export type EditorElement = ImageElement | TextElement;

export type ThumbnailDocument = {
  backgroundColor: string;
  canvasRatio: CanvasRatio;
  elements: EditorElement[];
};

export const initialDocument: ThumbnailDocument = {
  backgroundColor: "#111827",
  canvasRatio: "16:9",
  elements: [],
};

export function placeImage(
  imageWidth: number,
  imageHeight: number,
  canvasRatio: CanvasRatio = initialDocument.canvasRatio,
): Pick<ImageElement, "x" | "y" | "width" | "height"> {
  if (!(imageWidth > 0 && imageHeight > 0)) {
    throw new Error("이미지 크기를 확인할 수 없습니다.");
  }
  const canvas = getEditorDimensions(canvasRatio);
  const ratio = Math.min(1, canvas.width / 2 / imageWidth, (canvas.height - 150) / imageHeight);
  const width = Math.round(imageWidth * ratio);
  const height = Math.round(imageHeight * ratio);
  return {
    x: Math.round((canvas.width - width) / 2),
    y: Math.round((canvas.height - height) / 2),
    width,
    height,
  };
}

export function moveLayer(
  elements: EditorElement[],
  id: string,
  direction: -1 | 1,
): EditorElement[] {
  const index = elements.findIndex((item) => item.id === id);
  const other = index + direction;
  if (index < 0 || other < 0 || other >= elements.length) return elements;
  const next = [...elements];
  [next[index], next[other]] = [next[other], next[index]];
  return next;
}
