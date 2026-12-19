# 묶음 F 발견 — 쿠폰, 부스, 일행, 장내 기능 (2026-12-18 점검)

## 상태

| 흐름 | 상태 | 결과 | 비고 |
|---|---|---|---|
| F31 부스 관리자: 초대→OTP→패스키→쿠폰→사용→해지 | 완료 | 24/26 | 실패 2건은 제품 문구 불일치(F-1, F-2) |
| F32 부스 단말과 입장 시 자동 지급 | 완료 | 14/15 | 실패 1건은 제품(F-3). 경고 1건은 일부러 넣은 502 |
| F33 콘솔 쿠폰 발급 규칙 | 완료 | 16/16 | |
| F34 보유자 일행 초대 | 완료 | 14/14 | |
| F35 혼잡도 | 완료 | 8/9 | 실패 1건은 제품(F-4) |
| F36 장내 채팅과 운영 | 완료 | 17/18 | 실패 1건은 제품 문구(F-5) |
| F37 알림판·부스 글 승인·행사장 탭 | 완료 | 18/18 | |
| F38 얼굴 입장(실패 경로만) | 작성중 | - | |

공통 도우미: `e2e/lib-f.mjs`. 상태 파일: `e2e/.state/f.json`.

## 버그

| id | 흐름/단계 | 현상 vs 기대 | 재현 | 코드 위치 | 심각도 | 수정 제안 |
|---|---|---|---|---|---|---|
| F-1 | F31 / signin-promise | 콘솔에서 부스 관리자 `링크 다시 보내기` 확인창은 "패스키는 그대로라 새 링크에서 바로 로그인할 수 있어요"라고 하지만, 새 링크를 열면 `초대받은 이메일` 입력부터 다시 시작한다(메일 인증번호 → `내 패스키로 확인하기`). 서버가 재발급 때 claim을 초기화하기 때문이다(`holder_id = NULL, status = 'INVITED'`). | 관리자 등록 → 콘솔 `링크 다시 보내기` → 새 메일 링크 열기 | `frontend/apps/ticket/src/components/BoothManagers.tsx:234`, `src/main/java/com/plink/ticket/repository/BoothManagerRepository.java:99-101`, `src/main/java/com/plink/ticket/service/BoothManagerService.java:217-239` | 낮음 | 잃어버린 폰 대비로 다시 인증하는 것이 의도라면 문구를 "새 링크에서 메일 인증번호를 한 번 더 받고, 가지고 있던 패스키로 확인하면 돼요"로 고친다. 바로 로그인이 의도라면 `reopen`에서 `holder_id`를 지우지 말고 토큰만 바꾼다. |
| F-2 | F31 / revoke-open | 해지 확인창은 "열려 있던 화면도 바로 닫혀요"라고 하지만, 관리자 폰의 부스 콘솔은 해지 뒤에도 현황·쿠폰 종류 화면을 그대로 보여 준다. 다음 서버 요청(예: `쿠폰 목록` 탭)에서야 `관리자 권한이 해지됐어요`로 바뀐다. 관리자 화면에는 실시간 채널이나 폴링이 없다. | 관리자 로그인 상태로 둔 채 콘솔에서 해지 → 8초 기다려도 화면 그대로 | `frontend/apps/ticket/src/components/BoothManagers.tsx:232`, `frontend/apps/ticket/src/components/booth/BoothConsole.tsx:75-79`(대시보드 한 번만 읽음) | 낮음 | 문구를 "다음에 무언가를 누르면 바로 닫혀요"로 고치거나, 관리자 콘솔에 가벼운 주기 확인(예: 30초 `GET /api/booth/{token}`)이나 탭 전환 때 재확인을 넣는다. 쓰기 요청은 이미 410으로 막히므로 보안 문제는 아니다. |
| F-3 | F32 / shelf-empty | 부스 단말 스캔 화면 선반이 아직 한 장도 지급하지 않은 쿠폰을 `모두 사용`으로 표시한다. `waiting > 0`이 아니면 무조건 `모두 사용`이다. | 쿠폰 종류만 만들고 부스 단말 연결 → 선반 `[E2E] 입장 기념 스티커 모두 사용` | `frontend/apps/ticket/src/components/GateScanner.tsx:704` | 낮음 | 지급 0장이면 `아직 지급 전`(또는 숨김), 지급했고 남은 것이 0일 때만 `모두 사용`으로 나눈다. 단말 응답 `offers`에 지급 수가 없으면 함께 내려 준다. |
| F-4 | F35 / crowding-viewer | `GET /api/tickets/{s}/{token}/crowding`은 패스키 확인(viewer) 없이 토큰만으로 장소별 인원·정원을 돌려준다. 같은 브라우저에서 `community/chat`은 403이다. 링크를 전달받은 사람(등록 기기 아님)도 행사장 인원 현황을 볼 수 있다. | 등록하지 않은 새 context에서 `GET …/crowding` → 200 | `src/main/java/com/plink/ticket/controller/TicketController.java:160-164` | 낮음 | `requireViewer(resolved, request)`를 다른 보유자 API처럼 넣는다(보유자 화면은 이미 viewer라 영향 없음). 공개해도 되는 정보라는 결정이면 코드 주석으로 남긴다. |
| F-5 | F36 / rules-copy | 관람객 채팅 규칙과 콘솔 채팅 규칙 안내는 "장내에 있을 때만 쓸 수 있어요"라고 한다. 하지만 서버는 한 번이라도 입장했으면(`entryCount > 0`) 퇴장한 뒤에도 쓰기를 허용하고, 실제로 퇴장한 A가 글을 썼다(`after-exit` 통과). | 콘솔 입장 처리 → 퇴장 처리 → 채팅 쓰기 성공. 채팅 화면 ⓘ 규칙 문구 확인 | `frontend/apps/ticket/src/components/TicketChat.tsx:185`, `frontend/apps/ticket/src/components/ConsoleChat.tsx:241`, `src/main/java/com/plink/ticket/community/CommunityService.java:88-109` | 중간 | 정책을 하나로 정한다. 퇴장 뒤에도 쓰게 하려면 문구를 "입장한 관람객만 읽고 쓸 수 있어요"로 바꾼다. 장내에서만 쓰게 하려면 `member()`에서 쓰기 권한(`canWrite`)에 `presence.inside`를 넣고 이유 문구를 준다. |

## 테스트하지 못한 것
