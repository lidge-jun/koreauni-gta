# 라이트맵 최종 재굽기 v2 (2026-12-25)

브랜치 `lane/final-bake-v2`, 기준 커밋 `38df9f0`. 캠퍼스 건물 높이와 지형 경사를 고친 뒤 하늘 노출값과 참살이길·고대앞 라이트맵을 새로 만들었습니다. 소스 코드와 `world.json`, `nav.bin`은 바꾸지 않았습니다.

## 한 일

| 순서 | 내용 | 결과 |
| --- | --- | --- |
| 1 | `node src/render/bake/openness.ts` | 격자 크기는 그대로, 하늘 비율 값 915,444개 중 665,546개 변경 |
| 2 | `python3 src/render/bake/manifest.py` | `openness.bin`의 해시 갱신 |
| 3 | `godaeap` 굽기 (`-1_0 0_-1 0_0 0_1`) | Blender 902초 |
| 4 | `chamsari` 굽기 (`-4_1`~`-4_5`) | Blender 2,582초 |
| 5 | `run.sh pack chamsari godaeap` | 210초, 파일 39개 |

표본 수는 이전과 같습니다(기본 256, 야간 조명 512, 빛 측정점 768). 두 지역 모두 lidge의 RTX 5090에서 CPU 스레드 4개로 차례로 구웠습니다. linux는 다른 작업이 GPU를 쓰고 있어서 패킹에만 썼습니다.

## 다시 구울 때 주의할 점

`openness.bin`을 새로 만든 뒤에는 굽기 전에 `manifest.py`를 실행해야 합니다. 매니페스트의 해시가 파일과 다르면 개발 서버가 자산 검사에서 멈추고, `export.mjs`는 240초 뒤 시간 초과로 끝납니다. 이번 첫 시도가 이 이유로 실패했습니다.

## 검증

- `node tests/city/signatures.mjs`: 굽기 전 18개 모두 `DIFFERS`, 굽기 후 18개 모두 `fits the bake`
- `npx tsc --noEmit`: 통과
- `node --test tests/render/*.test.ts`: 28개 통과, 실패와 건너뜀 0개
- `public/assets/env`에서 가장 큰 파일: `scans/albedo_1k.ktx2` 22,850,619바이트(21.8 MiB). 이번에 만든 파일 중에서는 `probes-godaeap.bin` 7,077,888바이트
- `manifest.json`: 42개 항목에서 크기와 해시만 바뀌었고 라이선스, 저작자, 출처 표기는 같음. `scans/*` 두 파일은 바뀌지 않음
- lidge RTX 5090 촬영 12장: 맞지 않는 라이트맵 0개, 브라우저 오류 0건. 검은 얼룩이나 구역 사이 이음새는 보이지 않음

## 남은 일

- 참살이길 오거리 쪽 첫 건물의 벽과 밑단 경계에 가는 어두운 선이 있습니다. 해질녘과 밤에 보입니다. 이전 굽기(`a6e1591`)를 같은 카메라로 찍어도 같은 자리에 있으므로 이번에 생긴 문제가 아닙니다. 경사진 밑단에 일부 가려진 라이트맵 칸(1 m에 8칸)이 어둡게 구워진 것으로 추정합니다.
