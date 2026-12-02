import { useEffect, useState } from "react";
import type { Slot } from "../editor/slots";
import { Button, IconButton } from "../ui/Button";
import { SamplePreview } from "./SamplePreview";

type Props = {
  slots: Slot[];
  currentId: string | null;
  onNew: () => void;
  onOpen: (slot: Slot) => void;
  onRemove: (id: string) => void;
};

const dateLabel = (time: number) =>
  new Intl.DateTimeFormat("ko-KR", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" }).format(time);

/** The saved image of a work. The object URL lives exactly as long as the slot shows it. */
function SavedArt({ preview }: { preview?: Blob }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!preview) return setUrl(null);
    const next = URL.createObjectURL(preview);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [preview]);
  return url ? <img className="slot__art" src={url} alt="" draggable={false} /> : <span className="slot__art slot__art--empty" />;
}

export function WorkSlots({ slots, currentId, onNew, onOpen, onRemove }: Props) {
  // Which saved slot is asking "delete?" — shown in place, no dialog.
  const [confirming, setConfirming] = useState<string | null>(null);
  useEffect(() => {
    if (confirming && !slots.some((slot) => slot.kind === "saved" && slot.id === confirming)) setConfirming(null);
  }, [confirming, slots]);

  return (
    <section className="panel panel--works" aria-labelledby="panel-works-title">
      <div className="panel__header">
        <h2 className="panel__title" id="panel-works-title">작업</h2>
      </div>
      <Button icon="plus" block onClick={onNew}>새 이미지</Button>
      <ul className="slots">
        {slots.map((slot) => {
          if (slot.kind === "sample") {
            return (
              <li key={slot.sample.id} className="slot">
                <button
                  type="button"
                  className="slot__open"
                  aria-label={`샘플 열기: ${slot.sample.name}`}
                  onClick={() => onOpen(slot)}
                >
                  <SamplePreview document={slot.sample.document} images={slot.sample.images} />
                  <span className="slot__tag">샘플</span>
                </button>
              </li>
            );
          }
          const asking = confirming === slot.id;
          return (
            <li key={slot.id} className={"slot" + (slot.id === currentId ? " is-current" : "")}>
              <button
                type="button"
                className="slot__open"
                aria-label={`저장된 작업 열기, 수정 ${dateLabel(slot.updatedAt)}`}
                aria-current={slot.id === currentId || undefined}
                onClick={() => onOpen(slot)}
              >
                <SavedArt preview={slot.preview} />
              </button>
              {asking ? (
                <div className="slot__confirm" role="group" aria-label="이 작업을 삭제할까요?">
                  <IconButton icon="check" label="삭제 확인" variant="danger" onClick={() => onRemove(slot.id)} />
                  <IconButton icon="close" label="삭제 취소" onClick={() => setConfirming(null)} />
                </div>
              ) : (
                <IconButton
                  className="slot__remove"
                  icon="trash"
                  label="저장된 작업 삭제"
                  onClick={() => setConfirming(slot.id)}
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
