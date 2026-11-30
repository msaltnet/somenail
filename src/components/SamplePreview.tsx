import { CANVAS_HEIGHT, CANVAS_WIDTH, type ThumbnailDocument } from "../editor/model";
import { drawsBold, previewFontFamily } from "../editor/fonts";

/** A light, approximate drawing of a text-only document, used for sample slots (saved works use a stored image). */
export function SamplePreview({ document }: { document: ThumbnailDocument }) {
  return (
    <svg className="slot__art" viewBox={`0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`} aria-hidden="true" focusable="false">
      <rect width={CANVAS_WIDTH} height={CANVAS_HEIGHT} fill={document.backgroundColor} />
      {document.elements.map((element) => {
        if (element.type !== "text") return null;
        const anchorX =
          element.align === "center" ? element.x + element.width / 2
          : element.align === "right" ? element.x + element.width
          : element.x;
        return (
          <text
            key={element.id}
            fill={element.color}
            fontSize={element.fontSize}
            fontWeight={drawsBold(element.fontFamily, element.bold) ? 700 : 400}
            textAnchor={element.align === "center" ? "middle" : element.align === "right" ? "end" : "start"}
            style={{ fontFamily: previewFontFamily(element.fontFamily) }}
          >
            {element.text.split("\n").map((line, index) => (
              <tspan key={index} x={anchorX} y={element.y + element.fontSize * (0.85 + index)}>
                {line}
              </tspan>
            ))}
          </text>
        );
      })}
    </svg>
  );
}
