import { afterEach, expect, test, vi } from "vitest";
import { getCanvasDimensions, getEditorDimensions, type CanvasRatio, type CanvasSize } from "./model";
import { copyPng, renderPng } from "./pngExport";

afterEach(() => vi.unstubAllGlobals());

test("starts the clipboard write in the click handler while PNG encoding is pending", async () => {
  const png = new Blob(["thumbnail"], { type: "image/png" });
  let finishEncoding!: (blob: Blob) => void;
  const encoding = new Promise<Blob>((resolve) => { finishEncoding = resolve; });
  let written: Promise<Blob> | undefined;
  class TestClipboardItem {
    constructor(readonly data: Record<string, Promise<Blob>>) {}
  }
  vi.stubGlobal("ClipboardItem", TestClipboardItem);
  vi.stubGlobal("navigator", {
    clipboard: {
      async write([item]: TestClipboardItem[]) {
        written = item.data["image/png"];
        await written;
      },
    },
  });

  const copying = copyPng(() => encoding);
  expect(written).toBe(encoding);
  finishEncoding(png);
  await expect(copying).resolves.toBeUndefined();
});

test.each<[CanvasSize, CanvasRatio, number, number]>([
  ["large", "16:9", 1280, 720],
  ["large", "4:3", 1024, 768],
  ["small", "16:9", 640, 360],
  ["small", "4:3", 640, 480],
])("renders a %s %s PNG without selection handles", async (size, ratio, width, height) => {
  const canvas = getEditorDimensions(ratio);
  const output = getCanvasDimensions(size, ratio);
  let visible = true;
  const selection = { hide: () => { visible = false; }, show: () => { visible = true; } };
  const png = new Blob(["thumbnail"], { type: "image/png" });
  const stage = {
    async toBlob(options: { mimeType: string; pixelRatio: number }) {
      expect(visible).toBe(false);
      expect(options.mimeType).toBe("image/png");
      expect(Math.floor(canvas.width * options.pixelRatio)).toBe(width);
      expect(Math.floor(canvas.height * options.pixelRatio)).toBe(height);
      return png;
    },
  };

  const rendering = renderPng(stage, selection, output.width / canvas.width);
  expect(visible).toBe(true);
  await expect(rendering).resolves.toBe(png);
});
