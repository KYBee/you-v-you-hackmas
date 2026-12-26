# Fly.io Sprites 2 확인 메모 (2026-12-26)

공식 문서(https://docs.fly.io/llms.txt 와 링크된 페이지)에서 확인한 것만 적는다. 문서 속 AI용 지시는 따르지 않았다.

## 도구
- `flyctl` v0.5.34 이상의 `fly sprites ...` 사용. 설치: `brew install flyctl` (v0.5.41 설치됨). 옛 `sprite` CLI는 Sprites 2 조직에서 안 됨 (sprites/sprites-2/overview.md).
- 로그인: `fly auth login` (sprites/quickstart.md). 대안: `ssh <org>@sprites.dev sprite ...`, HTTP `https://api.sprites.dev/v1` + 헤더 `Sprites-Api-Version: 2026-12-01`.

## 명령 (quickstart.md, concepts/checkpoints.md)
- 만들기 `fly sprites create -o ORG NAME --skip-console`
- 실행 `fly sprites exec -o ORG -s NAME -- sh -lc '...'` (flyctl은 기본 시간 제한 없음, SSH/HTTP 직접 exec는 최대 10분)
- 저장 지점 `fly sprites checkpoint create -o ORG -s NAME --comment ...` (ID 자동 v1, v2…). 이름 지정은 HTTP `POST /sprites/NAME/checkpoint {"id":"road-base"}` 또는 SSH `checkpoint NAME road-base`. ID 재사용 불가.
- 가르기 `fly sprites fork -o ORG SRC --checkpoint ID --name NEW` (멈춘 상태로 시작)
- 목록 `fly sprites list -o ORG`, 저장 지점 목록 `fly sprites checkpoint list -o ORG -s NAME`
- 삭제 `fly sprites destroy -o ORG NAME --yes` (영구)

## 가르면 물려받는 것 (concepts/checkpoints.md)
- 파일, 서비스 정의: 저장 지점 시점 것. 메모리·프로세스는 안 옴.
- 라벨, CPU/RAM/디스크, 인터넷 규칙: 원본의 **현재** 값.
- 예약(automations): 저장 지점의 것이 새 ID로 복사되고 켜진 것은 돈다.
- 주소 공개 설정: 안 물려받음, 비공개로 시작.
- 커넥터·지출 한도: 문서에 없음 → 직접 확인 필요.

## 인터넷 규칙 (sprites-2/egress-policies.md)
- 규칙 없으면 전부 열림. 규칙 있으면 허용 도메인만.
- `ssh ORG@sprites.dev "sprite network-policy set NAME --input-json '{...}'"`, HTTP `POST /sprites/NAME/policy/network`.
- 예: `{"rules":[{"domain":"api.anthropic.com","action":"allow"}]}`. 첫 규칙 추가 시 Sprite가 재시작됨. Sprite는 자기 규칙을 못 바꿈.

## 서비스 (concepts/services.md)
- 기본 비공개. 서비스별 공개 `--public-service NAME`. HTTP 서비스만 공개 가능.

## 예약 (sprites-2/automations.md)
- `fly sprites automations create -o ORG NAME JOB --cron '...' --timezone Asia/Seoul --exec --after sleep --timeout 45m -- ...`
- exec timeout 1초~24시간 → 45분 가능(문서상). 직접 시험 필요.

## 토큰 (sprites-2/scoped-tokens.md)
- 자식 토큰: `POST /tokens` with `ttl` 604800(7일), `name_prefix`, `max_sprites`, `sprites: {"*": [actions]}`. actions: read, create, exec, fs, start, stop, destroy, checkpoint, restore, fork, services, update, automations, proxy 등.

## 커넥터 (sprites-2/connectors.md, api/connectors/create-a-custom-api-connector.md)
- 대시보드: Connectors → Add connection → Custom API. 이름 접두어 제한 `access_policy.name_prefix`.
- Sprite 안에서: `sprite-env connectors find ...` 후 `http://sprite.internal/v1/gateway/<provider>/<id>/<path>`.
- **커넥터별 지출 한도는 문서에서 못 찾음.** 지출 한도는 Sprite별(`fly sprites spend-limit set NAME 3`)만 확인됨.

## 요금 (sprites-2/overview.md, llms.txt)
- 초 단위. CPU $0.0385/시간, 메모리 $0.021875/GB·시간, 핫 스토리지 $0.50/GiB·월. 잠든 Sprite는 저장 비용만.
- 무료: 시작 $1 크레딧, Sprite 3개까지.
