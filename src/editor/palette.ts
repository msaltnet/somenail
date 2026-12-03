/** Ten curated colors for each editing context.
 * Backgrounds are chosen to contrast with the text presets (dark tones for light text, soft tints for charcoal text);
 * none duplicates a text preset value.
 * Text accent colors are approximations sampled from the supplied thumbnail references.
 */
export const BACKGROUND_PRESETS = [
  { name: "네이비", value: "#111827" },
  { name: "슬레이트", value: "#374151" },
  { name: "잉크블루", value: "#1E3A5F" },
  { name: "코발트", value: "#4069DB" },
  { name: "포레스트", value: "#234B45" },
  { name: "플럼", value: "#5B3F80" },
  { name: "와인", value: "#5A1F2E" },
  { name: "에스프레소", value: "#2B1D17" },
  { name: "블러시", value: "#F6D5D8" },
  { name: "버터", value: "#FBE9A6" },
] as const;

export const TEXT_PRESETS = [
  { name: "화이트", value: "#FFFFFF" },
  { name: "차콜", value: "#111827" },
  { name: "아이보리", value: "#F5EDE3" },
  { name: "핑크", value: "#EF9BA3" },
  { name: "옐로", value: "#F2E27A" },
  { name: "스카이", value: "#8FC2FF" },
  { name: "민트", value: "#A7D9B4" },
  { name: "라벤더", value: "#B6AAFF" },
  { name: "코랄", value: "#FF8D6D" },
  { name: "레드", value: "#E65454" },
] as const;
