import { useEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";
import {
  Group, Image as KonvaImage, Layer, Path, Rect, Stage, Text, Transformer,
} from "react-konva";
import type Konva from "konva";
import {
  getCropGuide, getEditorDimensions, normalizeRotation,
  type EditorElement, type ImageElement, type ThumbnailDocument,
} from "../editor/model";
import { createOutlinePaths } from "../editor/outline";
import { CANVAS_UI } from "../design/tokens";
import type { ImageAsset } from "../editor/imageLoader";
import { drawsBold, ensureFontLoaded } from "../editor/fonts";

type Props = {
  documentValue: ThumbnailDocument;
  assets: Map<string, ImageAsset>;
  selectedId: string | null;
  scale: number;
  stageRef: RefObject<Konva.Stage | null>;
  selectionLayerRef: RefObject<Konva.Layer | null>;
  showCropGuide: boolean;
  onSelect: (id: string | null) => void;
  onChange: (id: string, patch: Partial<EditorElement>) => void;
};

type ImageNodeProps = {
  element: ImageElement;
  asset: ImageAsset;
  bindNode: (id: string, node: Konva.Node | null) => void;
  onSelect: (id: string) => void;
  onChange: (id: string, patch: Partial<ImageElement>) => void;
};

function ImageNode({ element, asset, bindNode, onSelect, onChange }: ImageNodeProps) {
  // Cache SVG paths: moving, rotating, or changing their color never retraces the image.
  const outline = useMemo(() => {
    if (element.outlineStyle === "none") return null;
    return createOutlinePaths(
      asset.image,
      element.width,
      element.height,
      element.outlineWidth,
      element.outlineStyle,
    );
  }, [
    asset.image, element.width, element.height,
    element.outlineStyle, element.outlineWidth,
  ]);

  const onTransformEnd = (event: Konva.KonvaEventObject<Event>) => {
    const node = event.target as unknown as Konva.Group;
    const width = Math.max(20, element.width * Math.abs(node.scaleX()));
    const height = Math.max(20, element.height * Math.abs(node.scaleY()));
    const rotation = normalizeRotation(node.rotation());
    node.scale({ x: 1, y: 1 });
    onChange(element.id, {
      x: node.x() - width / 2, y: node.y() - height / 2,
      width, height, rotation,
    });
  };

  return (
    <Group
      ref={(node) => bindNode(element.id, node)}
      x={element.x + element.width / 2}
      y={element.y + element.height / 2}
      offsetX={element.width / 2}
      offsetY={element.height / 2}
      rotation={element.rotation}
      draggable
      onClick={() => onSelect(element.id)}
      onTap={() => onSelect(element.id)}
      onDragEnd={(event) => {
        onChange(element.id, {
          x: event.target.x() - element.width / 2,
          y: event.target.y() - element.height / 2,
        });
      }}
      onTransformEnd={onTransformEnd}
    >
      {outline && (
        <Group
          listening={false}
          x={-outline.padding / outline.scale}
          y={-outline.padding / outline.scale}
          scaleX={1 / outline.scale}
          scaleY={1 / outline.scale}
        >
          {outline.paths.map((path, index) => (
            element.outlineStyle === "rough" ? (
              // Filled paper cutout with a soft drop shadow, like a printed sticker.
              <Path
                key={index}
                data={path}
                fill={element.outlineColor}
                strokeEnabled={false}
                shadowColor="#000000"
                shadowOpacity={0.45}
                shadowBlur={18 * outline.scale}
                shadowOffsetX={3 * outline.scale}
                shadowOffsetY={6 * outline.scale}
                listening={false}
              />
            ) : (
              <Path
                key={index}
                data={path}
                fillEnabled={false}
                stroke={element.outlineColor}
                strokeWidth={element.outlineWidth * outline.scale * 2}
                lineCap="round"
                lineJoin="round"
                listening={false}
              />
            )
          ))}
        </Group>
      )}
      <KonvaImage
        image={asset.image}
        x={0}
        y={0}
        width={element.width}
        height={element.height}
      />
    </Group>
  );
}

export default function CanvasEditor({
  documentValue,
  assets,
  selectedId,
  scale,
  stageRef,
  selectionLayerRef,
  showCropGuide,
  onSelect,
  onChange,
}: Props) {
  const nodes = useRef(new Map<string, Konva.Node>());
  const transformerRef = useRef<Konva.Transformer>(null);
  const selected = documentValue.elements.find((element) => element.id === selectedId);
  const { width, height } = getEditorDimensions(documentValue.canvasRatio);
  const guide = getCropGuide(documentValue.canvasRatio);

  useEffect(() => {
    const transformer = transformerRef.current;
    if (!transformer) return;
    const node = selectedId ? nodes.current.get(selectedId) : undefined;
    transformer.nodes(node ? [node] : []);
    transformer.getLayer()?.batchDraw();
  }, [selectedId, documentValue.elements, assets]);

  // A white halo keeps the action-colored border visible on any user background.
  useEffect(() => {
    transformerRef.current?.findOne(".back")?.setAttrs({
      shadowColor: CANVAS_UI.selectionHalo,
      shadowBlur: CANVAS_UI.haloWidth / scale,
      shadowOpacity: 1,
      shadowForStrokeEnabled: true,
    });
    transformerRef.current?.getLayer()?.batchDraw();
  }, [scale]);

  // Web font subsets load on demand. Once the glyphs arrive, re-measure the text
  // (Konva only measures on attribute changes) and redraw so wrapping and the selection box are right.
  const fontKey = documentValue.elements
    .map((element) => (element.type === "text" ? `${element.id}|${element.fontFamily}|${element.bold}|${element.text}` : ""))
    .join("\n");
  useEffect(() => {
    let cancelled = false;
    const texts = documentValue.elements.filter((element) => element.type === "text");
    void Promise.all(texts.map((element) => ensureFontLoaded(element.fontFamily, drawsBold(element.fontFamily, element.bold), element.text))).then(() => {
      if (cancelled) return;
      for (const element of texts) {
        const node = nodes.current.get(element.id) as Konva.Text | undefined;
        if (!node) continue;
        // Toggling an attribute is Konva's public way to trigger a re-measure.
        node.fontFamily("");
        node.fontFamily(element.fontFamily);
      }
      transformerRef.current?.forceUpdate();
      stageRef.current?.batchDraw();
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fontKey captures every text input that matters
  }, [fontKey]);

  const bindNode = (id: string, node: Konva.Node | null) => {
    if (node) nodes.current.set(id, node);
    else nodes.current.delete(id);
  };

  const updateTextWidth = (id: string, node: Konva.Node) => {
    const width = Math.max(80, node.width() * Math.abs(node.scaleX()));
    node.scale({ x: 1, y: 1 });
    onChange(id, { x: node.x(), y: node.y(), width });
  };

  return (
    <div
      className="canvas-frame"
      style={{ width: width * scale, height: height * scale }}
      aria-label="썸네일 편집 캔버스"
    >
      <div className="canvas-scaled" style={{ transform: "scale(" + scale + ")" }}>
        <Stage
          ref={stageRef}
          width={width}
          height={height}
          onMouseDown={(event) => {
            if (event.target === event.target.getStage() || event.target.name() === "background") {
              onSelect(null);
            }
          }}
          onTouchStart={(event) => {
            if (event.target === event.target.getStage() || event.target.name() === "background") {
              onSelect(null);
            }
          }}
        >
          <Layer>
            <Rect
              name="background"
              x={0}
              y={0}
              width={width}
              height={height}
              fill={documentValue.backgroundColor}
            />
            {documentValue.elements.map((element) => {
              if (element.type === "image") {
                const asset = assets.get(element.assetId);
                if (!asset) return null;
                return (
                  <ImageNode
                    key={element.id}
                    element={element}
                    asset={asset}
                    bindNode={bindNode}
                    onSelect={(id) => onSelect(id)}
                    onChange={(id, patch) => onChange(id, patch)}
                  />
                );
              }
              return (
                <Text
                  key={element.id}
                  ref={(node) => bindNode(element.id, node)}
                  x={element.x}
                  y={element.y}
                  width={element.width}
                  text={element.text}
                  fontSize={element.fontSize}
                  fontFamily={element.fontFamily}
                  fontStyle={drawsBold(element.fontFamily, element.bold) ? "bold" : "normal"}
                  fill={element.color}
                  align={element.align}
                  wrap="word"
                  lineHeight={1.16}
                  draggable
                  onClick={() => onSelect(element.id)}
                  onTap={() => onSelect(element.id)}
                  onDragEnd={(event) => {
                    onChange(element.id, {
                      x: event.target.x(),
                      y: event.target.y(),
                    });
                  }}
                  onTransformEnd={(event) => updateTextWidth(element.id, event.target)}
                />
              );
            })}
          </Layer>
          <Layer ref={selectionLayerRef}>
            {/* Crop guide: dims the strips that a center crop to the other ratio would cut off. Editor-only. */}
            <Group listening={false} visible={showCropGuide}>
              {guide.y > 0 && (
                <>
                  <Rect x={0} y={0} width={width} height={guide.y} fill="rgba(0,0,0,0.35)" />
                  <Rect x={0} y={guide.y + guide.height} width={width} height={height - guide.y - guide.height} fill="rgba(0,0,0,0.35)" />
                </>
              )}
              {guide.x > 0 && (
                <>
                  <Rect x={0} y={0} width={guide.x} height={height} fill="rgba(0,0,0,0.35)" />
                  <Rect x={guide.x + guide.width} y={0} width={width - guide.x - guide.width} height={height} fill="rgba(0,0,0,0.35)" />
                </>
              )}
              <Rect
                x={guide.x} y={guide.y} width={guide.width} height={guide.height}
                stroke="#FFFFFF" strokeWidth={2 / scale} dash={[10 / scale, 8 / scale]}
                shadowColor="rgba(0,0,0,0.6)" shadowBlur={2 / scale}
              />
              <Text
                x={guide.x + 10 / scale} y={guide.y + 8 / scale}
                text={`${guide.other} 크롭 영역`} fontSize={14 / scale} fill="#FFFFFF"
                shadowColor="rgba(0,0,0,0.7)" shadowBlur={2 / scale}
              />
            </Group>
            <Transformer
              ref={transformerRef}
              rotateEnabled={selected?.type === "image"}
              flipEnabled={false}
              keepRatio={selected?.type === "image"}
              enabledAnchors={
                selected?.type === "text"
                  ? ["middle-left", "middle-right"]
                  : ["top-left", "top-right", "bottom-left", "bottom-right"]
              }
              // Sizes are divided by the view scale so handles keep one on-screen size.
              borderStroke={CANVAS_UI.selection}
              borderStrokeWidth={CANVAS_UI.borderWidth / scale}
              anchorFill={CANVAS_UI.anchorFill}
              anchorStroke={CANVAS_UI.anchorStroke}
              anchorStrokeWidth={1.5 / scale}
              anchorSize={CANVAS_UI.anchorSize / scale}
              anchorCornerRadius={CANVAS_UI.anchorRadius / scale}
              rotateAnchorOffset={28 / scale}
              anchorStyleFunc={(anchor) => {
                anchor.shadowColor(CANVAS_UI.anchorShadow);
                anchor.shadowBlur(3 / scale);
                anchor.shadowOpacity(1);
              }}
              boundBoxFunc={(oldBox, newBox) => {
                if (Math.abs(newBox.width) < 30 || Math.abs(newBox.height) < 18) {
                  return oldBox;
                }
                return newBox;
              }}
            />
          </Layer>
        </Stage>
      </div>
    </div>
  );
}
