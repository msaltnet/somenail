import type Konva from "konva";

const PNG_TYPE = "image/png";
export async function renderPng(
  stage: Pick<Konva.Stage, "toBlob">,
  selectionLayer: { hide(): void; show(): void } | null,
  pixelRatio: number,
): Promise<Blob> {
  let encoding: Promise<Blob>;
  selectionLayer?.hide();
  try {
    // Konva snapshots the stage synchronously before encoding the canvas.
    encoding = stage.toBlob({ mimeType: PNG_TYPE, pixelRatio });
  } finally {
    selectionLayer?.show();
  }
  const blob = await encoding;
  if (!blob || blob.type !== PNG_TYPE) {
    throw new Error("PNG를 만들지 못했어요. 다시 시도해 주세요.");
  }
  return blob;
}

export async function copyPng(createPng: () => Promise<Blob>): Promise<void> {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
    throw new Error("이 브라우저에서는 이미지 복사를 지원하지 않아요. PNG 다운로드를 이용해 주세요.");
  }
  const png = createPng();
  try {
    // Start the write before awaiting fonts or encoding to keep the click's user activation.
    await navigator.clipboard.write([new ClipboardItem({ [PNG_TYPE]: png })]);
  } catch {
    await png;
    throw new Error("클립보드에 복사하지 못했어요. 브라우저 권한을 확인하거나 PNG 다운로드를 이용해 주세요.");
  }
}
