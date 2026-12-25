# T3: 과잠 주인공과 실내 모델 교체 (2026-12-25)

브랜치 `lane/tripo-hero-rig-and-interiors`. 모델은 T2에서 만든 Tripo H3.5 결과물입니다. 만드는 순서와 좌표는 `assets-src/landmarks/tripo_heroes/DESIGN.md`에 있습니다.

## 연결 구조

| 층 | 파일 | 하는 일 |
| --- | --- | --- |
| 파일 | `public/assets/actors/player/` | `people.student`, 2.8 MB, 뼈 65개 |
| 뼈대 | `src/actors/fitted.ts` | Mixamo 뼈대에 게임 공용 뼈대를 맞추고 idle, walk, run을 옮김 |
| 동작 | `src/actors/hero.ts`, `hero_moves.ts` | 기존 상태 전환을 그대로 쓰고 앉기 포즈를 더함 |
| 표면 | `src/actors/hero_look.ts` | 젖은 정도, 눈꺼풀 |
| 실내 | `src/places/tripo_heroes/` | 고정 높이 `fixedY`, 방의 구운 빛을 쓰는 재질 |

파일을 못 읽으면 이전 주인공(`people.hero`), 그것도 없으면 가장 오래된 모델이 대신 나옵니다. 첫 프레임 전에 셋 중 하나가 준비됩니다.

## 결정

- Mixamo 클립만 재생하지 않고 공용 뼈대로 옮겼습니다. 운전, 스쿠터, 호랑이, 넘어짐, 발 고정이 모두 공용 뼈대 위에 있기 때문입니다.
- 원본 run은 몸통이 37도 숙여 있고 보폭이 2.4 m입니다. 그대로 쓰면 7.2 m/s에서 1분에 360걸음입니다. 몸통을 세우고 공용 달리기를 섞어 243걸음으로 줄였습니다.
- 라이트맵 파일은 하나도 바꾸지 않았습니다. 옛 형상은 라이트맵의 자리만 지킵니다.
- 하나스퀘어 B1 피아노도 같은 방법으로 바꿨습니다.

## 남은 일

- B2 레인이 `biz_inchon`이나 `hana_sci`의 라이트맵을 새로 구우면 `room_light.mjs`를 다시 실행합니다. 라이트맵의 배치(uv)가 바뀌면 이 레인의 `interior.glb`와 맞지 않습니다.
- 코끼리와 피아노의 바닥 그림자는 옛 형상의 것입니다.
- 새 주인공은 LOD가 하나입니다.
