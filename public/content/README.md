# 임무 데이터 형식 (format 1)

이야기는 `story/`, 곁가지는 `side/`에 임무 하나당 JSON 파일 하나를 둔다. 코드는 고치지 않는다. 같은 폴더의 `index.json`에 확장자를 뺀 파일 이름을 넣으면 게임이 읽는다.

    public/content/story/index.json   ["first-class", "second-class"]
    public/content/side/index.json    ["lost-umbrella"]

끝까지 채운 예시는 [side/lost-umbrella.json](side/lost-umbrella.json)이다. 게이지, 날씨, 군중, 무작위 사건, 대답에 따른 갈림길, 사진, 추격을 한 임무 안에서 쓴다.

**약속:** 여기 적힌 단어는 뜻을 바꾸거나 없애지 않는다. 새 단어는 언제든 더한다. 깨지는 변경이 필요하면 `format` 번호를 올리고 옛 번호도 계속 읽는다.

**확인하는 법:** 아래 명령이 모든 파일의 오타, 없는 장소, 건물 안 좌표, 걸어서 갈 수 없는 곳, 빠진 대사를 경로와 함께 알려 준다. 그다음 HUD만 보고 키를 누르는 자동 플레이가 각 임무를 처음부터 끝까지 해 본다.

    tools/remote.sh <레인> --light node --test tests/gameplay/missions.test.ts

임무 하나만 볼 때는 `MISSION=side.lost-umbrella`를 붙인다.

    tools/remote.sh <레인> --light env MISSION=side.lost-umbrella node --test tests/gameplay/missions.test.ts

아직 `index.json`에 넣지 않은 초안까지 보려면 `DRAFTS=1`을 붙인다.

자동 플레이는 HUD의 목표와 안내문만 따라간다. 질문에는 항상 첫 대답(두 번째 판에서는 마지막 대답)을 고르고, 여러 사람 가운데 정답을 가려내지 못하며, `held`나 `pressed`로 여는 숨은 임무는 시작하지 못한다. 이런 임무가 실패로 나오면 규칙 문제인지 따로 풀어 보고 판단한다.

탈것의 `at`은 차도 위에 둔다. `play`로 기존 활동을 부르면서 `limitS`를 줄일 때는 그 활동의 자동 완주 시간보다 길게 잡는다. 조별과제(`team`)는 완주에 385~430초가 걸리고 기본 제한은 460초다.

## 임무

| 이름 | 뜻 |
|---|---|
| `format` | 항상 1 |
| `id` | `story.이름` 또는 `side.이름`. 저장에 남으므로 공개한 뒤에는 바꾸지 않는다 |
| `title`, `chapter` | 화면 제목, 장 이름(선택) |
| `at`, `radius`, `prompt` | 시작 장소, 반경(m), E 안내문. 곁가지 표시는 320m 안에서만 보인다 |
| `auto`, `delay` | `auto: true`면 조건이 맞을 때 저절로 시작한다. `at`이 있으면 그 반경에 들어올 때, 없으면 어디서나. `delay`초를 기다린다(기본 2). 실패하면 90초 동안 다시 시작하지 않는다 |
| `when` | 열리는 조건. 이야기 순서는 `{ "done": "story.앞임무" }`로 잇는다 |
| 그만두기 | 탈것에서 내려 가까이에 할 일이 없을 때 E를 1.5초 누르면 어떤 임무든 그만둔다. 임무마다 따로 만들지 않는다 |
| `repeat` | `true`면 끝낸 뒤에도 다시 할 수 있다 |
| `yaw` | 다시 시작할 때 바라보는 방향, 라디안 |
| `intro` | 시작 대사. 다시 할 때는 한 줄만 나온다 |
| `success`, `gold`, `fail` | 결과 문구. `fail`에는 `downed`와 `caught`가 꼭 있어야 하고, `end`가 없는 타이머를 쓰면 `time`도 있어야 한다 |
| `reward` | `money`, `credits`, `flags`(끝낸 표시), `note`(결과표 한 줄), `branches`(조건별 추가 보상) |
| `medal` | `by`는 `time`, `gauge:이름`, `var:이름` 중 하나. `better`는 `low`나 `high`, `gold`는 기준값, `unit`은 초 점 % 명 ℃ 골. 금메달은 상금 50%를 더 준다 |
| `places` | 이름 붙인 좌표. `"@이름"`으로 쓴다 |
| `vars` | 숫자 변수와 처음 값. 쓰는 변수는 모두 적는다 |
| `cast` | 등장인물과 탈것 |
| `rules`, `on` | 임무 내내 켜져 있는 규칙과 방아쇠 |
| `steps` | 단계 목록. 위에서 아래로 진행한다 |

**장소**를 쓰는 자리에는 `[x, z]`, `"@이름"`, 등장인물 이름, `"player"`, `"#mainGate"` 같은 지도 이름(`src/world/landmarks.ts`)을 쓸 수 있다. 높이는 적지 않는다. 지형이 바뀌어도 게임이 알아서 맞춘다.

**대사**는 `["말하는 사람", "문장"]`이고 해설은 `[null, "문장"]`이다. 한 줄은 70자까지다.

### 등장인물 `cast`

| 이름 | 뜻 |
|---|---|
| `type` | `src/contracts/archetypes.ts`의 이름. `studentA`, `shopkeeper`, `assistant`, `tiger`, `scooter` 등 |
| `name` | 대사와 대답 화면에 나오는 이름 |
| `at`, `yaw` | 처음 위치와 방향 |
| `later` | `true`면 `spawn`이 부를 때 나타난다 |
| `patrol`, `speed` | 오가는 장소 목록과 속도(m/s, 기본 1.3) |
| `solid`, `brave`, `tags` | 몸이 부딪히는지, 큰 소리에 안 도망가는지, 화면 담당에게 넘길 꼬리표 |
| `drive` | 탈것에 `true`를 주면 플레이어가 타지 않고 `walk`로 스스로 달린다. 없으면 플레이어가 타는 진짜 차량이다 |

### 단계 `steps`

| 이름 | 뜻 |
|---|---|
| `id` | 임무 안에서 하나뿐인 이름. `end`는 임무 성공을 뜻하므로 쓸 수 없다 |
| `objective`, `hint` | 목표 한 줄, 도움말 한 줄. 규칙이 안내문을 내면 그것이 먼저다 |
| `to`, `label` | 길 안내 장소와 이름. 없으면 `goal`의 `near` 장소를 쓴다 |
| `checkpoint` | `true`면 실패했을 때 이 단계부터 다시 한다. 변수, 게이지, 위치를 기억한다. `enter`는 다시 실행되므로 필요한 물건과 탈것을 `enter`에서 준다 |
| `enter`, `leave` | 들어올 때와 `goal`로 나갈 때 할 일 |
| `rules`, `on` | 이 단계에서만 켜지는 규칙과 방아쇠 |
| `talk` | E로 할 수 있는 일. `who`나 `at`, `text`, `do`, 선택으로 `r`(반경), `when`, `again` |
| `ask` | 질문. `text`, `answers` 2~3개, 선택으로 `who`, `seconds`, `silence`. A, W, D로 고른다 |
| `goal` | 참이 되면 다음 단계로 간다 |
| `bonus` | 단계 안의 선택 보너스 목표 목록. `id`, `label`, `when`, `on`(`live` 또는 `leave`), `money`, `gold`, `line`, `do` |
| `next` | 다음 단계 `id` 또는 `end`. 없으면 목록의 다음 단계, 마지막이면 성공 |
| `play` | 기존 활동을 이 단계에서 한다. `{ "activity": "race", "override": { "limitS": 90 }, "lost": "질 때 갈 단계" }`. `lost`가 없으면 임무 실패이고 `fail.play`가 필요하다 |

방아쇠 `on`은 `{ "when": 조건, "do": [할 일], "again": 초 }`이다. `again`이 없으면 한 번만 일어난다.

## 조건

조건은 단어 하나짜리 객체다. `all`, `any`, `not`으로 묶는다.

| 단어 | 예 | 참일 때 |
|---|---|---|
| `all` `any` `not` | `{ "all": [조건, 조건] }` | 모두, 하나라도, 반대 |
| `near` `far` | `{ "near": { "to": "@door", "r": 5 } }` | 플레이어(또는 `who`)가 `r`m 안, 밖 |
| `gauge` | `{ "gauge": { "id": "heat", "atLeast": 50 } }` | 게이지 값. `atMost`도 가능 |
| `var` | `{ "var": { "name": "n", "is": 3 } }` | 변수 값. `atLeast`, `atMost`도 가능 |
| `after` | `{ "after": 5 }` | 단계가 시작되고 5초 뒤 |
| `left` | `{ "left": 10 }` | 타이머가 10초 이하 |
| `still` | `{ "still": 2 }` | 2초째 서 있음 |
| `airborne` | `{ "airborne": 0.6 }` | 0.6초째 떠 있음 |
| `speed` | `{ "speed": { "atMost": 3 } }` | 속도(m/s) |
| `held` `pressed` | `{ "held": "crouch" }` | 키를 누르고 있음, 방금 누름. 이름은 `src/contracts/input.ts` |
| `seat` | `{ "seat": "foot" }` | `foot`, `vehicle`, 차종, 또는 `cast`의 탈것 |
| `riding` | `{ "riding": "tiger" }` | `tiger`, `skate`, `chair` |
| `holding` | `{ "holding": "umbrella" }` | 물건을 들고 있음 |
| `event` | `{ "event": "bump" }` | 방금 일어난 일. 아래 목록 |
| `photo` | `{ "photo": "cat" }` | 그 대상을 찍음 |
| `streak` | `{ "streak": 8 }` | 리듬 연속 성공 |
| `flag` `done` | `{ "done": "story.first" }` | 저장된 표시가 있음(`{ "name": "x", "is": false }` 가능), 임무나 활동을 끝냄 |
| `credits` `money` | `{ "credits": 15 }` | 그 이상 가짐 |
| `clock` | `{ "clock": ["22:00", "04:00"] }` | 게임 시각. 자정을 넘겨도 된다 |
| `weather` `night` | `{ "night": true }` | `clear`, `cloudy`, `rain` / 밤 |
| `warning` | `{ "warning": { "atLeast": 1 } }` | 학사경고 단계 |
| `inside` `surface` | `{ "surface": "grass" }` | 장소 `id` 안(또는 `{ "place", "at", "r", "tag", "who" }`), 바닥 종류 |

임무의 `when`에는 `near`, `far`, `gauge`, `var`, `after`, `left`, `still`, `airborne`, `holding`, `event`, `photo`, `streak`를 쓸 수 없다. 임무가 시작되기 전에는 값이 없기 때문이다.

**사건 이름:** `bump` 사람과 부딪힘, `miss` 아슬아슬하게 스침, `crash` 탈것 충돌, `land` 뛰었다가 착지, `shout` 확성기나 포효, `horn` 경적, `shove` 밀치기 성공, `hurt` 다침, `enter` 탑승, `exit` 하차

## 할 일

| 단어 | 예 |
|---|---|
| `say` | `{ "say": [["후배", "선배님!"]] }` |
| `toast` | `{ "toast": { "title": "알림", "body": "내용", "tone": "good" } }` |
| `set` `add` | `{ "add": { "n": 1 } }` 변수를 정하거나 더함 |
| `gauge` | `{ "gauge": { "heat": -8 } }` 게이지에 더함 |
| `flag` | `{ "flag": "met-cat" }` 저장되는 표시 |
| `spawn` `remove` | `{ "spawn": ["cat"] }` |
| `walk` | `{ "walk": { "who": "cat", "to": "@door", "speed": 3, "then": [할 일] } }` 길을 따라감 |
| `follow` `stop` | `{ "follow": { "who": ["cat"], "gap": 1.4 } }` 플레이어를 따라오게 함, 멈추게 함 |
| `face` | `{ "face": { "who": "cat", "to": "player" } }` |
| `tag` | `{ "tag": { "who": "cat", "add": "sitting" } }` 자세나 의상 꼬리표 |
| `down` | `{ "down": { "who": "cat", "seconds": 3 } }` 넘어뜨림 |
| `give` `drop` | `{ "give": { "item": "cake", "label": "케이크" } }`, `{ "drop": true }` |
| `seat` | `{ "seat": "bike" }` 탈것에 태움. 멀리 있으면 데려온다 |
| `place` | `{ "place": { "to": "@roof", "yaw": 0 } }` 장면이 바뀔 때 플레이어를 옮김. 이동을 건너뛰는 용도로 쓰지 않는다 |
| `freeze` | `{ "freeze": true }` 제자리에 세움 |
| `boost` `stumble` `hurt` | `{ "boost": { "seconds": 3, "speed": 9 } }`, `{ "stumble": 0.5 }`, `{ "hurt": 10 }` |
| `time` | `{ "time": 10 }` 타이머에 10초 더함 |
| `weather` `clock` | `{ "weather": { "to": "rain", "seconds": 8 } }`, `{ "clock": "18:30" }` |
| `money` | `{ "money": -500 }` |
| `crime` | `{ "crime": { "kind": "noise", "points": 5 } }` 경고 점수. `theft` `assault` `traffic` `trespass` `property` `noise` |
| `shot` | `{ "shot": { "path": [[-60, 6, -45], [-90, 12, -80]], "look": "cat", "seconds": 4 } }` 장면 카메라. 점은 [x, 땅 위 높이, z]이고 건물과 나무에 걸리면 저절로 올라간다. 그동안 규칙과 플레이어가 멈추고 Space나 E로 건너뛴다 |
| `startle` | `{ "startle": { "at": "player", "r": 12 } }` 주변 사람을 놀라게 함 |
| `random` | `{ "random": [{ "weight": 2, "do": [...] }, { "do": [...] }] }` |
| `if` | `{ "if": { "when": 조건, "then": [...], "else": [...] } }` |
| `goto` | `{ "goto": "chase" }` 단계 이동. `"end"`는 성공 |
| `fail` `finish` | `{ "fail": "wet" }` 이유는 `fail`의 이름, `{ "finish": true }` |

## 규칙

규칙은 서로를 모르고 게이지, 변수, 사건만 함께 쓴다. 그래서 몇 개든 겹쳐 켤 수 있다. 괄호 안은 기본값이다.

| `type` | 하는 일 | 필드 |
|---|---|---|
| `timer` | 제한 시간. 끝나면 `time` 실패 또는 `end` | `seconds`, `label`, `warn`(10), `end` |
| `gauge` | 0~`max` 막대 | `id`, `label`, `start`, `max`(100), `perSecond`, `good`(`high`), `show`(true), `changes`, `empty`, `full` |
| `chaser` | 뒤쫓아 와 붙잡음 | `who`, `speed`, `delay`(1.5초), `catch`(1.3m), `hold`(0.9초), `sight`(28m), `lose`(시야를 끊을 초), `caught`, `lost` |
| `rival` | 먼저 도착하려는 경쟁자 | `who`, `to`, `speed`, `delay`, `arrive` |
| `carry` | 물건 들기 | `item`, `label`, `top`(최고 속도), `dropOn`(사건 목록), `dropped` |
| `balance` | 기울기 잡기. 기우는 쪽 키로 버팀 | `id`(줄어들 게이지), `sway`(1.5 권장), `steer`(2.4), `from`(0.38), `spill`(초당 손실) |
| `stealth` | 시야 피하기. 벽과 웅크리기가 돕고 달리면 들림 | `id`(차오를 게이지), `watchers`, `range`, `angle`(도), `fill`(가득 차는 초), `cool`(4), `noise`(7m) |
| `rhythm` | 박자에 맞춰 키 누르기 | `bpm`, `keys`, `gauge`, `hit`(5), `miss`(4), `window`(0.16초) |
| `mash` | 번갈아 누르기 | `keys`, `gauge`, `add`, `slowest`(0.6초) |
| `photo` | F로 사진. 거리, 구도, 가림을 채점 | `subjects`: 이름마다 `of`, `label`, `min`, `max`. `shot`, `bad` |
| `collect` | 지나가며 줍기 | `items`(장소), `label`, `count`(변수), `r`(1.7), `take`, `icon` |
| `crowd` | 길을 막는 사람들 | `style`: `crossing` `oncoming` `row` `flyers` `standing`. `from`, `to`, `count`(무리 수), `tags` |
| `followers` | 데리고 다니기. 멀어지면 놓침 | `who`, `count`(변수), `gap`, `speed`(4.4), `stray`(14m), `lost` |
| `escort` | 목적지까지 동행. 멀어지면 기다리라고 외치고 함께 도착하면 완료 | `who`, `to`, `r`(4.5m), `gap`(1.8m), `speed`(4.8), `stray`(11m), `warn`, `arrive`, `lost`, `lose` |
| `near` | 곁에 머물기. 호위, 미행, 인터뷰 | `who`, `r`, `seconds`, `done` |
| `ride` | 호랑이, 스케이트, 의자 타기 | `profile`: `tiger` `skate` `chair`. `who` |
| `limit` | 최고 속도 낮추기 | `speed` |
| `wind` | 바람이나 물살 | `x`, `z`(m/s²), `gust` |
| `random` | 가끔 일어나는 사건 | `every`: [최소, 최대] 초. `pick`, `most` |

게이지의 `changes`는 `{ "on": 사건, "add": 한 번에 더할 값 }` 또는 `{ "while": 조건, "add": 초당 더할 값 }`이다.

키 이름은 `W A S D Space F C E Q Shift`다. `rhythm`과 `mash`에서 이동 키를 쓰려면 단계의 `enter`에 `{ "freeze": true }`를 넣는다.

## 재미 기준

- 처음 겪는 것만 분량으로 센다. 임무마다 새 규칙, 새 장소, 새 웃음 가운데 둘 이상을 넣는다.
- 몇 초마다 고를 것이 있어야 한다. 이동만 하는 단계는 30초를 넘기지 않는다.
- 임무마다 예상 밖의 순간을 하나 넣는다. `on`, `random`, `ask`가 그 자리다.
- 1분이 넘는 임무에는 `checkpoint`를 둔다. 다시 하기는 3초 안에 조작으로 돌아온다.
- 대사는 짧게 쓴다. 실존 인물, 실제 상호 조롱, 음주 강요, 피와 죽음은 쓰지 않는다.

## 아직 안 되는 것

| 필요한 것 | 지금 상태 |
|---|---|
| 게이지 두 개 이상 동시 표시 | 첫 게이지만 막대로 나오고 나머지는 이름 옆 숫자로 나온다 |
| 새 탈것이나 인물 | `archetypes.ts`에 있는 것만 쓴다 |
| 실내 | 장소 담당이 바닥을 등록한 뒤 `inside`로 쓴다 |
