# 안암: 졸업불가 (`koreauni-gta`)

**[▶ 브라우저에서 바로 플레이 (WebGPU · 데스크톱 Chrome/Edge 권장)](https://koreauni-gta.pages.dev)**

고려대학교 안암캠퍼스와 참살이길·안암동 일대를 무대로 만든 오픈월드 WebGPU 3D 브라우저 게임입니다. 이 GitHub 저장소는 **순수 소스 코드 저장소**이며, 완성된 웹 게임은 위 Cloudflare Pages 링크에서 바로 플레이할 수 있습니다.

> **비영리 팬·연구 프로젝트 안내 (Disclaimer)**
> 이 프로젝트는 개인 연구·실험 목적의 비영리 오픈소스 코드 저장소이며, 고려대학교 및 게임 내에 등장하는 실제 건물·매장·브랜드의 공식 프로젝트가 아닙니다.

---

## 저장소 구성 (코드 전용)

대용량 3D 에셋·텍스처·지도 원본 데이터(`public/assets/`, `public/data/`, `assets-src/`)는 라이선스·용량 관리를 위해 별도 비공개 아카이브에 보관되어 있으며, 이 공개 저장소에는 **순수 소스 코드와 게임 콘텐츠 스크립트**만 포함되어 있습니다.

| 경로 | 설명 |
| --- | --- |
| `src/render/` | Three.js WebGPU / TSL 기반 렌더러 (CSM 그림자, SSGI, SSR, TAAU, 비동기 셰이더 파이프라인, 날씨·야간 조명) |
| `src/physics/` | Rapier3D 기반 보행·점프·슬라이딩·차량·오토바이·킥보드·정빙기 물리 엔진 |
| `src/city/` | 안암동 도로·건물·간판·작동 신호등·가로수·스트리밍 청크 생성 |
| `src/places/` | 진입 가능한 캠퍼스·안암 주요 랜드마크 및 실내 모듈 (본관, 정문, 중앙광장 지하, SK미래관, 백주년기념삼성관, LG-POSCO경영관, 중앙도서관, 경영본관, 현대자동차경영관, 인촌기념관, 해송법학도서관, 정후·법후·캠퍼스 경계, 미디어관, 상남정경관, 파이빌99, 인문사회관, 하나스퀘어, 과학도서관, 자연계 중앙광장, 한투스퀘어 학생회관, 4.18기념관, 안암역, 참살이길 상점, 안암병원, 아이스링크) |
| `src/actors/` | 보행자 군중·차량 등화/경광등·호랑이·캠퍼스 고양이 애니메이션 및 LOD 시스템 |
| `src/audio/` | 공간 음향, 실내 차음·잔향, 횡단보도 음향신호기, 라디오, 피아노 신스 |
| `src/gameplay/` | 스토리·사이드 미션, 추격·학사경고 시스템, 실내 상호작용(피아노·카페·열람실) |
| `src/ui/` | 미니맵·전체 지도(`M`)·실내 층/방 HUD·3D 목적지 포탈·스마트폰 UI |
| `crates/sim/` | Rust → WebAssembly 결정론적 교통·군중·추격 시뮬레이션 (`anam-sim`) |
| `public/content/` | 미션·활동·대사 JSON 데이터 |
| `tests/` | 물리·시뮬레이션·음향·UI·렌더링·게임플레이 자동 테스트 |

---

## 주요 기술 스택

- **Frontend / Rendering:** TypeScript, Vite, Three.js (`three/webgpu` + TSL)
- **Physics:** `@dimforge/rapier3d-compat`
- **Simulation:** Rust + `wasm-bindgen` (`crates/sim`)
- **Testing:** Node.js native test runner (`node --test`), Playwright WebGPU QA

---

## 개발 및 빌드

```bash
# 의존성 설치
npm install

# 타입 검사
npm run typecheck

# Rust/WASM 시뮬레이션 검사
cargo check

# 개발 서버 실행 (별도 에셋 패키지 public/assets, public/data 배치 필요)
npm run dev

# 프로덕션 빌드
npm run build
```

### 조작법 (기본)
- `W A S D` 이동 · `Shift` 달리기 · `Space` 점프 · `C` 앉기/슬라이딩
- `E` 탑승/하차·상호작용 (고속 주행 중 `E` 뛰어내리기)
- `M` 전체 지도 · `P` 스마트폰 · `R` 차량 라디오 · `F` 밀치기 · `Q` 확성기/포효

---

## 라이선스

소스 코드는 [MIT License](./LICENSE)로 공개됩니다.
