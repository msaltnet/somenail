# TRD — Somenail 기술 요구사항 및 설계

- **문서 상태:** Draft / MVP 아키텍처 제안
- **작성일:** 2026-11-10
- **관련 문서:** [README](../README.md) · [PRD](PRD.md)

## 1. 아키텍처 목표 및 제약

Somenail은 **빌드된 정적 자산(HTML/CSS/JavaScript)만 배포하는 클라이언트 전용 SPA**입니다.

- 백엔드·DB·회원가입·파일 업로드 서버·서버리스 함수 없음
- 사용자 사진과 텍스트는 사용자의 브라우저 내에서 편집
- 네트워크가 필요한 것은 최초 앱 자산 로딩뿐이며, 로드된 뒤 편집/PNG 생성에 원격 호출 불필요
- 작업은 이 브라우저의 IndexedDB에 자동 저장된다(§11). 같은 브라우저에서만 이어지며, 사이트 데이터 삭제·시크릿 모드에서는 사라지거나 저장되지 않음을 UI에 명시
- 예외: 마지막으로 쓴 배경색, 텍스트(글꼴·크기·굵게·색·정렬)·이미지 테두리 설정만 이 브라우저의 `localStorage`(`somenail:recent-settings:v1`)에 기억해 새 요소의 기본값으로 쓴다. 이 설정에는 문서·텍스트 내용·이미지를 넣지 않는다(작업 저장은 별도, §11). 어떤 것도 외부로 보내지 않는다(`src/editor/settings.ts`)
- MVP에서 외부 이미지 URL, 외부 이미지 검색, 광고 SDK 미사용
- 방문 분석용 Google Tag Manager(`GTM-NZ6NCSBP`, `index.html`)만 외부 스크립트로 로드한다. 앱 코드는 사진·텍스트·작업 데이터를 `dataLayer`에 넣지 않으며, 스크립트 로드에 실패해도(오프라인 등) 편집과 PNG 생성은 동작한다

**‘서버 없음’은 백엔드 미운영을 의미합니다.** 사용자가 앱에 접근하려면 GitHub Pages/Vercel 등 정적 파일 호스팅은 필요합니다.

## 2. 권장 기술

| 계층 | 기술 | 선택 이유 |
| --- | --- | --- |
| UI | React + TypeScript | 컴포넌트·타입 기반 편집기 개발 |
| 빌드 | Vite | 간단한 정적 번들 빌드 |
| 캔버스 | Konva + react-konva | 요소 드래그·변형·레이어 및 PNG 내보내기 |
| 상태 | React state/useReducer | MVP의 작은 상태 공간, 불필요한 상태관리 의존성 제거 |
| 이미지 입력 | File API, Blob/Object URL | 서버를 거치지 않는 이미지 디코딩 |
| 이미지 출력 | Konva Stage + Canvas Blob | 브라우저 내 1280×720 PNG 생성 |
| 스타일 | CSS (필요하면 CSS Modules) | 추가 UI 프레임워크 없이 시작 |
| 테스트 | Vitest + React Testing Library + Playwright | 로직/인터랙션/출력 E2E 검증 |

사용 라이브러리의 버전과 라이선스는 실제 구현 시 확인해 고정합니다. 배경 제거용 ML 모델 등은 포함하지 않습니다.

## 3. 모듈 구성

```text
src/
  app/               # App 및 화면 구성
  components/
    EditorToolbar.tsx # 배경/이미지/텍스트 작업 도구
    EditorCanvas.tsx  # 논리 크기 1280x720 캔버스
    PropertyPanel.tsx # 현재 선택 요소의 속성
  editor/
    model.ts          # Document / Element 타입
    reducer.ts        # 요소 추가/수정/삭제/순서 변경
    sizing.ts         # 화면 표시 배율과 좌표 변환
    exportPng.ts      # PNG 내보내기
  assets/
    imageLoader.ts    # 로컬 파일 검사·디코딩·URL 관리
  styles/
    app.css
```

최종 폴더명은 구현 상황에 따라 바꿀 수 있지만, **문서 상태·UI·에셋 로딩·내보내기 로직**을 분리합니다.

## 4. 편집 데이터 모델 (개념)

```ts
type ThumbnailDocument = {
  width: 1280;
  height: 720;
  backgroundColor: string; // 예: "#000000"
  elements: EditorElement[]; // 배열 순서가 뒤→앞 레이어 순서
};

type BaseElement = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

type ImageElement = BaseElement & {
  type: "image";
  assetId: string; // 브라우저 메모리의 이미지 자산 참조
};

type TextElement = BaseElement & {
  type: "text";
  text: string;
  fontFamily: string;
  fontSize: number;
  bold: boolean;
  color: string;
  align: "left" | "center" | "right";
};

type EditorElement = ImageElement | TextElement;
```

- 문서의 모든 좌표 및 크기는 **논리 캔버스 1280×720 기준**입니다.
- UI 선택 상태(`selectedElementId`), 패널 상태는 문서 상태에서 분리합니다.
- Object URL, 디코딩된 이미지 객체는 `assetId`를 키로 하는 **런타임 전용 에셋 저장소**에서 관리합니다.
- 프로젝트 JSON 저장은 MVP 기능이 아니며, 런타임 Object URL을 영구 식별자로 사용하지 않습니다.

## 5. 주요 처리 흐름

### 5.1 이미지 추가

1. 사용자가 파일 선택/드롭으로 로컬 PNG/JPEG/WebP 파일을 전달
2. 타입·크기(초기 제안 20MB 이하) 검사; 이미지 디코딩 실패 시 오류 표시
3. `URL.createObjectURL(file)` 또는 동등한 브라우저 로컬 메커니즘으로 이미지 디코딩
4. 이미지의 자연 크기 비율을 유지하며 캔버스 중앙에 들어가도록 초기 크기 계산
5. `assetId`를 생성해 이미지 객체와 연결하고 이미지 요소를 문서에 추가
6. 요소가 삭제되어 참조가 사라지면 Object URL을 해제; 화면 이탈 시 남은 URL 모두 정리

SVG와 외부 이미지 URL 입력은 MVP에서 지원하지 않아 스크립트/외부 CORS 이미지 문제를 줄입니다. 파일 확장자만 믿지 않고 실제 디코딩 가능 여부를 확인합니다.

### 5.2 캔버스 표시/드래그

- 논리 Stage 크기는 항상 1280×720으로 유지
- 컨테이너 너비에 맞춰 **표시 스케일만 변경**(예: 640px로 보일 때 scale=0.5)
- 편집 좌표는 논리 좌표로 일관되게 저장
- 선택한 이미지에는 resize handles를 표시하고, 배경/텍스트/이미지를 서로 독립적인 요소로 렌더링
- 패널 UI, Transformer 선택 테두리·핸들은 **출력 이미지에 포함하지 않도록** 별도 비내보내기 처리
- 그림/텍스트 순서는 `elements` 배열 순서로 정의. 앞으로/뒤로 이동 시 순서 변경

### 5.3 텍스트 렌더링

- 여러 줄 문자열의 `\n`을 그대로 유지하고 렌더링
- 폰트 크기·굵기·색상·정렬·위치 변경 시 Stage를 갱신
- 한글을 지원하는 시스템 폰트 스택을 기본 제공; 웹폰트 사용 시 라이선스 확인 후 **정적 자산으로 번들링**
  - 적용: Pretendard(UI와 공유)와 Google Fonts 16종(OFL-1.1, `@fontsource/*`)을 번들. OS 시스템 글꼴 스택은 기기마다 출력이 달라 쓰지 않는다(v1.4). `unicode-range` 조각은 캔버스가 직접 내려받게 하지 못하므로 `document.fonts.load()`로 필요한 글자를 받은 뒤 텍스트를 다시 측정·렌더링한다(`src/editor/fonts.ts`)
- 내보내기 전에 `document.fonts.ready` 등을 이용해 사용하는 폰트 로딩 완료를 확인하여 미리보기/출력 차이를 줄임

### 5.4 PNG 내보내기

1. 사용자 입력, 이미지 디코딩, 폰트 로딩 완료 확인
2. 선택 테두리 및 편집 전용 컨트롤이 출력되지 않도록 렌더 구성
3. 논리 크기 1280×720 Stage에서 `pixelRatio: 1`로 PNG Blob 생성
4. `URL.createObjectURL(blob)`으로 다운로드 링크 생성하고, 다운로드 트리거 후 URL 정리
5. 생성 실패·메모리 문제 등을 감지하면 오류 표시

**중요:** 브라우저 화면 축소 배율과 내보내기 해상도를 섞지 않습니다. 화면에 640×360으로 보여도 PNG는 정확히 1280×720으로 생성해야 합니다. Stage를 화면 크기로 직접 축소하는 방식은 피하고, 논리 크기/표시 배율을 분리합니다.

Konva 공식 문서: [Canvas to Image](https://konvajs.org/docs/posts/canvas-export-image.html), [High Quality Export](https://konvajs.org/docs/data_and_serialization/High-Quality-Export.html).

## 6. 보안/개인정보 및 안정성

- 앱 자체에서 사용자 파일·텍스트를 업로드하는 API 요청 금지
- 외부 URL에서 가져온 이미지를 임의로 Stage에 넣지 않음(CORS로 인한 tainted canvas 방지)
- 외부 스크립트는 Google Tag Manager 하나로 제한하고, 서드파티 폰트는 미포함
- 이미지 객체 및 Object URL을 적절히 해제하여 누적 메모리 사용 방지
- 파일 크기 제한/디코딩 오류/PNG 생성 실패 시 안전한 오류 메시지 표시
- 자바스크립트 입력 텍스트를 임의 HTML로 렌더링하지 않음
- 사용자가 생성한 저작물의 권리와 업로드 이미지 라이선스는 사용자 책임; 제품에서 외부 소재를 자동 제공하지 않음

## 7. 배포·운영

- `npm run build`로 생성한 `dist/` 정적 디렉터리 배포(구현 후 제공)
- 기본 배포 후보: GitHub Pages 또는 Vercel의 **정적** 배포
- GitHub Pages의 `msaltnet.github.io/somenail/` 경로를 사용할 경우 Vite `base: "/somenail/"` 설정 필요
- 별도 런타임 환경 변수, 서버 API, 비밀키 불필요
- 배포 자동화(CI/Actions)는 **현재 문서 작업에 포함하지 않고**, 배포 시점에 결정
- 현재 저장소에는 실행 가능한 앱이 없으며 이 문서는 구현 사양임

Vite 배포 문서: https://vite.dev/guide/static-deploy

## 8. 테스트 계획

| 수준 | 검증 |
| --- | --- |
| 단위 | HEX 정규화/검증, 이미지 크기 및 배치 계산, 요소 추가/수정/삭제/레이어 순서 |
| UI | 배경색·텍스트 속성 입력, 이미지 업로드 실패 처리, 요소 선택/삭제 |
| E2E | 배경 변경 → PNG 업로드 → 제목 입력 → 위치/크기 조정 → 내보내기 |
| 출력 | PNG 파일 헤더/실제 픽셀 크기 1280×720, 한글 폰트 렌더링 |
| 개인정보 | 사용자 이미지 파일 업로드용 네트워크 요청 없음 |
| 브라우저 | Chrome/Edge/Safari 최신 버전, 반응형 레이아웃 점검 |

## 9. 구현 우선순위와 의사결정

1. 기본 캔버스 및 배경색
2. 로컬 이미지 업로드, 드래그/크기 변경/삭제
3. 텍스트 편집/스타일
4. 요소 순서 및 PNG 내보내기
5. 인수 시나리오, 오류 처리, 접근성 및 반응형 보완

**과도한 범용화를 피합니다.** 복잡한 템플릿 엔진, 외부 저장소, 이미지 필터, 중복 렌더링 계층은 초기 설계에 넣지 않습니다.

## 10. 확장 설계 — 벡터 컷아웃 테두리 (2026-11-19)

이미지 회전과 테두리는 MVP 이후 사용자 피드백으로 추가되었습니다.

### 기존 래스터 방식의 문제

초기 버전은 알파 마스크에서 거리를 계산해 테두리 픽셀을 확장했습니다. 불규칙한 스타일은 픽셀마다 노이즈를 추가해 가장자리가 지저분하게 보였고, '깔끔하게' 스타일도 계단 현상이 있었습니다.

### 현재 구조

1. 업로드 이미지를 브라우저 Canvas에 알파 샘플링 (최장 변 960px 이내, 임계값 128).
2. 마스크의 픽셀 경계를 폐곡선으로 추적 (대각선으로 맞닿는 별개 영역 구분, 내부 구멍 처리).
3. 직선상의 중복점과 작은 계단을 제거하고 **SVG quadratic path**로 변환.
4. 깔끔한 스타일에는 부드러운 곡선만 사용하며, 손그림 스타일에는 경로의 호 길이에 따라 이어지는 저주파 굴곡을 추가 (결정적 결과, 픽셀 단위 랜덤 노이즈 없음).
5. Konva Path의 `stroke`, `lineJoin="round"`, `lineCap="round"`로 렌더링. 원본 이미지보다 아래 레이어에 그려 피사체 바깥쪽만 보이게 구성.
6. 원본 오브젝트의 회전·크기 변경·이동과 벡터 경로를 같은 그룹에서 처리. PNG 내보내기 시 최종 Canvas로 래스터화.

**구현 파일:** `src/editor/outline.ts`(벡터 추적/단순화/곡선) 및 `src/components/CanvasEditor.tsx`(Konva Path).

**제약:** 투명 PNG/WebP는 피사체를 따르지만 JPG/불투명 오브젝트는 외곽이 사각형입니다. 자동 배경 제거 기능은 포함하지 않습니다. 매우 작은 점/노이즈는 윤곽 추적에서 제외하며 지나치게 복잡한 이미지는 안전한 작업량 제한을 둡니다.

**테스트:** 사각형의 단순화, 이미지 내부 구멍, 대각선으로만 닿는 물체의 분리, 손그림 경로의 재현성, 빈 마스크 및 비정상 입력 검증.

## 11. 확장 설계 — 작업 자동 저장과 샘플 (2026-11-27)

상세 설계: `docs/superpowers/specs/2026-11-27-saved-works-and-samples-design.md`

**저장소.** IndexedDB `somenail-works`(v1): `works`(작업 id → 문서·수정 시각·슬롯 미리보기 JPEG)와 `images`(`작업id/assetId` → 이미지 원본 Blob, `workId` 인덱스). 목록은 `works`만 읽어 이미지 바이트를 읽지 않는다. 저장·삭제는 작업과 이미지를 한 트랜잭션으로 처리한다. 서버·외부 전송 없음.

**자동 저장.** 편집 후 1초 디바운스(`autosave.ts`, 저장은 직렬 실행). 어떤 작업이 열려 있고 무엇이 "아직 편집 전"인지는 `workSession.ts`가 React 밖에서 관리한다(작업 전환·삭제 시 즉시 기준을 바꿔 대기 중인 저장이 다른 작업에 쓰이지 않게 하고, 탭이 숨겨질 때는 미리보기 없이 먼저 저장). 요소가 없는 새 작업은 저장하지 않으며, 샘플·저장 작업은 열기만 해서는 저장하지 않는다(열 때의 문서를 기준으로 변경이 있을 때만). 작업 전환·탭 숨김 시 대기 중인 저장을 먼저 끝낸다. 저장 상한 12개이며 가득 차도 자동 삭제하지 않고 안내한다.

**슬롯.** 보이는 슬롯 3개: 저장 n개 + 샘플 max(0, 3−n)개(`slots.ts`). 샘플은 코드로 정의한 문서 3개(`samples.ts`)이며 2개는 번들 이미지(`src/assets/samples/`)를 쓴다. 샘플을 열면 `instantiateSample`이 새 assetId를 붙인 복사본과 이미지 출처를 돌려주고, `useWorks`가 이미지를 불러와 업로드한 것처럼 작업에 넣는다. 저장 문서를 열 때 `parseDocument`가 잘못된 요소만 버리고 나머지를 연다(`workRecord.ts`).

**한계.** 기기·브라우저 간 동기화 없음, 프로젝트 파일 내보내기 없음, 이미지가 들어간 샘플 없음. IndexedDB를 쓸 수 없으면 저장 없이 편집만 가능하다.
