# 전체 리뷰 및 기능 점검 (2026-12-10)

이 문서는 이 점검의 진행 기록이다. 세션이 끊겨도 다음 세션이 여기서 이어간다.

- 브랜치: `audit/2026-12-10`
- 작업 폴더: `.claude/worktrees/audit-2026-12-10`
- 기준 커밋: main `bbe2886`
- 단계를 마칠 때마다 커밋하고 push한다.

## 이어서 하는 법 (새 세션)

1. `git fetch && git worktree list`를 실행한다. 작업 폴더가 없으면 다음 명령으로 다시 만든다.
   `git worktree add .claude/worktrees/audit-2026-12-10 audit/2026-12-10`
2. 이 문서의 **단계** 체크박스에서 처음으로 체크되지 않은 항목부터 이어간다.
3. 결과는 `findings/<영역>.md`에 있다. 각 항목의 `상태:`가 그 항목이 어디까지 처리됐는지 알려준다.
4. 사용자에게는 한국어로 보고한다.

## 지켜야 할 것

- main에 직접 push하지 않는다. 작업 브랜치 → PR → 머지 순서로 간다. 에이전트가 머지해도 된다.
- PR 생성과 머지는 REST로 한다. `gh pr create`는 GraphQL 버그로 실패한다.
  - 생성: `gh api -X POST repos/haelyeonkim/plink-demo/pulls -f title=... -f head=... -f base=main -F body=@file`
  - 머지: `gh api -X PUT repos/haelyeonkim/plink-demo/pulls/N/merge -f merge_method=merge`
- "배포"는 스테이지만 뜻한다: `bash scripts/run-stage.sh deploy`. 배포는 사용자가 명시적으로 말할 때만 한다.
- 스테이지 데이터는 실데이터다.
- 운영(:8080, :10000)과 스테이지(:11000, :11080)는 건드리지 않는다.
- 로컬 PostgreSQL(:54330)에는 운영(public) 스키마와 스테이지(stage) 스키마가 있다. 이 DB도 건드리지 않는다.
- 기능 점검은 H2 메모리 DB를 쓰고 별도 포트(백엔드 18080, 프런트 18091)에서 돌린다. 저장소 루트의 `.env`가 읽히지 않도록 cwd를 scratchpad로 둔다.
- 비밀값을 출력하거나 커밋하지 않는다.
- 검증 방법:
  - 백엔드: `rm -rf target/surefire-reports && ./mvnw -q test`를 돌린 뒤 surefire XML의 tests/failures/errors를 합산한다.
  - 프런트: `cd frontend && npm run build`

## 이미 결정된 사항 (다시 지적하지 않음)

PR #33–#38에서 의도적으로 정한 동작이다.

- 매니저의 단말을 회수하면 단말 토큰이 회전한다. 같은 토큰을 쓰던 태블릿은 다시 설정해야 한다.
- 링크·입장권 화면에서 "새로 만들기"를 누르면 패스키가 하나 더 생긴다. 패스키 ID 노출을 막기 위해서다.
- 예전의 공용 `plink.gate.queue` 키에 쌓인 오프라인 기록은 배포할 때 버린다.
- 로그인 잠금 시간은 첫 시도부터 센다.
- 콘솔의 일괄 상태 변경은 전부 성공하거나 전부 실패한다. SMS 건수는 API와 CSV에만 나온다.
- 긴 원본 URL은 SHA-256 지문으로 저장한다.
- 복원할 때 이미 대체된 쿠폰은 건너뛴다. V67 이전에 무효 처리된 쿠폰에는 무효 시각이 없다.
- 위치 권한은 PRESENT 상태이거나 길찾기를 할 때만 요청한다.
- 부스 결제, 주차는 보류 중이다. 범위 밖이다.

## 단계

- [x] P0 준비: 이 문서, 작업 폴더, 메모리 포인터
- [x] P1 정적 리뷰: 영역별 에이전트 5개 (아래 표)
- [x] P2 기능 점검: 로컬 H2 백엔드와 프런트를 Playwright로 실제 흐름대로 돌려 본다 → `findings/functional.md`
- [x] P3 검증·분류: 각 항목을 직접 확인한다. `상태: 확인됨 / 오탐 / 보류`로 표시한다.
- [x] P4 수정: 영역별 브랜치 → PR → 머지. `상태: 수정됨 (#PR)`로 표시한다.
- [x] P5 최종 검증: 전체 테스트와 프런트 빌드를 돌린다.
- [x] P6 사용자 보고: 배포 여부를 묻는다.

### P1 영역

| 파일 | 범위 | 상태 |
|---|---|---|
| findings/auth.md | 계정, 관리자 로그인, Google, 패스키(WebAuthn), 보안 설정, 레이트리밋, 세션·CSRF | 완료 |
| findings/ticket.md | 행사 세션, 입장권 발급·클레임·재바인딩, 프레젠테이션 코드, 게이트 입장, 오프라인 동기화, 얼굴 입장 | 완료 |
| findings/onsite.md | 부스, 부스 매니저, 쿠폰(발급·사용·무효·복원·선택), 라이브 소켓, 현장 단말 | 완료 |
| findings/links.md | 보호 링크, 작품 요청, 데이터 콘솔, 활동 로그, 통계, 마이그레이션 V1–V67 | 완료 |
| findings/frontend.md | frontend/apps/link, frontend/apps/ticket, frontend/shared | 완료 |
| findings/functional.md | P2 기능 점검 결과 | 완료 (8/8 통과, minor 3) |

### P4 수정 배정 (에이전트별 worktree 브랜치 → PR, 머지는 조정자가 순서대로)

| 브랜치 | 항목 | PR | 상태 |
|---|---|---|---|
| fix/audit-auth | auth-4(=links-2), auth-5, auth-6, auth-7, auth-8 | #40 (V68) | 머지됨 |
| fix/audit-ticket | ticket-1 ~ ticket-7 | #42 | 머지됨 |
| fix/audit-onsite | onsite-1(=auth-1), onsite-2, onsite-3(=auth-2), auth-3 | #43 (V69) | 머지됨 |
| fix/audit-links | links-1, links-3, links-4, links-5, links-6, links-7 | #41 | 머지됨 |
| fix/audit-frontend | frontend-1 ~ frontend-5 | #39 | 머지됨 |
| fix/audit-functional | functional-1, functional-3 (functional-2 = ticket-2) | #44 | 머지됨 |

에이전트가 끊기면: 원격 브랜치에 push된 커밋과 findings 상태를 보고 남은 항목만 새 에이전트에 맡긴다.

## 항목 형식

```
### <영역>-<번호>. <한 줄 요약>
- 심각도: important | minor | nit
- 위치: path:line
- 시나리오: 구체적인 입력과 상태 → 잘못된 결과
- 근거: 코드 인용 또는 재현 방법
- 상태: 신규
```

## 기록

- 2026-12-10: P0 완료. P1(에이전트 5개)과 P2(기능 점검 에이전트)를 동시에 시작했다. 에이전트가 중간에 끊기면 findings 파일의 `진행:` 줄을 보고, 남은 범위만 새 에이전트에 맡긴다.
- 2026-12-10: P1 완료 (auth 8, ticket 7, onsite 3, links 7, frontend 5; 중복 3). P4 수정 에이전트 5개 시작. P2 진행 중.
- 2026-12-11: 사용량 한도(5시간)로 에이전트 4개가 중단됐다. 작업은 각 worktree에 남아 있다.
  - links: `.claude/worktrees/agent-a40b53960c88e3eed` (fix/audit-links, 커밋 775405d, push 안 됨)
  - ticket: `.claude/worktrees/agent-a77e66ada61388b17` (fix/audit-ticket, 커밋 297328a, 전체 테스트 전)
  - onsite: `.claude/worktrees/agent-ae1362c5ae95e8803` (fix/audit-onsite, 커밋되지 않은 변경 + V70)
  - P2: scratchpad `func/`, 백엔드 18080과 프런트 18091이 아직 떠 있음, 시나리오 4부터
  세션도 끊겼다면 각 worktree에서 diff를 보고 남은 일만 새 에이전트에 맡긴다.
- 2026-12-11: 재개 후 #41(links, 기간 없을 때 등록 수는 현재 기준으로 조정), #42(ticket), #43(onsite, V70→V69로 번호 변경) 머지. P2 완료. functional-1·3 수정 중.
- 2026-12-11: #44 머지. main 30f660a에서 clean test 495개 통과(실패 0, 건너뜀 1), 프런트 빌드 통과. 새 마이그레이션 V68·V69 (스테이지 미적용, V64–V67과 함께 적용 예정). 점검 종료. 스테이지 배포는 사용자 확인 대기.
