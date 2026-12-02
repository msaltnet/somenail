import type Konva from "konva";
import { drawsBold, ensureFontLoaded } from "./fonts";
import type { EditorElement } from "./model";

/**
 * Renders the stage to an image without the selection handles. Text fonts are loaded first so
 * the picture never shows a fallback face. Resolves null when the browser cannot produce a blob.
 */
export async function renderStageBlob(
  stage: Konva.Stage,
  selectionLayer: Konva.Layer | null,
  elements: readonly EditorElement[],
  options: { pixelRatio: number; mimeType: string },
): Promise<Blob | null> {
  await Promise.all(
    elements.map((element) =>
      element.type === "text"
        ? ensureFontLoaded(element.fontFamily, drawsBold(element.fontFamily, element.bold), element.text)
        : null,
    ),
  );
  await document.fonts.ready;
  // Selection handles live on their own layer, outside exported content.
  selectionLayer?.hide();
  stage.draw();
  try {
    return await stage.toBlob({ mimeType: options.mimeType, pixelRatio: options.pixelRatio });
  } finally {
    selectionLayer?.show();
    stage.draw();
  }
}
