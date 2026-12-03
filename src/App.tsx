import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent } from "react";
import type Konva from "konva";
import CanvasEditor from "./components/CanvasEditor";
import {
  getCanvasDimensions,
  getEditorDimensions,
  initialDocument,
  moveLayer,
  placeImage,
  normalizeRotation,
  type CanvasRatio,
  type CanvasSize,
  type EditorElement,
  type ImageElement,
  type TextElement,
  type ThumbnailDocument,
} from "./editor/model";
import { BACKGROUND_PRESETS, TEXT_PRESETS } from "./editor/palette";
import { copyPng } from "./editor/pngExport";
import { loadImageFile, releaseImage, type ImageAsset } from "./editor/imageLoader";
import { Button, IconButton } from "./ui/Button";
import { ColorField } from "./ui/ColorField";
import { Field, SegmentedControl, type SegmentedOption } from "./ui/Field";
import { Select, type SelectOption } from "./ui/Select";
import { DEFAULT_FONT, FONTS, FONT_CATEGORY_LABELS, drawsBold, findFont, previewFontFamily } from "./editor/fonts";
import { NumberField } from "./ui/NumberField";
import { Icon } from "./ui/Icon";
import { loadSettings, saveSettings } from "./editor/settings";
import { renderStageBlob } from "./editor/renderStage";
import { useWorks } from "./editor/useWorks";
import { WorkSlots } from "./components/WorkSlots";

const FONT_OPTIONS: ReadonlyArray<SelectOption<string>> = FONTS.map((font) => ({
  value: font.value,
  label: font.label,
  group: FONT_CATEGORY_LABELS[font.category],
  labelStyle: {
    fontFamily: previewFontFamily(font.value),
    ["--preview-scale" as string]: font.previewScale ?? 1,
  },
}));

const ALIGN_OPTIONS: ReadonlyArray<SegmentedOption<TextElement["align"]>> = [
  { value: "left", label: "왼쪽 정렬", icon: "align-left" },
  { value: "center", label: "가운데 정렬", icon: "align-center" },
  { value: "right", label: "오른쪽 정렬", icon: "align-right" },
];

const OUTLINE_OPTIONS: ReadonlyArray<SegmentedOption<ImageElement["outlineStyle"]>> = [
  { value: "none", label: "테두리 없음", icon: "outline-none" },
  { value: "clean", label: "깔끔한 테두리", icon: "outline-clean" },
  { value: "rough", label: "종이 컷아웃 테두리", icon: "outline-cutout" },
];

const CANVAS_SIZES: ReadonlyArray<SegmentedOption<CanvasSize>> = [
  { value: "large", label: "큰 캔버스", icon: "canvas-large" },
  { value: "small", label: "작은 캔버스", icon: "canvas-small" },
];

const CANVAS_RATIOS: ReadonlyArray<SegmentedOption<CanvasRatio>> = [
  { value: "16:9", label: "16:9" },
  { value: "4:3", label: "4:3" },
];

const isTypingTarget = (target: EventTarget | null) => {
  return target instanceof HTMLElement &&
    (target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
};

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "요청을 처리하지 못했어요. 다시 시도해 주세요.";
}

/** Remembers the text and outline choices a user makes, as defaults for the next element they add. */
function rememberSettings(patch: Partial<EditorElement>) {
  const p = patch as Partial<Omit<TextElement, "type">> & Partial<Omit<ImageElement, "type">>;
  const text = {
    ...(p.fontFamily !== undefined && { fontFamily: p.fontFamily }),
    ...(p.fontSize !== undefined && { fontSize: p.fontSize }),
    ...(p.bold !== undefined && { bold: p.bold }),
    ...(p.color !== undefined && { color: p.color }),
    ...(p.align !== undefined && { align: p.align }),
  };
  const outline = {
    ...(p.outlineStyle !== undefined && { style: p.outlineStyle }),
    ...(p.outlineWidth !== undefined && { width: p.outlineWidth }),
    ...(p.outlineColor !== undefined && { color: p.outlineColor }),
  };
  if (Object.keys(text).length) saveSettings({ text });
  if (Object.keys(outline).length) saveSettings({ outline });
}

export default function App() {
  const [documentValue, setDocumentValue] = useState<ThumbnailDocument>(() => ({
    ...initialDocument,
    backgroundColor: loadSettings().backgroundColor ?? initialDocument.backgroundColor,
  }));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCropGuide, setShowCropGuide] = useState(true);
  const [availableWidth, setAvailableWidth] = useState(832);
  const [notice, setNotice] = useState<string | null>(null);
  const [canvasSize, setCanvasSize] = useState<CanvasSize>("large");
  const [exportAction, setExportAction] = useState<"copy" | "download" | null>(null);
  const [status, setStatus] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const canvasAreaRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const selectionLayerRef = useRef<Konva.Layer>(null);
  const assetStoreRef = useRef(new Map<string, ImageAsset>());

  const works = useWorks({
    documentValue,
    setDocumentValue,
    assetStoreRef,
    stageRef,
    selectionLayerRef,
    resetSelection: () => setSelectedId(null),
    onNotice: setNotice,
  });

  const selectedIndex = documentValue.elements.findIndex((element) => element.id === selectedId);
  const selected = selectedIndex >= 0 ? documentValue.elements[selectedIndex] : null;
  const isBottom = selectedIndex === 0;
  const isTop = selectedIndex === documentValue.elements.length - 1;
  const hasElements = documentValue.elements.length > 0;
  const canvas = getCanvasDimensions(canvasSize, documentValue.canvasRatio);
  const editorWidth = getEditorDimensions(documentValue.canvasRatio).width;
  // Keep element coordinates stable when the output size changes.
  const pixelRatio = canvas.width / editorWidth;
  const previewWidth = Math.min(canvas.width, availableWidth);
  const scale = previewWidth / editorWidth;

  useEffect(() => {
    const host = canvasAreaRef.current;
    if (!host) return;
    const resize = () => {
      // Fit the paper inside the canvas area's content box (its padding comes from tokens).
      const style = getComputedStyle(host);
      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const available = Math.max(150, host.clientWidth - padding);
      setAvailableWidth(available);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const assets = assetStoreRef.current;
    return () => {
      for (const asset of assets.values()) releaseImage(asset);
      assets.clear();
    };
  }, []);

  // Font highlighted in the open dropdown: shown on the canvas only, never written to the document.
  const [fontPreview, setFontPreview] = useState<{ id: string; fontFamily: string } | null>(null);
  const displayDocument = useMemo<ThumbnailDocument>(() => {
    if (!fontPreview) return documentValue;
    return {
      ...documentValue,
      elements: documentValue.elements.map((element) =>
        element.id === fontPreview.id && element.type === "text"
          ? { ...element, fontFamily: fontPreview.fontFamily }
          : element,
      ),
    };
  }, [documentValue, fontPreview]);

  const updateElement = useCallback((id: string, patch: Partial<EditorElement>) => {
    rememberSettings(patch);
    setDocumentValue((previous) => ({
      ...previous,
      elements: previous.elements.map((element) =>
        element.id === id ? ({ ...element, ...patch } as EditorElement) : element,
      ),
    }));
  }, []);

  const changeBackground = (color: string) => {
    saveSettings({ backgroundColor: color.toUpperCase() });
    setDocumentValue((previous) => ({ ...previous, backgroundColor: color.toUpperCase() }));
  };

  const addText = () => {
    const recent = loadSettings().text ?? {};
    const element: TextElement = {
      id: crypto.randomUUID(),
      type: "text",
      text: "제목을 입력하세요",
      x: 90,
      y: 122,
      width: 830,
      fontSize: recent.fontSize ?? 88,
      bold: recent.bold ?? true,
      color: recent.color ?? (documentValue.backgroundColor === "#FFFFFF" ? "#111827" : "#FFFFFF"),
      align: recent.align ?? "left",
      fontFamily: recent.fontFamily ?? DEFAULT_FONT.value,
    };
    setDocumentValue((previous) => ({ ...previous, elements: [...previous.elements, element] }));
    setSelectedId(element.id);
    setNotice(null);
  };

  const addFiles = async (files: File[]) => {
    const recentOutline = loadSettings().outline ?? {};
    for (const file of files) {
      try {
        const asset = await loadImageFile(file);
        const id = crypto.randomUUID();
        assetStoreRef.current.set(asset.id, asset);
        setDocumentValue((previous) => ({
          ...previous,
          elements: [...previous.elements, {
            id,
            type: "image",
            assetId: asset.id,
            ...placeImage(asset.image.naturalWidth, asset.image.naturalHeight, previous.canvasRatio),
            rotation: 0,
            outlineStyle: recentOutline.style ?? "none",
            outlineWidth: recentOutline.width ?? 12,
            outlineColor: recentOutline.color ?? "#FFFFFF",
          }],
        }));
        setSelectedId(id);
        setNotice(null);
      } catch (error) {
        setNotice(getErrorMessage(error));
      }
    }
  };

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    void addFiles(files);
  };

  const onImageDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const files = Array.from(event.dataTransfer.files);
    if (files.length) void addFiles(files);
  };

  const removeSelected = useCallback(() => {
    if (!selectedId) return;
    const element = documentValue.elements.find((item) => item.id === selectedId);
    if (element?.type === "image") {
      const asset = assetStoreRef.current.get(element.assetId);
      if (asset) {
        releaseImage(asset);
        assetStoreRef.current.delete(element.assetId);
      }
    }
    setDocumentValue((previous) => ({
      ...previous,
      elements: previous.elements.filter((item) => item.id !== selectedId),
    }));
    setSelectedId(null);
  }, [documentValue.elements, selectedId]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      if ((event.key === "Delete" || event.key === "Backspace") && selectedId) {
        event.preventDefault();
        removeSelected();
      }
      if (event.key === "Escape") setSelectedId(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [removeSelected, selectedId]);

  const shiftSelected = (direction: -1 | 1) => {
    if (!selectedId) return;
    setDocumentValue((previous) => ({
      ...previous,
      elements: moveLayer(previous.elements, selectedId, direction),
    }));
  };

  const createPng = async () => {
    const stage = stageRef.current;
    if (!stage) throw new Error("편집 캔버스를 찾지 못했어요. 페이지를 새로고침해 주세요.");
    const blob = await renderStageBlob(stage, selectionLayerRef.current, documentValue.elements, {
      mimeType: "image/png",
      pixelRatio,
    });
    if (!blob || blob.type !== "image/png") {
      throw new Error("PNG를 만들지 못했어요. 다시 시도해 주세요.");
    }
    return blob;
  };

  const exportPng = async (action: "copy" | "download") => {
    if (exportAction) return;
    setExportAction(action);
    setNotice(null);
    setStatus("");
    try {
      if (action === "copy") {
        await copyPng(createPng);
        setStatus("이미지를 복사했어요. 원하는 곳에 붙여넣으세요.");
        return;
      }
      const blob = await createPng();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "somenail-thumbnail.png";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setStatus("PNG 다운로드를 시작했어요.");
    } catch (error) {
      setNotice(getErrorMessage(error));
    } finally {
      setExportAction(null);
    }
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img className="brand-mark" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={28} height={28} />
          <span className="brand-name">somenail<span className="brand-dot">.</span></span>
        </div>
        <div className="export-controls">
          <Button
            size="sm"
            onClick={() => void exportPng("copy")}
            busy={exportAction === "copy"}
            disabled={exportAction === "download"}
          >
            이미지 복사
          </Button>
          <Button
            size="sm"
            variant="primary"
            icon="download"
            onClick={() => void exportPng("download")}
            busy={exportAction === "download"}
            disabled={exportAction === "copy"}
          >
            PNG 다운로드
          </Button>
        </div>
      </header>

      <div className="studio">
        <aside className="sidebar" aria-label="편집 도구">
          <section className="panel panel--background" aria-labelledby="panel-bg-title">
            <div className="panel__header">
              <h2 className="panel__title" id="panel-bg-title">배경</h2>
              <div className="canvas-controls">
                <SegmentedControl
                  legend="캔버스 크기"
                  hideLegend
                  name="canvas-size"
                  value={canvasSize}
                  options={CANVAS_SIZES}
                  onChange={setCanvasSize}
                  disabled={exportAction !== null}
                />
                <SegmentedControl
                  legend="캔버스 비율"
                  hideLegend
                  name="canvas-ratio"
                  value={documentValue.canvasRatio}
                  options={CANVAS_RATIOS}
                  onChange={(canvasRatio) => setDocumentValue((previous) => ({ ...previous, canvasRatio }))}
                  disabled={exportAction !== null}
                />
              </div>
            </div>
            <ColorField
              id="background-color"
              label="배경색"
              subject="배경색"
              hideLabel
              value={documentValue.backgroundColor}
              presets={BACKGROUND_PRESETS}
              onChange={changeBackground}
            />
          </section>

          <section className="panel panel--add" aria-labelledby="panel-add-title">
            <div className="panel__header">
              <h2 className="panel__title" id="panel-add-title">추가</h2>
            </div>
            <input
              ref={imageInputRef}
              className="visually-hidden"
              type="file"
              accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
              multiple
              onChange={onFileChange}
              aria-label="이미지 파일 선택"
              tabIndex={-1}
            />
            <div className="add-actions">
              <Button size="lg" icon="image" onClick={() => imageInputRef.current?.click()} aria-describedby="add-hint">
                이미지
              </Button>
              <Button size="lg" icon="text" onClick={addText}>
                텍스트
              </Button>
            </div>
            <p className="field__hint" id="add-hint">PNG·JPG·WebP, 20MB까지. 캔버스에 끌어다 놓아도 됩니다.</p>
          </section>

          {selected && (
            <section className="panel panel--selected" aria-labelledby="panel-selected-title">
              <div className="panel__header">
                <Icon name={selected.type === "text" ? "text" : "image"} size="md" />
                <h2 className="panel__title" id="panel-selected-title">
                  {selected.type === "text" ? "텍스트" : "이미지"}
                </h2>
                <div className="panel__actions" role="toolbar" aria-label="레이어">
                  <IconButton icon="layer-backward" label="뒤로 보내기" iconSize="md" disabled={isBottom} onClick={() => shiftSelected(-1)} />
                  <IconButton icon="layer-forward" label="앞으로 가져오기" iconSize="md" disabled={isTop} onClick={() => shiftSelected(1)} />
                  <IconButton icon="trash" variant="danger" label="삭제 (Delete)" onClick={removeSelected} />
                  <span className="panel__actions-divider" aria-hidden="true" />
                  <IconButton icon="close" label="선택 해제 (Esc)" onClick={() => setSelectedId(null)} />
                </div>
              </div>

              {selected.type === "text" ? (
                <div className="panel__body">
                  <Field label="텍스트 내용" htmlFor="text-content" hideLabel>
                    <textarea
                      id="text-content"
                      className="input"
                      rows={3}
                      value={selected.text}
                      onChange={(event) => updateElement(selected.id, { text: event.target.value })}
                    />
                  </Field>
                  <div className="control-row">
                    <Select
                      id="font-family"
                      label="글꼴"
                      className="control-row__grow"
                      value={selected.fontFamily}
                      options={FONT_OPTIONS}
                      stepWhenClosed
                      onChange={(fontFamily) => updateElement(selected.id, { fontFamily })}
                      onPreview={(fontFamily) => setFontPreview(fontFamily === null ? null : { id: selected.id, fontFamily })}
                    />
                    <Button
                      className="btn--square"
                      pressed={drawsBold(selected.fontFamily, selected.bold)}
                      disabled={findFont(selected.fontFamily)?.hasBold === false}
                      aria-label="굵게"
                      title={findFont(selected.fontFamily)?.hasBold === false ? "이 글꼴은 굵기가 하나예요" : "굵게"}
                      onClick={() => updateElement(selected.id, { bold: !selected.bold })}
                    >
                      <Icon name="bold" size="md" />
                    </Button>
                  </div>
                  <div className="control-row">
                    <NumberField
                      id="font-size"
                      label="글자 크기"
                      value={selected.fontSize}
                      min={12}
                      max={300}
                      step={4}
                      unit="px"
                      stepper
                      onChange={(fontSize) => updateElement(selected.id, { fontSize })}
                    />
                    <SegmentedControl
                      legend="정렬"
                      hideLegend
                      name="text-align"
                      value={selected.align}
                      options={ALIGN_OPTIONS}
                      onChange={(align) => updateElement(selected.id, { align })}
                    />
                  </div>
                  <ColorField
                    id="text-color"
                    label="글자색"
                    subject="글자색"
                    hideLabel
                    value={selected.color}
                    presets={TEXT_PRESETS}
                    onChange={(color) => updateElement(selected.id, { color })}
                  />
                </div>
              ) : (
                <div className="panel__body">
                  <div className="slider-row">
                    <span className="slider-row__icon" title="회전"><Icon name="angle" size="md" /></span>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      aria-label="회전 각도"
                      value={selected.rotation}
                      onChange={(event) => updateElement(selected.id, { rotation: Number(event.target.value) })}
                    />
                    <NumberField
                      id="image-rotation"
                      label="회전 각도"
                      value={selected.rotation}
                      min={-180}
                      max={180}
                      unit="°"
                      onChange={(rotation) => updateElement(selected.id, { rotation: normalizeRotation(rotation) })}
                    />
                    <IconButton
                      icon="reset"
                      label="회전 초기화"
                      disabled={selected.rotation === 0}
                      onClick={() => updateElement(selected.id, { rotation: 0 })}
                    />
                  </div>
                  <hr className="panel__divider" />
                  <SegmentedControl
                    legend="테두리"
                    name="outline-style"
                    value={selected.outlineStyle}
                    options={OUTLINE_OPTIONS}
                    onChange={(outlineStyle) => updateElement(selected.id, { outlineStyle })}
                  />
                  {selected.outlineStyle !== "none" && (
                    <>
                      <div className="slider-row">
                        <span className="slider-row__icon" title="두께"><Icon name="stroke-width" size="md" /></span>
                        <input
                          id="outline-width"
                          type="range"
                          min={3}
                          max={30}
                          step={1}
                          aria-label="테두리 두께"
                          aria-valuetext={`${selected.outlineWidth}px`}
                          value={selected.outlineWidth}
                          onChange={(event) => updateElement(selected.id, { outlineWidth: Number(event.target.value) })}
                        />
                        <output className="slider-row__value" htmlFor="outline-width">{selected.outlineWidth}px</output>
                      </div>
                      <ColorField
                        id="outline-color"
                        label="테두리 색"
                        subject="테두리 색"
                        hideLabel
                        value={selected.outlineColor}
                        onChange={(outlineColor) => updateElement(selected.id, { outlineColor })}
                      />
                      {assetStoreRef.current.get(selected.assetId)?.hasTransparency === false && (
                        <p className="field__hint">
                          배경이 있는 사진은 사각형을 따라 그려져요. 피사체만 두르려면 투명 배경 PNG·WebP를 쓰세요.
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}
            </section>
          )}

          <WorkSlots
            slots={works.slots}
            currentId={works.currentId}
            onNew={() => void works.startNew()}
            onOpen={(slot) => void works.openSlot(slot)}
            onRemove={(id) => void works.removeWork(id)}
          />

          <p className="sidebar-note">
            <Icon name="lock" />
            <span>
              {works.saveAvailable
                ? "새로고침해도 유지돼요. 다만 이 브라우저에서만 보관됩니다."
                : "이 브라우저에서는 작업이 저장되지 않아요. 새로고침하면 사라집니다."}
            </span>
          </p>
        </aside>

        <main
          className={"workspace" + (isDragging ? " is-dragging" : "")}
          aria-label="캔버스"
          onDragOver={(event) => {
            event.preventDefault();
            if (event.dataTransfer.types.includes("Files")) setIsDragging(true);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDragging(false);
          }}
          onDrop={onImageDrop}
        >
          <div className="workspace-content" ref={canvasAreaRef}>
            <div className="canvas-column" style={{ width: previewWidth }}>
              <div className="workspace-bar">
                <span className="tabular">{canvas.width} × {canvas.height} px</span>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm btn--toggle"
                  aria-pressed={showCropGuide}
                  onClick={() => setShowCropGuide((value) => !value)}
                >
                  {documentValue.canvasRatio === "4:3" ? "16:9" : "4:3"} 크롭 가이드
                </button>
                <span className="tabular">보기 {Math.round(previewWidth / canvas.width * 100)}%</span>
              </div>
              <div className="canvas-paper">
                <CanvasEditor
                  documentValue={displayDocument}
                  assets={assetStoreRef.current}
                  selectedId={selectedId}
                  scale={scale}
                  stageRef={stageRef}
                  selectionLayerRef={selectionLayerRef}
                  showCropGuide={showCropGuide}
                  onSelect={setSelectedId}
                  onChange={updateElement}
                />
              </div>
              {hasElements ? (
                <p className="canvas-hint canvas-hint--keys"><kbd>Delete</kbd> 삭제 · <kbd>Esc</kbd> 선택 해제</p>
              ) : (
                <p className="canvas-hint">이미지나 텍스트를 추가해 시작하세요.</p>
              )}
            </div>
            {isDragging && <div className="drop-indicator">놓으면 이미지를 추가합니다</div>}
          </div>
        </main>
      </div>

      {(notice || status) && (
        <div className={"notice notice--toast" + (notice ? " notice--error" : "")}>
          <p className="notice__body" role={notice ? "alert" : "status"}>{notice ?? status}</p>
          <IconButton icon="close" label="알림 닫기" onClick={() => {
            setNotice(null);
            setStatus("");
          }} />
        </div>
      )}
    </div>
  );
}
