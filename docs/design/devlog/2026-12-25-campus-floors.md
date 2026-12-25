# C7: 캠퍼스 일반 건물의 층수, 높이, 외관 (2026-12-25)

브랜치 `lane/campus-all-buildings-floors`. 조사 자료는 R5 레인이 모았고 `~/.cache/koreauni-gta/refs/campus_all_buildings/`에 있습니다.

## 연결 구조

| 층 | 파일 | 하는 일 |
| --- | --- | --- |
| 정본 | `assets-src/city/campus_buildings_2026.json` | 건물 110개 항목의 층수, 높이, 정문 위치, 외관, 출처, 신뢰도 |
| 변환 | `tools/patch_campus_floors.py` | `world.json`을 고치고 `known_campus.ts`를 만듦. 여러 번 돌려도 결과가 같음 |
| 생성 | `src/city/buildings/` | 표에 있는 건물은 모든 벽을 기록대로 그림. 표에 없는 건물은 예전과 같음 |
| 검증 | `tests/city/campus.test.ts`, `campus_shots.mjs`, `campus_list.mjs` | 기록과 결과 비교, RTX 5090 촬영, 건물 목록 |

`tools/build_world.py`를 다시 돌린 뒤에는 `python3 tools/patch_campus_floors.py`를 한 번 실행합니다. `--check`는 아무것도 쓰지 않고 어긋난 곳이 있으면 실패합니다.

## 높이의 기준

- `height`는 정문 앞 땅에서 지붕 바닥(박공지붕은 처마)까지입니다. `topOfRoof`는 파라펫이나 박공 꼭대기까지의 조사값입니다.
- 게임이 그리고 부딪히는 높이는 `roofY`입니다. 그래서 스크립트는 `levels`, `height`, `heightSource`와 함께 `roofY`도 고칩니다.
- 지붕은 건물에 닿은 가장 높은 땅보다 2.6 m 위까지만 내려갑니다. 지형이 실제보다 가파른 곳에서는 건물이 기록보다 높아집니다.
- `nav.bin`의 벽 윗높이는 고치지 않았습니다. 길 찾기는 벽의 평면 위치만 읽습니다.

## 남은 일

- 라이트맵: `-4_2`, `-4_3`의 기본층과 세부층 서명이 달라졌습니다. `-4_1` 기본층은 이 작업 전의 `main`에서 이미 달랐습니다. 병합 뒤 다시 굽습니다.
- `public/assets/env/openness.bin`은 예전 지붕 높이로 만든 값입니다. 라이트맵을 구울 때 함께 다시 만듭니다.
- 정운오IT교양관은 헐린 건물 세 채의 외곽선 위에 세웠습니다. 실제 평면이 아닙니다.
- 화정체육관은 지도 외곽선을 따른 둥근 건물이라 정면의 직선 유리벽과 크게 튀어나온 지붕이 사진과 다릅니다.
- 층수나 외관을 확인하지 못한 건물은 정본의 `confidence`가 `low`입니다.
