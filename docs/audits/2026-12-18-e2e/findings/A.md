# 묶음 A 발견 — 계정, 공개 페이지, 관리자 데이터 (2026-12-18 점검)

테스트 코드: `e2e/flows/F01-*.mjs`, `F02-*.mjs`, `F03-*.mjs`, `F39-*.mjs`, `F40-*.mjs`, 묶음 전용 도우미 `e2e/lib-a.mjs`. 결과 JSON은 `e2e/results/<흐름>.json`, 실행 로그는 `e2e/.state/run-<흐름>.log`, 묶음 상태는 `e2e/.state/a.json`이다.

## 상태

| 흐름 | 상태 | 결과 | 비고 |
|---|---|---|---|
| F01 계정 만들기와 권한 매트릭스 | 완료 | 27/28 통과 | 실패 1 = A-1(제품 버그) |
| F02 로그인 실패, 잠금, 로그아웃 | 완료 | 24/26 통과 | 실패 2 = A-2, A-3(제품 버그, soft) |
| F03 공개 페이지 둘러보기 | 완료 | 36/40 통과 | 실패 4 = A-4, A-5 × 데스크톱·휴대폰(제품 버그, soft) |
| F39 관리자 데이터 | 완료 | 35/35 통과 | 테스트 이벤트는 재사용(`a.json`의 `f39.sessionId`/`f39.event`), 내보내기는 끝에 USED_UP/CLOSED |
| F40 비밀번호 변경·리셋 | 완료 | 14/16 통과 | 실패 2 = A-6, A-7(제품 버그, soft) |

다시 돌릴 때: `bash e2e/run.sh F01` 처럼 흐름별로 돌린다. 각 흐름이 만든 1회용 계정은 `e2e/.state/a.json`의 `<흐름>.leftover`에 먼저 적고, 흐름 끝(또는 다음 실행 시작)에서 지운다. 1회용 계정 주소는 `taijun+<흐름>-<RUN>-<역할>@localhost.localdomain`이고, 지우기 전에 이 형식인지 확인한다.

## 버그

| id | 흐름/단계 | 현상 vs 기대 | 재현 | 코드 위치 | 심각도 | 수정 제안 |
|---|---|---|---|---|---|---|
| A-1 | F01 / `create-longname` | 이름(displayName)이 100자를 넘으면 계정 만들기가 **500**(DataIntegrityViolationException)으로 끝나고 화면에는 "요청을 처리하지 못했어요."만 나온다. 기대: 400과 이유 문구. ERROR 로그도 한 줄 쌓인다. | owner로 `POST /api/accounts {email, password(10자+), displayName: 101자}` | `src/main/java/com/plink/account/AdminAccountService.java:165-172`(길이 검사 없음), `src/main/resources/db/migration/V8__admin_account.sql:8`(`VARCHAR(100)`), 폼 `frontend/apps/link/src/components/AdminConsole.tsx:225`(`maxLength` 없음) | 낮음 | `create`에서 displayName을 trim 후 100자 초과면 400 "이름은 100자 이하로 적어 주세요."; 폼 `#account-name`에 `maxLength={100}`. 이메일 길이도 같은 방식으로 검사. |
| A-2 | F02 / `client-ip` | 로그의 클라이언트 주소가 모든 요청에서 `127.0.0.1`이다(`forwardedFor`는 `192.168.0.3`). 그래서 로그인 잠금 키 `admin:<email>|<ip>`가 **계정 하나에 전 세계 공통**이 된다. 누군가 남의 이메일로 5번 틀리면 그 계정 주인이 15분 동안 로그인할 수 없다(서비스 거부). 클라이언트 로그 분당 120건 상한, 내보내기 접근 기록 IP도 같은 문제. | 아무 로그인 후 `/admin/data/logs?categories=REQUEST` 원본의 `ip`/`detail.forwardedFor` | `src/main/resources/application.yml:5`(`FORWARD_HEADERS_STRATEGY` 기본 NONE), `frontend/vite.common.ts:14-23`(xfwd 주석이 의도한 동작과 다름), `AdminAccountService.java:84-86` | 중간 | stage/운영 `.env`에 `FORWARD_HEADERS_STRATEGY=NATIVE`(Tomcat RemoteIpValve, 내부 프록시 127.0.0.1만 신뢰)를 넣는다. 다만 `forwardedFor`가 `192.168.0.3` 하나뿐이라 앞단 프록시도 실제 클라이언트 주소를 `X-Forwarded-For`로 넘기도록 고쳐야 한다(아니면 모두 192.168.0.3이 된다). 더해서, 계정 단위 잠금은 그대로 두되 "맞는 비밀번호 + 다른 클라이언트"는 통과시키는 식의 설계도 검토. |
| A-3 | F02 / `locked-chip` | 로그인이 잠긴 계정도 `/admin` 계정 목록에 **"잠김" 표시가 나오지 않는다**(`GET /api/accounts`의 `locked=false`). 잠금이 메모리 limiter로 옮겨진 뒤 `locked_until`을 아무도 쓰지 않는다. owner는 누가 잠겼는지 볼 수 없고 풀 방법도 없다(stage 재시작뿐). | 1회용 계정으로 5번 틀린 뒤 owner가 `/admin`을 연다 | `AdminAccountService.java:107-112`(`recordFailure(id, null)`), `AdminAccount.java:15-17`, `AccountController.java:48`, `AdminConsole.tsx:180` | 낮음 | `locked`를 limiter에서 계산해서 돌려주거나(`AttemptLimiter`에 "남은 잠금 시간" 조회 추가), 아니면 칩과 필드를 지운다. owner용 "잠금 풀기"(limiter clear)도 함께 검토. |
| A-4 | F03 / `d-unknown`, `m-unknown` | 모르는 경로(`/no-such-page`)에서 Header와 Footer만 있고 `<main>`이 **비어 있다**. 404 안내도, 홈으로 가는 길도 없다. 잘못 옮겨 적은 주소를 받은 사람은 빈 화면만 본다. | `/no-such-page`를 연다 | `frontend/apps/link/src/App.tsx:66-122`(catch-all `Route path="*"` 없음) | 낮음 | `<Route path="*" element={<NotFound/>}>`로 "페이지를 찾을 수 없어요" + 브랜드 홈 링크. 티켓 앱(`frontend/apps/ticket/src/App.tsx`)에도 같은 처리. |
| A-5 | F03 / `d-privacy`, `m-privacy` | 개인정보처리방침 화면 `Privacy.tsx`가 있지만 route도 링크도 없어 **어디서도 열 수 없다**(`/privacy`는 빈 main). 로그인 화면 안내와 ticketmain `#trust`가 일부를 대신할 뿐이다. 개인정보(이메일, 휴대폰, IP, 얼굴 템플릿)를 다루는 서비스라 공개 방침이 필요하다. | `/privacy`를 연다 | `frontend/apps/link/src/components/Privacy.tsx`(import하는 곳 없음), `App.tsx`, `frontend/shared/src/components/Footer.tsx:15-24`(링크 없음) | 낮음 | `/privacy` route를 추가하고 Footer와 로그인 화면 `aside.login-privacy`에 링크. `frontDoor.ts`의 SEARCHABLE에 넣을지 결정. 내용이 현재 동작과 맞는지(최종 수정 2026-09-16) 같이 확인. |
| A-6 | F40 / `self-reset` | owner가 `POST /api/accounts/{자기 id}/password`로 **현재 비밀번호 없이** 자기 비밀번호를 바꿀 수 있다(200 `{"reset":true}`, 이후 자기 세션은 401로 끊김). `/api/auth/password`의 현재 비밀번호 확인과 계정당 5회 제한을 우회한다. 탈취된 owner 세션 하나로 비밀번호를 바꿔 계정을 영구히 가져갈 수 있다. | 1회용 owner 계정으로 로그인 → 자기 id로 리셋 API | `src/main/java/com/plink/controller/AccountController.java:116-120`, `src/main/java/com/plink/account/AdminAccountService.java:251-257`(actor 확인 없음) | 중간 | `resetPassword`에 actor를 넘겨 `id == actor.id`면 409 "본인 비밀번호는 현재 비밀번호를 확인한 뒤 바꿔 주세요."(→ `/api/auth/password`). 권한 변경·삭제의 자기 보호와 같은 방식. |
| A-7 | F40 / `reset-unlocks` | 로그인이 잠긴 계정을 owner가 리셋해도 **잠금이 풀리지 않는다**. 새 비밀번호로 로그인해도 429. 리셋은 DB의 `failed_logins/locked_until`만 지우고, 실제 잠금은 메모리 limiter(`admin:<email>|<ip>`)에 남는다. 잠긴 사람을 돕는 길이 stage/운영 재시작뿐이다(A-3과 함께 보면 owner는 잠긴 줄도 모른다). | 1회용 계정 L로 5번 틀림 → owner가 L 리셋 → L이 새 비밀번호로 로그인 | `AdminAccountService.java:251-257`, `src/main/java/com/plink/account/AdminAccountRepository.java:121-124`, `src/main/java/com/plink/service/AttemptLimiter.java:86` | 낮음 | 리셋 때 그 이메일의 로그인 limiter 키를 지운다(키에 IP가 들어 있으니 `AttemptLimiter`에 접두어로 지우는 `clearPrefix("admin:" + email + "|")` 추가). |

## 확인한 것 (통과, 기록용)

- F01: owner 자기 보호(본인 행 disabled, `PUT …/permissions`·`DELETE` 409), 생성 409(대소문자·공백 무시)/400(10자 미만), 권한 토글이 열린 세션에 즉시 반영(재로그인 없음), `/tickets`·`/admin`·`/admin/data` "권한이 없어요" + API 403, slug 규칙(예약어 400, `ab-`·`a--b` 400, 사용 중 409, 대문자 입력은 소문자로 저장), Esc 취소, 삭제 확인창 Esc 취소, 삭제 후 세션 401 → 로그인 화면 `?next=/links`.
- F02: 틀린 비밀번호와 없는 이메일이 같은 401 문구, 없는 이메일 5회 뒤 429 잠금 문구, 잠긴 1회용 계정은 맞는 비밀번호도 429, CSRF 헤더 없는 로그인 403, 로그인 전 CSRF 토큰은 로그인 뒤 403, `next=//evil.example`·`/%5Cevil.example` → `/links`, `/login` → `/ticketmain`, 데스크톱·휴대폰 로그아웃, 로그의 `unknown_account` 5건 + `locked` 1건, REQUEST 로그 본문의 `password`는 `[가림]`.

- F03: `/` 302 → `/ticketmain`(쿼리 유지, no-cache), front door HTML의 title·description·og 태그, `X-Robots-Tag`(공개 4쪽은 없음, 콘솔·로그인·API·`/x/`는 noindex), 공개 7쪽의 탭 제목·`data-brand`·로고·Footer 문구를 1440px와 Pixel 7에서 확인(가로 넘침 0, 콘솔 오류 0, 4xx/5xx 0), 로그인 전 메뉴는 "가이드"만, 휴대폰 메뉴 열기/Esc 닫기와 포커스 복귀, ticketmain 기능 둘러보기 스크롤·기능 탭·FAQ 7개, linkmain FAQ 3개, 시작하기 → 각 로그인(`next`), 홈으로 돌아가기, Walkthrough 4단계(잠김 문구, 처음부터 다시, 운영 기록), `#guide`/`#trust` 옛 해시, `/x/`·`/s/` standalone 헤더, 옛 주소 13개.
- F39: canAccounts 없는 계정 차단(화면·API 403), 개요 KPI(발급 1, 입장 1)·퍼널·시간대 차트·기간 선택, 로그 필터·칩·검색·원본 펼치기(Enter로 접기)·열 메뉴(localStorage 유지, 처음대로)·페이지 이동, 저장한 보기 만들기·적용·지우기(이름 1~60자 400), 로그 → 내보내기 연결(dataset 미리 고름), "숫자만" 선택 시 행 단위 dataset 비활성, 서버 검증 6종 400, MASKED·3회·코드 내보내기 → 메일 발송 → `/x/` 잠긴 화면(가린 이메일, 잠긴 동안 `files: []`, 받기 전 zip 403) → 코드 메일 → 재요청 429 → 틀린 코드 → 맞는 코드 → CSV(한글 파일명, BOM, 이메일 가림)·zip(`[E2E]_F39_…_데이터.zip`, PK) → 3회째에 410 gone, owner 목록 "횟수 다 씀"·기록 5종, AGGREGATE·코드 없음 내보내기 → 닫기 → 404 gone, 위조 토큰 3종 같은 404 문구, CLIENT 로그에 `/x/:token`만 남고 토큰 원문 없음, 메일 발송 탭과 테스트 메일.
- F40: CSRF 없는 변경 403, 현재 비밀번호 빈 값 400·틀림 403, 새 비밀번호 10자 미만 400, 변경 후 바꾼 세션만 남고 다른 세션 401, 옛 비밀번호 401, owner 리셋 10자 미만 400, 리셋 후 대상의 세션 모두 401, 리셋한 비밀번호로 로그인.
- 참고(버그 아님): `/x/` 받는 사람 화면의 "내려받기 횟수를 다 썼어요" 경고(`ExportRecipient.tsx:143`)는 서버가 USED_UP에 410을 주므로 실제로 보이지 않는다. 대신 gone 화면에 서버 문구 "내려받기 횟수를 모두 썼어요…"가 나오므로 사용자에게는 문제없다. 죽은 코드라 지워도 된다.
- 참고: zip 파일 이름은 `ExportService.safe()`가 공백을 `_`로 바꾼다(`ExportService.java:418-420`). 의도된 동작이다.

## 남긴 데이터

- 계정: 흐름마다 만든 1회용 계정은 모두 지웠다(마지막 확인 때 `taijun+f…` 계정 0개).
- 입장권 이벤트 `[E2E] F39 12190031`(id는 `e2e/.state/a.json`의 `f39.sessionId`)와 입장권 1장, 콘솔 입장 기록 1건. 테스트 이벤트로 켜 두었다. 사용자 결정대로 남긴다.
- 내보내기: `[E2E] F39 …` 3건, 모두 USED_UP 또는 CLOSED(파일 지움). 저장한 보기는 0건.
- 로그(activity_log): 지울 수 없어 그대로 남는다. 일부러 만든 실패 로그인(없는 주소 `taijun+f02-…-nobody` 등)이 AUTH 실패로 남아 있다.

## 테스트하지 못한 것

- Google 로그인 성공 경로(ACC-03): stage에서 꺼져 있다(`googleEnabled:false`). 버튼 없음과 `?error=` 문구만 확인했다.
- 마지막 owner 보호(ACC-23, ACC-25의 "마지막 소유자" 409): 실제 owner를 강등해야 해서 하지 않았다(backend `AccountPermissionsTest`로 갈음).
- 서버가 '@' 없는 이메일로 계정을 만드는지(ACC-22): 허용된 주소 형식(`taijun+…@localhost.localdomain`)을 벗어나는 계정을 만들어야 해서 하지 않았다. 코드상 빈 값만 검사한다(`AdminAccountService.java:70-75`).
- 테스트 계정 owner 자신의 비밀번호 리셋(F40 설계): 다른 묶음이 같은 비밀번호 파일로 로그인하므로 하지 않았다. 대신 흐름 안에서 만든 1회용 owner 계정으로 같은 경로를 확인했다(A-6).
- 없는 계정 id로 리셋·권한 변경 404: id를 추측해야 해서 하지 않았다.
- Google 사용자(OidcUser)의 `canLinks/canTickets=false` 불일치, 로컬 계정이 아닌 사용자의 비밀번호 변경 403: stage에 Google이 없다.
- canTickets 없는 owner가 데이터 화면 이벤트 선택에서 오류를 보는지(파트 A §6-7): 테스트 owner의 권한을 바꾸지 않는다는 규칙 때문에 하지 않았다. 1회용 owner 계정(canTickets 없음)으로 확인할 수 있으니 다음 차례에 F01에 붙일 만하다.
- 내보내기 만료(EXPIRED)와 10분 자동 정리: 최소 하루가 걸린다. RAW 내보내기: 실제 개인정보라 만들지 않았다.
- `/x/` 코드 5회 초과·하루 20회 제한: 받는 사람 주소가 24시간 잠길 수 있어 429 재요청 문구만 확인했다.
- 실제 Walkthrough 터치 스와이프: 버튼으로만 넘겼다.
- JS 오류 클라이언트 로그(DATA-10의 ERROR): 실제 오류 로그에 일부러 행을 섞지 않으려고 하지 않았다. VIEW 쪽(`/x/:token`)만 확인했다.
