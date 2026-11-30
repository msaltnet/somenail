# 작업 저장 슬롯 + 샘플 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 편집한 작업을 브라우저(IndexedDB)에 자동 저장하고, 사이드바 아래 "새 이미지 + 슬롯" 줄에서 저장된 작업(없으면 샘플 3개)을 열고 삭제할 수 있게 한다.

**Architecture:** 규칙은 순수 모듈(`slots`, `samples`, `workRecord`, `autosave`)로 만들어 단위 테스트하고, IndexedDB는 얇은 어댑터(`workStore`)로 격리한다. React 쪽은 `useWorks` 훅 하나가 저장·열기·삭제를 맡고, `App.tsx`는 문서·이미지 상태를 넘겨 줄 뿐이다.

**Tech Stack:** React 19, TypeScript, Vite, Konva, Vitest(환경 node), IndexedDB, devDependency `fake-indexeddb`(어댑터 테스트용).

**Spec:** `docs/superpowers/specs/2026-11-27-saved-works-and-samples-design.md`

## Global Constraints

- 정적 호스팅, 서버·로그인·외부 AI 없음. 이미지는 브라우저 밖으로 전송하지 않는다. 런타임 의존성 추가 금지(devDependency `fake-indexeddb`만 허용).
- 슬롯 줄 = `SLOT_COUNT` 3, 저장 상한 `MAX_SAVED_WORKS` 12. 저장 n개 → 저장 n개 + 샘플 max(0, 3−n)개. 상한에 닿아도 오래된 작업을 자동 삭제하지 않는다.
- 자동 저장 디바운스 1000ms. 요소가 없는 새 작업은 저장하지 않는다. 샘플은 열기만 해서는 저장되지 않고, 편집한 순간 새 저장 작업이 된다.
- 삭제는 모달 없이 슬롯 안에서 확인 1단계. 샘플에는 삭제 버튼이 없다.
- 저장이 막히거나 실패해도 편집기는 계속 동작한다(안내만 표시).
- UI 문구는 한국어. 사이드바 안내 문구: "새로고침해도 유지돼요. 다만 이 브라우저에서만 보관됩니다." (저장 불가 시: "이 브라우저에서는 작업이 저장되지 않아요. 새로고침하면 사라집니다.")
- 기존 디자인 토큰·`Button`/`IconButton`/`Icon` 사용. 새 색·간격 값을 하드코딩하지 않는다.
- 커밋 메시지에 `Co-Authored-By` 등 Claude/Anthropic 표기를 붙이지 않는다(사용자 전역 규칙). 브랜치 `feat/saved-works`에서 작업하고 PR은 만들되 병합하지 않는다.
- 테스트는 `npm test`(vitest run), 마지막에 `npm run build`가 통과해야 한다.

## Review Focus

- 손상되었거나 옛 형식의 저장 문서(필드 누락, 모르는 글꼴, NaN 좌표) → 열어도 편집기가 죽지 않고 잘못된 요소만 버려진다. (Task 2)
- 이미지 Blob이 없는 이미지 요소 → 그 요소만 버려지고 나머지는 열린다. (Task 2)
- 저장 중 쓰기 실패·IndexedDB 사용 불가 → 편집 계속, 안내는 반복되지 않고 한 번만. (Task 3, 6)
- 빠르게 편집하다 곧바로 다른 작업을 열거나 탭을 닫음 → 대기 중인 저장이 먼저 끝나고, 다른 작업 id로 저장되지 않는다. (Task 4, 6)
- 저장된 작업의 요소를 전부 지움 → 빈 상태로 저장되고(되돌아가지 않음), 샘플을 열기만 하면 저장 작업이 생기지 않는다. (Task 2, 6)

---

### Task 1: 슬롯 구성 규칙과 샘플

**Files:**
- Create: `src/editor/slots.ts`, `src/editor/slots.test.ts`, `src/editor/samples.ts`, `src/editor/samples.test.ts`

**Interfaces:**
- Produces (`slots.ts`):
  - `SLOT_COUNT = 3`, `MAX_SAVED_WORKS = 12`
  - `type SavedSummary = { id: string; updatedAt: number; preview?: Blob }`
  - `type SampleWork = { id: string; name: string; document: ThumbnailDocument }`
  - `type Slot = ({ kind: "saved" } & SavedSummary) | { kind: "sample"; sample: SampleWork }`
  - `buildSlots(saved: readonly SavedSummary[], samples: readonly SampleWork[]): Slot[]` — 저장 항목은 입력 순서(최신순) 그대로 앞에, 샘플은 앞에서부터 `SLOT_COUNT − saved.length`개(음수면 0개).
- Produces (`samples.ts`): `SAMPLE_WORKS: readonly SampleWork[]`(정확히 3개), `instantiateSample(sample: SampleWork): ThumbnailDocument` — 깊은 복사하고 모든 요소 id를 새 UUID로 교체, 원본은 변경하지 않는다.

- [ ] **Step 1: `slots.test.ts` 작성** — `buildSlots`: 저장 0개 → 샘플 3개; 1개 → `[saved, sample, sample]`(샘플은 처음 두 개); 3개 → 저장 3개, 샘플 0; 5개와 12개 → 저장만 입력 순서대로, 샘플 0.
- [ ] **Step 2: `samples.test.ts` 작성** — 샘플 3개·id 중복 없음; 이미지 요소 없음; 배경색이 `BACKGROUND_PRESETS` 값에, 글자색이 `TEXT_PRESETS` 값에 속함; 모든 `fontFamily`가 `findFont`로 찾아짐; `instantiateSample`이 요소 id를 모두 바꾸고 원본의 id는 그대로.
- [ ] **Step 3: 실패 확인** — Run: `npx vitest run src/editor/slots.test.ts src/editor/samples.test.ts` → FAIL(모듈 없음).
- [ ] **Step 4: `slots.ts` 구현.**
- [ ] **Step 5: `samples.ts` 구현** — 글자만으로 구성한 서로 다른 느낌의 3개(예: 어두운 배경+굵은 제목, 밝은 배경+손글씨, 유색 배경+명조). 문구는 한국어 예시 제목, 줄바꿈이 필요하면 `\n`을 텍스트에 직접 넣는다.
- [ ] **Step 6: 통과 확인** — 같은 명령 → PASS.
- [ ] **Step 7: Commit** — `git commit -m "feat: slot layout rule and sample works"`

### Task 2: 저장 문서 규칙과 검증

**Files:**
- Create: `src/editor/workRecord.ts`, `src/editor/workRecord.test.ts`

**Interfaces:**
- Consumes: `ThumbnailDocument`, `EditorElement`(`model.ts`), `isHexColor`(`color.ts`), `FONTS`/`DEFAULT_FONT`(`fonts.ts`).
- Produces:
  - `type StoredWork = { id: string; updatedAt: number; document: ThumbnailDocument; preview?: Blob }`
  - `shouldSave(document: ThumbnailDocument, currentId: string | null): boolean` — `currentId !== null || document.elements.length > 0`.
  - `imageAssetIds(document: ThumbnailDocument): string[]` — 이미지 요소의 `assetId`(중복 제거).
  - `parseDocument(raw: unknown, availableImageIds: ReadonlySet<string>): ThumbnailDocument | null` — 객체가 아니거나 `backgroundColor`가 HEX가 아니면 `null`. 요소는 하나씩 검사해 잘못된 것만 버린다: id가 비어 있거나 중복, 모르는 `type`, 유한하지 않은 숫자, 허용 범위 밖(`fontSize` 8~400, `outlineWidth` 1~200, `width/height` 0 초과·10000 이하, 좌표 ±10000), HEX가 아닌 색, 알 수 없는 `align`/`outlineStyle`. 모르는 `fontFamily`는 요소를 버리지 않고 `DEFAULT_FONT.value`로 바꾼다. `assetId`가 `availableImageIds`에 없는 이미지 요소는 버린다. `rotation`은 `normalizeRotation`으로 정규화.

- [ ] **Step 1: 테스트 작성** — `shouldSave`: (빈 문서, null) false; (요소 1개, null) true; (빈 문서, "abc") true. `imageAssetIds`: 같은 assetId 두 번 → 한 번만. `parseDocument`: 정상 문서 왕복 동일; 문자열/배열/null → null; 잘못된 배경색 → null; 좌표가 `NaN`인 요소만 버려지고 나머지 유지; 모르는 글꼴 → 기본 글꼴로 대체되어 유지; Blob이 없는 assetId의 이미지 요소만 버려짐; 중복 id의 두 번째 요소 버려짐; 범위 밖 `fontSize` 버려짐.
- [ ] **Step 2: 실패 확인** — Run: `npx vitest run src/editor/workRecord.test.ts` → FAIL.
- [ ] **Step 3: 구현.** `settings.ts`의 `sanitizeSettings` 스타일(작은 검사 헬퍼)을 따른다.
- [ ] **Step 4: 통과 확인** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: stored work rules and document validation"`

### Task 3: IndexedDB 저장소 어댑터

**Files:**
- Create: `src/editor/workStore.ts`, `src/editor/workStore.test.ts`
- Modify: `package.json`, `package-lock.json` (`npm install -D fake-indexeddb`)

**Interfaces:**
- Consumes: `StoredWork`, `SavedSummary`(Task 1·2).
- Produces:
  - `interface WorkStore { list(): Promise<SavedSummary[]>; get(id: string): Promise<{ work: StoredWork; images: Map<string, Blob> } | undefined>; put(work: StoredWork, images: ReadonlyMap<string, Blob>): Promise<void>; remove(id: string): Promise<void> }`
  - `openWorkStore(factory?: IDBFactory): Promise<WorkStore | null>` — 기본값 `globalThis.indexedDB`. 팩토리가 없거나 열기에 실패·차단되면 `null`(던지지 않음).
- DB 이름 `somenail-works`, 버전 1. 오브젝트 스토어 `works`(keyPath `id`)와 `images`(키 `` `${workId}/${assetId}` ``, `workId` 인덱스). `list()`는 `works`만 읽어 `updatedAt` 내림차순으로 `{id, updatedAt, preview}`만 돌려주고(이미지 Blob은 읽지 않는다), 필수 필드(`id` 문자열, `updatedAt` 숫자)가 없는 레코드는 건너뛴다. `put`은 한 트랜잭션에서 작업 레코드를 쓰고 그 작업의 기존 이미지를 지운 뒤 새 이미지를 쓴다. `remove`도 한 트랜잭션에서 작업과 이미지를 함께 지운다.

- [ ] **Step 1: 의존성 설치** — Run: `npm install -D fake-indexeddb`
- [ ] **Step 2: 테스트 작성** (각 테스트는 `new IDBFactory()`(fake-indexeddb)로 새 저장소) — `put`/`get` 왕복(문서·이미지 Blob의 `size`·`type`·미리보기 포함); `list`가 최신순이고 이미지를 포함하지 않음; 같은 id로 `put`을 다시 하면 빠진 이미지가 지워짐; `remove`가 작업과 이미지를 모두 지움; `openWorkStore(undefined 팩토리)`는 `null`; 필수 필드가 없는 레코드가 `list`에서 빠짐(테스트가 원시 IDB로 직접 써 넣는다).
- [ ] **Step 3: 실패 확인** — Run: `npx vitest run src/editor/workStore.test.ts` → FAIL.
- [ ] **Step 4: 구현.** 요청/트랜잭션 콜백을 Promise로 감싸는 작은 헬퍼 하나만 두고 라이브러리는 쓰지 않는다.
- [ ] **Step 5: 통과 확인** → PASS.
- [ ] **Step 6: Commit** — `git commit -m "feat: IndexedDB work store"`

### Task 4: 자동 저장 디바운서

**Files:**
- Create: `src/editor/autosave.ts`, `src/editor/autosave.test.ts`

**Interfaces:**
- Produces: `createDebouncedSaver(save: () => Promise<void>, options?: { delayMs?: number; onError?: (error: unknown) => void }): { schedule(): void; flush(): Promise<void>; cancel(): void }` — 기본 `delayMs` 1000. `schedule`은 타이머를 다시 건다. `flush`는 대기 중인 저장이 있으면 타이머를 끄고 즉시 실행하고 끝날 때까지 기다리며, 진행 중인 저장이 있으면 그것도 기다린다. 저장은 동시에 둘 이상 실행되지 않고(진행 중에 `schedule`된 저장은 끝난 뒤 실행), `save`가 던지면 `onError`로 넘기고 이후 `schedule`은 정상 동작한다. `cancel`은 대기 중인 저장을 없앤다. `flush`는 던지지 않는다.

- [ ] **Step 1: 테스트 작성**(`vi.useFakeTimers`) — `schedule` 세 번 → 1000ms 후 `save` 한 번; 999ms에는 아직 0번; `flush`가 타이머를 기다리지 않고 즉시 저장하며 이후 타이머로 중복 저장되지 않음; 진행 중인 저장 동안의 `schedule`은 그 저장이 끝난 뒤에야 실행(동시 실행 0); `save` 실패 시 `onError` 호출 후 다음 `schedule`이 동작; `cancel` 후에는 저장되지 않음; 대기 중인 저장이 없을 때 `flush`는 즉시 끝남.
- [ ] **Step 2: 실패 확인** — Run: `npx vitest run src/editor/autosave.test.ts` → FAIL.
- [ ] **Step 3: 구현.**
- [ ] **Step 4: 통과 확인** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: debounced autosave helper"`

### Task 5: 슬롯 줄 UI (프레젠테이션)

**Files:**
- Create: `src/components/WorkSlots.tsx`, `src/components/SamplePreview.tsx`
- Modify: `src/styles.css` (또는 `src/design/components.css`, 기존 패턴을 따른다)

**Interfaces:**
- Consumes: `Slot`(Task 1), `Button`/`IconButton`/`Icon`.
- Produces:
  - `WorkSlots(props: { slots: Slot[]; currentId: string | null; onNew: () => void; onOpen: (slot: Slot) => void; onRemove: (id: string) => void })`
  - `SamplePreview(props: { document: ThumbnailDocument })` — `viewBox="0 0 1280 720"` SVG: 배경 `rect` + 텍스트 요소를 `text`/`tspan`(줄바꿈은 `\n` 분리, `align`에 따라 `text-anchor`와 x 계산, `font-family`는 `previewFontFamily`)으로 근사해 그린다.

- [ ] **Step 1: 구현** — 맨 앞에 "새 이미지" 버튼, 이어서 슬롯 버튼들(가로 스크롤 줄, 각 슬롯은 미리보기 썸네일). 저장된 슬롯: 미리보기 Blob을 `URL.createObjectURL`로 표시하고 언마운트/변경 시 `revokeObjectURL`(미리보기가 없으면 빈 칸 자리표시), 현재 열린 작업(`currentId`)은 강조 표시, 삭제 `IconButton`. 삭제는 슬롯 안에서 확인 1단계(누르면 "삭제할까요?" + 확인/취소가 그 자리에 나타남). 샘플 슬롯은 "샘플" 표시가 있고 삭제 버튼 없음. 접근성: 슬롯은 `<button>`에 `aria-label`(예: "샘플 열기: <이름>", "저장된 작업 열기, 수정 <날짜>").
- [ ] **Step 2: 시각 확인** — `App.tsx`는 아직 건드리지 않고, 임시로 확인할 필요 없이 Task 6에서 배선 후 함께 확인한다. 이 단계에서는 `npx tsc --noEmit`가 통과해야 한다.
- [ ] **Step 3: Commit** — `git commit -m "feat: work slots strip component"`

### Task 6: 저장·열기·삭제 배선

**Files:**
- Create: `src/editor/renderStage.ts`, `src/editor/useWorks.ts`
- Modify: `src/editor/imageLoader.ts`, `src/App.tsx` (사이드바 `sidebar-note` 근처, `exportPng`), `src/styles.css`(필요 시)

**Interfaces:**
- Consumes: Task 1–5의 모든 것, `ensureFontLoaded`/`drawsBold`(`fonts.ts`).
- Produces:
  - `imageLoader.ts`: `ImageAsset`에 `blob: Blob` 필드 추가. `loadImageBlob(blob: Blob, id?: string): Promise<ImageAsset>` — 디코드·투명도 감지를 공유 구현으로 하고(`id` 기본값 `crypto.randomUUID()`), `loadImageFile`은 기존 검증 후 이것을 호출. 기존 에러 문구·동작 유지.
  - `renderStage.ts`: `renderStageBlob(stage: Konva.Stage, selectionLayer: Konva.Layer | null, elements: readonly EditorElement[], options: { pixelRatio: number; mimeType: string }): Promise<Blob | null>` — 글꼴 로드(`exportPng`의 기존 로직 이동), 선택 레이어 숨김→`toBlob`→`finally`에서 복원. `exportPng`는 이것을 쓰도록 바꾸되 동작은 그대로(PNG, pixelRatio 1, 기존 오류 문구).
  - `useWorks.ts`: `useWorks(args: { documentValue: ThumbnailDocument; setDocumentValue: (doc: ThumbnailDocument) => void; assetStoreRef: RefObject<Map<string, ImageAsset>>; stageRef: RefObject<Konva.Stage | null>; selectionLayerRef: RefObject<Konva.Layer | null>; resetSelection: () => void; onNotice: (message: string) => void }): { slots: Slot[]; currentId: string | null; saveAvailable: boolean; openSlot(slot: Slot): Promise<void>; startNew(): Promise<void>; removeWork(id: string): Promise<void> }`

**동작 (훅이 결정하는 것):**
- 마운트 시 `openWorkStore()`; `null`이면 `saveAvailable=false`, 안내(`onNotice`) 한 번, 샘플만 표시.
- 기준 문서(baseline) ref: 앱 시작·샘플 열기·저장 작업 열기·새 작업 시작 때 그 문서 객체를 기준으로 기록하고, `documentValue`가 기준과 같은 객체이면 저장을 예약하지 않는다(= 사용자가 편집하기 전에는 저장 안 함). 기준과 다르면서 `shouldSave(documentValue, currentId)`이면 디바운서 `schedule()`.
- 저장 함수: `currentId`가 null이고 저장 개수가 `MAX_SAVED_WORKS` 이상이면 저장하지 않고 안내 한 번("저장 공간이 가득 찼어요. 저장된 작업을 삭제하면 이어서 저장돼요."). 그 외에는 `currentId ??= crypto.randomUUID()`를 비동기 작업 전에 동기적으로 확정하고, `renderStageBlob`(pixelRatio 0.25, `image/jpeg`)로 미리보기를 만들고(실패하면 미리보기 없이 저장), `imageAssetIds`와 `assetStoreRef`로 `Map<assetId, asset.blob>`을 만들어 `store.put`, 목록 갱신. `put` 실패는 `onError`로 받아 "작업을 저장하지 못했어요. 저장 공간을 확인해 주세요." 안내(성공할 때까지 한 번만).
- `openSlot`/`startNew`/`removeWork`: 먼저 `flush()`(삭제는 현재 작업이 대상이면 `cancel()`). 저장 작업 열기는 `store.get` → 각 Blob을 `loadImageBlob(blob, assetId)`(실패한 것은 제외) → `parseDocument(work.document, 성공한 id 집합)`; `null`이면 안내("이 작업을 열 수 없어요.")하고 현재 상태 유지. 성공하면 기존 에셋을 `releaseImage`로 해제하고 `assetStoreRef`를 비운 뒤 새 에셋으로 채우고, 문서·`currentId`·기준 문서를 설정하고 `resetSelection()`. 샘플 열기는 `instantiateSample`, `currentId=null`. 새 작업은 `initialDocument`(배경은 기존처럼 `loadSettings().backgroundColor` 우선), 에셋 해제, `currentId=null`. 현재 열린 작업을 삭제하면 새 작업으로 전환.
- `document.visibilityState === "hidden"`일 때 `flush()`(탭 닫기·전환 대비).

- [ ] **Step 1: `imageLoader.ts` 변경** — `ImageAsset.blob`, `loadImageBlob`. 기존 `imageLoader.test.ts`가 계속 통과해야 한다. Run: `npx vitest run src/editor/imageLoader.test.ts` → PASS.
- [ ] **Step 2: `renderStage.ts` 추가 후 `exportPng`를 이것으로 교체** — Run: `npx tsc --noEmit` → 오류 없음.
- [ ] **Step 3: `useWorks.ts` 구현** (로직은 Task 1–4의 모듈에 위임, 훅 자체는 얇게).
- [ ] **Step 4: `App.tsx` 배선** — `useWorks` 호출, 사이드바에 `<WorkSlots …>` 섹션을 `sidebar-note` 위에 추가, `sidebar-note` 문구를 `saveAvailable`에 따라 Global Constraints의 두 문구로 교체. "새 이미지"는 빈 새 작업만 시작한다(파일 선택창은 열지 않음).
- [ ] **Step 5: 전체 검증** — Run: `npm test && npm run build` → 모두 통과.
- [ ] **Step 6: 브라우저 수동 확인** (`npm run dev`; `run` 스킬 사용 가능). 확인 항목: ① 처음엔 샘플 3개, 샘플을 열어도 슬롯 구성이 그대로 ② 샘플에서 글자를 고치면 1초 뒤 저장 슬롯이 생기고 샘플이 하나 빠짐 ③ 이미지 추가 후 새로고침 → 슬롯으로 복원되고 이미지·테두리가 그대로 ④ 저장 슬롯 삭제(확인 단계 포함), 현재 작업 삭제 시 빈 캔버스로 ⑤ 저장 3개 이상에서 샘플이 사라지고 가로 스크롤 ⑥ 시크릿 창 또는 IndexedDB 차단 시 안내가 한 번 나오고 편집·PNG 다운로드는 정상 ⑦ 모바일 폭에서 레이아웃이 깨지지 않음.
- [ ] **Step 7: Commit** — `git commit -m "feat: autosave works to IndexedDB with slot strip"`

### Task 7: 문서 갱신과 PR

**Files:**
- Modify: `docs/PRD.md`, `docs/TRD.md`, `README.md`, `docs/superpowers/specs/2026-11-27-saved-works-and-samples-design.md`

- [ ] **Step 1: 문서 수정** — PRD: 비목표의 "사전 제작 템플릿"에서 "글자 기반 샘플 3개는 예외"임을 명시, Phase 3의 "로컬 프로젝트 저장"을 구현됨으로 이동. TRD: 저장 구조(IndexedDB, `works`/`images`, 자동 저장, 미리보기)와 한계(같은 브라우저 한정, 사이트 데이터 삭제 시 소멸) 추가. README: MVP 기능 표에 "작업 저장·샘플" 행 추가, "새로고침하면 사라집니다" 주의를 새 동작으로 교체, `npm test` 설명에 저장 관련 테스트 추가. 스펙 문서: "빈 캔버스 저장 안 함"을 "요소가 없는 새 작업은 저장하지 않음(배경색만 바꾼 작업 포함)"으로, "손상 레코드 건너뜀"을 "목록에서는 필수 필드가 없는 레코드만 건너뛰고, 문서가 손상된 작업은 열 때 안내하고 삭제할 수 있음"으로 정정하고 상태를 "승인됨"으로.
- [ ] **Step 2: 최종 검증** — Run: `npm test && npm run build` → 통과.
- [ ] **Step 3: Commit 후 PR 생성** — 브랜치 `feat/saved-works`, `gh pr create`. PR 본문에 동작 범위(자동 저장, 슬롯, 삭제, 샘플 3개)와 미구현 범위(기기 간 동기화, 내보내기/가져오기, 이미지 포함 샘플, 저장 어댑터·UI의 자동 테스트 없음 부분)를 명시한다. 병합은 하지 않는다.
