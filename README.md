# 두 갈래 재판 (You v. You)

Hack-mas 2026 출품작. 내일 할 일 두 개를 못 정하면, AI 둘이 밤새 각자의 하루를 살아 보고 아침 재판에서 다투고, 판사가 할 일 하나를 시작 시각과 함께 선고하는 개인 에이전트.

- 실행: Fly.io Sprites (`court-main` + `road-a-*`, `road-b-*`). **가르기, 지우기, 밤 예약은 맥미니가 맡는다**(fly 로그인). court-main은 달력·기록·판사를 맡는다.
  - Roads are forked from the `road-base` checkpoint and deleted by an orchestrator on the owner's Mac mini; the Sprites do not fork themselves.
- 언어: TypeScript (Node), 웹 프레임워크·DB 없음
- 데모 데이터: 꾸며 낸 구글 캘린더 "Demo"만 사용. **Demo는 공개 달력**이고(꾸며 낸 일정 6개), Sprites Custom API 커넥터 `demo-calendar`로 공개 주소를 읽는다. 비공개로 되돌리는 방법은 `docs/calendar-privacy.md`.
  - Demo calendar: a **public** Google calendar with fictional events, read through a Sprites Custom API connector. No secret calendar address is involved.

상세 지시는 `docs/` (제작 지시문 2판 전문 수신 후 저장).
