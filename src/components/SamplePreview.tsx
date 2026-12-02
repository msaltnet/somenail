import { getEditorDimensions, type ThumbnailDocument } from "../editor/model";
import { drawsBold, previewFontFamily } from "../editor/fonts";

/** A light, approximate drawing of a sample (no outlines), used for sample slots; saved works use a stored image. */
export function SamplePreview({ document, images }: { document: ThumbnailDocument; images?: Readonly<Record<string, string>> }) {
  const { width: CANVAS_WIDTH, height: CANVAS_HEIGHT } = getEditorDimensions(document.canvasRatio);
  return (
    <svg className="slot__art" viewBox={`0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`} aria-hidden="true" focusable="false">
      <rect width={CANVAS_WIDTH} height={CANVAS_HEIGHT} fill={document.backgroundColor} />
      {document.elements.map((element) => {
        if (element.type === "image") {
          const href = images?.[element.assetId];
          if (!href) return null;
          return (
            <image
              key={element.id}
              href={href}
              x={element.x}
              y={element.y}
              width={element.width}
              height={element.height}
              preserveAspectRatio="none"
              transform={`rotate(${element.rotation} ${element.x + element.width / 2} ${element.y + element.height / 2})`}
            />
          );
        }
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
