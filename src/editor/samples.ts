import { FONTS } from "./fonts";
import type { TextElement, ThumbnailDocument } from "./model";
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

/** Text-only starting points: no images, so they ship as plain data. */
export const SAMPLE_WORKS: readonly SampleWork[] = [
  {
    id: "sample-vlog",
    name: "굵은 제목",
    document: {
      backgroundColor: "#111827",
      elements: [
        title("vlog-title", "오늘의 브이로그", { y: 210, fontSize: 132, color: "#F2E27A", fontFamily: font("검은고딕"), bold: false }),
        title("vlog-sub", "일상 기록 #12", { y: 400, fontSize: 64, color: "#FFFFFF", bold: false }),
      ],
    },
  },
  {
    id: "sample-note",
    name: "손글씨 메모",
    document: {
      backgroundColor: "#F5EDE3",
      elements: [
        title("note-title", "천천히,\n그래도 꾸준히", {
          x: 140, y: 190, width: 1000, fontSize: 150, color: "#111827",
          fontFamily: font("나눔손글씨 붓"), bold: false, align: "center",
        }),
      ],
    },
  },
  {
    id: "sample-review",
    name: "명조 리뷰",
    document: {
      backgroundColor: "#234B45",
      elements: [
        title("review-title", "한 달 써본 솔직 후기", {
          x: 120, y: 200, width: 1040, fontSize: 104, color: "#F5EDE3",
          fontFamily: font("본명조"), align: "center",
        }),
        title("review-sub", "장점과 아쉬운 점", {
          x: 120, y: 420, width: 1040, fontSize: 56, color: "#A7D9B4",
          fontFamily: font("본명조"), bold: false, align: "center",
        }),
      ],
    },
  },
];

/** A fresh, editable copy: the sample itself is never modified, and element ids are new. */
export function instantiateSample(sample: SampleWork): ThumbnailDocument {
  const copy = structuredClone(sample.document);
  return { ...copy, elements: copy.elements.map((element) => ({ ...element, id: crypto.randomUUID() })) };
}
