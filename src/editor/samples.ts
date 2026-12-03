import { FONTS } from "./fonts";
import type { ImageElement, TextElement, ThumbnailDocument } from "./model";
import type { SampleWork } from "./slots";

const font = (label: string) => {
  const option = FONTS.find((candidate) => candidate.label === label);
  if (!option) throw new Error(`Unknown sample font: ${label}`);
  return option.value;
};

const title = (
  id: string,
  text: string,
  overrides: Partial<Omit<TextElement, "id" | "type" | "text">>,
): TextElement => ({
  id,
  type: "text",
  text,
  x: 90,
  y: 122,
  width: 830,
  fontSize: 88,
  bold: true,
  color: "#FFFFFF",
  align: "left",
  fontFamily: font("프리텐다드"),
  ...overrides,
});

const picture = (file: string) => new URL(`../assets/samples/${file}`, import.meta.url).href;

const cutout = (
  id: string,
  assetId: string,
  overrides: Partial<Omit<ImageElement, "id" | "type" | "assetId">>,
): ImageElement => ({
  id,
  type: "image",
  assetId,
  x: 0,
  y: 0,
  width: 500,
  height: 500,
  rotation: 0,
  outlineStyle: "clean",
  outlineWidth: 10,
  outlineColor: "#FFFFFF",
  ...overrides,
});

/** Starting points. Pictures are bundled files; opening a sample copies them into the work like an upload. */
export const SAMPLE_WORKS: readonly SampleWork[] = [
  {
    id: "sample-vlog",
    name: "꿀팁 폭로",
    document: {
      backgroundColor: "#111827",
      canvasRatio: "16:9",
      elements: [
        title("vlog-title", "아직도 이렇게\n사세요?", { y: 110, fontSize: 150, color: "#F2E27A", fontFamily: font("검은고딕"), bold: false }),
        title("vlog-sub", "3분 컷 꿀팁 대방출", { y: 500, fontSize: 68, color: "#EF9BA3", fontFamily: font("도현"), bold: false }),
      ],
    },
  },
  {
    id: "sample-note",
    name: "강아지 스티커",
    document: {
      backgroundColor: "#5B3F80",
      canvasRatio: "16:9",
      elements: [
        title("note-title", "산책 안 가면\n발목 뭅니다", {
          x: 70, y: 190, width: 640, fontSize: 110, color: "#F2E27A",
          fontFamily: font("독도"), bold: false,
        }),
        cutout("note-photo", "note-photo-asset", {
          x: 680, y: 80, width: 560, height: 559, outlineStyle: "rough", outlineWidth: 12,
        }),
      ],
    },
    images: { "note-photo-asset": picture("sample-corgi.png") },
  },
  {
    id: "sample-review",
    name: "홈트 후기",
    document: {
      backgroundColor: "#234B45",
      canvasRatio: "16:9",
      elements: [
        title("review-title", "한 달 했더니\n거울이 놀람", {
          x: 70, y: 150, width: 560, fontSize: 92, color: "#F2E27A", fontFamily: font("도현"), bold: false,
        }),
        title("review-sub", "홈트 솔직 후기\n(광고 아님)", {
          x: 70, y: 450, width: 560, fontSize: 48, color: "#A7D9B4", fontFamily: font("도현"), bold: false,
        }),
        cutout("review-photo", "review-photo-asset", { x: 560, y: 0, width: 720, height: 720 }),
      ],
    },
    images: { "review-photo-asset": picture("sample-fitness.png") },
  },
];

/**
 * A fresh, editable copy: the sample itself is never modified, and element and asset ids are new.
 * `imageSources` says where to load the picture for each new asset id.
 */
export function instantiateSample(sample: SampleWork): {
  document: ThumbnailDocument;
  imageSources: Map<string, string>;
} {
  const copy = structuredClone(sample.document);
  const assetIds = new Map<string, string>();
  const imageSources = new Map<string, string>();
  const elements = copy.elements.map((element) => {
    if (element.type !== "image") return { ...element, id: crypto.randomUUID() };
    const source = sample.images?.[element.assetId];
    if (!source) throw new Error(`Sample image missing: ${element.assetId}`);
    let assetId = assetIds.get(element.assetId);
    if (!assetId) {
      assetId = crypto.randomUUID();
      assetIds.set(element.assetId, assetId);
      imageSources.set(assetId, source);
    }
    return { ...element, id: crypto.randomUUID(), assetId };
  });
  return { document: { ...copy, elements }, imageSources };
}
