# 기능 인벤토리 — 스테이지 E2E 브라우저 테스트용 (2026-12-18)

- 대상: `https://passlink-stage.ddak.app` (stage, 프런트 :11000 / 백엔드 :11080, **실데이터**)
- 기준 코드: `qa/e2e-2026-12-18` 브랜치 = main `669c849` (+ e2e 하네스 커밋 `e8aa1e0`). stage 배포본(`.stage/app.jar`)은 2026-12-16 11:29 빌드로 `669c849`(12-16 00:41 커밋) 이후에 만들어졌다. 배포본이 바뀌었다면 이 문서의 줄 번호부터 다시 확인한다.
- 방법: 코드를 읽어서 만든 목록이다. stage에서 실행해 본 것은 아니다. "결함 후보"로 표시한 항목은 **확인되지 않았다**. 테스트를 돌려 보고 확정한다.
- 구성: §0 읽는 법 → §1 stage 환경 사실 → §2 공통 시뮬레이션 방법 → §3 브라우저로 테스트하기 어렵거나 위험한 것 → §4 여러 영역에 걸친 주요 발견 → §5 기능 ID 색인 → 파트 A–F(기능 상세) → **흐름 후보**(맨 끝).
- 관련 하네스: `e2e/README.md`, `e2e/lib.mjs`(`authenticator()`, `waitMail()`, `qrClip()`, `api()`), `e2e/tools/E2eAccounts.java`(테스트 계정 `org`, `org2`, `linkonly`, `owner`; slug `e2e-<name>`; 메일 `taijun+e2e-<name>@localhost.localdomain`).

---

## 0. 읽는 법

### 0.1 ID 체계와 기능 수

| 접두 | 범위 | 파트 | 기능 수 |
|---|---|---|---|
| `ACC` | 관리자 로그인·잠금·세션·헤더, owner의 계정 관리(`/admin`) | A | 21 |
| `DATA` | 관리자 데이터(`/admin/data`), 내보내기, `/x/:token`, 클라이언트 로그 | A | 10 |
| `FRONT` | `/linkmain`, `/ticketmain`, 가이드, 옛 주소, head/SEO | A | 10 |
| `LINK` | 보호 링크·수신자·short code·수신자 패스키·열람 한도/만료/비활성화 | B | 23 |
| `CONT` | 콘텐츠, 작품 이미지, URL/PDF 가져오기, `/admin/artworks` | B | 10 |
| `ART` | 작품 요청(수신자 반응 ↔ `/links/requests` 인박스) | B | 7 |
| `INV` | 초대장(`/links/invites`), 게스트 페이지 `/i/...`, RSVP, 정원·대기열, 변경 알림, 입장권 발급 | C | 17 |
| `TIX` | 입장 이벤트(세션) 생성·설정, 발급·재발급·비활성화, 보유자 입장권 화면·패스키·QR·복구 | D | 30 |
| `GROUP` | 보유자가 자기 입장권에서 일행을 초대(초대 인원, 재전송, 취소) | D | 8 |
| `COUPON` | 쿠폰 종류·발급·상태 변경·CSV, 보유자 쿠폰 지갑 | D | 8 |
| `REV` | 입장료 가격표, 발급 금액 기록, 매출 보고서 | D | 4 |
| `STAT` | 이벤트 콘솔 통계·개요 탭 | D | 2 |
| `GATE` | 게이트 등록·설정 링크, 태블릿 스캐너, 판정, 재입장, 다일권, 오프라인, 얼굴 레인 | E | 15 |
| `BOOTH` | 부스, 부스 단말, 부스 관리자(메일 OTP + 패스키) 콘솔 | E | 14 |
| `COMM` | 장내 채팅, 반응·신고, 공지·ALERT, 제한·차단, 채팅 규칙 | F | 10 |
| `LIVE` | 알림판(광고/소식), 부스 글 승인, 혼잡도, WebSocket 채널 | F | 5 |
| `SCHED` | 여러 날 일정, 입장권 종류(pass), 보유자 입장 가능일 표시 | F | 3 |
| `VENUE` | 행사장 탭(지도·도면·장소·타임테이블·링크·이미지) | F | 7 |
| `FACE` | 얼굴 입장 동의·셀피 등록·철회, 콘솔 설정, 게이트 얼굴 인식 | F | 6 |
| **합계** | | | **210** |

번호 사이 빈칸(예: `ACC-13`~`ACC-19`)은 일부러 비워 둔 것이다. `TIX-20`(이벤트 삭제)은 파트 D에서 `TIX-10` 바로 뒤에 있다.

### 0.2 각 항목의 형식

각 기능에는 다음이 있다. 행위자(actor), 프런트 route(`?tab=`, `?view=` 값 포함), 주요 UI(코드에 있는 **한국어 버튼 문구 그대로**, 그리고 id·class·aria-label·name 같은 안정적인 선택자), 백엔드 endpoint(method + path, `파일:줄`), 전제 조건(패스키, 메일, 카메라, 모바일 UA, 시간 창), 백엔드가 강제하는 규칙과 경계 사례(한도, 정원, 비활성화, 만료, 중복, 권한, 계정 간 격리).

파트마다 경로 약어가 다르다. 각 파트 첫머리의 약어 설명을 보라. 공통 약어는 다음과 같다. `BE` = `src/main/java/com/plink`(파트 D에서는 `BE/` = `src/main/java/com/plink/`, 파트 E에서는 `BE` = `src/main/java/com/plink/ticket`), `FE` = 해당 앱의 `src`, `SH`/`S`/`FE-S` = `frontend/shared/src`.

### 0.3 행위자(actor) 표기

| 행위자 | 어떻게 인증하나 | 주 route |
|---|---|---|
| owner 관리자 | 이메일+비밀번호, `canAccounts` | `/admin`, `/admin/data`, `/admin/artworks` |
| 주최 관리자(링크) | 이메일+비밀번호, `canLinks` | `/links/**` |
| 주최 관리자(입장권) | 이메일+비밀번호, `canTickets` | `/tickets`, `/tickets/admin/:id`, `/tickets/sessions/new` |
| 링크 수신자 | 링크 주소 + 첫 열람 때 만든 패스키(+ 선택적 링크 비밀번호) | `/s/:code`, `/s/:slug/:code` |
| 초대장 게스트 | 링크 주소 + 패스키 | `/i/:code`, `/i/:slug/:code` |
| 입장권 보유자(휴대폰) | 메일로 받은 링크 + 플랫폼 패스키. 이 브라우저 세션에 12시간짜리 viewer mark | `/tickets/:sessionId/:token[?view=…]` |
| 게이트 단말(태블릿) | 설정 링크 + 6자리 인증번호 → localStorage 단말 자격 + `X-Gate-Device` | `/tickets/gate/:setupToken`, `/tickets/gate` |
| 부스 단말 | 게이트와 같은 방식(role=BOOTH) | `/tickets/gate/:setupToken`, `/tickets/gate` |
| 부스 관리자 | 관리자 링크 + 메일 OTP(처음 한 번) + 패스키 | `/tickets/booth/:token` |
| 내보내기 받는 사람 | 링크 + 메일 6자리 코드 | `/x/:token` |
| 익명 방문자 | 없음 | `/linkmain`, `/ticketmain`, `/linkguide`, `/ticketguide`, 로그인 화면 |

---

## 1. stage 환경 사실 (모든 테스트의 전제)

`.stage/.env`의 비밀이 아닌 값과 코드 기본값을 2026-12-18에 확인했다.

| 항목 | stage 값 | 테스트에 주는 영향 |
|---|---|---|
| `APP_BASE_URL` | `https://passlink-stage.ddak.app` | WebAuthn RP ID와 허용 origin이 이 값 하나다(`ticket/config/TicketRelyingPartyConfig.java:27-37`). **패스키 흐름은 반드시 이 origin에서** 돌린다. `:11000`/`:11080`으로 직접 붙으면 등록과 인증이 실패한다. WebSocket origin도 이 값으로 고정이다(`ticket/live/LiveWebSocketConfig.java:29-43`). |
| `TICKET_MOBILE_ONLY` | `ADVISE` | `/api/tickets/**`에서 데스크톱 UA도 통과한다. 응답 헤더 `X-Mobile-Advice: desktop`만 붙고 프런트는 이 헤더를 읽지 않는다(`ticket/config/MobileGateInterceptor.java`, `TicketWebConfig.java:16`). 다만 새 패스키 등록은 `authenticatorAttachment=platform`을 요구하므로 가상 인증기는 `transport:'internal'`이어야 한다. ENFORCE의 403은 stage에서 재현할 수 없다. |
| `TICKET_CLAIM_TTL_HOURS` | `87600` (기본 72) | 입장권 메일 본문에 **"이 링크는 87600시간 안에 등록해야 하며…"**가 그대로 찍힌다(`ticket/service/TicketService.java:224`). 등록 기한 만료 화면(`등록 기한이 지났어요…`)은 DB를 고치지 않으면 재현할 수 없다. |
| `TICKET_GATE_SETUP_HOURS` | `87600` (기본 24) | 연결하지 않은 게이트의 설정 링크와 인증번호가 약 10년 유효하다. 테스트가 끝나면 게이트를 삭제하거나 `토큰 폐기`한다. |
| `TICKET_GATE_TOKEN_DAYS` | `3650` (기본 30) | 단말 토큰 만료는 기다려서 재현할 수 없다. |
| QR 수치(기본값) | grant 90초, 코드 10초마다 회전, 시계 오차 20초, 스캔 유예 3초, 입장권당 grant 60회/시간, 기기 재바인딩 최대 2회, 오프라인 기록 최대 120분, `venue-zone` Asia/Seoul | `application.yml:81-104`, `ticket/config/TicketProperties.java` |
| 얼굴 서비스 | `plink.ticket.face.service-url=http://127.0.0.1:10001`이 설정돼 있지만 **2026-12-18 확인 시 이 포트에서 듣는 프로세스가 없다** | 개발용 대체 구현으로 넘어가지 않는다. 등록은 503, 게이트 인식은 조용한 404가 된다(§4-2, 파트 F 5.0, `GATE-10`). |
| 메일 | `spring.mail.host=127.0.0.1:25`(postfix), `MAIL_FROM=no-reply@ddak.app`, 인증 없음 | `taijun+<tag>@localhost.localdomain`으로 보낸 메일은 `/var/mail/taijun`(mbox)에 쌓인다. `SimpleMailMessage` 평문이다(`ticket/service/MailEmailSender.java`). **한글 제목은 RFC 2047, 본문은 base64/QP로 인코딩**되므로 `grep '입장권'`으로는 찾을 수 없다. 디코드해서 비교한다(§2.2). 모든 발송은 activity log `DELIVERY mail.send`에 남는다. |
| SMS | `plink.sms.endpoint` 없음 | 휴대폰 번호를 넣어도 `deliveredVia`는 `EMAIL`이다. SMS 경로는 테스트할 수 없다. |
| Google 로그인 | `GOOGLE_*`가 없어서 `/api/auth/session`이 `googleEnabled:false`를 돌려준다 | 로그인 화면에 Google 버튼이 없다. `/login?error=google-denied` 문구만 확인할 수 있다(`ACC-03`). |
| 로그인·링크 시도 제한 | `plink.admin.max-failures-per-client=0`, `plink.links.max-failures-per-client=0`. `FORWARD_HEADERS_STRATEGY`는 설정되지 않음 | 클라이언트 합산 상한은 꺼져 있다. 하지만 백엔드가 `X-Forwarded-For`를 읽지 않아 클라이언트 주소가 사실상 모두 127.0.0.1이다. 그래서 **계정당 15분에 5회 잠금이 모든 사용자에게 같이 걸린다**(`ACC-02`). 제한 카운터는 메모리에만 있다(`service/AttemptLimiter.java:10-16`). **`E2eAccounts.java`로 DB를 초기화해도 잠금은 풀리지 않고 stage를 재시작해야 풀린다**. 링크 비밀번호는 코드당 15분에 10회다. |
| 세션 | `JSESSIONID`, HttpOnly, SameSite=Lax, Secure. 유휴 30분(Tomcat 기본) | 보유자 viewer mark(12시간)와 초대장·링크의 열람 grant는 이 세션에 붙어 있다. 30분 쉬거나, stage를 다시 배포하거나, 새 context를 열면 다시 패스키를 요구한다. **테스트 중에는 배포하지 않는다.** |
| CSRF | 켜져 있음. 예외는 `/api/gates/**`, `/ws/**`, `/api/log/client` | `page.request`로 API를 직접 부를 때는 같은 context에서 `GET /api/auth/session`의 `csrfHeader`/`csrfToken`을 헤더에 넣는다(`e2e/lib.mjs`의 `api()`). 게스트와 보유자의 POST도 마찬가지다. |
| 실시간 | WebSocket(SSE 아님): `/ws/tickets/{sessionId}/{token}`(보유자), `/ws/admin/sessions/{id}`(콘솔). 작품 상태만 SSE(`/api/links/s/{code}/artwork-status/events`) | 대기 방법은 §2.6 |
| 데이터 | Postgres `stage` 스키마의 **실데이터** | 모든 생성물 이름을 `[E2E]`로 시작한다. 정리 순서는 §2.10 |

---

## 2. 공통 시뮬레이션 방법

### 2.1 패스키(WebAuthn)
- CDP: `WebAuthn.enable` → `WebAuthn.addVirtualAuthenticator({protocol:'ctap2', transport:'internal', hasResidentKey:true, hasUserVerification:true, isUserVerified:true, automaticPresenceSimulation:true})` (`e2e/lib.mjs`의 `authenticator(page)`). 서버는 residentKey REQUIRED와 UV REQUIRED를 요구한다(`ticket/service/PasskeyClaim.java:62-130`).
- **다른 기기**: 새 BrowserContext와 새 인증기를 쓴다. **같은 계정으로 동기화된 패스키**: `WebAuthn.getCredentials`로 꺼내서 다른 context에 `WebAuthn.addCredential`로 넣는다. **취소**: `WebAuthn.setUserVerified(false)`를 쓰거나 인증기를 제거한다.
- **휴대폰 전용 위반**: `transport:'usb'` 인증기를 쓰면 등록 단계에서 `NotAllowedError`가 나고 화면에 `인증이 취소되었어요. 다시 시도해 주세요.`가 뜬다. existing 경로에서 cross-platform이면 403이다(파트 D 0.5).
- AAGUID 허용 목록(`plink.ticket.allowed-aaguids`)은 stage `.env`에 없다(기본 빈 목록). 그래서 가상 인증기(AAGUID 0)도 통과해야 한다. 첫 등록이 403 `휴대폰의 지문·얼굴 인증으로 등록해 주세요…`로 실패하면 이 설정부터 의심한다.
- 관리자 context와 수신자·게스트·보유자 context는 **반드시 분리**한다. 관리자 세션은 비공개 이미지 소유자 검사를 통과해 버리고, 같은 context에서 만든 holder가 이후 `suggest`에 영향을 준다.

### 2.2 메일
- 수신 주소는 `taijun+<flow>-<run>-<role>@localhost.localdomain`만 쓴다(서버 검증 통과, 소문자로 바뀜). **기본으로 메일을 보내도록 체크돼 있는 폼**에 주의한다. 링크 한 명 발급(`LINK-07`), 초대장 한 명 추가(`INV-06`), 초대장 입장권 발급(`INV-16`), 부스 관리자 링크 다시 보내기(`BOOTH-05`, 항상 보냄)가 그렇다.
- 읽는 법: `e2e/lib.mjs`의 `waitMail()`, 또는 Python `mailbox.mbox('/var/mail/taijun')` + `email.header.decode_header` + `get_payload(decode=True)`. 받는 주소(태그)로 거르고, 실행 시작 이후 메일만 본다. 다른 방법으로 activity log의 `mail.send` 행(`/admin/data/logs`)도 있다.
- 링크 추출용 정규식: 링크 `https://passlink-stage\.ddak\.app/s/[^\s]+`, 초대장 `…/i/[^\s]+`, 입장권 `…/tickets/\d+/[A-Za-z0-9_-]{22}`, 게이트 설정 `…/tickets/gate/[^\s]+`, 부스 관리자 `…/tickets/booth/[^\s]+`, 내보내기 `…/x/[^\s]+`.
- 정확한 제목 목록: 입장권 8종은 파트 D 0.4, 초대장 4종은 파트 C 0, 링크 발급 메일은 `LINK-21`, 부스 OTP는 `BOOTH-06`, 내보내기 코드는 `DATA-09`, 테스트 메일은 `ACC-27`에 있다.

### 2.3 카메라와 QR
- 디코더는 `jsQR`(`inversionAttempts:'dontInvert'`)이다. **흰 바탕에 어두운 모듈**만 읽는다. 게이트는 `GateScanner.tsx:511-559`, 부스 관리자 폰은 `ticket/qr.ts:79-160`. **수동 코드 입력 화면은 어디에도 없다.**
- 페이로드: `PLK2S.{grantId}.{counter}.{timeBase36}.{nonce}.{mac}`. `mac`은 `HMAC-SHA256(grant.secret, "grantId|counter|time|nonce")` hex의 앞 32자(대문자)다. grant(시크릿 포함)는 보유자 화면의 `POST /api/tickets/{s}/{t}/present` 응답에 있다. 테스트 코드는 `page.waitForResponse(/\/present$/)`로 grant를 받아 정상 코드와 일부러 망가뜨린 코드를 Node에서 직접 만들 수 있다(파트 E 0.3).
- 스캐너에 QR을 보여 주는 방법(권장 순서):
  1. `context.addInitScript`로 `navigator.mediaDevices.getUserMedia`를 숨긴 canvas의 `captureStream(30)`으로 바꾸고, `window.__showQr(dataUrl)`로 그때그때 그린다. 코드가 10초마다 바뀌고 한 번만 쓰이며 13초 지나면 거부되므로 가장 안정적이다. 실제 jsQR 경로를 그대로 지난다.
  2. Chrome `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-video-capture=<clip>.y4m`(`e2e/lib.mjs`의 `qrClip()` + `{ video }` context). 클립은 브라우저를 띄울 때 고정되므로 코드마다 새 브라우저가 필요하고, 13초 안에 클립을 만들어야 한다. "형식이 아닌 QR", "부스에 입장 QR" 같은 정적인 거부 확인에 알맞다. 2026-12-10 점검에서 이 방식으로 실제 스캔에 성공했다(`docs/audits/2026-12-10/findings/functional.md` 시나리오 5·6).
  3. 카메라 없이 `POST /api/gates/{gateId}/scan`(헤더 `X-Gate-Token`, `X-Gate-Device`)을 부른다. 서버 판정만 확인한다.
- 셀피(`FACE-03`)도 같은 방식이다(y4m에 얼굴 영상, 또는 getUserMedia 대체). 다만 stage에서는 얼굴 서비스가 없어 등록이 성공하지 않는다.
- 권한: `context.grantPermissions(['camera'])`. 게이트는 기본으로 전면 카메라 `'user'`, 부스 관리자 스캔은 `'environment'`(ideal이라 가짜 장치에서도 열린다).

### 2.4 모바일 UA
- 보유자·게스트·수신자는 `devices['Pixel 7']`(또는 `iPhone 14`)로 돌린다. 서버는 `Sec-CH-UA-Mobile`을 먼저 본다. UA만 바꾸면 client hint가 그대로일 수 있으므로 `extraHTTPHeaders:{'Sec-CH-UA-Mobile':'?1'}`를 넣거나 CDP `Emulation.setUserAgentOverride`에 `userAgentMetadata.mobile=true`를 준다.
- 인앱 브라우저 경고: UA에 `KAKAOTALK`, `Instagram`, `NAVER` 등을 넣으면 응답 헤더 `X-InApp-Browser`가 붙고 화면에 경고가 뜬다(`TIX-28`).
- 게이트, 부스 단말, 콘솔은 데스크톱 또는 태블릿 viewport로 돌린다(모바일 정책이 적용되지 않는다).

### 2.5 위치
- `context.grantPermissions(['geolocation'])` + `context.setGeolocation({latitude, longitude, accuracy})`.
- 위치는 입장·퇴장 QR을 **열 때만**, 그리고 이벤트의 geo 검사가 켜져 있을 때만 묻는다(`ticket/passkey.ts:40-57`, 4초 timeout). geoMode를 바꾸는 화면은 없다. `PUT /api/admin/sessions/{id}/policy`로만 설정할 수 있다(`TIX-08`). 행사장, 채팅, 알림판 탭에서는 위치를 묻지 않아야 한다(결정 사항). `navigator.geolocation`을 감시해서 확인한다.

### 2.6 실시간(WebSocket)과 대기
- 메시지는 "바뀌었다"는 알림일 뿐이다. 실제 내용은 REST로 다시 가져온다. 보유자 화면은 400ms, 콘솔은 600ms 모아서 다시 가져온다.
- 폴링은 보유자 채팅 20초와 혼잡도 60초, 콘솔 전체 30초뿐이다. **보유자 알림판·행사장, 콘솔 채팅·알림판·행사장에는 폴링이 없다.** 그래서 `page.on('websocket')` → `framereceived`에서 `type`(`CHAT`, `ADS`, `ALERT`, `VENUE`, `MOVEMENT`, `PRESENCE`, `COUPON`, `CROWDING`, `OCCUPANCY`)을 기다린 뒤 DOM을 확인한다. 고정 sleep은 쓰지 않는다. 메시지 목록은 파트 F 0.4.
- 일정을 바꿔도 실시간 메시지가 나가지 않는다. 보유자 화면에서 확인하려면 다시 불러온다.

### 2.7 시계
- **서버가 판정하는 시간 규칙**(QR 회전과 만료, 입장 가능일, 오픈·마감, 재입장 유예, 자동 퇴장 보정, 일정 OPEN/CLOSED, 초대장 응답 마감, 링크 만료, 작품 홀딩 만료)은 `page.clock`으로 바꿀 수 없다. 테스트 이벤트의 일정과 정책을 "지금(KST)" 기준으로 만들어서 원하는 상태를 만든다. 시각을 미래로만 정할 수 있는 항목(초대장 마감 등)은 1~3분 뒤로 정하고 기다린다.
- 브라우저가 판정하는 것(행사장 타임테이블의 `지금 진행 중`, 콘솔 개요 제목의 오늘/종료 판정 일부)은 `page.clock.setFixedTime(...)` + `timezoneId:'Asia/Seoul'`로 확인한다.

### 2.8 오프라인
- `context.setOffline(true)`는 그 context 전체에 걸린다(WS 포함). 보유자는 다른 context에 둔다. 5xx도 오프라인으로 처리되므로 `page.route('**/api/gates/*/scan', r => r.fulfill({status:502}))`로도 큐잉을 만들 수 있다(`GATE-09`).

### 2.9 대화상자, 클립보드, 다운로드, 업로드
- 브라우저 기본 `confirm`을 쓰는 곳: 콘텐츠 삭제, 홀딩 취소, 작품 상태 변경, 신고, 알림판 삭제, 섹션 삭제, 층 빼기, 하루짜리로 바꾸기, 얼굴 끄기. `page.on('dialog', d => d.accept())`로 처리한다. 앱의 `ConfirmDialog`(차단, 대량 비활성화, 삭제 등)는 DOM 모달이라 버튼을 클릭한다. 이벤트·링크 삭제는 이름을 입력해야 한다.
- 복사 버튼: `context.grantPermissions(['clipboard-read','clipboard-write'])`.
- 다운로드(쿠폰 CSV, 내보내기 파일·zip, 양식): `page.waitForEvent('download')`. BOM과 UTF-8 파일명을 확인한다.
- 업로드(작품 이미지, PDF, 알림판 사진, 도면): 숨은 `input[type=file]`에 `setInputFiles`. JPEG/PNG를 쓴다.

### 2.10 테스트 이벤트 도우미와 데이터 정리
- 입장권 이벤트는 만들 때 `테스트 이벤트`를 켠다(`TIX-03`, `TIX-05`). 그러면 콘솔 입장권 상세의 `입장 처리`/`퇴장 처리` 버튼(`TIX-19`, `POST /api/admin/tickets/{id}/movement`)으로 **게이트 없이** 입장 상태를 만들 수 있다. 채팅, 알림판, 쿠폰, 매출, 일행 흐름의 사전 상태를 만들 때 쓴다. 이 방법으로는 zone이 없으므로 혼잡도 카드에는 잡히지 않는다.
- 이름은 `[E2E] <flow> <run>`으로 짓는다. 세션 id, 게이트 id, 토큰은 **흐름 상태 파일(`e2e/.state/state.json`)에서만** 가져온다. 입장권 이벤트에는 계정 간 격리가 없으므로(§4-1) id를 잘못 쓰면 실제 이벤트를 건드리게 된다.
- 정리 순서:
  - 입장권: 게이트 `토큰 폐기`/삭제 → 부스 관리자 해지 → 이벤트 설정 › `이 이벤트 삭제`(이름 입력, `DELETE /api/admin/sessions/{id}?force=true`).
  - 링크: 링크 삭제(제목 입력) → 콘텐츠 삭제. 작품 요청이 걸린 콘텐츠는 409라 지울 수 없으니 `[E2E]` 표시만 남긴다.
  - 초대장: `삭제`. INV-16에서 `새 입장 이벤트 만들기`로 만든 이벤트는 입장권 콘솔에서 따로 지운다.
  - 데이터: 저장한 보기는 삭제하고 내보내기는 `닫기`. 활동 로그는 지울 수 없으니 남는 것을 받아들인다.
  - 계정: 테스트 중에 만든 계정은 삭제한다.

---

## 3. 브라우저로 테스트하기 어렵거나 위험한 것

| 대상 | 왜 어렵거나 위험한가 | 대안 |
|---|---|---|
| 입장권 등록 기한 만료(`TIX-22`, `TIX-23`의 410) | stage TTL이 87600시간 | stage에서는 메일의 `87600시간` 문구만 확인한다. 만료 동작은 로컬(`TICKET_CLAIM_TTL_HOURS=0`)이나 백엔드 테스트에서 확인한다. |
| 모바일 ENFORCE 403(`TIX-28`) | stage는 ADVISE | ADVISE 헤더만 확인하고, ENFORCE는 로컬 `run-dev`에서 env를 바꿔 확인한다. |
| 얼굴 등록 성공, 게이트 얼굴 입장(`FACE-03`, `FACE-06`, `GATE-10`) | stage 얼굴 서비스가 내려가 있음. 진짜 얼굴 영상이 필요함 | stage에서는 실패 경로만 본다(등록 503 문구, 게이트는 아무 반응 없음 = 결함 후보). 성공 경로는 로컬(서비스 URL이 비어 있으면 개발용 대체 구현이 돈다)에서 y4m 얼굴 클립으로 확인한다. 얼굴 입장을 켠 이벤트에서 게이트를 열어 두면 2초마다 실 DB에 시도 기록이 쌓이므로 `plink.gate.face='off'`로 시작한다. |
| 실제 휴대폰 카메라, 생체 인증 | 실기기 없음 | §2.1과 §2.3. 실기기 확인은 별도 수동 점검으로 남긴다. |
| 로그인 잠금(`ACC-02`) | 계정당 잠금이 모든 사용자에게 걸림. 15분. 메모리에 있어서 DB를 초기화해도 안 풀림 | 존재하지 않는 run 전용 이메일로 5+1회 시도한다. "맞는 비밀번호도 잠금 중에는 거부" 확인은 그 자리에서 만든 1회용 계정으로 한다. 실계정이나 `e2e-org` 계정으로는 절대 하지 않는다. |
| Google 로그인 | stage에서 꺼져 있음. 자동화 불가 | 버튼이 없는지와 오류 문구만 확인한다. |
| 마지막 owner 보호, 자기 권한 변경 금지(`ACC-23`, `ACC-25`) | 실제 owner를 강등해야 재현됨 | 자기 보호만 E2E로 하고, 나머지는 `AccountPermissionsTest`로 갈음한다. |
| 권한, slug, 비밀번호 리셋, 계정 삭제 | 실계정에 영향 | 테스트 중에 만든 계정에만 한다. |
| 실제 이벤트에 영향을 주는 콘솔 동작 | 입장권 이벤트에 계정 격리가 없음(§4-1). 콘솔 공지 `입장권 화면에 알림`은 입장 전 사람을 포함한 **모든 입장권 화면**에 뜸 | `[E2E]` 테스트 이벤트에서만 한다. id는 상태 파일에서만 가져온다. |
| 실제 보유자의 링크 | `GET /api/admin/tickets/{id}/link`가 등록 전 입장권의 bearer 링크를 돌려주므로 열면 남의 입장권을 등록해 버림 | 실제 입장권의 링크는 열지 않는다. |
| 동시 등록 경합 409(`TIX-23`, `LINK-14`) | 타이밍 | 두 context에서 `/options`까지 진행한 뒤 `/finish`를 차례로 부른다. 두 번째가 409여야 한다. |
| 패스키 의례 120초 만료 | 기다려야 함 | API로 `/options`를 부르고 121초 뒤 `/finish` → 400. 한 번만 확인한다. |
| 게이트 단말 10분 인계(`GATE-03`) | 기다려야 함 | 409만 확인한다. 인계는 장시간 흐름으로 따로 돌리거나 생략한다. |
| 게이트 토큰 만료, 설정 링크 만료 | 10년 | `유효기간 연장`/`없애기` UI 동작만 확인한다. |
| 서버 시간 규칙(다일권, 오픈·마감, 재입장 유예, 자동 퇴장 보정 5분 배치, 날짜 바뀜) | 서버 시계 기준 | 테스트 이벤트의 일정과 정책을 지금 기준으로 만든다(§2.7). 날짜가 바뀌는 순간(`dayCloseHour`)은 이벤트 마감 시각을 "지금 + 몇 분"으로 정해야만 재현된다. |
| 오프라인 120분 초과 | 기다려야 함 | 서버 거절 문구는 백엔드 테스트로 확인한다. E2E는 짧은 오프라인 → 동기화 → 충돌까지만 한다. |
| 메일 발송 실패 경로(`mailFailed`, `직접 전달`) | stage SMTP를 끌 수 없음(실사용자에게 영향) | 백엔드 테스트로 확인한다(`InvitationTest.java:490` 등). |
| 비율·간격 제한(OTP 재요청 60초와 하루 20회, 일행 초대 재전송 10분, 채팅 쿨다운 60초, QR 시간당 60회, 링크 비밀번호 10회/15분, 게이트 인증번호 5회) | 기다려야 하거나 실제로 잠김 | 즉시 다시 해서 나오는 429 문구만 확인한다. 쿨다운은 채팅 규칙에서 0으로 낮춘다. 60회 한도는 전용 입장권 하나로 한 번만 확인한다. |
| 내보내기 만료, 자동 정리 | 최소 하루, 10분 주기 | 횟수 소진(USED_UP)과 수동 `닫기`로 대신한다. |
| 내보내기 RAW(실제 개인정보) | 목록이 owner 모두에게 공유되고 로그가 영구 보관됨 | 테스트 이벤트 + AGGREGATE/MASKED만 쓰고, 받는 사람은 로컬 메일함으로 한다. |
| URL 가져오기 성공(`CONT-07`) | stage가 외부 페이지를 가져옴 | 실패 경우(사설 IP, 잘못된 스킴)만 확인한다. |
| `/admin/artworks` 상태 변경 | 모든 계정의 실제 작품에 영향 | `[E2E]` 작품에만 한다. |
| 혼잡도 카드 숫자(`LIVE-04`, `GATE-14`) | zone이 있는 게이트에서 실제 QR을 스캔해야 함(콘솔 입장 처리로는 안 됨) | 흐름 F35처럼 게이트 스캔으로 만든다. |
| 클라이언트 로그 분당 120건 | stage에서 전체 합산 상한 | 페이지를 대량으로 넘기는 테스트는 실사용자의 VIEW 로그를 밀어낼 수 있다. 천천히 돌린다. |

---

## 4. 여러 영역에 걸친 주요 발견 (테스트 기대값에 영향)

코드를 읽어서 찾은 것이다. 2번과 3번은 stage 설정을 직접 확인했다. 나머지는 테스트로 확정한다.

1. **입장권 이벤트에는 계정 간 격리가 없다.** `EventSession`에 owner 필드가 없고 `GET /api/admin/sessions`는 `sessions.findAll()`을 돌려준다(`ticket/controller/TicketAdminController.java:113-129`). `requireSession`은 이벤트가 있는지만 본다(`ticket/service/TicketService.java:706-709`). `/api/admin/**`는 TICKETS 범위만 검사한다(`config/SecurityConfig.java:108`). 그래서 `canTickets`가 있는 계정은 **누구의 이벤트든 보고, 고치고, 지울 수 있다.** 초대장의 입장권 발급도 시스템의 아무 이벤트에나 연결할 수 있다(`service/InvitationService.java:566-567`). 반면 링크, 콘텐츠, 초대장은 `ownerSub`로 격리된다(다른 계정이면 404). **"다른 계정은 그 세션을 볼 수 없다"는 테스트는 지금 코드에서 실패한다.** 설계상 한 조직을 가정한 것인지 정한 뒤 기대값을 정한다(흐름 F30).
2. **얼굴 서비스 장애가 게이트에서 드러나지 않는다.** `FaceService.identify`가 503을 "얼굴 없음" 404로 바꾼다(`ticket/face/FaceService.java:247-254`). 단말은 404를 무시하므로 "3회 실패하면 끄고 알림"(`GateScanner.tsx:464-490`)이 동작하지 않는다. 시도 기록만 2초마다 쌓인다. stage는 지금 이 상태다.
3. **stage 로그인 잠금은 사실상 계정 전체에 걸린다**(§1). 계정 목록의 `잠김` 표시는 `locked_until`을 더 이상 쓰지 않아서 나오지 않는다(`ACC-21`).
4. **입장권 메일에 "87600시간"이 그대로 나온다**(§1). 운영 TTL이 72시간이면 정상 문구가 된다. stage에서만 이상하게 보이는 것이다.
5. **QR로는 `중복 스캔` 판정이 나오지 않는다.** 같은 코드를 다시 읽으면 `거부 · 이미 사용한 코드예요.`가 된다. 장내에 있는데 새 입장 코드를 보여 주면 겸용 게이트에서는 `이미 장내에 있어요. 퇴장하기로 다시 시도해 주세요.`가 된다. `DUPLICATE`는 얼굴 레인에서만 나온다(`GATE-06`).
6. **비활성화한 입장권을 게이트가 거부하는 문구**: 비활성화하면 grant가 폐기되므로, 열려 있던 QR은 `만료된 코드예요. 다시 인증해 주세요.`로 거부된다. `사용할 수 없는 입장권이에요.`는 grant가 살아 있는 경로(오프라인 동기화 재생)에서만 나온다. 보유자 화면은 410 `입장권을 열 수 없어요`(`TIX-17`). 거부(403)는 보유자 폰에 `입장이 거부됐어요` 플래시를 보내지 않는다(`GATE-06`).
7. **`단말 연결 해제`해도 태블릿이 끊기지 않는다.** 토큰이 그대로라 원래 태블릿이 다음 요청에서 다시 자동으로 묶인다. 실제로 끊는 것은 `토큰 폐기`뿐이다(`GATE-12`).
8. **입장권 양도 기능은 없다.** 비슷한 것은 기기 변경·복구(`TIX-25`, 최대 2회, 콘솔 재발급과 횟수 공유)와 보유자의 일행 초대(`GROUP-*`)뿐이다. 한 이메일은 이벤트마다 유효한 입장권을 하나만 가질 수 있다.
9. **이벤트 전체 정원은 없다.** 정원이 있는 곳은 초대장의 선착순 정원·대기열(`INV-13`)과 장소별 혼잡도 수용 인원(`TIX-09`)뿐이다. "정원 초과" 음성 테스트는 초대장으로 한다.
10. **화면 없이 API로만 있는 기능**: 본인 비밀번호 변경과 owner의 리셋(`ACC-08`, `ACC-26`), 위치 바인딩 geoMode(`TIX-08`), `/api/admin/sessions/{id}/anomalies`, `/api/booth/{token}/scan/confirm`. 첫 로그인 때 임시 비밀번호 변경을 강제하지 않는다.
11. **중복 수신자를 막지 않는다**: 링크 한 명 발급과 일괄 발급에서 같은 이메일을 여러 번 발급할 수 있다. 서버가 `a@b`를 받아들인다. 초대장 게스트에 같은 이메일을 두 번 넣을 수 있다. 반면 입장권은 이메일당 하나다.
12. **초대장 관련 의심 동작**: 비활성화한 게스트에게도 다시 보내기 API가 메일을 보낸다. 다시 사용하게 하면 원래 순번으로 돌아가서 확정된 사람을 메일 없이 대기로 밀어낼 수 있다. 게스트 패스키와 RSVP POST는 slug를 검사하지 않는다. 수정 PUT은 모든 필드를 바꾼다(`INV-06`, `INV-08`, `INV-09`, 파트 C).
13. **링크 도구 UI 결함 후보**: 링크를 만들다 실패하면 서버 메시지 대신 `Failed to create link`가 나온다. 작품 선택(SELECTION) 링크는 설정을 저장할 수 없다(`select#settings-content[required]`). 작품 요청 오류에 서버 사유가 나오지 않는다. `/links/requests` route에 scope 가드가 없다(파트 B §9).
14. **실시간과 문구 불일치**: 채팅 규칙은 "장내에 있을 때만 쓸 수 있어요"라고 하지만 서버는 퇴장한 뒤에도 쓰기를 허용한다. `종류 추가`로 만든 pass는 입장 가능일이 하나도 없다. `GET …/crowding`은 viewer 확인 없이 토큰만으로 답한다. 행사장 문구에 "주차"가 남아 있다(파트 F §7).
15. **프런트 기타**: `Privacy.tsx`에 route가 없다. 모르는 경로는 404 화면 없이 빈 `main`을 보여 준다. `/x/:token`의 `횟수 다 씀` 분기는 화면에 나올 수 없다. canTickets가 없는 owner는 데이터 화면의 이벤트 선택에서 오류를 본다(파트 A §6).
16. **Google 사용자 권한 불일치**(stage에서는 재현 불가): 서버는 tenancy 사용자를 `/api/admin/**`, `/api/links/**`에 들여보내지만, `/api/auth/session`은 `canLinks/canTickets=false`를 돌려주므로 화면은 `권한이 없어요`를 보여 준다.

---

## 5. 기능 ID 색인

| ID | 기능 | 파트 |
|---|---|---|
| ACC-01 | 이메일/비밀번호 로그인 (3개 로그인 페이지) | 파트 A |
| ACC-02 | 로그인 시도 제한 (잠금) | 파트 A |
| ACC-03 | Google 로그인 (stage에서는 비활성) | 파트 A |
| ACC-04 | 세션 조회와 CSRF | 파트 A |
| ACC-05 | 로그아웃 | 파트 A |
| ACC-06 | 보호 화면 진입 가드 (RequireAdmin) | 파트 A |
| ACC-07 | 세션이 계정의 현재 상태를 따라감 (AdminSessionCheck) | 파트 A |
| ACC-08 | 본인 비밀번호 변경 (API만 있고 UI는 없음) | 파트 A |
| ACC-09 | 초기 관리자 bootstrap (env) | 파트 A |
| ACC-10 | Header: 브랜드별 메뉴와 계정 메뉴 | 파트 A |
| ACC-11 | Footer | 파트 A |
| ACC-12 | 탭 제목 (DocumentTitle) | 파트 A |
| ACC-20 | 관리자 화면 탭과 이동 | 파트 A |
| ACC-21 | 계정 목록 | 파트 A |
| ACC-22 | 계정 만들기 | 파트 A |
| ACC-23 | 권한 토글 (저장 버튼 없이 바로 저장) | 파트 A |
| ACC-24 | 링크 주소(slug) 변경 | 파트 A |
| ACC-25 | 계정 삭제 | 파트 A |
| ACC-26 | 비밀번호 리셋 (owner가 다른 계정에, API만 있음) | 파트 A |
| ACC-27 | 메일 발송 설정 확인과 테스트 메일 | 파트 A |
| ACC-28 | 전체 작품 목록 (`/admin/artworks`, 참고: link 도구의 artwork 기능) | 파트 A |
| DATA-01 | 데이터 화면 레이아웃과 이동 | 파트 A |
| DATA-02 | 개요 (KPI, 차트, 퍼널) | 파트 A |
| DATA-03 | 로그 살펴보기: 필터와 검색 | 파트 A |
| DATA-04 | 로그 표: 열 선택, 원본 펼치기, 페이지 이동 | 파트 A |
| DATA-05 | 저장한 보기 (saved view) | 파트 A |
| DATA-06 | 로그에서 내보내기로 연결 | 파트 A |
| DATA-07 | 내보내기 만들기 (`/admin/data/exports/new`) | 파트 A |
| DATA-08 | 내보내기 목록과 관리 | 파트 A |
| DATA-09 | 받는 사람 페이지 `/x/:token` (계정 없이) | 파트 A |
| DATA-10 | 브라우저 클라이언트 로그 (Tracker) | 파트 A |
| FRONT-01 | `/` 서버 redirect | 파트 A |
| FRONT-02 | front door의 head 정보와 검색 노출 제어 | 파트 A |
| FRONT-03 | `/ticketmain` (입장권 소개 페이지) | 파트 A |
| FRONT-04 | `/linkmain` (보호 링크 소개 페이지) | 파트 A |
| FRONT-05 | 가이드 `/linkguide`, `/ticketguide` (그리고 옛 주소 `/guide`) | 파트 A |
| FRONT-06 | Walkthrough (4단계 따라가 보기) | 파트 A |
| FRONT-07 | brand별 로그인 페이지 이동 (front door → console) | 파트 A |
| FRONT-08 | standalone 화면의 Header/Footer 숨김 | 파트 A |
| FRONT-09 | 개인정보처리방침 (`Privacy.tsx`): **route가 없음** | 파트 A |
| FRONT-10 | 옛 주소 redirect 모음 (`App.tsx:111-121`) | 파트 A |
| LINK-01 | 링크 목록 (콘솔 인덱스) | 파트 B |
| LINK-02 | 링크 추가 — 외부 URL 대상 | 파트 B |
| LINK-03 | 링크 추가 — 여기서 만든 콘텐츠 대상 | 파트 B |
| LINK-04 | 링크 추가 — 작품 선택(수신자별 스냅샷) | 파트 B |
| LINK-05 | 링크 추가 시 수신자 이메일 붙여넣기(검증) | 파트 B |
| LINK-06 | 링크 콘솔 개요 탭 | 파트 B |
| LINK-07 | 한 명 발급 (+메일) | 파트 B |
| LINK-08 | CSV/붙여넣기 일괄 발급 (BulkImport) | 파트 B |
| LINK-09 | 발급 현황 (수신자별 상태, 복사/비활성화/다시 사용/삭제) | 파트 B |
| LINK-10 | 열람 기록 탭 | 파트 B |
| LINK-11 | 링크 설정 (제목/대상/만료/최대 열람/비밀번호) | 파트 B |
| LINK-12 | 링크 삭제 | 파트 B |
| LINK-13 | 수신자 주소 체계: short code와 slug 네임스페이스 | 파트 B |
| LINK-14 | 수신자 첫 열람 & 클레임(새 패스키) — 동의 화면 | 파트 B |
| LINK-15 | 기존 패스키로 받기 (choice=existing) | 파트 B |
| LINK-16 | 등록된 링크 재열람 / 다른 기기 차단 | 파트 B |
| LINK-17 | 비밀번호 보호 링크 & 시도 제한 | 파트 B |
| LINK-18 | 만료 / 열람 한도 / 비활성화 — 수신자 화면 | 파트 B |
| LINK-19 | 외부 URL 대상 — 열림 결과 | 파트 B |
| LINK-20 | 콘텐츠 대상 — 문서 열람, 실시간 상태, 권한 만료 | 파트 B |
| LINK-21 | 발급 메일 내용 | 파트 B |
| LINK-22 | 소유권 격리 & 권한 | 파트 B |
| LINK-23 | 링크 콘솔 기타 | 파트 B |
| CONT-01 | 콘텐츠 목록 / 삭제 | 파트 B |
| CONT-02 | 새 콘텐츠 — 시작 방법 선택 | 파트 B |
| CONT-03 | 직접 작성 / 편집기 | 파트 B |
| CONT-04 | 가격 표시 필드 | 파트 B |
| CONT-05 | 작품 이미지 업로드 | 파트 B |
| CONT-06 | 비공개 이미지 제공 | 파트 B |
| CONT-07 | 웹페이지(URL)에서 가져오기 | 파트 B |
| CONT-08 | PDF에서 가져오기 | 파트 B |
| CONT-09 | SELECTION(작품 선택 링크) 스냅샷 콘텐츠 | 파트 B |
| CONT-10 | (참고) 전체 작품 목록 `/admin/artworks` — owner 전용 | 파트 B |
| ART-01 | 수신자 작품 반응 | 파트 B |
| ART-02 | 작품 요청 관리 — 목록·필터·집계 | 파트 B |
| ART-03 | 관리자 처리 액션 | 파트 B |
| ART-04 | 담당 / 메모 | 파트 B |
| ART-05 | 이력 패널 | 파트 B |
| ART-06 | 홀딩 자동 만료 | 파트 B |
| ART-07 | 인박스 권한 범위 | 파트 B |
| INV-01 | 초대장 목록 (초대 관리) | 파트 C |
| INV-02 | 초대장 만들기 | 파트 C |
| INV-03 | 초대장 수정 (+ 변경 알림 메일) | 파트 C |
| INV-04 | 초대장 삭제 | 파트 C |
| INV-05 | 초대장 상세 패널 | 파트 C |
| INV-06 | 받는 분 1명 추가 (+초대 메일) | 파트 C |
| INV-07 | 명단으로 여러 명 추가 (CSV 일괄) | 파트 C |
| INV-08 | 게스트 표 · 주소 복사 · 다시 보내기 | 파트 C |
| INV-09 | 게스트 비활성화 / 다시 사용 (revoke) | 파트 C |
| INV-10 | 게스트 삭제 | 파트 C |
| INV-11 | 게스트 초대장 열기 (패스키 본인 확인) | 파트 C |
| INV-12 | 게스트 RSVP (참석/불참, 변경) | 파트 C |
| INV-13 | 선착순 정원 · 대기열 · 대기자 승격 메일 | 파트 C |
| INV-14 | 응답 마감 | 파트 C |
| INV-15 | 함께 보낼 자료(보호 링크) 연동 | 파트 C |
| INV-16 | 확정 게스트에게 입장권 발급 | 파트 C |
| INV-17 | 통계/내보내기 | 파트 C |
| TIX-01 | 콘솔 진입과 `canTickets` 권한 | 파트 D |
| TIX-02 | 이벤트 목록 | 파트 D |
| TIX-03 | 이벤트 생성 | 파트 D |
| TIX-04 | 이벤트 콘솔 프레임 (EventBar/EventNav/탭 이동) | 파트 D |
| TIX-05 | 이벤트 정보 수정 / 테스트 이벤트 전환 | 파트 D |
| TIX-06 | 다일 일정과 "입장권 종류(pass)" — 발급/목록 연동 | 파트 D |
| TIX-07 | 재입장·퇴장 정책 & 날짜 기준 시각(day-close hour) | 파트 D |
| TIX-08 | 위치 바인딩 (geoMode OFF/ADVISE/ENFORCE) — **UI 없음, API 전용** | 파트 D |
| TIX-09 | 혼잡도 기준 · 장소별 수용 인원(capacity) | 파트 D |
| TIX-10 | 발급 항목(좌석·등급·추가 항목) | 파트 D |
| TIX-20 | 이벤트 삭제 | 파트 D |
| TIX-11 | 단건 발급 | 파트 D |
| TIX-12 | 일괄 발급 (CSV/붙여넣기) | 파트 D |
| TIX-13 | 링크 다시 보내기 (같은 링크) | 파트 D |
| TIX-14 | 발급 현황(목록·필터·검색·상세) | 파트 D |
| TIX-15 | 링크 보기 (보관 링크 조회, 무변경) | 파트 D |
| TIX-16 | 새 링크로 재발급 (콘솔, 링크 회전) | 파트 D |
| TIX-17 | 비활성화 / 다시 사용하기 (revocation & restore) | 파트 D |
| TIX-18 | 입장권 삭제 | 파트 D |
| TIX-19 | 콘솔 입·퇴장 처리 (테스트 이벤트 전용) | 파트 D |
| TIX-21 | 실시간 입·퇴장 탭 / occupancy / anomalies | 파트 D |
| TIX-22 | 링크 첫 열기 (미등록 화면) | 파트 D |
| TIX-23 | 패스키 등록(Claim) — 새 패스키 / 기존 패스키 | 파트 D |
| TIX-24 | 등록 후 다시 열기 · 다른 기기에서 열기 (잠금 화면) | 파트 D |
| TIX-25 | 기기 변경 · 복구 (보유자 재발급) | 파트 D |
| TIX-26 | 입장/퇴장 QR (회전 코드) | 파트 D |
| TIX-27 | 다일 입장권 · 날짜 기준 시각 (보유자 표시) | 파트 D |
| TIX-28 | 모바일 정책 (TICKET_MOBILE_ONLY) | 파트 D |
| TIX-29 | 사용할 수 없는 링크 화면 | 파트 D |
| TIX-30 | 보유자 하단 탭과 장내 타일 (다른 영역과의 경계) | 파트 D |
| GROUP-01 | 콘솔: 초대 설정 (등급별 초대 인원 · 일행 상태 공개) | 파트 D |
| GROUP-02 | 콘솔: 입장권별 초대 인원 · 일행 블록 | 파트 D |
| GROUP-03 | 보유자: 일행 보기 | 파트 D |
| GROUP-04 | 보유자: 일행 초대하기 | 파트 D |
| GROUP-05 | 보유자: 부를 이름 바꾸기 | 파트 D |
| GROUP-06 | 보유자: 초대 메일 다시 보내기 | 파트 D |
| GROUP-07 | 보유자: 초대 취소 | 파트 D |
| GROUP-08 | 초대받은 사람의 입장권 | 파트 D |
| COUPON-01 | 전제: 부스 만들기 (부스 에이전트 영역, 최소 정보) | 파트 D |
| COUPON-02 | 쿠폰 종류(offer) 관리 | 파트 D |
| COUPON-03 | 쿠폰 발급 (콘솔) | 파트 D |
| COUPON-04 | 발급 내역(쿠폰 목록) | 파트 D |
| COUPON-05 | 상태 일괄 변경: 사용 처리 · 무효화 · 되살리기 | 파트 D |
| COUPON-06 | 쿠폰 CSV 내보내기 | 파트 D |
| COUPON-07 | 보유자 쿠폰 지갑과 쿠폰 QR | 파트 D |
| COUPON-08 | 콘솔 입장권 상세의 쿠폰 기록 | 파트 D |
| REV-01 | 입장료(가격표) 설정 | 파트 D |
| REV-02 | 발급 시 금액 기록 | 파트 D |
| REV-03 | 입장료 일괄 기록 (할인·현장 판매) | 파트 D |
| REV-04 | 매출 보고서 | 파트 D |
| STAT-01 | 통계 탭 | 파트 D |
| STAT-02 | 개요 탭 | 파트 D |
| GATE-01 | 게이트 등록 (설정 링크·인증번호 동시 발급) | 파트 E |
| GATE-02 | 설정 QR 모달 · 인증번호 보기 · 설정 링크 재발급 | 파트 E |
| GATE-03 | 태블릿 등록 화면 `/tickets/gate/:setupToken` | 파트 E |
| GATE-04 | 단말 화면 진입 / 미연결 안내 | 파트 E |
| GATE-05 | 카메라 QR 스캔 (입장 단말) | 파트 E |
| GATE-06 | 판정 종류 (verdicts) — 메시지 사전 | 파트 E |
| GATE-07 | 입·퇴장 방향, 재입장, 짝 없는 퇴장 보정 | 파트 E |
| GATE-08 | 다일권(day pass)·일정 기반 입장 제한 | 파트 E |
| GATE-09 | 오프라인 큐 · 재동기화 · 충돌 | 파트 E |
| GATE-10 | 얼굴 인식 레인 (face service 미가동 시 거동 포함) | 파트 E |
| GATE-11 | 단말 유효기간 — 표시, 자가 갱신, 콘솔 연장/무제한 | 파트 E |
| GATE-12 | 단말 해제 · 토큰 폐기(revoke) · 삭제 · 이름 변경 | 파트 E |
| GATE-13 | 쿠폰 부여 설정 · 단말의 쿠폰 부여 모드 · 입장 시 자동 지급 | 파트 E |
| GATE-14 | 혼잡도 표시 (홀더 화면) | 파트 E |
| GATE-15 | 콘솔의 단말 현황 표시 | 파트 E |
| BOOTH-01 | 부스 생성 · 삭제 (콘솔) | 파트 E |
| BOOTH-02 | 부스 단말 추가 (+ 담당자 동시 초대) | 파트 E |
| BOOTH-03 | 부스 단말 등록 · 쿠폰 사용 처리 스캔 | 파트 E |
| BOOTH-04 | 부스 단말의 콘솔 탭 | 파트 E |
| BOOTH-05 | 부스 관리자 초대 · 링크 재발급 · 해지 · 단말 지정 (콘솔) | 파트 E |
| BOOTH-06 | 관리자 링크 최초 등록 (메일 OTP → 패스키) | 파트 E |
| BOOTH-07 | 관리자 재로그인 · 세션 · 해지/잘못된 링크 화면 | 파트 E |
| BOOTH-08 | 관리자 콘솔: 현황 탭 | 파트 E |
| BOOTH-09 | 관리자 폰을 담당 단말로 전환 | 파트 E |
| BOOTH-10 | 쿠폰 종류 탭 (오퍼 CRUD) | 파트 E |
| BOOTH-11 | 발급 탭 (일괄 발급) | 파트 E |
| BOOTH-12 | 스캔 탭 (관리자 폰 카메라: 사용 처리 / 지급) | 파트 E |
| BOOTH-13 | 쿠폰 목록 탭 (무효화 / 되돌리기) | 파트 E |
| BOOTH-14 | 알림판 탭 (부스 공지 — 주최 승인 필요) | 파트 E |
| COMM-01 | 커뮤니티 요약 & 장내 소식 타일 (관람객) | 파트 F |
| COMM-02 | 관람객 채팅 열람 | 파트 F |
| COMM-03 | 관람객 채팅 쓰기(+답장, 쿨다운, 길이 제한) | 파트 F |
| COMM-04 | 좋아요/싫어요 & 인기 자동 고정 | 파트 F |
| COMM-05 | 신고 & 자동 가림 | 파트 F |
| COMM-06 | 콘솔 공지 보내기(고정 / 알림판 동시 게시 / 입장권 화면 알림) | 파트 F |
| COMM-07 | 입장권 화면 운영팀 알림 배너 (ALERT) | 파트 F |
| COMM-08 | 콘솔 메시지 피드 & 모더레이션(가리기/고정) | 파트 F |
| COMM-09 | 채팅 제한(mute) / 차단(ban) & 참여자 목록 | 파트 F |
| COMM-10 | 채팅 규칙 설정(열기/닫기, 쿨다운, 길이, 인기, 자동가림) | 파트 F |
| LIVE-01 | 관람객 알림판 목록/상세 (조회수 집계) | 파트 F |
| LIVE-02 | 콘솔 알림판 관리(운영 글 작성/수정/내리기/삭제/사진) | 파트 F |
| LIVE-03 | 부스 글 승인/반려(리뷰 큐) | 파트 F |
| LIVE-04 | 혼잡도 카드 (관람객) & 혼잡 기준 설정 (콘솔) | 파트 F |
| LIVE-05 | 라이브 채널 연결 자체 (인프라 테스트) | 파트 F |
| SCHED-01 | 콘솔 일정 편집(날짜 범위, 날짜별 입장 시간, 휴관) | 파트 F |
| SCHED-02 | 입장권 종류(pass) 관리 | 파트 F |
| SCHED-03 | 관람객 입장 가능일 스트립 & 오늘 상태("now") | 파트 F |
| VENUE-01 | 콘솔 섹션 목록(추가/순서/공개/삭제) | 파트 F |
| VENUE-02 | 콘솔 섹션 편집기(공통) & 로컬 초안 | 파트 F |
| VENUE-03 | 지도(MAP) — 층, 도면 이미지, 그리기(MapDrawer) | 파트 F |
| VENUE-04 | 장소 목록(PLACES) — 태그, 지도 핀 | 파트 F |
| VENUE-05 | 타임테이블(TIMETABLE) — 프로그램 & "지금 진행 중" | 파트 F |
| VENUE-06 | 관람객 행사장 탭 — 목록·지도 보기·이미지·링크 | 파트 F |
| VENUE-07 | (참고) CatalogEditor는 행사장 기능이 아님 | 파트 F |
| FACE-01 | 얼굴 입장 상태 조회 & 표시 조건 | 파트 F |
| FACE-02 | 얼굴 정보 수집 동의 | 파트 F |
| FACE-03 | 셀피 촬영 & 등록 | 파트 F |
| FACE-04 | 얼굴 정보 삭제(동의 철회) | 파트 F |
| FACE-05 | 콘솔 얼굴 입장 설정 | 파트 F |
| FACE-06 | 게이트 얼굴 인식(검증) | 파트 F |

---

# 기능 상세 (파트 A–F)

## 파트 A. 인증 · 계정 · 관리자 데이터 · 프런트 페이지 기능 목록 (E2E용)

대상 커밋: `669c849` (branch `qa/e2e-2026-12-18`). 경로는 저장소 루트 기준입니다.
약칭: `SC` = `src/main/java/com/plink/config/SecurityConfig.java`, `AAS` = `src/main/java/com/plink/account/AdminAccountService.java`,
`ES` = `src/main/java/com/plink/activity/ExportService.java`, `FE-L` = `frontend/apps/link/src`, `FE-S` = `frontend/shared/src`.

---

### 0. 먼저 알아 둘 stage 사실 (코드 + `.stage/.env` 확인)

- `GET https://passlink-stage.ddak.app/api/auth/session` 응답이 `"googleEnabled":false` 입니다. `.stage/.env`에도, 실행 중인 stage backend 프로세스 환경에도 `GOOGLE_*` 키가 없습니다. 그래서 **stage 로그인 화면에는 Google 버튼이 나오지 않고**, `/oauth2/authorization/google` 경로도 등록되지 않습니다 (`SC:146` 의 `if` 블록이 통째로 빠짐).
- `FORWARD_HEADERS_STRATEGY`가 설정되지 않아 기본값 `NONE`입니다 (`src/main/resources/application.yml:5`). vite preview 프록시가 `xfwd:true`로 `X-Forwarded-For`를 붙이기는 하지만 (`frontend/vite.common.ts:14-23`), backend는 이 헤더를 읽지 않습니다. 결과적으로 **모든 요청의 `request.getRemoteAddr()`가 127.0.0.1일 가능성이 큽니다.** 확인하려면 `/admin/data/logs`의 '기기 · IP' 열을 보면 됩니다. 이 때문에 생기는 일은 다음과 같습니다.
  - 로그인 잠금 키 `admin:<email>|<client>` (`AAS:85-86`)가 사실상 **계정 단위 전역 잠금**이 됩니다. 실계정으로 다섯 번 틀리면 15분 동안 **모든 사람**이 그 계정으로 로그인할 수 없습니다.
  - 클라이언트 전체 합산 상한(`plink.admin.max-failures-per-client`)은 stage에서 `0`이라 꺼져 있습니다 (`AAS:62,91`).
  - `ClientLogController`의 분당 120건 제한(`ClientLogController.java:19,53-63`)도 IP별이 아니라 전역으로 동작합니다.
  - export 접근 기록의 `ip` 값도 127.0.0.1로 남습니다 (`ES:342-344`).
- `AttemptLimiter`는 **메모리에만** 있습니다 (`src/main/java/com/plink/service/AttemptLimiter.java:10-16`). stage backend를 재시작하면 잠금이 모두 풀립니다. `admin_account.locked_until`은 지금 코드에서 쓰이지 않으므로 (`AdminAccountRepository.java:131-134`의 `recordFailure(id, null)`), 계정 목록의 '잠김' 칩은 사실상 표시되지 않습니다.
- 세션 쿠키는 `JSESSIONID`이고 HttpOnly, SameSite=Lax, Secure(stage)입니다 (`application.yml:6-11`). 세션 timeout은 설정이 없어 Tomcat 기본값 30분입니다.
- **stage 데이터는 실데이터입니다.** 실제 owner나 실계정의 권한 변경·삭제·slug 변경·비밀번호 리셋은 금지합니다. e2e 전용 계정(`e2e/tools/E2eAccounts.java`: `taijun+e2e-{org,org2,linkonly,owner}@localhost.localdomain`)과 테스트 중에 새로 만든 계정만 다룹니다. 로그(activity_log)는 "보관 기한 없음"이고 삭제 UI도 없습니다. export와 saved view는 **모든 owner에게 공유되는 전역 목록**입니다.
- 메일은 로컬 SMTP로 나가고, `taijun+<tag>@localhost.localdomain`으로 보내면 `/var/mail/taijun`에 쌓입니다. 메일 제목으로 찾으면 됩니다 (아래 각 항목에 제목을 적어 두었습니다).

---

### 1. 인증 (ACC-01 ~ ACC-12)

#### ACC-01 이메일/비밀번호 로그인 (3개 로그인 페이지)
- **Actor**: 관리자 계정 (owner, link, ticket 운영자 모두 같은 계정 체계를 씁니다. 한 번 로그인하면 두 앱이 모두 열립니다.)
- **Route**: `/login` (brand `site`, 제목 "반가워요, 패스링크입니다"), `/links/login` (brand `link`, "링크 관리자 로그인"), `/tickets/login` (ticket 앱, "입장권 운영자 로그인"). 문구는 `FE-S/components/Login.tsx:7-11`, route는 `FE-L/App.tsx:89,96`, `frontend/apps/ticket/src/App.tsx:36`에 있습니다.
- **UI** (`Login.tsx:69-83`):
  - `input#login-email` (type=email, required, placeholder `admin@example.com`, label "이메일")
  - `input#login-password` (type=password, required, label "비밀번호")
  - `button.btn-primary[type=submit]` "로그인", 진행 중에는 "로그인 중…"
  - 오류는 `p.error-text[role=alert]`
  - 로그인에 성공하면 h1이 "로그인되었습니다"로 바뀌고 `p[role=status]`에 "{name||email}님, 환영합니다."가 잠깐 보인 뒤 이동합니다.
  - `a.login-home` "홈으로 돌아가기" → `brand.home`
  - 오른쪽 `aside.login-privacy`의 제목은 `#login-privacy-title` "로그인 정보 이용 안내"입니다 (`Login.tsx:97-113`).
- **Endpoint**:
  - `POST /api/auth/login` `{email,password}` (`src/main/java/com/plink/controller/AuthController.java:56-67`). CSRF 헤더가 필요하므로 `mutate()`가 먼저 `/api/auth/session`에서 토큰을 받아 옵니다 (`FE-S/auth.tsx:24-41`).
  - `GET /api/auth/session` (`AuthController.java:30-48`)
- **규칙**:
  - email은 trim과 소문자화만 합니다 (`AAS:70-75`). 빈 값이면 400 "이메일을 입력해 주세요."입니다.
  - 틀린 비밀번호와 없는 email은 똑같이 401 "이메일 또는 비밀번호가 올바르지 않아요."를 받습니다 (`AAS:107-115,326-328`). 없는 email도 더미 해시와 비교하므로 응답 시간도 같습니다 (`AAS:105-106`).
  - 로그인에 성공하면 세션 id를 새로 발급(`changeSessionId`)하고 CSRF 토큰도 폐기합니다 (`AAS:126-133`). 따라서 로그인 전에 받은 CSRF 토큰으로 보낸 요청은 403이 되어야 합니다.
  - `last_login_at`이 갱신됩니다 (`AdminAccountRepository.java:126-129`). AdminConsole에서 "최근 로그인 날짜"로 확인할 수 있습니다.
  - `next` 처리: 로그인 후 이동할 곳은 `safeNext(?next)`이고, 값이 없으면 `brand.console`입니다 (`Login.tsx:20`, `FE-S/scope.tsx:77-89`). 이미 로그인한 상태로 로그인 페이지를 열면 바로 next로 replace합니다 (`Login.tsx:23-25`).
  - `/login`의 console은 `/`이고, 앱 안에서 `/`는 `/ticketmain`으로 바뀌므로 (`App.tsx:72`) **site 로그인 후에는 `/ticketmain`에 도착합니다.**
  - `/links/login` → `/links`, `/tickets/login` → `/tickets`.
- **E2E 포인트**:
  - open redirect 방어를 확인합니다. `/links/login?next=//evil.example` 또는 `?next=/%5Cevil.example`로 로그인하면 `/links`로 가야 합니다.
  - 로그인 요청 body의 password는 REQUEST 로그에서 `Redact`로 가려집니다 (`src/main/java/com/plink/activity/Redact.java:22-25`). `/admin/data/logs?q=/api/auth/login`에서 펼친 원본에 비밀번호가 없는지 확인할 수 있습니다.

#### ACC-02 로그인 시도 제한 (잠금)
- **규칙** (`AAS:27-41,81-100`, `AttemptLimiter.java:59-75`):
  - 키 `admin:<email>|<remoteAddr>` 하나에 **15분 동안 5회**까지 시도할 수 있습니다. 창은 첫 시도 시각부터 15분입니다.
  - 시도 횟수는 비밀번호를 비교하기 **전에** 차감되고, 성공하면 `clear(pair)`로 초기화됩니다.
  - 6번째 시도는 비밀번호가 맞더라도 **429 "로그인 시도가 많아 잠시 잠겼어요. 15분 후에 다시 시도해 주세요."**를 받습니다.
  - 클라이언트 전체 합산 상한 20회는 stage에서 꺼져 있습니다 (`=0`).
  - **존재하지 않는 email도 같은 방식으로 셉니다.** 잠금 activity row는 `AUTH admin.login failed=locked`입니다.
- **안전한 테스트 방법**: 실계정은 절대 쓰지 않습니다. stage에서는 IP가 하나로 묶이므로 실계정을 잠그면 실제 사용자 전원이 막힙니다. 대신 **존재하지 않는 run-unique email**(예: `e2e-lock-<RUN>@localhost.localdomain`)로 5번 틀리고 6번째에 429 문구를 확인합니다. 그 email에만 걸리는 잠금이라 아무도 영향을 받지 않습니다.
  - "맞는 비밀번호도 잠금 중에는 거부된다"는 것까지 보려면 테스트 중에 owner로 만든 1회용 계정을 씁니다. 그 계정이 15분 동안 잠기는 것은 괜찮습니다.
- backend 테스트로 `src/test/java/com/plink/account/AdminLoginTest.java`가 있습니다.

#### ACC-03 Google 로그인 (stage에서는 비활성)
- **UI**: `session.googleEnabled`일 때만 `a.google-login[href="/oauth2/authorization/google"]` "Google로 계속하기"와 "또는" 구분 문구, privacy 문단이 나옵니다 (`Login.tsx:85-90,103-108`).
- **Backend**:
  - `SC:146-191`에서 `prompt=select_account`를 붙입니다 (`SC:157`).
  - 허용 목록은 `GoogleAccess`에 있습니다 (`config/GoogleAccess.java:48-55`). 검증된 email(`email_verified`)이어야 하고, `GOOGLE_ALLOWED_EMAILS`에 있거나 Workspace `hd` 도메인이 `GOOGLE_ALLOWED_DOMAINS`에 있어야 합니다. 둘 다 비어 있으면 모두 거부합니다.
  - 성공하면 `baseUrl/`로 가고, 결국 `/ticketmain`에 도착합니다.
  - 실패하면 `/login?error=google-denied`(허용 목록에 없는 경우) 또는 `?error=google`로 갑니다 (`SC:184-190`).
- **화면 문구** (`Login.tsx:62-66`): `?error=google-denied` → "이 Google 계정은 로그인이 허용되지 않았어요. 관리자에게 허용 목록 추가를 요청하거나 관리자 계정으로 로그인해 주세요." / 그 밖의 값 → "Google 로그인을 완료하지 못했습니다. 다시 시도해 주세요."
  - 이 문구는 `googleEnabled`와 상관없이 `?error`만 있으면 나옵니다. 그래서 **stage에서도 `/login?error=google-denied`를 직접 열어 문구를 검증할 수 있습니다.**
- **권한**: Google 사용자(`OidcUser`)는 `/api/links/**`, `/api/contents/**`, `/api/admin/**`(ticket)에 접근할 수 있습니다 (`SC:62-68`의 `allowTenancyUsers`). `/api/accounts`, `/api/admin/data`, `/api/admin/artworks`, `/api/links/artwork-requests`는 거부됩니다.
- **코드 리딩 발견 (stage에서 검증 불가)**:
  - `AuthController.session`의 `canLinks/canTickets`는 authority 문자열 `SCOPE_LINKS`/`SCOPE_TICKETS`로 판단합니다 (`AuthController.java:42-53`). OidcUser에는 이 authority가 없습니다.
  - 그래서 Google 사용자는 서버 접근이 허용되는데도 session이 `canLinks=false, canTickets=false`로 보고합니다. 결과적으로 `RequireAdmin`이 "권한이 없어요"를 띄울 가능성이 높습니다. 관련 테스트는 없습니다.
- **자동화 불가**: 실제 Google 계정 상호작용은 자동화하지 않습니다. 확인할 수 있는 것은 stage에서 버튼이 **없음**과 `?error` 문구뿐입니다.

#### ACC-04 세션 조회와 CSRF
- **Endpoint**: `GET /api/auth/session`. 응답은 `{googleEnabled, csrfToken, csrfHeader:"X-CSRF-TOKEN", user:{name,email,canLinks,canTickets,canAccounts}|null}`입니다 (`AuthController.java:30-48`). `canAccounts`는 owner 여부를 그대로 보여 줍니다.
- **CSRF**:
  - Spring 기본인 세션 저장 방식을 그대로 켜 둡니다.
  - 예외 경로는 `/api/gates/**`, `/ws/**`, `/api/log/**`뿐입니다 (`SC:137-143`). 로그인, 로그아웃, `/api/x/**` POST를 포함한 나머지 POST/PUT/PATCH/DELETE는 모두 `X-CSRF-TOKEN`이 필요합니다.
  - frontend의 `mutate()`는 매 요청마다 `/api/auth/session`을 다시 읽어 헤더를 붙입니다 (`auth.tsx:36-41`).
- **E2E**:
  - `page.request.post('/api/auth/login', …)`를 헤더 없이 보내면 403이어야 합니다.
  - 다른 탭에서 로그인한 뒤 옛 토큰을 재사용하면 403이어야 합니다.
- **인증 실패 응답**:
  - 미인증 상태로 보호 API를 부르면 401 JSON `{"error":"로그인이 만료됐어요. 다시 로그인해 주세요."}`입니다 (`SC:116-120`).
  - 인증은 됐지만 scope가 없으면 403입니다. 이 경우 Spring 기본 오류 JSON이 오므로 `error` 필드에는 `"Forbidden"`이 들어갑니다.

#### ACC-05 로그아웃
- **UI** (`FE-S/components/Header.tsx:110-128,155-172`):
  - 데스크톱: 아바타 `button.account-avatar`를 누르면 `div.account-menu[role=menu]`이 열리고, 그 안의 `button[role=menuitem]` "로그아웃"(진행 중 "로그아웃 중…")을 누릅니다.
  - 모바일(≤800px): `button.menu-toggle` → `#mobile-menu .mobile-account button` "로그아웃"
  - 실패하면 `span.account-error[role=alert]` "로그아웃에 실패했습니다. 다시 시도해 주세요."가 나옵니다.
- **Endpoint**: `POST /api/auth/logout`. Spring logout filter가 처리하며 CSRF가 필요합니다. 세션 무효화, `JSESSIONID` 삭제를 거쳐 204를 돌려주고, activity `AUTH logout`을 남깁니다 (`SC:125-136`).
- **frontend 동작**: `auth.tsx:62-67`이 세션을 비운 뒤 다시 읽어 옵니다. 그러면 Header가 `a.login` "로그인"으로 바뀌고, 보호된 화면에 있었다면 RequireAdmin이 로그인 페이지로 replace합니다.

#### ACC-06 보호 화면 진입 가드 (RequireAdmin)
- **동작** (`FE-S/components/RequireAdmin.tsx:9-38`):
  - 로딩 중: `p.loading` "로그인 상태를 확인하고 있어요."
  - 세션 조회 실패: `p[role=alert]` "서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요."와 `button.btn-primary` "다시 시도"
  - 미로그인: `{brand.login}?next={pathname+search}`로 **replace**합니다 (`RequireAdmin.tsx:16-18`).
  - scope 부족: `p.eyebrow` "NO ACCESS", `h2` "권한이 없어요", "이 화면을 열 권한이 계정에 없습니다. 계정 관리 권한이 있는 관리자에게 요청해 주세요.", `p.hint-text` "로그인 계정: {email}"
- **route와 scope** (`App.tsx:76-102`; ticket 앱은 `/tickets*`가 모두 `canTickets`):

  | route | frontend scope | backend 규칙 |
  |---|---|---|
  | `/admin`, `/admin/data`, `/admin/data/logs`, `/admin/data/exports`, `/admin/data/exports/new`, `/admin/artworks` | `canAccounts` | `/api/accounts/**`, `/api/admin/data/**`, `/api/admin/artworks/**` → `SCOPE_ACCOUNTS`만, Google 불가 (`SC:101-107`) |
  | `/links`, `/links/:id`, `/links/new`, `/links/contents*`, `/links/invites*` | `canLinks` | `/api/links/**`, `/api/contents/**` → `SCOPE_LINKS` 또는 Google (`SC:111-113`) |
  | `/links/requests` | 로그인만 확인 (scope 없음) | `/api/links/artwork-requests/**` → `SCOPE_LINKS` 또는 `SCOPE_ACCOUNTS` (`SC:109-110`) |
  | `/tickets`, `/tickets/admin/:id`, `/tickets/sessions/new` | `canTickets` | `/api/admin/**` → `SCOPE_TICKETS` 또는 Google (`SC:108`) |
  | `/h2-console/**` | — | denyAll (`SC:114`) |

- **E2E 매트릭스**:
  - `e2e-linkonly`로 `/tickets`를 열면 "권한이 없어요"가 나오고, `GET /api/admin/sessions`는 403이어야 합니다.
  - `e2e-org`로 `/admin`을 열면 "권한이 없어요"가 나오고, `GET /api/accounts`는 403이어야 합니다.
  - 로그아웃 상태에서 `/admin/data/logs?q=x`를 열면 `/login?next=%2Fadmin%2Fdata%2Flogs%3Fq%3Dx`로 replace되어야 합니다. `/admin`은 brand가 `site`라서 `/login`으로 갑니다.

#### ACC-07 세션이 계정의 현재 상태를 따라감 (AdminSessionCheck)
- **규칙** (`src/main/java/com/plink/account/AdminSessionCheck.java:41-58`): 매 요청마다 DB에서 계정 행을 다시 읽습니다.
  - 계정이 **삭제**됐거나 비밀번호 해시 stamp가 바뀌었으면(**리셋/변경**) 세션을 무효화합니다. 다음 요청부터 미인증입니다.
  - **권한이나 이름만** 바뀌었으면 principal을 새 값으로 교체합니다. 다시 로그인할 필요가 없습니다.
- **E2E** (브라우저 context 두 개):
  - owner context에서 테스트 계정 B의 "링크" 체크를 해제합니다.
  - B context에서 새로고침하면 `/links`가 "권한이 없어요"로 바뀌어야 하고, Header 아바타 메뉴의 "보호 링크로 이동"도 사라져야 합니다.
  - owner가 B를 삭제하거나 B의 비밀번호를 리셋하면(API) B의 다음 요청이 401이 되고 화면은 로그인 페이지로 가야 합니다.
- backend 테스트로 `src/test/java/com/plink/account/AdminSessionTest.java`가 있습니다.

#### ACC-08 본인 비밀번호 변경 (API만 있고 UI는 없음)
- **Endpoint**: `POST /api/auth/password` `{currentPassword,newPassword}` (`AuthController.java:69-82`, `AAS:268-291`). frontend에서 이 endpoint를 호출하는 곳은 없습니다 (`grep '/password'` 결과 0건). **비밀번호 변경 화면도, 첫 로그인 때 강제로 바꾸게 하는 흐름도 없습니다.** 계정 생성 폼에는 "임시 비밀번호"라는 이름이 붙어 있지만 강제하지는 않습니다.
- **규칙**:
  - 로컬 계정(AdminPrincipal)만 됩니다. 아니면 403 "비밀번호는 로컬 관리자 계정만 변경할 수 있어요."
  - currentPassword가 비어 있으면 400 "현재 비밀번호를 입력해 주세요."
  - 시도 제한은 **계정 단위**(`admin-password:<id>`, client 무관)로 15분에 5회입니다. 초과하면 429 "비밀번호 확인 시도가 많아 잠시 잠겼어요. 15분 후에 다시 시도해 주세요."
  - 현재 비밀번호가 틀리면 403 "현재 비밀번호가 일치하지 않아요."
  - 새 비밀번호가 10자 미만이면 400 "비밀번호는 10자 이상이어야 해요." (`AAS:318-323`). 이 검사는 현재 비밀번호 확인이 끝난 **뒤에** 하고, 그 시점에 limiter는 이미 clear된 상태입니다.
  - 변경에 성공하면 **현재 세션만 유지**하고 (`accounts.refresh`) 같은 계정의 다른 세션은 ACC-07 규칙에 따라 끊깁니다.
- **E2E**: UI가 없으므로 `page.request`나 `page.evaluate`로 API를 직접 부르는 테스트만 가능합니다. 1회용 계정으로만 합니다.

#### ACC-09 초기 관리자 bootstrap (env)
- `PLINK_ADMIN_EMAIL`과 `PLINK_ADMIN_PASSWORD`가 있으면 기동할 때 그 계정을 owner로 만들거나, 이미 있으면 **비밀번호를 리셋**합니다 (`account/AdminBootstrap.java:16-21`, `AAS:295-316`). 브라우저로는 테스트할 수 없고, stage 재시작이 곧 리셋 경로라는 점만 참고합니다.

#### ACC-10 Header: 브랜드별 메뉴와 계정 메뉴
- **브랜드 판정** (`FE-S/scope.tsx:48-53`):
  - `/tickets*`, `/ticketmain`, `/ticketguide` → `ticket`
  - `/links*`, `/linkmain`, `/linkguide`, `/s/*` → `link`
  - 그 밖(`/admin*`, `/login`, `/i/*`, `/x/*` 등) → `site`
  - 페이지의 `<html data-brand="site|link|ticket">`로 확인할 수 있습니다 (`App.tsx:46-50`, BrandMark).
- **브랜드 정보** (`scope.tsx:42-46`):
  - site: logo `/logo.svg`, home `/ticketmain`
  - link: `/logo-private.svg`, home `/linkmain`
  - ticket: `/logo-ticket.svg`, home `/ticketmain`
  - `a.logo`의 `img[alt]`는 각각 "패스링크", "패스링크 프라이빗", "패스링크 티켓"입니다.
- **메뉴** (`Header.tsx:14-18`):
  - site: 보호 링크(`/links`), 입장권(`/tickets`), 가이드(`/ticketguide`)
  - link: 링크 관리, 콘텐츠 관리, 작품 요청 관리, 초대 관리, 가이드(`/linkguide`)
  - ticket: 이벤트 관리(`/tickets`), 가이드(`/ticketguide`)
  - 미로그인이면 `/linkguide`, `/ticketguide`만 보입니다 (`Header.tsx:21,51`).
  - 현재 메뉴에는 `aria-current="page"`가 붙습니다. 현재 경로와 가장 길게 겹치는 항목이 선택됩니다.
- **계정 메뉴** (`Header.tsx:99-125`):
  - 버튼: `button.account-avatar[aria-haspopup=menu]`, `aria-label="계정 메뉴 · {email}"`, 글자는 이름 또는 email의 첫 글자를 대문자로 씁니다.
  - `p.account-menu-who`: 이름이 "관리자"이거나 email과 같으면 email만 표시합니다.
  - 추가 메뉴:
    - ticket 브랜드이고 canLinks이면 "보호 링크로 이동"
    - link 브랜드이고 canTickets이면 "입장권으로 이동"
    - canAccounts이면 "계정 관리"(`/admin`)
    - site 브랜드 페이지에서는 "…로 이동" 항목이 나오지 않습니다.
  - 키보드 (`FE-S/menuFocus.ts:11-44`): 메뉴가 열리면 포커스가 들어가고, ↑↓로 순환하며, Esc로 닫으면 포커스가 버튼으로 돌아갑니다. 메뉴 바깥을 pointerdown해도 닫힙니다.
- **게스트**: `a.login` "로그인"(세션 확인 중에는 "확인 중…") → `brand.login`
- **모바일 (≤800px)** (`FE-S/base.css:637-666`): nav와 계정 영역을 숨기고 `button.menu-toggle[aria-controls=mobile-menu]`를 보여 줍니다. `aria-label`은 "메뉴 열기"/"메뉴 닫기"이고, 열면 `#mobile-menu`가 나옵니다. 경로가 바뀌면 메뉴가 자동으로 닫힙니다.
- **standalone 화면** (`Header.tsx:35-46`): `/tickets/gate`, `/s/…`, `/x/…`, `/tickets/{a}/{b}`(admin/sessions 제외)는 `header.header-plain`에 로고만 있고 링크가 없습니다. Footer도 숨깁니다.

#### ACC-11 Footer
- 내용 (`FE-S/components/Footer.tsx:5-24`): `footer.footer a.logo` → brand home. 문구는 ticket 브랜드면 "입장권은 받은 사람의 기기에만 묶여요.", 아니면 "Private by design. Priority by choice."이고, "© 2026 Passlink. All rights reserved."가 붙습니다.
- `/tickets/gate*`와 standalone 화면에서는 렌더링하지 않습니다.
- **개인정보처리방침 링크는 없습니다** (FRONT-09 참조).

#### ACC-12 탭 제목 (DocumentTitle)
- `FE-S/title.tsx:15-34`. 예시:
  - `/linkmain` → "패스링크 프라이빗 | 받은 사람만 여는 링크"
  - `/ticketmain` → "패스링크 티켓 | 받은 사람만 입장하는 입장권"
  - `/linkguide` → "가이드 | 패스링크 프라이빗"
  - `/ticketguide` → "가이드 | 패스링크 티켓"
  - `/links/login` → "로그인 | 패스링크 프라이빗"
  - `/tickets/login` → "로그인 | 패스링크 티켓"
  - `/links/contents*` → "콘텐츠 관리 | …", `/links/requests*` → "작품 요청 관리 | …", `/links/invites*` → "초대 관리 | …", `/links*` → "링크 관리 | …"
  - `/s/*` → "받은 링크 | 패스링크 프라이빗", `/i/*` → "받은 초대장 | …"
  - `/tickets/gate*` → "게이트 | 패스링크 티켓", `/tickets/booth/*` → "부스 관리 | …", `/tickets/{a}/{b}` → "내 입장권 | …", 그 밖의 `/tickets*` → "이벤트 관리 | …"
  - **그 외(`/admin*`, `/login`, `/x/*`)는 "패스링크"**입니다.

---

### 2. 계정 관리 (owner) (ACC-20 ~ ACC-29)

공통: route `/admin` (`RequireAdmin scope="canAccounts"`), 컴포넌트 `FE-L/components/AdminConsole.tsx`, controller `src/main/java/com/plink/controller/AccountController.java`. Actor는 owner(`SCOPE_ACCOUNTS`)입니다. Google 사용자는 `actor()`에서 403 "로컬 관리자 계정으로 로그인해야 계정을 관리할 수 있어요."를 받습니다 (`AccountController.java:32-37`). 화면 상단은 `h2` "관리자"이고, 알림은 `p.notice-text[role=status]`, 오류는 `p.error-text[role=alert]`입니다.

#### ACC-20 관리자 화면 탭과 이동
- **탭** (`AdminConsole.tsx:134-141`): `div.tabs[role=tablist]` 안의 `button[role=tab][aria-selected]`는 "계정"과 "메일 발송"(활성 탭에 `.active`)입니다. "데이터"는 탭이 아니라 `/admin/data`로 가는 `<a>`입니다. `?tab=mail`로 들어오면 메일 탭이 열립니다 (`AdminConsole.tsx:40`).
- **상단 바**: `div.picked-bar`에 "전체 계정에서 등록한 작품을 확인합니다."와 `a.btn-secondary` "작품 목록"(`/admin/artworks`)이 있습니다 (`AdminConsole.tsx:126-129`).
- **옛 주소**: `/accounts`는 `/admin`으로 이동합니다 (`App.tsx:117`).

#### ACC-21 계정 목록
- **Endpoint**: `GET /api/accounts` (`AccountController.java:83-88`). 행의 필드는 id, email, displayName, canLinks, canTickets, owner, slug, locked, lastLoginAt, createdAt입니다 (`AccountController.java:39-52`).
- **UI** (`AdminConsole.tsx:145-211`): `h3` "관리자 계정"과 InfoTip(label "관리자 계정"). `ul.entity-list > li`마다 다음이 들어갑니다.
  - `span.entity-title`: 이름 또는 email. 본인 계정이면 " · 나"가 붙습니다.
  - `span.entity-meta`: email, `button.slug-chip[title="링크 주소 바꾸기"]`(`<code>/s/{slug}/…</code>`), owner면 `span.claimed` "소유자", locked면 `span.expired` "잠김", 그리고 "최근 로그인 {YYYY. M. D.}" 또는 "로그인 기록 없음"
- **본인 판정**은 frontend에서 `row.email === session email`로 합니다 (`AdminConsole.tsx:153`).

#### ACC-22 계정 만들기
- **UI** (`AdminConsole.tsx:217-240`): `h3` "계정 추가", `form.create-form` 안에 다음이 있습니다.
  - `input#account-email[name=email][type=email][required]` (label "이메일")
  - `input#account-name[name=displayName]` (label "이름 (선택)")
  - `input#account-password[name=password][type=password][minLength=10][required]` (label "임시 비밀번호 (10자 이상)")
  - 체크박스 `name=canLinks`(기본 체크, "링크 관리"), `name=canTickets`(기본 체크, "입장권 관리"), `name=owner`("계정 관리(소유자)")
  - `button.btn-primary[type=submit]` "계정 만들기"
  - 성공하면 notice "계정을 만들었어요. 비밀번호를 안전한 경로로 전달해 주세요."가 나오고 폼이 초기화됩니다.
- **Endpoint**: `POST /api/accounts` → 201 `{id}` (`AccountController.java:90-99`, `AAS:165-173`)
- **규칙**:
  - 비밀번호가 10자 미만이면 400 "비밀번호는 10자 이상이어야 해요." frontend `minLength` 때문에 브라우저 검증에서 먼저 막히므로, 서버 문구를 보려면 API로 직접 보내야 합니다.
  - 같은 email(대소문자 무시, trim)이 있으면 409 "이미 등록된 이메일이에요."
  - email은 **비어 있는지만** 검사합니다 (`AAS:70-75`). '@'가 없어도 서버는 받아 주고, UI의 type=email만 막습니다.
  - displayName 길이는 서버가 검사하지 않습니다. DB 컬럼이 `VARCHAR(100)`이라 (`db/migration/V8__admin_account.sql:8`) 100자를 넘기면 DB 오류로 5xx가 날 것으로 보입니다. 검증하지는 않았습니다.
  - slug는 email의 local-part를 `[a-z0-9-]`로 바꿔 자동으로 만듭니다. 30자에서 자르고, 겹치면 `-2`, `-3`…을 붙입니다 (`AdminAccountRepository.java:76-86`).
  - 계정 상한은 없습니다. owner는 새 owner를 만들 수 있습니다.
- **E2E**: email은 `taijun+acct-<RUN>@localhost.localdomain`처럼 run-unique 값을 씁니다. 계정 생성 메일은 보내지 않으므로 mailbox로 확인할 것은 없습니다. 끝나면 반드시 삭제합니다.

#### ACC-23 권한 토글 (저장 버튼 없이 바로 저장)
- **UI** (`AdminConsole.tsx:189-204`): 행마다 `div.entity-actions.perm-toggles` 안에 label 3개("링크", "입장권", "소유자")와 체크박스가 있습니다. `title`은 "링크 관리 접근", "입장권 관리 접근", "계정 관리 접근"이고, 본인 행이면 "본인 권한은 바꿀 수 없어요"입니다.
  - **본인 행과 busy 중에는 disabled**입니다.
  - 체크를 바꾸면 바로 저장되고 notice "{email}의 권한을 저장했어요."가 나옵니다.
- **Endpoint**: `PUT /api/accounts/{id}/permissions` `{canLinks,canTickets,owner}` (`AccountController.java:101-107`, `AAS:187-203`)
- **규칙**:
  - 본인이면 409 "본인 계정의 권한은 바꿀 수 없어요. 다른 관리자에게 요청해 주세요."
  - 마지막 owner의 owner 권한을 끄면 409 "마지막 소유자예요. 다른 계정을 먼저 소유자로 지정해 주세요." owner 행을 `FOR UPDATE`로 잠가 동시 요청에도 안전합니다 (`AdminAccountRepository.java:110-112`).
  - 없는 id면 404 "계정을 찾을 수 없어요."
  - 값은 `true` 또는 `"true"`만 참으로 칩니다 (`AccountController.java:54-56`).
- **"계정 비활성화"라는 기능은 따로 없습니다.** 세 권한을 모두 끄면 로그인은 되지만 모든 콘솔에서 "권한이 없어요"가 나옵니다.
- **E2E**:
  - 본인 행 disabled는 UI로 확인합니다. 본인 409는 API로 확인합니다 (`PUT /api/accounts/{myId}/permissions`).
  - **마지막 owner 규칙은 stage에서 재현하면 안 됩니다.** 다른 owner를 전부 강등해야 하기 때문입니다. backend 테스트 `src/test/java/com/plink/account/AccountPermissionsTest.java`가 다룹니다.
  - 권한 변경이 대상 세션에 즉시 반영되는지는 ACC-07에서 봅니다.

#### ACC-24 링크 주소(slug) 변경
- **UI** (`AdminConsole.tsx:162-179`):
  - `button.slug-chip`을 누르면 `span.slug-edit` 안에 input(autoFocus)과 `button.btn-tiny` "저장"/"취소"가 나옵니다. Enter는 저장, Esc는 취소입니다.
  - 성공하면 notice "링크 주소를 바꿨어요. 이미 전달한 주소도 새 주소로 이어집니다."
- **Endpoint**: `PUT /api/accounts/{id}/slug` `{slug}` (`AccountController.java:110-114`, `AAS:228-248`)
- **규칙**:
  - 값을 소문자로 바꾼 뒤 `^[a-z0-9][a-z0-9-]{1,39}$`에 맞아야 합니다. `-`로 끝나거나 `--`를 포함하면 400 "주소는 영문 소문자, 숫자, 하이픈으로 2~40자여야 해요."
  - 예약어 `api, s, login, links, tickets, accounts, manage, create, stats, guide, admin, assets, static, gate`이면 400 "사용할 수 없는 주소예요."
  - 다른 계정이 쓰고 있으면 409 "이미 사용 중인 주소예요."
  - 본인 slug도 바꿀 수 있습니다 (self 제한 없음).
- **부작용**: 그 계정이 발급한 `/s/{slug}/{code}` 주소가 모두 새 slug로 바뀝니다. 옛 주소는 `/s/{code}`를 거쳐 redirect된다고 주석에 적혀 있습니다. **실계정에서는 절대 하지 말고**, e2e 계정이나 테스트 중에 만든 계정만 바꿉니다.

#### ACC-25 계정 삭제
- **UI**:
  - `button.btn-delete[title="계정 삭제"]`(X 아이콘)는 본인 행에서 disabled입니다.
  - 누르면 `ConfirmDialog`가 열립니다: `div.modal[role=alertdialog]`, `h3#confirm-title` "계정을 삭제할까요?", 메시지 "{email} 계정이 사라집니다. 이 계정이 만든 링크와 입장권 기록은 남습니다.", 버튼 `button.btn-danger` "영구 삭제"(진행 중 "처리 중…")와 `button.btn-secondary` "취소". Esc나 배경 클릭으로도 취소됩니다 (`AdminConsole.tsx:274-282`, `FE-S/components/ConfirmDialog.tsx:44-79`).
  - 성공하면 notice "{email} 계정을 삭제했어요."
- **Endpoint**: `DELETE /api/accounts/{id}` (`AccountController.java:122-126`, `AAS:206-219`)
- **규칙**: 본인이면 409 "본인 계정은 삭제할 수 없어요." 마지막 owner면 409 "마지막 소유자예요. 다른 계정을 먼저 소유자로 지정해 주세요." 없는 id면 404. 삭제된 계정의 세션은 다음 요청에서 끊깁니다 (ACC-07).

#### ACC-26 비밀번호 리셋 (owner가 다른 계정에, API만 있음)
- **Endpoint**: `POST /api/accounts/{id}/password` `{newPassword}` (`AccountController.java:116-120`, `AAS:252-257`). **UI는 없습니다.**
- **규칙**:
  - 10자 미만이면 400.
  - `failed_logins=0, locked_until=NULL`로 초기화합니다 (`AdminAccountRepository.java:121-124`). 메모리 limiter는 초기화하지 않으므로 이미 걸린 로그인 잠금은 풀리지 않습니다.
  - 대상의 기존 세션은 모두 끊깁니다.
  - **actor 확인이 없습니다.** owner가 다른 owner나 **자기 자신**의 비밀번호를 현재 비밀번호 없이 바꿀 수 있습니다. 자기 비밀번호를 바꾸면 refresh하지 않으므로 자기 세션도 끊깁니다. 코드 리딩으로 얻은 내용입니다.

#### ACC-27 메일 발송 설정 확인과 테스트 메일
- **UI** (`AdminConsole.tsx:244-272`, 탭 "메일 발송"):
  - 설정되어 있으면 "발송 준비됨 · 보내는 주소 `<code>{from}</code>`"
  - 없으면 "아직 설정되지 않았습니다. 지금은 안내 메일이 발송되지 않고 서버 로그에만 남습니다."와 `.env` 안내
  - `div.catalog-add` 안에 `input[type=email]`(placeholder는 내 email)과 `button.btn-secondary` "테스트 메일 보내기"가 있고 Enter로도 보낼 수 있습니다.
  - 성공하면 "{to} 주소로 테스트 메일을 보냈어요. 받은 편지함(및 스팸함)을 확인해 주세요."
- **Endpoint**: `GET /api/accounts/mail` → `{configured, from}`, `POST /api/accounts/mail/test` `{to}` (`AccountController.java:58-81`). `to`가 비면 actor email로 보냅니다.
  - 실패하면 503. 문구는 "메일 서버가 메시지를 거부했어요. 서버 로그를 확인해 주세요." 또는 "SMTP가 설정되지 않았어요. spring.mail.host 등을 설정해 주세요."
  - `to` 형식은 검사하지 않습니다.
- **메일 제목**: "[패스링크] 메일 설정 테스트" (`src/main/java/com/plink/service/LinkService.java:212-216`)
- **E2E**: `to`를 `taijun+mailtest-<RUN>@localhost.localdomain`로 보내고 `/var/mail/taijun`에서 제목과 수신자를 확인합니다.

#### ACC-28 전체 작품 목록 (`/admin/artworks`, 참고: link 도구의 artwork 기능)
- 이 화면은 link 도구의 콘텐츠·작품 기능을 **계정 구분 없이** 보는 owner 전용 화면입니다. 자세한 작품·요청 기능은 link 도구 담당 노트로 넘기고, 여기서는 진입 경로와 권한만 정리합니다.
- **Route**: `/admin/artworks` (canAccounts). 컴포넌트는 `FE-L/components/AdminArtworkList.tsx`, `AdminArtworkEditor.tsx`
- **UI**:
  - breadcrumb "관리자 › 작품 목록"과 `a.btn-secondary` "작품 요청 관리"(`/links/requests`)
  - 검색: `#artwork-search`(placeholder "작품명, 작가, 콘텐츠, 등록 계정")와 `#artwork-status`(전체, 미판매, 대기, 판매 완료), 버튼 "검색", "전체 목록", "새로고침"
  - 표 `table.admin-artwork-table`의 행마다 `button.admin-artwork-edit-button[aria-label="{title} 수정"]`이 있고, 누르면 `dialog.admin-artwork-editor`가 열립니다. 필드는 title, artist, year, medium, width, height, depth, unit, description, price, 원본 웹페이지 주소이고 버튼은 "저장"/"취소"입니다.
  - 판매 상태 `select.artwork-status[aria-label="{title} 판매 상태"]`
  - 페이지 이동 "이전"/"다음"
- **Endpoint** (`src/main/java/com/plink/controller/AdminArtworkController.java`):
  - `GET /api/admin/artworks?search&status&page&pageSize` (:48-71). pageSize는 1~100, search는 200자 이하, status는 all/unsold/hold/sold이고, 벗어나면 400 "검색 조건을 확인해 주세요."
  - `PATCH /api/admin/artworks/{id}` (:33-38)
  - `PATCH /api/admin/artworks/{id}/status` (:40-46). `saleStatus`가 없으면 400입니다.
  - `GET /api/admin/artworks/images/{id}` (:73-79)
- **위험**: stage 작품은 실데이터입니다. 수정이나 판매 상태 변경은 e2e 계정이 만든 콘텐츠의 작품에만 합니다.

---

### 3. 관리자 데이터 (DATA-01 ~ DATA-14)

공통:
- route: `/admin/data/*`(canAccounts). 컴포넌트는 `FE-L/components/data/*`, controller는 `src/main/java/com/plink/activity/DataController.java`(`/api/admin/data`)
- 서버 권한은 `SCOPE_ACCOUNTS`만입니다 (`SC:106-107`).
- 이벤트 선택 목록은 `GET /api/admin/sessions`를 씁니다 (`FE-L/components/data/useEvents.ts:10`). 이 API는 **`SCOPE_TICKETS`가 필요**합니다. 따라서 canTickets 없는 owner는 이벤트 목록 오류("Forbidden")를 봅니다. 이 API는 **모든 이벤트**를 반환하며 소유자별로 나누지 않습니다 (`src/main/java/com/plink/ticket/controller/TicketAdminController.java:113-121`).
- 데이터 화면은 **owner 전원이 같은 데이터를 봅니다.** 로그, saved view, export가 모두 계정별로 분리되지 않습니다.

#### DATA-01 데이터 화면 레이아웃과 이동
- `DataLayout` (`FE-L/components/data/DataLayout.tsx:5-17`): `h2` "관리자"와 `nav.tabs[aria-label="관리 메뉴"]`가 있습니다. 링크는 "계정"(`/admin`), "메일 발송"(`/admin?tab=mail`), "데이터"(`.active`, `aria-current=page`)입니다.
- `DataBar` (`DataLayout.tsx:19-37`): `nav.data-switch[aria-label="데이터 화면"]` 안의 NavLink는 "개요"(`/admin/data`), "로그 살펴보기"(`/admin/data/logs`), "내보내기"(`/admin/data/exports`)이고, 활성 링크에는 `.active`와 `aria-current=page`가 붙습니다. 오른쪽에 화면별 도구가 있는 `div.data-bar-actions`가 붙습니다.
- `/admin/data/exports/new`는 DataLayout 바깥에 있는 독립 페이지입니다 (`App.tsx:83`).

#### DATA-02 개요 (KPI, 차트, 퍼널)
- **Endpoint**: `GET /api/admin/data/overview?sessionId&from&to` (`DataController.java:36-40`)
  - from/to는 ISO(offset 있음/없음), `Instant`, `LocalDateTime`(Asia/Seoul), `LocalDate`를 받습니다. 읽을 수 없으면 400 "날짜를 읽을 수 없어요: {값}" (`src/main/java/com/plink/activity/DataQueryService.java:60-68`).
- **필터 UI** (`FE-L/components/data/DataOverview.tsx:132-165`):
  - `select#overview-event`(첫 옵션 "모든 이벤트")
  - `select#overview-range`: "전체 기간", "행사 당일 · M. D."(이벤트를 골랐을 때만), "최근 7일", "최근 30일", "직접 고르기"
  - 직접 고르기에서는 `input#overview-from`, `#overview-to`(datetime-local)
  - 상태는 URL 쿼리 `sessionId, range, from, to`에 저장됩니다.
- **KPI** (`section.kpi-grid[aria-label="핵심 지표"] .kpi`): 발급(초대로 발급 n), 등록, 입장한 사람(재입장 n회), 최대 동시 체류, 평균 체류, 쿠폰 사용
- **차트와 카드**:
  - "시간대별 입장 · 퇴장": `div.hourly-bars[role=img]`이고 aria-label에 요약이 들어 있습니다. 48시간을 넘으면 날짜별로 합칩니다. 기록이 없으면 "아직 입장 · 퇴장 기록이 없어요."
  - "발급에서 입장까지" 퍼널(`ol.funnel`). 기간을 고르면 제목이 "이 기간의 발급 · 등록 · 입장"이 됩니다.
  - 메일 실패나 미등록이 있으면 "로그에서 보기" 링크(categories DELIVERY,TICKET)가 나옵니다.
  - "게이트별" 표(게이트/입장/거절/얼굴)
  - "부스 · 커뮤니티" 목록
  - "쌓인 로그": 오늘/전체/오류/보관 "기한 없음 · 전체 원본". 오류 건수 링크는 `categories=ERROR`로 갑니다. 아래에 `a.data-more` "로그 살펴보기 ›"
- **E2E**: e2e 이벤트를 골라 숫자가 다른 흐름(F-티켓 발급 등)과 맞는지 확인합니다. 읽기 전용이라 안전합니다.

#### DATA-03 로그 살펴보기: 필터와 검색
- **Endpoint**: `GET /api/admin/data/categories?sessionId&from&to` (`DataController.java:42-46`), `GET /api/admin/data/logs?sessionId&from&to&categories&result&q&page&size` (`DataController.java:48-58`)
  - 알 수 없는 category는 조용히 버립니다 (:54-56).
  - size는 서버에서 1~500으로 잘리고 page는 0 이상입니다 (`DataQueryService.java:327-329`).
  - q 검색 대상 (`DataQueryService.java:355-375`부근 `filter()`): summary, actor_email, path, action, gate_id(LIKE, 대소문자 무시), request_id/ip(완전 일치), 그리고 ticket의 ref/issued_to_email/holder_email.
- **카테고리 키와 화면 라벨** (`src/main/java/com/plink/activity/ActivityLabels.java:11-24`): ADMISSION 입장 · 퇴장, FACE 얼굴 확인, TICKET 발급 · 등록, DELIVERY 메일 · 문자, VIEW 화면 열람, INVITE 초대 · 양도, BOOTH 부스 · 쿠폰, CHAT 채팅 · 홍보글, LINK 링크, ADMIN 관리자 작업, AUTH 로그인, REQUEST 모든 요청, CLIENT 브라우저, ERROR 오류
- **UI** (`FE-L/components/data/DataExplore.tsx:254-305`):
  - 왼쪽 `aside.explore-filters[aria-label="필터"]`:
    - `select#explore-event`
    - `input#explore-from[aria-label="시작"]`, `#explore-to[aria-label="끝"]`
    - `fieldset.explore-categories`(legend "무엇을 볼까요"): 체크박스와 건수. ERROR 건수가 있으면 `.data-bad`. 하나라도 고르면 `button.btn-tiny` "모두 보기"가 나옵니다.
    - `select#explore-result`: 모두, 성공만, 거절 · 실패만
  - 검색: `form.explore-search[role=search] input#explore-q[type=search]`(placeholder "입장권 번호, 이메일, 게이트, 부스로 찾기"). Enter로 실행합니다.
  - 선택한 조건은 `div.filter-chips .chip`으로 보이고 `.chip-count`에 "{n}건"이 표시됩니다.
  - 모든 필터는 URL 쿼리에 저장되므로 북마크할 수 있습니다.
- **E2E (권장)**:
  - 로그인 직후 `q=<e2e email>`, `categories=AUTH`로 "로그인" 행이 보이는지 확인합니다.
  - `result=FAIL`로 잠금 테스트(ACC-02)의 `failed=locked` 행을 확인합니다.

#### DATA-04 로그 표: 열 선택, 원본 펼치기, 페이지 이동
- **열 메뉴** (`DataExplore.tsx:53-93`):
  - `button.data-tool[aria-controls=column-menu-list]` "보일 열 {n}/14"을 누르면 `fieldset#column-menu-list`가 열립니다.
  - 열 라벨: 시각, 카테고리, 종류, 누가, 이메일, 기기 · IP, 이벤트, 게이트, 부스, 결과, 자세히, 요청, 요청 ID, User-Agent
  - 마지막 하나 남은 열은 끌 수 없습니다. `button.btn-tiny` "처음대로"로 기본값을 되돌립니다.
  - 설정은 localStorage `plink.data.logColumns`에 저장됩니다.
- **표**: `table.data-table.log-table`. 각 `tr.log-row`(실패 행은 `.failed`)를 클릭하거나 Enter/Space로 누르면 `tr.log-raw`가 펼쳐지고 JSON 원본 `<pre>`와 버튼 "원본 복사"가 나옵니다. 복사 결과는 notice "원본을 복사했어요." 또는 "복사하지 못했어요. 직접 골라서 복사해 주세요."로 알려 줍니다 (`DataExplore.tsx:329-365`).
  - Playwright에서 clipboard를 확인하려면 `context.grantPermissions(['clipboard-read','clipboard-write'])`가 필요합니다.
- **페이저**: `nav.data-pager[aria-label="로그 페이지"]`에 "{a}–{b} / {total} · 행을 누르면 원본이 펼쳐져요"와 버튼 "이전"/"다음"이 있습니다. 한 페이지는 50행이고 URL의 `page`를 씁니다.
- **빈 결과**: "이 조건에 맞는 기록이 없어요."

#### DATA-05 저장한 보기 (saved view)
- **Endpoint**: `GET /api/admin/data/views`, `POST /api/admin/data/views` `{name, filters}`, `DELETE /api/admin/data/views/{id}` → 204 (`DataController.java:60-75`)
  - 이름은 trim 후 1~60자가 아니면 400 "보기 이름은 1~60자로 적어 주세요."
  - 없는 id를 지우면 404 "보기를 찾을 수 없어요." (`DataQueryService.java:425-452`)
  - **전역 공유**입니다. created_by는 기록만 하고 목록은 모든 owner에게 똑같이 보입니다.
- **UI**:
  - `button.data-tool` "이 보기 저장"(aria-expanded)을 누르면 `form.view-save` 안에 `input#view-name`(maxLength 60, placeholder "예: 게이트 거절만")과 "저장"/"취소"가 나옵니다. 저장하면 notice "“{name}” 보기를 저장했어요."
  - DataBar에 "저장한 보기" 라벨과 `span.view-pill > button`(누르면 그 필터 적용)이 생깁니다.
  - 지우기는 `button.view-pill-remove[aria-label="보기 삭제"]` → ConfirmDialog "이 보기를 지울까요?" → "지우기" → notice "“{name}” 보기를 지웠어요." (`DataExplore.tsx:241-249,302-316,381-389`)
- **E2E**: 이름은 `[E2E] <RUN>` 형식으로 하고 끝나면 반드시 지웁니다. 다른 owner에게도 보이기 때문입니다.

#### DATA-06 로그에서 내보내기로 연결
- `a.data-tool.data-tool-primary` "이 조건으로 내보내기"는 `/admin/data/exports/new?sessionId&from&to&categories`로 갑니다 (`DataExplore.tsx:231-233,304`).
- 받은 쪽에서는 categories를 dataset으로 바꿔 미리 골라 둡니다 (`DataExportNew.tsx:11-15`): ADMISSION/FACE → ADMISSION, BOOTH → COUPON, TICKET/DELIVERY/VIEW → TICKETS, INVITE → INVITES, CHAT → CHAT, ERROR → ERRORS, LINK/ADMIN/AUTH/REQUEST/CLIENT → ACTIVITY. SUMMARY는 항상 포함합니다.

#### DATA-07 내보내기 만들기 (`/admin/data/exports/new`)
- **Endpoint**:
  - `GET /api/admin/data/datasets?sessionId` (`DataController.java:77-80`, `src/main/java/com/plink/activity/ExportDatasets.java:109-140`)
  - `POST /api/admin/data/exports` → `{id,url,expiresAt}` (`DataController.java:87-90`, `ES:73-162`)
- **dataset** (`ExportDatasets.java:62-96`):

  | key | 라벨 | 비고 |
  |---|---|---|
  | SUMMARY | 통계 요약 | 파일 4개: 요약_핵심숫자.csv, 요약_시간대별.csv, 요약_게이트별.csv, 요약_부스별.csv |
  | ADMISSION | 입장 · 퇴장 기록 | |
  | COUPON | 부스 · 쿠폰 사용 | |
  | TICKETS | 발급 · 등록 현황 | |
  | INVITES | 초대 관계 | |
  | CHAT | 채팅 · 홍보글 | |
  | ACTIVITY | 전체 활동 로그 | internal |
  | ERRORS | 오류 기록 | internal |

  - 파일 이름은 라벨에서 " · "를 "_"로, 공백은 빼서 `.csv`를 붙입니다 (`ExportDatasets.java:168-172`).
- **UI** (`FE-L/components/data/DataExportNew.tsx`):
  - `FormHead` "주최측에 보낼 데이터 만들기"
  - 1단계 "1. 무엇을 담을까요": `div.dataset`마다 `label.dataset-head` 체크박스와 열 칩(`div.column-chips[role=group][aria-label="{라벨}에 담을 열"] label.column-chip`, 개인정보 열에는 `span.pii-badge` "개인정보"). internal dataset에는 "내부 기록이에요. 필요할 때만 담아요."가 붙습니다.
  - 2단계 "2. 범위":
    - `select#export-event`(기본은 가장 최근 이벤트)
    - `select#export-period`: 이벤트 전체 / 행사 당일만 / 직접 고르기
    - `select#export-tier`: 등급이 없으면 disabled "등급 없음"
    - 직접 고르기에서는 `#export-from`, `#export-to`
  - 3단계 "3. 개인정보": `fieldset.pii-cards`의 `input[type=radio][name=pii]` 값 AGGREGATE "숫자만" / MASKED "가린 정보" / RAW "원본"(**기본값 RAW**)
  - 4단계 "4. 누구에게, 얼마 동안":
    - `#export-org`(받는 곳, maxLength 100)
    - `#export-mail`(받는 사람 이메일)
    - `#export-days`: 1/7/14/30일, 기본 7
    - `#export-max`: 3/5/10회/제한 없음, 기본 5
    - 체크박스 "열 때 받는 사람 이메일로 확인 코드 받기"(기본 on)
    - `textarea#export-note`(maxLength 500. RAW이면 required이고 라벨에 "원본을 담을 땐 꼭 적어요 · 기록에 남아요")
  - 오른쪽 요약 `aside.export-summary` "이렇게 만들어요"
  - 제출: `button.btn-primary.export-submit` "파일 만들고 링크 받기", 진행 중 "파일을 만들고 있어요…"
  - frontend 오류: "원본을 담을 땐 요청 내용을 꼭 적어 주세요." / "빠진 칸을 채워 주세요."
  - 성공하면 `/admin/data/exports?created={id}`로 이동합니다.
- **서버 규칙** (`ES:73-101`):
  - sessionId가 없으면 400 "이벤트를 골라 주세요.", 없는 이벤트면 404 "이벤트를 찾을 수 없어요."
  - pii 값이 잘못되면 400 "개인정보 수준을 골라 주세요."
  - RAW인데 note가 없으면 400 "원본을 담을 때는 요청 내용을 적어 주세요."
  - recipientName이 없으면 400 "받는 곳을 적어 주세요." (서버는 120자에서 자릅니다)
  - email 형식이 틀리면 400 "이메일 주소 형식을 확인해 주세요." 또는 "받는 사람 이메일을 확인해 주세요."
  - days가 1/7/14/30이 아니면 400 "링크 유효 기간은 1, 7, 14, 30일 중에서 골라 주세요."
  - maxDownloads가 1~1000 밖이면 400 "내려받기 횟수를 확인해 주세요." (null이면 무제한)
  - requireCode는 명시적으로 `false`일 때만 꺼집니다.
  - dataset이 비면 400 "담을 데이터를 하나 이상 골라 주세요."
  - AGGREGATE인데 SUMMARY가 아닌 dataset을 넣으면 400 "'숫자만'으로는 {라벨}을(를) 담을 수 없어요." (`ExportDatasets.java:148-150`). UI는 이 경우 체크박스를 disabled로 만들고 "숫자만 담을 땐 행 단위 기록은 빠져요."를 보여 줍니다.
  - 고른 열이 없으면 400 "{라벨}에 담을 열을 골라 주세요."
  - 파일 내용은 **생성 시점에 고정**됩니다.
  - token은 `Secrets.randomToken(24)`(base64url, 32자)이고, DB에는 HMAC와 암호화한 사본을 저장합니다 (`ES:126`).
  - activity `ADMIN export.created`가 남습니다.
- **위험과 안전한 방법**: RAW export에는 **실제 관람객 email과 IP**가 담깁니다. stage에서는 반드시 (a) e2e 계정이 만든 이벤트를 고르고, (b) 가능하면 **AGGREGATE + SUMMARY**나 MASKED로 만들고, (c) 받는 사람은 `taijun+export-<RUN>@localhost.localdomain`로 하고, (d) 끝나면 "닫기"로 파일을 지웁니다. export 목록은 전역이고 실 owner에게도 보입니다.

#### DATA-08 내보내기 목록과 관리
- **Endpoint**: `GET /api/admin/data/exports` (`ES:164-196`, 전체를 최신순으로). 상태 판정 (`ES:359-364`): closed_at이 있으면 CLOSED, 만료됐으면 EXPIRED, downloads≥max면 USED_UP, 그 밖은 OPEN. `url`은 **OPEN일 때만** 채워집니다 (`ES:192-193`).
- **UI** (`FE-L/components/data/DataExports.tsx`):
  - DataBar의 `a.data-tool.data-tool-primary` "새로 만들기"
  - 만든 직후(`?created=`)에는 `section.export-created[role=status]` "링크를 만들었어요 · {M. D. HH:mm}까지"와 `input#export-created-url`(readOnly), `button.export-copy` "복사", `button.export-send` "{email}로 보내기"가 나옵니다.
  - 목록이 비면 "아직 만든 내보내기가 없어요."
  - 표 `table.data-table.export-table`의 열: 받는 곳 / 담은 것 / 개인정보 / 상태 / 내려받음("{n} / {max|제한 없음}") / 메뉴
  - 상태 pill: "열림 · N일 남음" 또는 "열림 · N시간 남음"(`pill-ok`), "기간 끝 · 파일 지움", "닫음 · 파일 지움", "횟수 다 씀"
  - 행 메뉴 `RowMenu`: 버튼 `aria-label="{recipientName} 내보내기 관리"`, `div.row-menu[role=menu]`. 항목은 "링크 복사", "메일로 보내기"(OPEN일 때), "기록"/"기록 닫기", 그리고 구분선 뒤 "닫기"(`.row-menu-danger`, OPEN일 때)입니다.
  - 그 밖의 notice: "링크를 복사했어요.", "{email}로 링크를 보냈어요."
- **메일로 보내기**: `POST /api/admin/data/exports/{id}/send` (`ES:199-213`)
  - OPEN이 아니면 409 "이미 닫힌 링크예요."
  - 메일 발송에 실패하면 502 "메일을 보내지 못했어요. 링크를 복사해서 직접 보내 주세요."
  - **메일 제목**: "[{이벤트명}] 요청하신 데이터가 준비되었어요". 본문에 `{APP_BASE_URL}/x/{token}`과 만료 시각이 들어 있습니다.
- **기록**: `GET /api/admin/data/exports/{id}/access` (`ES:224-236`). 펼쳐지는 행 `tr.export-history`에 "{name} · 여는 기록"과 `ul.access-list`가 나옵니다. action 라벨은 열어 봄 / 코드 보냄 / 코드 확인 / 거절(`.data-bad`) / 내려받음 · {file}이고, 기록이 없으면 "아직 아무도 열지 않았어요."
- **닫기**: ConfirmDialog "이 링크를 닫을까요?", 버튼 "닫기"/"그대로 두기" → `POST /api/admin/data/exports/{id}/close` → 204. 파일을 바로 지우고(`content=NULL`, `ES:215-222,249-252`) notice "{name}에 보낸 링크를 닫았어요. 파일도 지웠어요."
- **자동 정리**: 10분마다(처음은 기동 1분 뒤) 닫혔거나, 만료됐거나, 횟수를 다 쓴 export의 파일을 지웁니다 (`ES:239-247`). 만료까지 기다리는 테스트는 최소 1일이 걸리므로 비현실적입니다. 만료 상태는 backend 테스트나 DB 시각 조작으로 다뤄야 합니다.

#### DATA-09 받는 사람 페이지 `/x/:token` (계정 없이)
- **Actor**: 주최측 담당자. 계정과 로그인 없이 링크만 가지고 엽니다. Header는 로고만 있는 `header-plain`이고 Footer는 없습니다.
- **Endpoint** (`src/main/java/com/plink/activity/ExportLinkController.java:28-52`):
  - `GET /api/x/{token}`
  - `POST /api/x/{token}/code`
  - `POST /api/x/{token}/verify` `{code}`
  - `GET /api/x/{token}/files/{name}`
  - `GET /api/x/{token}/zip`
  - 모두 `permitAll`(anyRequest)이고, **POST에는 CSRF 헤더가 필요**합니다 (frontend는 `mutate`로 붙임).
- **token 규칙** (`ES:371-382`):
  - 길이가 20~64자를 벗어나거나, 존재하지 않거나, CLOSED/EXPIRED면 모두 **404** "이 링크는 열 수 없어요. 기간이 지났거나 닫혔어요. 보낸 곳에 다시 요청해 주세요."입니다. 어느 경우인지 구분할 수 없게 같은 문구를 씁니다.
  - USED_UP이면 **410** "내려받기 횟수를 모두 썼어요. 보낸 곳에 다시 요청해 주세요."
  - frontend는 404, 410, 403 모두 "gone" 화면으로 보여 줍니다: `h1` "이 링크는 열 수 없어요", 서버 문구, "다시 받아야 한다면 링크를 보낸 분께 새로 요청해 주세요." (`FE-L/components/ExportRecipient.tsx:45-47,82-92`)
- **잠긴 상태** (requireCode이고 아직 확인 전) (`ExportRecipient.tsx:101-140`):
  - `span.inbox-to` "{받는 곳} 앞"
  - `h1` "{이벤트명}" + 줄바꿈 + "데이터가 도착했어요"
  - "{M. D. HH:mm}까지 열 수 있어요."
  - "{마스킹된 email}로 6자리 확인 코드를 보내 드릴게요. 받은 코드를 넣으면 파일이 열려요."
  - `button.inbox-primary` "코드 받기"(진행 중 "보내는 중…")를 누르면 `form.inbox-card`로 바뀝니다:
    - `p[role=status]` "코드를 보냈어요. {mask}로 보낸 6자리 코드를 넣어 주세요."
    - `input#recipient-code.inbox-code`(inputMode numeric, maxLength 6, 숫자만 남김)
    - `button[type=submit].inbox-primary` "확인"(6자리 전에는 disabled, 진행 중 "확인 중…")
    - `button.inbox-plain` "코드 다시 받기"
  - 하단 문구: "이 링크는 받는 분만 쓰도록 만들었어요. 다른 사람에게 전달하지 말아 주세요. 여는 기록은 보낸 쪽에 남아요."
  - **잠긴 동안 서버는 `files: []`만 돌려줍니다** (`ES:325`).
- **확인 코드** (`ES:265-286`, `src/main/java/com/plink/ticket/service/EmailOtpService.java:24-34,58-120`):
  - 6자리 숫자이고 TTL은 10분입니다.
  - 재발송 간격은 60초이고, 더 빠르면 429 "잠시 후에 다시 요청해 주세요."
  - 코드 하나당 5번까지 시도할 수 있습니다. 초과하면 429 "시도 횟수를 초과했어요. 다시 요청해 주세요."
  - email과 용도(`export:{id}`)별로 24시간에 20번까지 시도할 수 있습니다. 초과하면 429 "인증번호를 너무 여러 번 시도했어요. 24시간 뒤에 다시 요청해 주세요."
  - 다른 오류 문구: 틀리면 400 "인증번호가 일치하지 않아요.", 만료면 "인증번호 유효 시간이 지났어요. 다시 요청해 주세요.", 이미 쓴 코드면 "이미 사용한 인증번호예요. 다시 요청해 주세요.", 형식이 틀리면 "6자리 인증번호를 입력해 주세요."
  - 새 코드를 발급하면 이전 코드는 무효가 됩니다.
  - **메일 제목**: "[{이벤트명}] 데이터 링크 확인 코드". 본문에 "인증번호: NNNNNN"이 있으므로 `/var/mail/taijun`에서 정규식으로 꺼냅니다.
  - 확인에 성공하면 **HTTP 세션 속성** `…unlocked.{id}`가 켜집니다 (`ES:283`). 그래서 같은 브라우저 세션에서만 열려 있고, 새 브라우저 context에서는 코드를 다시 받아야 합니다. 이것 자체를 테스트 항목으로 삼을 수 있습니다.
  - 실패하면 접근 기록에 REFUSED가 남습니다.
- **열린 상태**:
  - 상단: "{M. D. HH:mm}까지 · 내려받기 {n}회 남음" 또는 "… · 내려받기 횟수 제한 없음"
  - `ul.inbox-files[aria-label="파일"] li`: 파일 이름과 `small`(설명 · n행 · 크기). 다운로드 링크는 `a.inbox-download[aria-label="{파일명} 내려받기"]`이고 href는 `/api/x/{token}/files/{name}`입니다.
  - 파일이 2개 이상이면 `a.inbox-primary` "모두 받기 (zip)"(href `/api/x/{token}/zip`)가 나옵니다. SUMMARY만 담아도 파일이 4개라 zip 버튼이 보입니다.
  - 내려받은 뒤 1.5초가 지나면 정보를 다시 읽습니다.
  - 하단 문구: "엑셀에서 바로 열 수 있어요. 기간이 지나면 이 페이지와 파일은 사라져요."
- **다운로드 규칙** (`ES:291-314`):
  - 확인 전이면 403 "확인 코드를 먼저 넣어 주세요."
  - 파일 하나나 zip 하나가 **각각 1회**로 셉니다. 조건부 UPDATE로 동시 요청에도 횟수를 넘지 않고, 다 쓰면 410 "내려받기 횟수를 모두 썼어요."
  - 없는 파일 이름이면 404 "파일을 찾을 수 없어요."(트랜잭션이 롤백되어 횟수는 쓰이지 않습니다)
  - 응답 헤더는 `Content-Disposition: attachment`(UTF-8 파일명), `Cache-Control: no-store`이고, CSV는 `text/csv; charset=UTF-8`, zip은 `application/zip`(파일명 `{이벤트명}_데이터.zip`)입니다.
- **UI 코드와 서버 동작의 차이 (발견)**:
  - USED_UP이 되면 `GET /api/x/{token}` 자체가 410을 돌려줍니다. 그래서 `ExportRecipient`의 "내려받기 횟수를 다 썼어요. 더 필요하면 보낸 분께 요청해 주세요."(`p.warn-text`) 분기는 **실제로 보일 수 없습니다.** 마지막 다운로드 1.5초 뒤 다시 읽을 때 gone 화면으로 바뀝니다.
- **E2E 시나리오** (`maxDownloads=3`, `requireCode`):
  1. 코드를 받습니다.
  2. 틀린 코드로 오류 문구를 확인합니다.
  3. mailbox에서 꺼낸 맞는 코드로 엽니다.
  4. 개별 파일 1개와 zip 1개를 받습니다 (`page.waitForEvent('download')`).
  5. 남은 횟수가 1인지 확인합니다.
  6. 한 번 더 받아 gone 화면을 확인합니다.
  7. owner 화면의 기록 목록(OPEN, CODE_SENT, REFUSED, VERIFIED, DOWNLOAD)과 "횟수 다 씀" pill을 확인합니다.
  8. 다른 export를 "닫기"한 뒤 `/x/{token}`이 404 gone인지 확인합니다.
  9. 위조 token(19자, 65자, 임의 32자)도 같은 gone 문구인지 확인합니다.
  - 60초 재발송 제한이 있으므로 "코드 다시 받기" 테스트는 60초를 기다리거나 429 문구를 확인하는 쪽으로 설계합니다.

#### DATA-10 브라우저 클라이언트 로그 (Tracker)
- **frontend** (`FE-S/track.ts`):
  - 두 앱 모두 `<Tracker app="link|ticket"/>`를 씁니다 (`App.tsx:64`).
  - 경로가 바뀔 때마다 `{kind:'VIEW', app, path}`를 보냅니다. 같은 경로가 1초 안에 다시 오면 무시합니다 (`track.ts:47-53`).
  - `window.error`와 `unhandledrejection`이 생기면 `{kind:'ERROR', app, path, message(≤1000), stack(≤4000)}`를 보냅니다 (`track.ts:55-84`).
  - 전송은 `navigator.sendBeacon`을 먼저 쓰고, 안 되면 `fetch(keepalive)`를 씁니다. 대상은 `POST /api/log/client`입니다.
  - **query와 hash는 보내지 않습니다.** 20자 이상의 `[A-Za-z0-9_-]` 세그먼트와 `x`, `booth`, `gate` 바로 다음 세그먼트는 `:token`으로 바꿉니다 (`track.ts:19-26`). 예: `/x/abc` → `/x/:token`.
- **backend** (`src/main/java/com/plink/activity/ClientLogController.java:29-51`):
  - CSRF가 면제되고 항상 204를 돌려줍니다.
  - remote addr당 분당 120건까지 받고, 넘으면 조용히 버립니다. stage에서는 사실상 전역 상한입니다.
  - VIEW는 category CLIENT(라벨 "브라우저") `client.view`로, ERROR는 category ERROR `client.error`로 기록합니다. 서버에서도 `Redact.path`를 한 번 더 적용합니다.
- **일반 요청 로그**: `/api/**`, `/login/**`, `/oauth2/**` 요청은 모두 REQUEST category로 자동 기록합니다. `/api/log/**`와 OPTIONS는 제외하고, body와 query의 비밀 키는 가립니다 (`src/main/java/com/plink/activity/RequestLogFilter.java:44-50`, `Redact.java:22-25`).
- **E2E**:
  - `/linkguide`를 연 뒤 `/admin/data/logs?categories=CLIENT&q=/linkguide`에서 "화면 열람"류 행을 확인합니다.
  - `/x/<token>`을 연 뒤 로그에 token 원문이 없고 `:token`만 있는지 확인합니다. 개인 token 노출 방지 검증입니다.
  - JS 오류를 만들려면 `page.evaluate(() => setTimeout(() => { throw new Error('e2e-<RUN>') }))`를 쓴 뒤 ERROR 카테고리에서 찾습니다.

---

### 4. 프런트 페이지와 가이드 (FRONT-01 ~ FRONT-10)

#### FRONT-01 `/` 서버 redirect
- **어디서**: vite 서버 plugin `rootToTicketMain`입니다 (`frontend/apps/link/vite.config.ts:63-77`). dev와 preview 서버에 모두 적용되고, stage는 preview 서버로 동작합니다. Spring은 관여하지 않습니다.
- **규칙**: GET/HEAD `/` 또는 `/?…`이면 **302** `Location: /ticketmain{?query}`, `Cache-Control: no-cache`로 응답합니다. 그 밖의 메서드와 경로는 건드리지 않습니다.
- 앱 안에서 `/`로 이동하는 경우에는 `<Moved to=SITE_HOME>`가 `/ticketmain`으로 replace합니다 (`App.tsx:72`, `scope.tsx:39`).
- **E2E**: `request.get('/', {maxRedirects:0})`가 302이고 location이 `/ticketmain`인지 확인합니다. `/?utm=x`는 `/ticketmain?utm=x`여야 합니다.

#### FRONT-02 front door의 head 정보와 검색 노출 제어
- **HTML head 주입** (`vite.config.ts:99-118`, `FE-S/frontDoor.ts:12-23,45-61`): `/ticketmain`과 `/linkmain`(query와 끝 슬래시는 무시)의 GET/HEAD 응답 HTML에서 `<title>`을 바꾸고 `meta[name=description]`, `og:type/locale(ko_KR)/site_name/title/description`, `twitter:card=summary`를 넣습니다. JS를 실행하지 않는 메신저 미리보기를 위한 것입니다.
  - ticketmain: title "패스링크 티켓 | 받은 사람만 입장하는 입장권", description "받은 사람의 휴대폰에서만 열려서 대리 입장과 암표 걱정이 없고, 게이트 입장도 바로 확인할 수 있어요."
  - linkmain: title "패스링크 프라이빗 | 받은 사람만 여는 링크", description은 "자료를 받는 사람마다 전용 링크로 보내세요. …"
- **X-Robots-Tag** (`vite.config.ts:83-93`, `frontDoor.ts:36`): `/linkmain`, `/ticketmain`, `/linkguide`, `/ticketguide`를 **제외한 모든 응답**(`/api`, `/tickets` 포함)에 `X-Robots-Tag: noindex`를 붙입니다.
- **E2E**: `request.get('/linkmain')` 응답 본문에 `og:title`이 있는지, `/links` 응답 헤더에 noindex가 있는지, `/linkguide`에는 없는지 확인합니다.

#### FRONT-03 `/ticketmain` (입장권 소개 페이지)
- **컴포넌트**: `FE-L/components/ToolMain.tsx`(tool="ticket")와 `FE-L/components/TicketFront.tsx`. 브랜드는 ticket이고 header 로고는 "패스링크 티켓"입니다. 공개 페이지라 로그인이 필요 없습니다.
- **Hero** (`ToolMain.tsx:146-175`):
  - `div.front.front-id.front-ticket`, `h1` "입구는 가볍게.<br/>행사는 든든하게."
  - `a.front-start` "시작하기" → `/tickets`(ticket 앱이므로 전체 페이지 로드). 로그인하지 않았으면 `/tickets/login?next=%2Ftickets`로 갑니다.
  - `button.front-ghost` "기능 둘러보기"는 `#features` 섹션으로 스크롤합니다.
  - 장식 요소:
    - `.front-specimen[role=img]`: aria-label "관람객이 받는 입장권 예시: 2027 봄 아트페어, 코엑스 컨퍼런스룸 300"
    - `GateTile`: 2.4초마다 "통과/이미 입장/입장 불가/퇴장"을 순환합니다. `prefers-reduced-motion`이면 멈춥니다.
- **본문 섹션** (`TicketFront.tsx:861-937`):
  - `#flow-title` "명단 하나. 입구까지."(FlowStrip)
  - `#scene-title`(DoorScene)
  - `#worries-title` "걱정은 덜고. 확신은 더하고." 고민 카드 4장
  - `section#how`(Walkthrough, FRONT-06)
  - chapter 4개 (`TicketFront.tsx:648-765`). 첫 chapter는 `section#features`입니다. 각 chapter는 FeatureTabs로 되어 있습니다:
    - `div.ft2-tablist[role=group]`의 `button[id={uid}-t{i}][aria-expanded][aria-controls]`(이름: "명단 발급.", "일행 초대.", "입장일 지정.", "간편 등록.", "10초 QR.", "얼굴 입장.", "태블릿 게이트.", "재입장 규칙.", "실시간 개요.", "장소별 혼잡도.", "장내 채팅.", "행사장 정보.", "부스 관리자.", "알림판 승인.", "쿠폰.")
    - 5.6초마다 자동으로 넘어갑니다. 화면에 보이고 hover가 아닐 때만 돌고, 사용자가 탭을 하나 고르면 멈춥니다.
    - `button.ft2-play`로 일시정지/재생합니다. reduced-motion이면 버튼이 없습니다 (`TicketFront.tsx:121-160`).
  - `#day-title`(DayTimeline)
  - `#role-title`(RoleMatrix, `div.ft2-matrix[role=table][aria-label="역할별 권한"]`)
  - `section#trust` "관람객 정보는 꼭 필요한 만큼만."
  - `#faq-title` FAQ: `details/summary` 7개 (`TicketFront.tsx:39-47`)
  - `section.ft2-more[aria-label="더 알아보기"]`: "시작 순서 보기" → `/ticketguide`, `button.ft-jump` "더 알아보기" → `#trust`로 스크롤
  - `section.ft-final`의 `a.front-start` "시작하기" → `/tickets`
  - 각주 `footer.ft2-notes[aria-label="각주"] li#fn1..fn3`. 본문의 `sup.ft2-fn button[aria-label="각주 n"]`을 누르면 해당 각주로 스크롤합니다.
- **옛 hash 주소** (`TicketFront.tsx:847-859`): `/ticketmain#guide`는 `/ticketguide`로 replace합니다. 그 밖의 `#x`는 hash 없는 `/ticketmain`으로 replace한 뒤 250ms 후에 `#x` 요소로 스크롤합니다.
- **E2E**:
  - reduced-motion 환경(`context({reducedMotion:'reduce'})`)에서 화면이 안정적인지 봅니다.
  - FAQ details를 열고 닫아 봅니다.
  - "기능 둘러보기" 버튼으로 스크롤되는지, 탭을 클릭하면 패널(`role=region`)이 바뀌는지 확인합니다.

#### FRONT-04 `/linkmain` (보호 링크 소개 페이지)
- `ToolMain` tool="link" (`ToolMain.tsx:16-20,169-194`). 브랜드는 link입니다.
- `h1` "보내기는 가볍게.<br/>열기는 받은 사람만."
- `a.front-start` "시작하기" → `/links`. 로그인하지 않았으면 `/links/login?next=%2Flinks`로 갑니다. **"기능 둘러보기" 버튼은 없습니다.**
- specimen aria-label은 "받는 사람이 여는 보호 링크 예시: 2027 봄 컬렉션 프리뷰"입니다. `OpenedTile`이 순환합니다.
- 섹션: `#flow-title` "링크 하나. 한 사람에게.", `#worries-title` "설치도, 비밀번호도. 필요 없어요."(카드 3장), `#faq-title` FAQ(`LINK_FAQ_MORE` 3개, `FE-L/components/Guide.tsx:42-46`)

#### FRONT-05 가이드 `/linkguide`, `/ticketguide` (그리고 옛 주소 `/guide`)
- `/linkguide` (`FE-L/components/Guide.tsx:51-72`): `section.page-section.guide-page`, eyebrow "GUIDE", `h2` "보호 링크 가이드"
  - 구성: Walkthrough(link), "시작 순서" RoleSteps(`div.ft-roles` 안 article 2개: "보내는 분은", "받는 분에게는 한 줄이면 돼요"), "자주 묻는 질문" FAQ 6개(BASICS 3 + MORE 3)
- `/ticketguide` (`FE-L/components/TicketGuide.tsx`): `section.guide-page.ticket-guide`, `h2` "입장권 가이드"
  - 구성: Walkthrough(ticket), RoleSteps("운영하는 분은", "관람객에게는 한 줄이면 돼요"), FAQ 7개
- `/guide`는 `/ticketguide`로 replace합니다 (`App.tsx:88`).
- 두 가이드는 공개 페이지이고 Header 메뉴 "가이드"에서 들어갑니다. 미로그인 상태에서도 메뉴에 보입니다.

#### FRONT-06 Walkthrough (4단계 따라가 보기)
- **컴포넌트**: `FE-L/components/Walkthrough.tsx:69-193`. `/ticketmain#how`, `/linkguide`, `/ticketguide`에 들어 있습니다.
- **UI**:
  - `section.front-walk.walk-{tool}[aria-labelledby=walk-title]`, `h2#walk-title` "어떻게 지켜지는지 따라가 보기"
  - `ol.walk-steps li button`: 현재 단계에 `aria-current="step"`, 지난 단계에 `.done`. 단계 이름은 link가 "링크 보내기, 휴대폰으로 받기, 언제든 열기, 친구에게 넘기기"이고 ticket이 "입장권 보내기, 휴대폰으로 등록, 게이트 입장, 친구에게 넘기기"입니다.
  - `span.walk-of` "{n} / 4 · {단계명}", `h3`와 `p`는 단계 설명입니다.
  - `button.walk-prev` "이전"은 1단계에서 disabled입니다. `button.walk-next`는 "다음"이고, 4단계에서는 "처음부터 다시"로 바뀌어 누르면 1단계로 돌아갑니다.
  - `div.walk-device[aria-live=polite]`: 4단계에서 `.friend`가 붙고 `.walk-locked`가 나옵니다. 문구는 link가 "열 수 없는 링크예요", ticket이 "다른 사람의 입장권이에요"입니다. 터치 스와이프(50px 초과)로도 단계를 넘깁니다.
  - 1단계 미리보기 `small`에는 `window.location.host`가 들어가므로 stage에서는 `passlink-stage.ddak.app`입니다.
  - `aside.walk-console[aria-label="운영 화면에 보이는 것"] button.walk-console-head[aria-expanded]`: "기록 보기"/"접기" 토글, `ol.walk-log`는 단계에 따라 1~3줄, 4단계에서는 `p.walk-owner`가 나옵니다.
- **E2E**: 다음을 3번 누르면 잠김 화면이 나오고, 다음을 한 번 더 누르면 1단계로 돌아오는지 확인합니다. 모바일 viewport에서는 swipe 대신 버튼을 씁니다.

#### FRONT-07 brand별 로그인 페이지 이동 (front door → console)
- `/linkmain` "시작하기"는 `/links`로 가고, 미로그인이면 `/links/login?next=/links`를 거쳐 로그인 후 `/links`에 도착합니다.
- `/ticketmain` "시작하기"는 `/tickets`(전체 페이지 로드)로 가고, `/tickets/login?next=/tickets`를 거쳐 `/tickets`에 도착합니다.
- `Login`의 `a.login-home` "홈으로 돌아가기"는 brand home으로 갑니다 (`/links/login` → `/linkmain`, `/login` → `/ticketmain`).

#### FRONT-08 standalone 화면의 Header/Footer 숨김
- ACC-10, ACC-11과 같은 규칙입니다. `/x/<임의값>`과 `/s/<임의값>`에서 `header.header-plain`만 있고 `nav`와 `footer.footer`가 없는지 확인합니다.

#### FRONT-09 개인정보처리방침 (`Privacy.tsx`): **route가 없음**
- `FE-L/components/Privacy.tsx`(`h1` "개인정보처리방침", "최종 수정: 2026년 9월 16일")는 있지만, **어디서도 import하지 않고 route도 없습니다** (`grep` 결과 Privacy.tsx 자기 자신뿐).
- App에 catch-all route가 없으므로 `/privacy` 같은 **알 수 없는 경로는 `<main>`이 비고 Header와 Footer만 남은 화면**이 됩니다. 404 페이지가 없습니다.
- login 페이지의 `aside.login-privacy`와 ticketmain의 `#trust` 섹션이 그 역할 일부를 대신합니다. E2E에서는 "알 수 없는 경로에서 빈 main"을 현재 동작으로 기록하고, 결함 후보로 보고하면 됩니다.

#### FRONT-10 옛 주소 redirect 모음 (`App.tsx:111-121`)
- `/links/admin` → `/links`
- `/links/admin/:id` → `/links/:id`
- `/contents` → `/links/contents`, `/contents/new` → `/links/contents/new`, `/contents/:id/edit` → `/links/contents/:id/edit` (query 유지)
- `/content/create?id=N` → `/links/contents/N/edit`, id가 없으면 `/links/contents/new`
- `/accounts` → `/admin`
- `/create` → `/links/new`, `/manage` → `/links`, `/manage/:id` → `/links/:id?tab=issue`, `/stats` → `/links`
- `/guide` → `/ticketguide`
- 모두 client-side replace이므로 Playwright에서는 `page.goto` 후 `page.url()`로 확인합니다.

---

### 5. 브라우저 테스트 위험과 우회 요약

| 위험 | 이유 | 우회 방법 |
|---|---|---|
| 로그인 잠금이 실계정을 막음 | stage IP가 127.0.0.1로 묶여 잠금이 계정 전역으로 걸림, 15분, 메모리 | 존재하지 않는 run-unique email로 5+1회 시도. 맞는 비밀번호 거부 테스트는 1회용 계정으로. 필요하면 stage 재시작으로 풀림 |
| Google 로그인 | stage에서 비활성(`googleEnabled:false`), 실제 Google 계정 자동화 불가 | 버튼이 없는지와 `/login?error=google-denied` 문구만 확인 |
| 마지막 owner 보호 | 실 owner를 강등해야 재현 가능 | backend `AccountPermissionsTest`를 근거로 삼고, E2E는 본인 보호만 |
| 권한, slug, 리셋, 삭제 | 실계정이 실제로 영향받음 | 테스트 중에 만든 계정(`taijun+acct-<RUN>@localhost.localdomain`)에만 적용하고 끝나면 삭제 |
| RAW export | 실제 관람객 PII가 담기고, 목록이 owner 전원에게 공유되며, 로그가 영구 보관됨 | e2e 이벤트 + AGGREGATE(SUMMARY)/MASKED, 받는 사람은 local mailbox, 끝나면 "닫기" |
| export 만료와 자동 정리 | 최소 1일, 스케줄 10분 간격 | 횟수 소진(USED_UP)과 수동 닫기로 대체, 만료는 backend 테스트로 |
| OTP 재발송 60초, 시도 5/20 | 테스트 시간이 늘어나고 24시간 잠금 위험 | 재발송 429 문구만 확인. 틀린 코드는 1~2회만. export마다 purpose가 달라 새 export를 만들면 카운터가 초기화됨 |
| saved view, 로그 | 전역 공유, 로그는 삭제 불가 | 이름에 `[E2E] <RUN>` 접두. view는 반드시 삭제. 로그는 남는 것을 감수 |
| 비밀번호 변경과 리셋 | UI가 없음 | API를 직접 호출(`page.request` + CSRF), 1회용 계정으로만 |
| 클라이언트 로그 상한 120/분 | stage에서 전역 상한 | 대량 페이지 이동 테스트가 실사용자의 VIEW 로그를 버리게 할 수 있음. 느리게 돌리거나 감수 |
| 클립보드 ("복사", "원본 복사") | 브라우저 권한 필요 | `grantPermissions(['clipboard-read','clipboard-write'])` |
| 다운로드 | | `page.waitForEvent('download')`, `suggestedFilename()`으로 UTF-8 파일명 확인 |

### 6. 코드 리딩으로 얻은 결함 후보 (검증 필요)

1. **Google 사용자의 session flag**: `AuthController.session`이 OidcUser에게 `canLinks/canTickets=false`를 돌려줍니다. 서버(`SC:62-68`)는 접근을 허용하는데 frontend `RequireAdmin`은 막을 것으로 보입니다. stage에서는 Google이 꺼져 있어 재현할 수 없습니다.
2. **`ExportRecipient`의 '횟수 다 씀' 경고 분기**는 서버가 USED_UP에 410을 돌려주므로 화면에 나올 수 없습니다 (DATA-09).
3. **AdminConsole의 '잠김' 칩**은 `locked_until`이 더 이상 기록되지 않아 사실상 표시되지 않습니다. 실제 잠금은 메모리 limiter에 있습니다.
4. **비밀번호 변경·리셋 UI가 없습니다.** "임시 비밀번호"라고 안내하지만 첫 로그인 때 변경을 강제하지 않습니다.
5. **owner 비밀번호 리셋(`POST /api/accounts/{id}/password`)에 self 확인이 없습니다.** owner가 자기 비밀번호를 현재 비밀번호 없이 바꿀 수 있고, 그러면 자기 세션도 끊깁니다.
6. **계정 생성 시 서버가 email 형식을 검사하지 않습니다** (빈 값만 검사). displayName 100자 초과는 DB 오류가 날 것으로 보입니다.
7. **데이터 화면이 `/api/admin/sessions`(SCOPE_TICKETS)에 의존합니다.** canTickets 없는 owner는 이벤트 선택에서 오류를 봅니다.
8. **`Privacy.tsx`에 route가 없고, 알 수 없는 경로에 404 화면이 없습니다** (빈 main).
9. **stage가 `FORWARD_HEADERS_STRATEGY` 미설정**이라 로그인 잠금, client log 상한, export 접근 IP가 모두 127.0.0.1로 묶입니다. `frontend/vite.common.ts:14-15`의 주석 의도와 맞지 않습니다.

---

## 파트 B. 링크 도구 (links / recipients / contents / artwork requests) — E2E 기능 인벤토리

범위: `/links` 콘솔, `/links/new`, `/links/:linkId?tab=…`, 수신자 페이지 `/s/:shortCode`·`/s/:slug/:shortCode`,
`/links/contents…`, `/links/requests`, (참고) `/admin/artworks`. 초대장(`/links/invites`, `/i/...`)은 제외.
모든 인용은 코드 기준(문서보다 코드 우선). 경로 약어:
`FE` = `frontend/apps/link/src`, `SH` = `frontend/shared/src`, `BE` = `src/main/java/com/plink`.

---

### 0. 공통 전제

#### 0.1 라우트 맵 (FE/App.tsx)
| 경로 | 컴포넌트 | 가드 |
|---|---|---|
| `/links` | `LinkAdmin` (목록) | `RequireAdmin scope="canLinks"` (App.tsx:91) |
| `/links/new` | `LinkCreate` | canLinks (App.tsx:97) |
| `/links/:linkId?tab=overview\|links\|issue\|views\|settings` | `LinkAdmin` (콘솔) | canLinks (App.tsx:102). 잘못된/없는 `tab` → `overview` (LinkAdmin.tsx:81-82) |
| `/links/requests` | `AdminArtworkRequests` | **scope 없음** `RequireAdmin` (App.tsx:92) – 화면은 열리고 API가 거부 |
| `/links/contents`, `/links/contents/new[?source=manual\|url\|pdf]`, `/links/contents/:contentId/edit` | `ContentList` / `ContentCreate` | canLinks (App.tsx:98-100) |
| `/s/:shortCode`, `/s/:slug/:shortCode` | `AccessLink` | 익명 (App.tsx:104,107) |
| `/admin/artworks` | `AdminArtworkList` | canAccounts(owner) (App.tsx:84) |
| 레거시 | `/links?link=7&tab=x`→`/links/7?tab=x` (LinkAdmin.tsx:109-112), `/links/admin`→`/links`, `/links/admin/:id`→`/links/:id`, `/manage/:id`→`/links/:id?tab=issue`, `/create`→`/links/new`, `/manage`,`/stats`→`/links`, `/contents…`→`/links/contents…`, `/content/create?id=N`→`/links/contents/N/edit` (App.tsx:33-43,111-121) |

헤더 메뉴(링크 브랜드): `링크 관리`, `콘텐츠 관리`, `작품 요청 관리`, `초대 관리`, `가이드` (SH/components/Header.tsx:16).
문서 제목: `/links*` → `링크 관리 | …`, `/links/contents*` → `콘텐츠 관리 | …`, `/links/requests*` → `작품 요청 관리 | …`, `/s/*` → `받은 링크 | …` (SH/title.tsx:26-32).

#### 0.2 권한/소유권 (백엔드)
- `/api/links/s/**` 익명 허용 (BE/config/SecurityConfig.java:88). 수신자용 artwork-requests, artwork-status SSE, passkey 엔드포인트가 모두 이 아래.
- `/api/links/artwork-requests/**` → `hasAnyAuthority(SCOPE_LINKS, SCOPE_ACCOUNTS)` (SecurityConfig.java:109-110). **Google(OIDC) 사용자는 여기서 403**.
- `/api/links/**`, `/api/contents/**` → `scope(LINKS, allowTenancyUsers=true)` (SecurityConfig.java:111-113).
- `/api/content-images/{id}` 는 `anyRequest().permitAll()` – 서비스에서 소유자/세션 grant 검사 (ContentImageService.java:136-141).
- `/api/admin/artworks/**` → owner(ACCOUNTS)만 (SecurityConfig.java:103-104).
- 링크 소유: `owned()` 가 `ownerSub` 불일치 시 **404** (LinkController.java:109-113). 콘텐츠도 404 (ContentController.java:58-66). 링크 생성/수정 시 남의 `contentId` → **400 "콘텐츠를 찾을 수 없어요."** (LinkController.java:398-411).
- CSRF 활성 (SecurityConfig.java:137-143). FE `mutate()`가 세션의 csrfHeader/csrfToken을 붙임 (SH/auth.tsx:36-39). API 직접 호출 테스트는 이 헤더 필요(e2e/lib.mjs `api()` 사용).
- 에러 본문 형식은 `{"error": reason}` (BE/controller/ApiErrors.java:17-20), 업로드 초과 413 `{"error":"파일 업로드 용량을 초과했어요…"}` (ApiErrors.java:11-15).

#### 0.3 스테이지 테스트 전제
- 테스트 계정: `org`(links+tickets), `org2`(links+tickets), `linkonly`(links만), `owner`(owner) — slug `e2e-<name>` (e2e/tools/E2eAccounts.java:24-27,53). 따라서 수신자 주소는 `https://passlink-stage.ddak.app/s/e2e-org/<24자 코드>`.
- 데이터는 실데이터: 제목은 `[E2E]` 접두, 만든 것은 직접 정리(링크 삭제 → 콘텐츠 삭제 순, 콘텐츠는 링크/작품요청이 있으면 409).
- 메일: 수신자 이메일은 반드시 `taijun+<tag>@localhost.localdomain` (→ `/var/mail/taijun`, `waitMail()`). 실주소 금지. **한 명 발급 폼은 메일 체크박스 기본 ON** (LinkAdmin.tsx:70).
- WebAuthn: RP ID = `APP_BASE_URL` 호스트, origin은 `APP_BASE_URL` 하나만 허용 (BE/ticket/config/TicketRelyingPartyConfig.java:27-37). 등록은 `residentKey=REQUIRED`, `userVerification=REQUIRED` (BE/ticket/service/PasskeyClaim.java:62-75), 단언도 UV REQUIRED (PasskeyClaim.java:110-130). → CDP `WebAuthn.addVirtualAuthenticator {protocol:'ctap2', transport:'internal', hasResidentKey:true, hasUserVerification:true, isUserVerified:true, automaticPresenceSimulation:true}` (선례: scripts/check-artwork-requests-browser.mjs:61-63, e2e/lib.mjs `authenticator()`). "다른 기기" = 다른 authenticator/다른 context.
- 시도 제한은 **인메모리**(AttemptLimiter.java:10-16) → 서버 재시작 시 초기화. 스테이지는 `max-failures-per-client=0` 이라 per-client 제한 꺼짐, **per-code 10회/15분만** 작동 (PasskeyService.java:55-56,118-130).
- 수신자 시나리오와 관리자 세션은 **반드시 별도 BrowserContext**: 관리자 세션은 이미지 소유자 검사를 통과해 비공개 이미지 테스트를 오염시키고(ContentImageService.java:138), 패스키 pending/grant는 HTTP 세션에 저장됨.
- 수신자가 GET 한 번만 해도 `INITIAL_OPEN` 열람 기록과 활동 로그가 남음 (LinkController.java:358-363) – 관리자가 확인차 주소를 열어도 기록됨.

---

### LINK — 링크·수신자·접근

#### LINK-01 링크 목록 (콘솔 인덱스)
- 액터: 주최자(canLinks). 라우트: `/links`.
- UI: 제목 `링크 관리` + `.count` (LinkAdmin.tsx:232), 버튼 링크 `링크 추가` (`a.btn-primary[href="/links/new"]`, LinkAdmin.tsx:235). 빈 상태: `첫 링크를 만들어 보세요` + 3단계 + `링크 추가` (LinkTable.tsx:43-53).
- 툴바: `fieldset.segmented` 라디오 `name="link-period"` value `all|active|expired` 라벨 `전체 n`/`사용 중 n`/`만료 n` (LinkTable.tsx:38-40,59-68). `만료` 필터는 "active가 아닌 것" = expired + exhausted 모두 포함 (LinkTable.tsx:35-36).
- 검색: `input[type=search][placeholder="제목·주소·콘텐츠·수신자 검색"]` – title/originalUrl/contentTitle/recipientNames 클라이언트 필터 (LinkTable.tsx:34-37,69-72). 수신자 이메일은 검색되지 않음(recipientNames는 레거시 필드).
- 표: `table.console-table.link-table`, 헤더 `상태|링크|대상|만든 날|만료|발급|등록|열람`; 행 `tr.row-link` 클릭 → `/links/:id` (LinkTable.tsx:76-110). 상태 pill: `사용 중`/`만료`/`열람 한도 도달` (`linkState`, LinkTable.tsx:9-14). 비밀번호 링크는 `span.pill.pill-wait` `비밀번호`. 결과 0건: `조건에 맞는 링크가 없어요.`
- API: `GET /api/links` (LinkController.java:115-122) → 소유자 것만 (`LinkRepository.findAll(ownerSub)`), 정렬은 FE에서 createdAt desc.
- 엣지: 다른 계정 링크는 목록에 없어야 함(org vs org2).

#### LINK-02 링크 추가 — 외부 URL 대상
- 액터: 주최자. 라우트: `/links/new` (FormHead `링크 추가`).
- UI(LinkCreate.tsx): `select#link-target` 옵션 `url`=`외부 주소 (이미 올려 둔 문서나 페이지)`, `content`=`여기서 만든 콘텐츠`, `artworks`=`작품 선택 (수신자별 맞춤 작품 목록)` (108-114); `input#originalUrl[name=originalUrl][type=url][required]` + 경고문 `#original-url-notice` "받는 사람이 문서나 페이지를 열면, 원래 주소도 볼 수 있습니다." (117-123); `input#title[name=title]` (162-163, maxLength 없음); `input#maxViews[name=maxViews][type=number][min=0]` placeholder `0 = 제한 없음` (166-167); `input#expiresAt[type=datetime-local]` 기본값 **현재+72시간** (19,31-32,173), 지우기 `button.expiry-clear[aria-label="만료 일시 지우기"]` (175-179); `textarea#recipients` (188). 버튼: `취소`(→/links), submit `링크 만들기` / `링크 만들고 N명 발급` / `만드는 중…` (218-223).
- API: `POST /api/links` (LinkController.java:154-175). 성공 201 → 수신자 없으면 `/links/:id?tab=issue`로 이동 (LinkCreate.tsx:91).
- 백엔드 규칙: 제목 trim 50자 초과 400 "링크 제목은 50자 이내로 입력해 주세요." (LinkController.java:51,87-93); URL은 http/https + host, userinfo 금지, 2048자 이하 아니면 400 "http 또는 https로 시작하는 웹 주소를 입력해 주세요." (LinkController.java:53,96-104; ContentSource.isWebAddress); 대상 없음 400 "링크가 열 대상을 정해 주세요…" (159-162); 만료는 오프셋 포함 ISO(FE `deadlineInstant`, api.ts:153-157) 또는 venue zone wall-clock, 파싱 실패 400 "만료 일시를 확인해 주세요." (61-74); maxViews 숫자 아님 400, 음수→0 (77-85). **과거 만료일도 허용**(검증 없음). 비밀번호는 생성 폼에 없음(API는 `password` 받음, BCrypt 저장 LinkService.java:70).
- 단축코드: 링크 자체도 24자 코드 생성(사용되지 않는 legacy) (LinkService.java:65,241-247).
- **FE 결함 후보**: `createLink`는 실패 시 서버 메시지를 버리고 `"Failed to create link"`(영문)를 던짐 (FE/api.ts:30) → 51자 제목 등은 화면에 `Failed to create link`로 표시됨. 테스트에서 기대값 주의.

#### LINK-03 링크 추가 — 여기서 만든 콘텐츠 대상
- UI: `select#link-content[required]` 옵션 `콘텐츠를 선택하세요` + 내 콘텐츠 제목 (LinkCreate.tsx:127-135); 콘텐츠 없음이면 `아직 만든 콘텐츠가 없어요.` + `콘텐츠 만들기` 링크(→`/links/contents/new`). 미선택 제출 시 FE 오류 `연결할 콘텐츠를 선택해 주세요.` (57).
- API: `GET /api/contents` (콘텐츠 옵션, SELECTION 종류 제외 ContentRepository.java:37-38), `POST /api/links {contentId}`.
- 규칙: 남의 contentId → 400 `콘텐츠를 찾을 수 없어요.` (LinkController.java:405-409); 숫자 아님 400 `콘텐츠를 확인해 주세요.`

#### LINK-04 링크 추가 — 작품 선택(수신자별 스냅샷)
- UI: `target=artworks` → `label#artwork-picker-label` `전달할 작품 (N점 선택)`, `div.artwork-picker[role=group]` 내 `button.artwork-pick-card[aria-pressed]` 토글(이미지/`이미지 없음`, 제목 `제목 없음`, `작가 미입력`) (LinkCreate.tsx:141-160). 작품 없으면 `저장된 작품이 없어요.` + `URL 또는 PDF에서 작품 가져오기`. 제출 버튼 `선택 작품 N점으로 링크 만들기`, 0점이면 disabled (220-222).
- API: `GET /api/contents/artworks` (ContentController.java:102-126), `POST /api/links/artworks` (LinkController.java:178-203) → `ArtworkDeliveryService.create` (FE는 `notify:false`, email 없이 호출; 수신자는 이후 bulk로 발급, LinkCreate.tsx:63-64).
- 규칙: ids 비거나 리스트 아님 400 `전달할 작품을 선택해 주세요.`; 중복 id 제거; 60점 초과 400 `한 번에 작품 60점까지 전달할 수 있어요.`; 남의/보관된 작품 섞이면 400 `선택한 작품을 다시 확인해 주세요.`; 제목 없으면 `선택 작품 N점`, 50자 초과 400 (ArtworkDeliveryService.java:58-77). 콘텐츠 `kind='SELECTION'` 스냅샷 생성 + `content_artwork` 연결 + 이미지 ref (82-86). intro `선택하신 작품 N점입니다.`.
- 엣지(결함 후보): SELECTION 콘텐츠는 `/api/contents` 목록에서 빠지므로, 이 링크의 **설정 탭 `select#settings-content[required]`에 현재 값 옵션이 없음** → `저장하고 바로 적용`이 HTML required 검증에 막힘 (LinkAdmin.tsx:457-465 + ContentRepository.java:38). 또한 발급 탭 "이 링크" 카드의 콘텐츠 링크로 편집기에 들어가 저장하면 409 `이미 전달된 작품 정보는 수정할 수 없습니다.` (ContentController.java:159-161).

#### LINK-05 링크 추가 시 수신자 이메일 붙여넣기(검증)
- UI: `textarea#recipients[aria-invalid][aria-describedby=recipient-errors]`, placeholder `한 줄에 한 명씩…`; 오류 목록 `#recipient-errors ul.error-text li` (LinkCreate.tsx:183-196). 주소가 1개 이상이면 체크박스 `발급하면서 N명에게 메일로 보내기` (**기본 OFF**, 34,209-215).
- FE 규칙(FE/recipientValidation.ts): 탭/쉼표/세미콜론 구분자 자동 감지, BOM 제거, 따옴표 필드 (SH/csv.ts:14-74); 헤더는 strict 일치(`email`,`이메일`,`메일`,…) (recipientValidation.ts:4-6, csv.ts:69,76-77); 정규식 `^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$`·255자 → `N번째 줄: 이메일 형식을 확인해 주세요.` (12-13); 대소문자 무시 중복 → `N번째 줄: M번째 줄과 이메일이 중복됩니다.` (14-15); 헤더 없이 한 줄에 @ 두 칸 → `이메일은 한 줄에 한 명씩 입력해 주세요.` (19-21); 헤더 있는데 이메일 열 없음 → `표에 이메일 열이 필요합니다.` (24); 500행 초과 → `수신자는 한 번에 500명까지 입력할 수 있습니다.` (25). 오류 있으면 제출 disabled.
- 흐름: 링크 생성 후 `POST /api/links/{id}/recipients/bulk {notify, rows:[{email}]}` (LinkCreate.tsx:71-75; 메모(label)는 보내지 않음). 전부 성공 → `/links/:id?tab=links`; 일부 실패 → `링크는 생성됐지만 수신자 N명의 발급에 실패했어요…` + 줄별 `N번째 줄 (email): 사유` + `생성된 링크 관리로 이동` 링크, 버튼은 재제출 방지로 disabled (82-87,200-206).
- 엣지: 만료일을 과거로 두고 수신자 포함 생성 → 링크는 생기고 전 행이 `만료된 링크에는 발급할 수 없어요…`로 실패 (LinkService.java:166-169).

#### LINK-06 링크 콘솔 개요 탭
- 라우트 `/links/:id` 또는 `?tab=overview`. 좌측 `nav.event-nav[aria-label="링크 메뉴"]`, 항목 `a[href="?tab=overview"]` `개요`, 그룹 `수신자`: `발급 현황`(badge `aria-label="발급 N개"`), `발급`; `기록`: `열람 기록`(badge `열람 N회`); `설정`: `링크 설정`; 현재 항목 `aria-current="page"` (LinkNav.tsx:11-29, SH/components/ConsoleNav.tsx:35-55). 모바일에선 `button.event-nav-toggle[aria-expanded]`로 접힘.
- 헤더: h2 = 탭 제목(`개요/발급 현황/수신자 발급/열람 기록/링크 설정`, LinkAdmin.tsx:20-22), 부제(제목 · `YYYY.MM.DD까지` · `비밀번호 보호`), 버튼 `작품 요청`(→`/links/requests?linkId=:id`), 개요/발급현황 탭에서 `수신자 발급`(→`?tab=issue`) (LinkAdmin.tsx:248-259).
- KPI(`div.kpi-grid`): `발급`(비활성 n개 포함), `등록 완료`(비율·미등록), `열람`(n / max, 마지막 열람), `만료`(남은 일수/`만료됨`/`비밀번호 보호`/`기한 없이 열려요`) (LinkOverview.tsx:45-69).
- `확인할 일` 목록 `ul.todo-list li.todo.todo-{warn|info|done}`: 발급 0 → `아직 발급한 수신자가 없어요`/`발급하기`; 만료 → `만료된 링크예요`/`설정`; 3일 이내 → `만료까지 N일`/`만료 연장`; 한도 → `열람 한도에 도달했어요`; 미등록 → `아직 등록하지 않은 수신자 N명`/`발급 현황`; 모두 등록 → `모든 수신자가 등록했어요` (LinkOverview.tsx:29-41,72-88). `최근 열람` 6건 + `전체 기록`(→?tab=views) (90-109).
- API: `GET /api/links/{id}` (LinkController.java:124-152) — summary + views(마스킹된 viewerName, eventType) + recipients. 남의 id → 404 → FE `링크 정보를 불러오지 못했어요.`(LinkAdmin.tsx:104), 화면은 `링크를 불러오고 있어요.`에 머묾.

#### LINK-07 한 명 발급 (+메일)
- 라우트 `?tab=issue`. 우측 `form.console-card` `한 명 발급`: `input#recipient-email[type=email][required]` placeholder `name@example.com`, `input#recipient-label` placeholder `예: 법무팀 김지수`, 체크박스 `발급하면서 수신자에게 메일로 보내기`(**기본 ON**), 버튼 `발급하고 메일 보내기`/`링크 발급`/`발급 중…` (LinkAdmin.tsx:280-300). 만료된 링크면 `이 링크는 만료됐어요. 설정 탭에서 만료일을 늘려야 발급할 수 있어요.` + 버튼 disabled (282,298).
- 결과: `div.issued-link code` 주소 + `복사`/`복사됨` + `이 주소는 수신자 한 사람의 것입니다.`; 메일 실패 시 `메일을 보내지 못했어요…` (301-310). notice: `{email} 주소로 링크를 보냈어요.` / `링크는 발급했지만 메일을 보내지 못했어요…` / `링크를 발급했어요. 아래 주소를 전달해 주세요.` (135-138). 부가 카드 `이 링크`: 대상, `발급 N명 · 등록 완료 M명`, 만료 (312-331).
- API: `POST /api/links/{id}/recipients {email,label,notify}` 201 (LinkController.java:243-261). `notify` 미지정이면 **보냄**(문자열 "false"만 안 보냄, 254). 응답 `deliveredVia: EMAIL|LINK`, `mailFailed`.
- 백엔드 규칙(LinkService.issue, LinkService.java:158-177): trim+소문자화; 빈값·255자 초과·@ 위치 이상·@ 2개·공백 포함 → 400 `수신자 이메일을 입력해 주세요.`(점(.) 없는 `a@b`도 통과 – FE보다 느슨); 만료 링크 400 `만료된 링크에는 발급할 수 없어요…`; 메모 255자 초과 400 `수신자 메모는 255자 이내로 입력해 주세요.`. **같은 링크에 같은 이메일 중복 발급 허용**(유일 제약 없음, V16__link_recipients.sql:5-14) → 서로 다른 주소 2개 생성.
- 메일: LINK-21 참고. 클립보드 복사는 secure context + 권한 필요 → 실패 시 `주소를 복사하지 못했어요…` (LinkAdmin.tsx:211-223). Playwright는 `clipboard-read/write` 권한 부여 필요.

#### LINK-08 CSV/붙여넣기 일괄 발급 (BulkImport)
- 라우트 `?tab=issue`, `section.console-card.issue-bulk[aria-label="명단으로 여러 명 발급"]` (LinkAdmin.tsx:269-278). 필드: `이메일`(필수, 헤더 매칭 email/이메일/메일), `메모`(label/메모/이름/name/비고). 양식 파일명 `수신자-발급-양식.csv`.
- UI(SH/components/BulkImport.tsx): 제목 `CSV 일괄 발급`; `label.file-pick` 안 `input[type=file][accept=".csv,.tsv,.txt,text/csv"]` 텍스트 `CSV 파일 선택`, `span.file-name`(`선택한 파일 없음`), `양식 내려받기` (170-180); `textarea.bulk-text` (182-184); 미리보기 `div.bulk-preview table`(처음 5행 + 문제 행, 최대 30행, `전체 N행`), 행별 `확인` 열 `발급`/문제명, 문제 행 `tr.row-bad` (186-208); 체크박스 `발급하면서 수신자에게 메일로 보내기`(**기본 OFF**, 132); `div.bulk-tally[role=status]` `발급 N` / `… · 건너뜀` (216-221); 버튼 `N건 발급하기`/`발급 중…` (222-225); 결과 `div.bulk-result` `성공 N건 · 실패 M건` + `ul.bulk-errors li` `N행 email - 사유` (231-242). 콘솔 notice `N건 발급했어요 · M건 실패.` + 메일 실패 안내 (LinkAdmin.tsx:150-151).
- 클라이언트 사전 검사: 이 화면은 `checkTaken` 미전달 → **필수값 없음만 걸러냄**, 이메일 형식·파일 내 중복은 클라이언트에서 검사 안 함 (BulkImport.tsx:71-82). 헤더 판정은 비-strict(`includes`) (csv.ts:69).
- API: `POST /api/links/{id}/recipients/bulk {notify, rows}` (LinkController.java:267-314): rows 비었거나 배열 아님 400 `발급할 행이 없어요.`; 500행 초과 400 `한 번에 500행까지 올릴 수 있어요.` (316); 행별 독립 처리, 실패 사유는 `ResponseStatusException.reason` 또는 `발급하지 못했어요.`; 응답 `{issued, mailFailed, failed, results[{row,email,ok,url,deliveredVia,error}]}`. `notify` 미지정이면 보냄(279).
- 테스트 팁: 파일 업로드는 `setInputFiles` 로 BOM+쉼표 CSV, 탭 붙여넣기, 세미콜론, 따옴표 안 쉼표 등. 메일은 notify OFF가 기본이라 안전.

#### LINK-09 발급 현황 (수신자별 상태, 복사/비활성화/다시 사용/삭제)
- 라우트 `?tab=links`. h2 `발급 현황` + InfoTip "비활성화하면 그 사람의 링크만 닫힙니다…" (LinkAdmin.tsx:250-252).
- 표 `table.console-table.recipient-table` 헤더 `수신자|주소|등록|열람|상태|(작업)` (339-341). 행: 이메일 + `small.cell-note` 메모, 주소는 도메인 제거한 `/s/…` code, `등록 완료`(pill-ok)/`미등록`(pill-wait) + 등록 시각, 열람수, `비활성`(pill-off)/`사용 중`(pill-in), 비활성 행 `tr.is-off` (344-352). 버튼 `복사`, `비활성화`↔`다시 사용`, `삭제`(`btn-tiny-danger`) (353-362). 빈 상태: `아직 발급한 수신자가 없어요. 수신자 발급에서 시작하세요.` (365-368).
- 비활성화/다시 사용: `POST /api/links/{id}/recipients/{rid}/status {revoked}` (LinkController.java:322-329) → status `REVOKED` / 재활성 시 `BOUND`(등록됨) 또는 `ISSUED` (LinkService.java:222-230). 바인딩(holder)은 유지 → 재활성 후 같은 패스키로 다시 열림. notice `{email} 링크를 비활성화했어요.` / `… 다시 사용할 수 있어요.`.
- 삭제: `ConfirmDialog` `div.modal[role=alertdialog]` 제목 `발급한 링크를 지울까요?`, 상세(주소/등록/열람), 확인 `영구 삭제`, 취소 `취소` (LinkAdmin.tsx:516-529; SH/components/ConfirmDialog.tsx:48-73). API `DELETE /api/links/{id}/recipients/{rid}` 204 (LinkController.java:331-337). 다른 링크의 rid → 404 `수신자를 찾을 수 없어요.` (LinkService.java:144-151). 삭제 후 해당 주소 GET → 404. 열람 기록은 `recipient_id SET NULL`로 남음(V16:46).
- 재발급/"새로 만들기": 링크 쪽에는 **재발급 API가 없음**. 패스키 분실 시 주최자가 새 수신자를 발급(+기존 비활성/삭제)하는 것이 유일한 경로(수신자 화면 안내문도 "보낸 분에게 다시 보내 달라고" AccessLink.tsx:98,140). `"새로 만들기"`는 수신자 클레임 화면의 보조 버튼 문구 (LINK-14).

#### LINK-10 열람 기록 탭
- 라우트 `?tab=views`. KPI `열람`(n / max), `발급`, `등록 완료`, `마지막 열람` (LinkAdmin.tsx:378-385). `section[aria-labelledby=views-log]` h3 `기록`, `table.views-table` 헤더 `수신자|구분|시각|경과`, td `data-label`; 구분 pill `링크 열림`(INITIAL_OPEN) / `패스키 인증`(PASSKEY_AUTHENTICATED); 빈 상태 `아직 열람 기록이 없어요.` (386-417).
- 기록 규칙: `INITIAL_OPEN`은 수신자 주소 GET 시 수신자당 **최초 1회**만 (LinkViewRepository.java:52-62; LinkController.java:358) – 폐기/만료 상태여도 GET이면 기록됨. `PASSKEY_AUTHENTICATED`는 패스키 열람 성공마다 1건 + 링크 viewCount·수신자 viewCount 증가 (PasskeyService.java:257-262). viewer_name은 마스킹 이메일 `k***@domain`(TicketService.java:829-834), 100자 절단.
- 별도 "통계" 탭은 없음(`/stats`는 `/links`로 리다이렉트). CSV 내보내기도 링크 도구에는 없음(일괄 발급 `양식 내려받기`만). 활동 로그(`link.opened`, `link.initial_open`, `link.passkey_authenticated`, `artwork.*`)는 owner 전용 `/admin/data` 로 흐름 (LinkController.java:360-363, LinkViewRepository.java:47-49, ArtworkRequestService.java:356-363) – 다른 영역.

#### LINK-11 링크 설정 (제목/대상/만료/최대 열람/비밀번호)
- 라우트 `?tab=settings`. `section#settings-link`: 현재값 `dl.settings-now`(대상/만료/최대 열람/비밀번호 있음·없음) (LinkAdmin.tsx:423-435). 폼 `form.settings-form`: `input#settings-title[name=title]`, `select#settings-target[name=target]`(`외부 주소`/`여기서 만든 콘텐츠`), `input#settings-url[name=originalUrl][type=url][required]` 또는 `select#settings-content[name=contentId][required]`(+`콘텐츠 만들기·편집` 링크), `input#settings-expires[name=expiresAt][type=datetime-local]`, `input#settings-max[name=maxViews][type=number][min=0]`, `input#settings-password[name=password][type=password]` 라벨 `비밀번호 (선택)`/`비밀번호 (바꾸려면 입력)`, 비밀번호 있을 때만 체크박스 `name=clearPassword` `비밀번호 없애기`, 버튼 `저장하고 바로 적용` (437-497). notice `설정을 저장했어요.`
- API: `PUT /api/links/{id}` (LinkController.java:217-240): 보낸 필드만 변경; `password` 키 없음=유지, `""`=제거, 값=교체 (224-226, LinkService.java:98-101); 대상 변경 가능(수신자 주소 유지, LinkService.java:102-105); 제목 공백→null; 모든 검증 후 한 트랜잭션 (LinkService.java:90-107). FE는 항상 title/expiresAt/maxViews 전송 → 만료칸 비우면 만료 해제.
- 엣지: 과거 만료로 저장 가능 → 즉시 만료(수신자 GET `expired:true`); 만료 연장 시 다시 열림. maxViews를 현재 viewCount 이하로 → 즉시 `열람 한도 도달`. maxViews는 **링크 전체 공유 한도**(수신자별 아님, PasskeyService.java:99-101). 비밀번호 변경은 이미 등록한 수신자에게도 즉시 적용(재열람 시 새 비밀번호 필요).

#### LINK-12 링크 삭제
- `section#settings-delete` `링크 삭제` 안내 + `button.btn-danger` `이 링크 삭제` (LinkAdmin.tsx:501-509). ConfirmDialog 제목 `링크를 삭제할까요?`, 상세(발급한 링크/등록 완료/열람), **제목이 있으면 `input#confirm-text`에 제목을 그대로 입력해야 활성** (`requireText`, LinkAdmin.tsx:531-545; ConfirmDialog.tsx:45,62-66), 확인 `영구 삭제`. 성공 후 `/links`로 이동, notice `링크를 지웠어요.`.
- API: `DELETE /api/links/{id}` 204 (LinkController.java:390-395). 수신자·열람기록 cascade (V16:7, V1:19). artwork_request 행은 FK 없이 남음(인박스에 `삭제된 링크` 라벨 가능, ArtworkRequestInbox.java:117-118). 남의 링크 → 404.

#### LINK-13 수신자 주소 체계: short code와 slug 네임스페이스
- 수신자 코드: 24자, 알파벳 `ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789` (LinkService.java:24,241-247), DB UNIQUE (V16:8).
- 주소: 로컬 계정 소유면 `/s/{slug}/{code}`, Google 테넌시 소유면 `/s/{code}` (LinkAddresses.java:37-54). URL = `plink.auth.base-url` + path.
- 해석: `GET /api/links/s/{code}` / `GET /api/links/s/{slug}/{code}` (LinkController.java:339-388). slug가 실제 발급 계정과 다르면 **404** (`addresses.matches`, LinkAddresses.java:72-75). slug 없는 `/s/{code}`는 계속 동작하며 FE가 응답의 `path`로 `replace` 이동 (AccessLink.tsx:38).
- 엣지: `/s/e2e-org2/<org의 코드>` → 404 → 화면 `링크를 열 수 없어요` + `링크를 찾을 수 없어요. 전달받은 주소를 확인해 주세요.` + `홈으로` (AccessLink.tsx:47,106). 존재하지 않는 코드도 동일. 계정 slug 변경(`PUT /api/accounts/{id}/slug`, AccountController.java:110-112)시 옛 slug 주소는 404, 코드만 주소는 새 slug로 이동 — owner 권한 필요·실계정 영향 주의.

#### LINK-14 수신자 첫 열람 & 클레임(새 패스키) — 동의 화면
- 액터: 링크 수신자(익명). 라우트 `/s/:slug/:code`.
- GET 응답 필드: `shortCode, suggest(미등록만), expiresAt, maxViews, viewCount, issuer, path, title, hasPassword, expired(=만료||폐기), exhausted, claimed, issuedTo(마스킹), granted?` (LinkController.java:364-387).
- 화면(AccessLink.tsx:126-163): 로딩 `링크를 확인하고 있어요.`; `div.access-card.passkey-card`, `p.secure-label` `PROTECTED LINK`, h2 = 제목 또는 `보호된 링크`; `p.passkey-status` `지금 수신할 수 있는 링크예요` + `span.issued-to` ` · k***@… 님에게 발급`. 비밀번호 링크면 `input#link-password[type=password][required]` 라벨 `전달받은 비밀번호`.
- 동의 컴포넌트(SH/components/ClaimConsent.tsx:28-45): `div.claim-notice` h3 `처음 등록한 휴대폰에서만 열려요`, 체크박스 `label.claim-agree` `제가 받은 링크가 맞아요`, 주 버튼 `이 휴대폰으로 받기`(preferred=new) 또는 `내 패스키로 받기`(preferred=existing), 보조 `button.claim-other` `처음이에요 · 새로 만들기` 또는 `이미 패스링크 패스키가 있어요`. 체크 전·비밀번호 미입력 시 둘 다 disabled. 진행 중 `기기에서 패스키 확인을 완료해 주세요…`. 비밀번호 칸에서 Enter + 미동의 → `먼저 받은 링크가 맞는지 확인해 주세요.` (AccessLink.tsx:149-151).
- preferred 결정: 서버 `suggest==='existing'` 또는 이 브라우저 `localStorage['passlink.passkey.made']==='1'` → existing (SH/passkeyClaim.ts:9,19-23). 클레임 성공 시 이 플래그 기록 (AccessLink.tsx:92). → 새 context에서는 `이 휴대폰으로 받기`가 주 버튼, 같은 context 두 번째 링크부터는 `내 패스키로 받기`가 주 버튼.
- 의례(FE/passkey.ts:78-115): `POST …/passkey/options {password, choice}` → `{mode:'register'|'authenticate', options}` → `navigator.credentials.create/get` → `POST …/passkey/finish`. (PasskeyController.java:11-36, slug 경로도 지원.)
- 서버(PasskeyService.java): 세션당 진행 중 의례 1개, 재시작 시 교체 (144-147); 미등록 + choice≠existing → `startNew` 등록(excludeCredentials 없음, 181); pending TTL 120초 (34) — 초과/다른 코드/세션 없음 → 400 `인증 시간이 지났어요. 버튼을 눌러 다시 시도해 주세요.` (196-204); 응답 65,536자 초과 400 (205-207); 링크 행 `FOR UPDATE` 후 재검사 (208-217); 등록 후 `bindIfUnclaimed`(holder_id NULL & 비폐기 조건) 0건이면 롤백 + 409 `이미 다른 수신자가 확정한 링크예요.` 또는 폐기 시 410 `사용할 수 없는 링크예요.` (280-295; LinkRecipientRepository.java:80-84).
- **본인 확인 없음**: 이메일/휴대폰 인증, PIN, SMS 없음. 주소를 가진 사람이 처음 등록하면 그 사람 것(포워딩된 링크도 먼저 연 사람이 클레임). 링크 비밀번호(선택)가 유일한 추가 요소. 모바일 전용 제한도 없음(`platformOnly=false`, PasskeyService.java:181).
- 성공 화면: URL 대상 → LINK-19, 콘텐츠 대상 → LINK-20. 콘솔에서 `등록 완료` + 등록 시각, 열람 +1, 기록 `패스키 인증`.
- 오류 문구(FE/passkey.ts:117-142): 등록 중 NotAllowed/Abort → `패스키를 만들지 못했어요. 창을 닫았다면…(오류: NotAllowedError)`; 인증 중 → `패스키 인증이 취소되었거나 이 기기에 사용할 패스키가 없어요. 처음이라면 "새로 만들기"로 받아 주세요.`; NotSupported/InvalidState/Security 각각 별도 문구. 비지원 브라우저 → `패스키를 지원하는 브라우저에서 열어 주세요…` (AccessLink.tsx:144, `supportsPasskeys` passkey.ts:45-47).
- 시뮬레이션: CDP 가상 인증기. 취소 시나리오는 `WebAuthn.setUserVerified(false)` 또는 인증기 제거로 NotAllowedError 유도.

#### LINK-15 기존 패스키로 받기 (choice=existing)
- UI: `내 패스키로 받기` 또는 `이미 패스링크 패스키가 있어요` (ClaimConsent.tsx:25-26). 
- 서버: `startExisting` – allowCredentials 없이 discoverable 단언 (PasskeyService.java:176-179; PasskeyClaim.java:110-113). finish 시 응답한 holder로 `bindIfUnclaimed`; 이미 같은 holder에 묶였으면 OK, 남/폐기면 409/410 (PasskeyService.java:297-312). 미등록 credential → 403 `등록되지 않은 패스키예요.` (PasskeyClaim.java:146-147).
- 'new' 선택 시 기기가 InvalidStateError를 내면 자동으로 'existing' 재시도 (AccessLink.tsx:86-91; passkeyClaim.ts `alreadyOnDevice`). excludeCredentials가 비어 있어 실제로는 드묾.
- 테스트: 같은 가상 인증기에 이미 다른 링크/입장권으로 만든 credential이 있을 때 두 번째 링크를 existing으로 클레임 → 두 수신자가 같은 holder. 인증기에 credential이 여러 개면 가상 인증기의 선택이 비결정적일 수 있음(위험) → 테스트마다 새 인증기.

#### LINK-16 등록된 링크 재열람 / 다른 기기 차단
- GET `claimed:true` → `수신이 확정된 링크예요`, `div.passkey-notice#passkey-notice` h3 `처음 등록한 패스키로 열어 주세요.` + 안내문, 버튼 `내 패스키로 링크 열기` (AccessLink.tsx:134-143,155-156).
- 서버: `startHolder(holderId)` → 그 사람 credential만 allowCredentials (PasskeyService.java:172-175; PasskeyClaim.java:125-130). 다른 holder의 credential로 답하면 403 `이 링크에 등록된 패스키가 아니에요.` (PasskeyService.java:299-301). 의례 중 재바인딩되면 409 (217-220).
- 다른 기기(다른 인증기/새 context): 브라우저가 NotAllowedError → `이 링크에 등록된 패스키가 이 기기에 없어요. 패스키를 지웠거나 휴대폰을 바꿨다면, 보낸 분에게 다시 보내 달라고 요청해 주세요.` (AccessLink.tsx:96-99). 실패 후 정보 재조회.
- 비활성화 후 재활성: 같은 인증기로 다시 열림(바인딩 유지).

#### LINK-17 비밀번호 보호 링크 & 시도 제한
- 설정 탭에서 비밀번호 지정(LINK-11). 수신자 화면 `input#link-password`; 비어 있으면 클레임 버튼 disabled (AccessLink.tsx:153,158).
- 서버: `/options`에서 의례 전에 검사, 틀리면 403 `비밀번호를 확인해 주세요.` (PasskeyService.java:162-165). BCrypt, 레거시 hashCode는 1회 통과 후 재해시 (LinkService.java:109-124).
- 시도 제한: `/options` 호출마다 per-code 1회 선소진, "알 수 없는 코드"·"틀린 비밀번호"만 소진 유지, 나머지는 환불 (PasskeyService.java:110-168). 한도 초과 429 `시도가 너무 많아요. 15분 뒤에 다시 시도해 주세요.` 기본 per-code 10/15분, per-client 50 (스테이지 0=꺼짐). 
- 테스트: 틀린 비밀번호 10회 → 11번째 429 (같은 코드). 정답 비밀번호로도 15분간 막힘 → 이 코드 전용 테스트 수신자 사용. 인메모리라 재배포 시 초기화.
- 주의: per-code 키는 `code`만 사용하므로 slug 유무 경로가 같은 카운터 공유.

#### LINK-18 만료 / 열람 한도 / 비활성화 — 수신자 화면
- GET `expired`(만료 또는 폐기) → `이 링크는 만료되었어요. 기존 요청은 자동 취소되지 않습니다. 변경이 필요하면 링크를 전달한 담당자에게 연락해 주세요.`; `exhausted` → `열람 가능한 횟수를 모두 사용했어요.` (AccessLink.tsx:126,131). 폐기는 수신자에게 "만료"로 보임(LinkController.java:378-379).
- 서버 강제: `/options`·`/finish`·`/session` 모두 `checkAvailable` → 410 `사용할 수 없는 링크예요.`/`이 링크는 만료되었어요.`/`열람 가능한 횟수를 모두 사용했어요.` (PasskeyService.java:95-102).
- 열람 한도는 링크 전체 합산: maxViews=1이면 첫 수신자가 열면 다른 수신자도 막힘.
- 시간 시뮬레이션: 만료 1~2분 뒤로 설정 후 대기, 또는 설정 탭에서 과거 시각 저장(허용됨).
- 경합: 화면을 띄운 상태에서 관리자가 비활성화 → 수신자가 버튼 누르면 410 문구.

#### LINK-19 외부 URL 대상 — 열림 결과
- 성공 화면: `div.access-icon.success-icon`, h2 `패스키 확인이 완료됐어요`, `다음에도 같은 패스키로 이 공유 링크를 열어 주세요.`, `a.btn-primary[target=_blank][rel="noopener noreferrer"]` `원본 링크 열기` (AccessLink.tsx:115-125). originalUrl은 finish 응답에만 포함 (PasskeyService.java:266-267).
- 테스트: 새 탭(popup) 이벤트로 href 확인; 원본 주소는 수신자에게 노출됨(생성 폼 경고문과 일치).

#### LINK-20 콘텐츠 대상 — 문서 열람, 실시간 상태, 권한 만료
- 성공 시 같은 페이지에서 `article.content-view` 렌더: h2 제목, `p.content-intro`, `div.content-grid`(1열이면 `.one`), 작품마다 `figure` / `figcaption`(제목·작가·연도·재료·크기·설명·가격) (FE/components/ContentView.tsx:12-47; AccessLink.tsx:109-114). 판매상태 배지 `span.artwork-status.{unsold|hold|sold}` `미판매`/`대기`/`판매 완료` (ContentView.tsx:23-25). 연결된 작품에는 ART-01 액션 블록.
- 서버: finish 시 콘텐츠 본문 + `statusEventsUrl=/api/links/s/{code}/artwork-status/events` + 세션 grant(30분) 발급 (PasskeyService.java:266-276; ContentImageService.java:121-130). 콘텐츠에는 공개 주소가 없음.
- SSE: `GET /api/links/s/{code}/artwork-status/events` (ArtworkStatusController.java:14-19) – grant 없으면 403; 세션당 10 스트림 초과 429; 5초마다/변경 시 `statuses` 이벤트, grant 무효(폐기·만료·대상 변경·30분 경과)면 `unavailable` 후 종료 (ArtworkStatusEvents.java:39-83). FE: `unavailable` → 문서 닫고 `작품 정보 확인 권한이 만료되었습니다. 패스키로 링크를 다시 열어 주세요.`; 연결 오류 → `작품 정보 연결을 다시 시도하고 있어요…` (AccessLink.tsx:52-76).
- 테스트: 수신자 화면을 연 채로 관리자 컨텍스트에서 수신자 비활성화 → ≤5초 내 수신자 화면이 패스키 화면 + 위 오류로 복귀. 관리자 `/admin/artworks`에서 판매상태 변경 → 배지 ≤5초 내 갱신.
- 엣지: grant/SSE는 maxViews 소진을 검사하지 않음(만료·폐기만, ContentImageService.java:144-156) → 한도 도달 후에도 열린 화면은 30분간 유지.
- 초대 연계 `granted`/`POST …/passkey/session` (PasskeyService.java:238-255; AccessLink.tsx:41-44)는 초대 영역(다른 에이전트).

#### LINK-21 발급 메일 내용
- `LinkService.notifyRecipient` (LinkService.java:185-199): 제목 `[{링크 제목 또는 "보호 링크"}] 보호 링크가 도착했어요`; 본문 `아래 주소를 휴대폰에서 열고 본인 확인을 마치면 문서가 열립니다.` + URL + `이 주소는 회원님에게만 발급된 것이라 다른 사람에게 전달해도 열리지 않습니다.` + (비밀번호 시) `비밀번호는 보낸 사람에게 따로 전달받아 주세요.` + (만료 시) `yyyy년 M월 d일 (E) HH:mm까지 열 수 있어요.`(venue zone, TicketProperties.java:101-104).
- 경로: 한 명 발급(기본 ON), 일괄 발급/링크 생성 시 체크한 경우. 작품 선택 링크 생성은 FE가 notify:false. SMS 없음. 작품 요청 흐름에는 메일 없음(EmailSender 사용처는 LinkService·InvitationService뿐).
- 검증: `waitMail(mailFor(tag), {subject:'보호 링크가 도착했어요'})`로 URL 추출 → 콘솔 표의 주소와 일치 확인. 릴레이 거부 시 `mailFailed:true` UI 확인은 스테이지에서 재현 어려움(메일 설정 변경 필요) → 스킵/API 모킹.

#### LINK-22 소유권 격리 & 권한
- org2 세션으로 org 링크: `GET/PUT/DELETE /api/links/{id}`, 수신자 발급/상태/삭제 → 404 (LinkController.java:109-113). UI `/links/{orgId}` → `링크 정보를 불러오지 못했어요.`.
- 남의 contentId로 링크 생성/수정 → 400 `콘텐츠를 찾을 수 없어요.`; 남의 작품 id로 작품 링크 → 400 `선택한 작품을 다시 확인해 주세요.`.
- canLinks 없는 계정(티켓 전용 등): `/links*` 화면 `권한이 없어요` / `이 화면을 열 권한이 계정에 없습니다…` (SH/components/RequireAdmin.tsx:24-37); API 403. `/links/requests`는 scope 가드가 없어 화면은 뜨고 목록 API 403 → `요청 목록을 불러오지 못했습니다.` (ArtworkRequests.tsx:229).
- 비로그인: `/links…` → `/links/login?next=…` (RequireAdmin.tsx:16-18); API 401 `{"error":"로그인이 만료됐어요. 다시 로그인해 주세요."}` (SecurityConfig.java:116-120).
- 수신자 API는 익명이지만 artwork-requests·SSE·이미지는 패스키 grant 필요(403/404).

#### LINK-23 링크 콘솔 기타
- 발급 탭 "이 링크" 카드: 콘텐츠 대상이면 `/links/contents/{id}/edit` 링크, URL 대상이면 `a[target=_blank]` (LinkAdmin.tsx:318-323). InfoTip "패스키는 사람(이메일)에 귀속…"은 실제 구현(holder는 이메일과 무관, 클레임한 사람)과 표현이 다름 — 문구 검증 시 참고.
- 상단 `작품 요청` 버튼 → `/links/requests?linkId=:id`, 인박스의 `전달 링크` 필터가 미리 선택됨(옵션에 없으면 `선택한 항목`, ArtworkRequests.tsx:303).

---

### CONT — 콘텐츠·이미지·가져오기

#### CONT-01 콘텐츠 목록 / 삭제
- 라우트 `/links/contents`. h2 `콘텐츠 관리` + count, `새 콘텐츠 만들기`(→/links/contents/new), 안내 `내 계정에 저장한 콘텐츠입니다…` (FE/components/ContentList.tsx:28-40). 빈 상태 `아직 저장한 콘텐츠가 없어요.` + `첫 콘텐츠 만들기`.
- 목록 `ul.entity-list li.openable[tabIndex=0]` 클릭/Enter → `/links/contents/:id/edit`; 메타 `웹페이지`/`PDF`(+파일명)/`직접 작성`, `연결된 링크 N개`, 수정 시각; 버튼 `삭제` (49-67).
- 삭제: **`window.confirm('“제목” 콘텐츠를 삭제할까요?')` 네이티브 다이얼로그** (ContentList.tsx:22) → Playwright `page.once('dialog', d=>d.accept())`. API `DELETE /api/contents/{id}` (ContentController.java:172-185): 링크가 사용 중 → 409 `이 콘텐츠를 쓰고 있는 링크가 N개 있어요. 링크의 대상을 먼저 바꿔 주세요.` (스냅샷이 이 콘텐츠 작품을 참조하는 링크 포함, ContentRepository.java:91-96); 작품 요청 이력 있음 → 409 `수신자 요청 이력이 있는 작품의 원본 콘텐츠는 삭제할 수 없어요.`. 오류는 `p.error-text[role=alert]`.
- API: `GET /api/contents` (ContentController.java:68-73) – 소유자 것, SELECTION 제외.

#### CONT-02 새 콘텐츠 — 시작 방법 선택
- `/links/contents/new` (source 없음): FormHead `새 콘텐츠 만들기`, 카드 `a.content-source-card` 3개: `직접 작성`(`?source=manual`, `작성 시작`), `웹페이지에서 가져오기`(`?source=url`, `URL 입력`), `PDF에서 가져오기`(`?source=pdf`, `파일 선택`) (FE/components/ContentCreate.tsx:154-176).

#### CONT-03 직접 작성 / 편집기
- 라우트 `/links/contents/new?source=manual` (FormHead `직접 작성`, 버튼 `콘텐츠 저장`) 또는 `/links/contents/:id/edit` (FormHead=제목, 버튼 `저장`) (ContentCreate.tsx:216-224). 진행 `저장 중…`.
- 필드(직접 작성 콘텐츠만): `input#content-title[maxLength=100]` `전시 제목`, `textarea#content-intro[maxLength=2000]` `소개글`, `select#content-columns` `1열`/`2열` (242-263). 작품 목록 h3 `작품 N점` + `작품 추가`(상단 btn-tiny) / `+ 작품 추가`(하단) (265-270,369-370). 작품 카드 `div.artwork-editor[data-artwork-index=i]`, 펼침 `button.artwork-summary[aria-expanded][aria-controls=artwork-fields-i]` (`작품 i+1 · 제목`, `편집`/`접기`), 삭제 `button.btn-delete[title="작품 삭제"]`(1개뿐이면 disabled) (271-289). 필드 id: `art-image-i`(이미지 주소), `art-upload-i`(파일), `art-artist-i`, `art-title-i`, `art-year-i`, `art-medium-i`, `art-width-i`(가로), `art-height-i`(세로), `art-depth-i`(폭), `art-unit-i`(cm/inch), `art-desc-i`, 가격 `art-price-i-*` (291-365).
- 미리보기 `div.content-preview` `PREVIEW · 1열|2열`, `div.artwork-grid.artwork-grid-{1|2}` (373-394).
- 저장: 제목 비면 `제목 없는 콘텐츠`로 저장 (101); 신규 저장 후 `/links/contents/:id/edit`로 replace; notice `저장했어요. 링크를 만들 때 이 콘텐츠를 고를 수 있습니다.` (104-105).
- API: `POST /api/contents` 201 / `PUT /api/contents/{id}` / `GET /api/contents/{id}` (ContentController.java:75-100,153-170). 
- 서버 규칙: 제목 필수·200자 (187-194); 본문 null 400 `내용을 입력해 주세요.`, JSON 512,000자 초과 400 `콘텐츠가 너무 큽니다.` (33,197-204); sourceType ∈ MANUAL/URL/PDF (225-231), sourceRef 500자·URL형식 (233-241, ContentSource.java:9-16 → 400 `원본 웹페이지 주소를 확인해 주세요.`); 작품 200개 초과 400 `작품은 콘텐츠당 200개까지…`, 필드 길이 초과 400 `작품 정보가 너무 길어요…`, 잘못된 saleStatus 400 (ArtworkFields.java:23-48); 이미지 값은 http(s) URL 또는 `/api/content-images/{uuid}` 아니면 400 `이미지 주소는 HTTP(S) URL 또는 업로드한 이미지여야 합니다.`, 남의 업로드 이미지 참조 → 404 `이미지를 찾을 수 없어요.` (ContentImageService.java:94-118); SELECTION 콘텐츠 PUT → 409 (159-161). 저장 시 `artwork` 행 재동기화(ArtworkRepository.replace).
- 엣지: **저장 버튼은 `<form>` 밖** → 가격 금액 `required`/`pattern` 등 HTML 검증이 동작하지 않음, 잘못된 값은 서버 400 `가격·통화와 환율·기준일을 확인해 주세요.`로만 걸림 (ContentCreate.tsx:220; ArtworkPrice.java:67-98). URL/PDF로 가져온 콘텐츠는 전시 제목/소개/열 편집 UI가 숨겨짐(`!importedContent`, 242) → 제목 변경 불가. URL 콘텐츠는 `input#content-source-url[maxLength=500]` `원본 웹페이지 주소` 표시, 비우고 저장하면 400 (233-238).

#### CONT-04 가격 표시 필드
- `ArtworkPriceFields`(FE/components/ArtworkPriceFields.tsx:8-48): `select#{id}-mode` `가격 표시` 옵션 `amount`=`금액 표시`, `inquiry`=`가격 문의`, `hidden`=`미표기`; 금액 `input#{id}-amount` pattern `[0-9]{1,16}(\.[0-9]{1,2})?`; 통화 `select#{id}-currency` USD/EUR/KRW/GBP/JPY/CHF/CNY/HKD/SGD/AUD/CAD; 비KRW면 환율 `#{id}-rate`·기준일 `#{id}-date`(둘 다 또는 둘 다 없음); 문의 문구 `#{id}-note[maxLength=300]`.
- 표시: `USD 5,000` + `약 ₩… · 날짜 기준`(BigInt 반올림), 문의면 문구 또는 `가격 문의` (FE/artworkPrice.ts:31-48; ArtworkPrice.tsx:3-9).
- 서버 규칙: mode/통화 화이트리스트, note 300자, 금액 16자리.2, 환율 12자리.6 양수, 환율·기준일 짝 (ArtworkPrice.java:67-98).

#### CONT-05 작품 이미지 업로드
- UI: `input#art-upload-i[type=file][accept="image/jpeg,image/png"]` 라벨 `또는 이미지 파일 업로드`; FE 사전검사(MIME·10MB) 실패 → `이미지는 10MB 이하의 JPEG 또는 PNG 파일을 선택해 주세요.`; 진행 `이미지를 업로드하는 중…`; 성공 notice `이미지를 업로드했어요. 콘텐츠를 저장하면 작품에 반영됩니다.` (ContentCreate.tsx:137-152,297-308). 업로드만 하고 저장 안 하면 반영 안 됨.
- API: `POST /api/contents/images` multipart `file` 201 `{id,url:"/api/content-images/{uuid}",name,size}` (ContentImageController.java:18-23; ContentImageService.java:52-91).
- 서버 규칙: 비었거나 10MB 초과 400; ImageIO로 실제 포맷 판별(jpeg/png만, 확장자·MIME 무관) 아니면 400 `이미지를 읽을 수 없어요. 10MB 이하의 JPEG 또는 PNG 파일을 선택해 주세요.`; 2,400만 화소 초과 400 `이미지 해상도는 2,400만 화소 이하로 줄여 주세요.`; 재인코딩으로 메타데이터 제거; 파일명 255자 절단 (ContentImageService.java:30,52-90). Spring multipart 상한 100MB (application.yml:17-19) → 초과 413.
- 정리: 미참조 업로드 24시간 후 매시간 삭제 (ContentImageService.java:182-194; ContentImageMaintenance) — 스테이지에서 검증 어려움(스킵).
- 테스트 자료: 작은 PNG, PNG로 위장한 GIF/텍스트(400), 5000×5000 PNG(2500만 화소 → 400).

#### CONT-06 비공개 이미지 제공
- `GET /api/content-images/{uuid}` (ContentImageController.java:24-30): 소유 관리자 세션 → 200; 그 외에는 세션 grant 필요 – grant는 패스키 열람 성공 시 수신자별 30분, 대상 콘텐츠가 그 이미지를 참조(`content_image_ref`)하고 수신자 비폐기·링크 비만료·링크 대상 불변이어야 함; 아니면 404 `이미지를 찾을 수 없어요.` (ContentImageService.java:121-180). 헤더 `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Content-Disposition: inline`.
- 테스트: (a) 익명 새 context에서 이미지 URL 직접 GET → 404; (b) 수신자 패스키 열람 후 같은 context → 200; (c) 관리자 컨텍스트에서 수신자 비활성화 → 수신자 context 재요청 404; (d) org2 관리자 세션 → 404; (e) 다른 링크/콘텐츠의 grant로 이 이미지 → 404. 30분 만료는 실시간 대기 필요(스킵 또는 장시간 플로우).

#### CONT-07 웹페이지(URL)에서 가져오기
- 라우트 `/links/contents/new?source=url`: FormHead `웹페이지에서 가져오기`, `input#import-url[type=url]` 라벨 `공개 웹페이지 URL`, 버튼 `작품 정보 가져오기`/`작품을 분석하는 중…`, `취소`(→/links/contents/new) (ContentCreate.tsx:178-213). 성공 → 즉시 저장되고 `/links/contents/:id/edit`로 이동, notice `N개 작품을 내 콘텐츠에 저장했어요…`, 경고 `div.import-warnings` `가져오기 결과 확인` (119-131,228-231).
- API: `POST /api/contents/import/url {url}` (ContentController.java:135-151) → `ContentImportService.fromUrl` (ContentImportService.java:75-82) → 결과를 새 콘텐츠로 저장(sourceType URL).
- 서버 규칙: http/https·host 필수·userinfo 금지 아니면 400 `http 또는 https 웹 주소를 입력해 주세요.` (246-256); 내부/사설/루프백/링크로컬/멀티캐스트 IP → 400 `공개 웹페이지만 가져올 수 있어요.`, 해석 불가 400 `웹 주소를 찾을 수 없어요.` (268-290); 리다이렉트 3회 초과 400, 매 hop 재검사 (162-180); 본문 8MB 초과 413 `웹페이지가 너무 큽니다.`, 전체 30초/헤더 15초 데드라인 504 `웹페이지가 제때 응답하지 않았어요.`, 연결 실패 502 (42,49-50,186-212); 작품 인식 실패 422 `이 페이지에서 작품을 구분하지 못했어요. 직접 작성하거나 PDF를 사용해 주세요.` (113-116); 최대 60점.
- 스테이지 위험: 스테이지 서버가 실제 외부로 fetch함. 성공 경로는 작품 구조(Artlogic/JSON-LD/카드)를 가진 공개 페이지가 필요 → 안정적인 공개 픽스처가 없으면 스킵. 부정 케이스(`http://127.0.0.1/`, `http://10.0.0.1/`, `ftp://…`, `https://user@host/`)는 안전하게 테스트 가능.

#### CONT-08 PDF에서 가져오기
- 라우트 `?source=pdf`: `input#import-pdf[type=file][accept="application/pdf,.pdf"]` 라벨 `작품 목록 PDF`(InfoTip `100MB 이하의 텍스트 PDF…`) (ContentCreate.tsx:196-203). FE 100MB 사전검사 `PDF는 100MB 이하로 줄여서 다시 올려 주세요.`, 401 → `로그인이 만료됐어요…`, 413 → `파일 업로드 용량을 초과했어요…` (FE/api.ts:120-132).
- API: `POST /api/contents/import/pdf` multipart `file` (ContentController.java:141-145) → `fromPdf` (ContentImportService.java:122-159).
- 서버 규칙: 파일 없음 400 `PDF 파일을 선택해 주세요.`; 100MB 초과 413; 파일명이 `.pdf`로 끝나지 않으면 400 `PDF 파일만 가져올 수 있어요.`(내용이 아닌 **이름** 검사); 텍스트 없음(스캔본) 422 `이 PDF에서 텍스트를 읽을 수 없습니다…`; 작품 0건 422 `PDF에서 작품 단위를 구분하지 못했어요.`; 깨진 PDF 422 `PDF를 읽지 못했어요.`; 60점 초과 시 경고 추가. 제목=파일명(확장자 제거, `_`→공백), 이미지 없음, 경고 3종 고정 (138-152).
- 파서(PdfArtworkParser / docs/pdf-import.md): `Artist:`/`Title:`/`Medium:`/`Dimensions:`/`Price:`(및 한국어 라벨) 양식, `작가 / 제목 / 연도 / 재료 / 규격` 줄 캡션, `이름(b. YYYY)` 약력 연결. 규격은 세로×가로×깊이로 해석, mm→cm.
- 테스트 자료: 라벨 양식으로 생성한 1~2쪽 텍스트 PDF(성공), 이미지만 있는 PDF(422), `.txt`를 `x.pdf`로 이름 변경(422 `PDF를 읽지 못했어요.`), 정상 PDF를 `x.PDF`(허용, 대소문자 무시). 회귀 자료: `src/test/resources/catalogues`.
- 주의: 가져오기 성공 시 **즉시 DB에 콘텐츠 생성** → 정리 필요.

#### CONT-09 SELECTION(작품 선택 링크) 스냅샷 콘텐츠
- LINK-04로 생성. 콘텐츠 목록·링크 대상 선택지에 나타나지 않음 (ContentRepository.java:37-38); 편집기 GET은 되지만 저장 409; 작품 상세는 읽을 때 원본 `artwork` 행의 현재 값으로 덮어씀(이미지 제외) (ArtworkStatusService.java:29-58) → 원본 편집이 이미 보낸 링크에도 반영(가격·제목 등), 이미지는 스냅샷 유지.

#### CONT-10 (참고) 전체 작품 목록 `/admin/artworks` — owner 전용
- 링크 도구 메뉴 밖(관리자 콘솔)이지만 작품 요청/판매 상태와 맞물림. 검색 `#artwork-search`(placeholder `작품명, 작가, 콘텐츠, 등록 계정`), `select#artwork-status`(전체/미판매/대기/판매 완료), `검색`/`전체 목록`/`새로고침`; 행 판매상태 `select[aria-label="{제목} 판매 상태"]` 변경 시 `window.confirm('“제목”의 상태를 …로 변경할까요? …')`; 작품 버튼 `aria-label="{제목} 수정"` → `dialog.admin-artwork-editor` `작품 수정` (`#edit-artwork-title` 등, `취소`/`저장`) (FE/components/AdminArtworkList.tsx:22,65-132; AdminArtworkEditor.tsx:8-68).
- API: `GET /api/admin/artworks?search&status&page&pageSize(≤100)` (AdminArtworkController.java:48-71), `PATCH /api/admin/artworks/{id}` (33-38), `PATCH /api/admin/artworks/{id}/status {saleStatus: null|"hold"|"sold"}` (40-46), `GET /api/admin/artworks/images/{id}` (73-79). HELD/판매 완료 요청이 있으면 상태 변경 409 `수신자 요청 목록에서 홀딩 해제 또는 판매·취소 처리를 먼저 진행해 주세요.`; hold/sold로 바꾸면 PENDING·구매의사 요청을 `관리자 작품 상태 변경`으로 종료 (ArtworkRequestService.java:315-331). 다른 계정 작품도 보이므로 **실데이터 변경 위험** → [E2E] 작품만.

---

### ART — 작품 요청 (수신자 반응 ↔ 관리자 인박스)

#### ART-01 수신자 작품 반응
- 액터: 패스키로 콘텐츠 링크를 연 수신자(같은 세션). 표시 조건: 작품이 `content_artwork`로 연결(`saleStatusLinked==='true'` && `artworkId`) (ContentView.tsx:38) — 직접 작성/가져온 콘텐츠와 작품 선택 링크 모두 저장 시 연결됨 (ArtworkRepository.replace / linkSnapshot).
- UI 블록 `div.artwork-request[aria-label="작품 요청"]` (FE/components/ArtworkRequests.tsx:117-172): 상태 `p.request-status`(`작품에 대한 의사를 전달해 주세요.` 또는 요약 `관심 있음 · 홀딩 승인 대기 · …`), `홀딩 기한:`, `최근 처리:`, `ul.request-notices`(관리자 사유). 버튼(`div.request-buttons`): `관심 있음`↔`관심 해제`; `홀딩 요청` 또는(대기·확정 시) `홀딩 취소`(**window.confirm** `홀딩을 취소할까요? 확정된 홀딩은 즉시 해제됩니다.`); `구매 의사 전달`(btn-primary) 또는 `구매 의사 철회` → 확인 영역 `구매 의사를 철회할까요?` + (홀딩 중) 체크 `홀딩도 함께 취소` + `돌아가기`/`철회 확인`; 판매 후 `판매 취소 요청` → `textarea[required][maxLength=1000]` `취소 요청 사유` + `취소 요청 전달`. 거절 상태에서 `홀딩 요청`/`판매 취소 요청` 클릭 → 모달 `div.modal[role=alertdialog]` `홀딩 요청이 거절된 상태예요`/`판매 취소 요청이 거절된 상태예요`, `문의 내용` textarea, `담당자에게 문의`/`닫기`. 성공 notice `{라벨} 처리되었습니다.` 또는 문의 시 `담당자에게 문의를 보냈어요…`. 하단 고지 `홀딩은 관리자 승인 후 확정됩니다. 구매 의사 전달은 결제나 판매 확정이 아닙니다.`
- 버튼 비활성: 판매 완료 또는 타인 홀딩(`sale=hold`이고 내 홀딩 아님)이면 `홀딩 요청`·`구매 의사 전달` disabled (110,129-132).
- API: `GET /api/links/s/{code}/artwork-requests` (15초 폴링, ArtworkRequests.tsx:65-79), `POST /api/links/s/{code}/artwork-requests/{artworkId} {action, version, key, reason?, releaseHold?}` (ArtworkRequestController.java:19-27). 둘 다 패스키 grant 필요, 없으면 403 `패스키로 링크를 다시 열어 주세요.` (ArtworkRequestService.java:51-56,365) → FE `인증이 만료되었거나 권한이 없습니다…` (ArtworkRequests.tsx:53).
- 서버 규칙(ArtworkRequestService.apply, 107-219): 수신자 허용 액션 `INTEREST, UNINTEREST, REQUEST_HOLD, CANCEL_HOLD, PURCHASE, WITHDRAW, REQUEST_CANCEL, INQUIRE` (122-124); `key` 정규식 `[A-Za-z0-9-]{16,80}`, reason ≤1000 (108-109); 같은 key 재전송 = 멱등, 다른 본문 409 `이미 사용한 요청 식별자입니다.` (111-117); version 불일치 409 (120); 판매 확정 후엔 취소요청/문의만 (130-131); `REQUEST_HOLD`: 거절 상태 409, 판매/홀딩 중이거나 이미 PENDING 409 (135-139); `PURCHASE`: 판매됨/타인 홀딩 409 (144-147); `WITHDRAW` 없으면 409, `releaseHold`로 홀딩 동시 해제 (148-154); `REQUEST_CANCEL`/`INQUIRE` 사유 필수 (179-197); 변화 없는 반복은 no-op, 처음 생성이 no-op이면 행 삭제 (209-212, 97-98). 수신자 액션은 처리 상태를 `UNREAD`로 되돌림 (340-354). 해당 링크 콘텐츠에 연결되지 않은 artworkId → 403 (87).
- **FE 결함 후보**: `send()`가 `body.detail || body.message`만 읽는데 서버는 `{error}`를 반환 (ArtworkRequests.tsx:55 vs ApiErrors.java:17-20) → 409는 항상 `상태가 변경되었거나 지금 처리할 수 없는 요청입니다…`, 400은 `요청을 처리하지 못했습니다. 입력 내용을 확인해 주세요.`로 표시. 서버 원문 기대 금지.
- 메일/알림 없음(docs/recipient-artwork-actions.md:47 및 코드). 결제 없음.

#### ART-02 작품 요청 관리 — 목록·필터·집계
- 라우트 `/links/requests[?filter&linkId&artworkId&processing&owner&from&to&sort&withdrawals]`. h2 `작품 요청 관리` + count, 안내문 (ArtworkRequests.tsx:274-280).
- 집계 버튼 `div.request-counts[aria-label="요청 상태 요약"] button.request-count[aria-pressed]` 키 `active|interested|pending|held|purchase|withdrawn|sold|cancel|inquiry` 라벨 `전체 반응/관심/홀딩 요청/홀딩 확정/구매의사/현재 반응 없음/판매 완료/판매 취소 요청/재요청 문의` + `N건` + 비율% (178,281-287).
- 필터(`div.admin-artwork-filters`): `요청 상태` select(+`전체 기록`), 검색 `input[type=search][placeholder="작품명 또는 이메일"][maxLength=200]`, `처리 상태`(미확인/확인/상담 중/처리 완료), `전달 링크`, `작품`, owner만 `발신 계정`, `접수 시작일 (한국 시간)`/`접수 종료일 (한국 시간)` date, `정렬`(`접수 빠른 순`/`구매의사 철회 많은 순`), 체크 `구매의사 철회 이력 있음`, `필터 초기화`, `새로고침` (293-317). 필터는 URL 쿼리에 반영.
- 표 `table.admin-artwork-table` 헤더 `작품 / 수신자|현재 상태|접수 / 처리 상태|처리`; 행 단축 `이 작품 요청 모아보기`, `이 링크 반응`, 링크 `{제목} · #{id}`(→/links/:id); 빈 `조건에 맞는 요청이 없습니다.`; 페이지 30건 `nav[aria-label="요청 페이지"]` `이전`/`다음` (320-346).
- API: `GET /api/links/artwork-requests?filter&page&search&linkId&artworkId&processing&owner&from&to&withdrawals&sort` (ArtworkRequestController.java:28-37; ArtworkRequestInbox.java:71-125). 잘못된 filter/sort/processing, search>200, from>to, page<0|>100000 → 400 `검색 또는 처리 내용을 확인해 주세요.`. 날짜는 한국 시간 기준 (88-89). 필터 옵션 각 최대 500.
- 집계 규칙: 상태는 `inquiry > cancel > sold > purchase > held > pending > interested > withdrawn` 우선 하나 (31-33); `active` = interested+pending+held+purchase.

#### ART-03 관리자 처리 액션
- 버튼(행 `처리` 열, ArtworkRequests.tsx:331-341): PENDING → `승인`/`거절`; HELD → `기한 연장`/`홀딩 해제`; 구매의사&미판매 → `판매 확정`; 취소요청 → `판매 취소 승인`/`판매 취소 거절`; 재요청 차단 상태 → `재요청 허용`; 문의 중 → `문의 거절`.
- 패널 `div.request-panel` h3 `{작품} · {액션 라벨}`: 승인 `홀딩 종료 시각 (현재 기기 시간대)` datetime-local required; 연장 `새 홀딩 종료 시각…`(min=현재 종료) + `+1일`/`+3일`/`+7일`; 사유 select(프리셋, `직접 입력`) + textarea(`사유 직접 입력`/`추가 설명 (선택)`/`처리 사유`, maxLength 900); 필수 사유 액션 REJECT/CANCEL_SALE/KEEP_SALE/DECLINE_RETRY; 수신자 공개 안내 `사유는 수신자 화면에 그대로 표시됩니다…`; 버튼 `처리 확인`/`닫기` (348-379, 프리셋 27-38).
- API: `POST /api/links/artwork-requests/{id} {action, version, key, reason, holdUntil?}` (ArtworkRequestController.java:55-59) – `inbox.check` 소유 범위 밖이면 404.
- 서버 규칙(ArtworkRequestService.java:155-206): APPROVE는 PENDING & 미판매만, 미래 holdUntil 필수(400 `미래의 홀딩 종료 시각을 입력해 주세요.`), 작품 `hold`로, 다른 PENDING을 CLOSED(`다른 분께 홀딩이 확정되어 요청이 종료되었어요.`); EXTEND는 HELD & 현재보다 늦게; REJECT 사유 필수; SELL은 구매의사 필요, 작품 `sold`, 다른 PENDING·구매의사 종료; CANCEL_SALE은 작품 미판매로(환불 별도); KEEP_SALE → cancelRejected; ALLOW_RETRY/DECLINE_RETRY. 수신자 화면 notices 문구 매핑 (266-284).
- 테스트: 두 수신자 context(A,B)로 같은 작품 홀딩 요청 → A 승인 → B 화면 `홀딩 요청` 비활성 + `요청 종료` + 사유. 수신자 화면 상태는 15초 폴링/5초 SSE 반영 대기 필요.

#### ART-04 담당 / 메모
- `담당 / 메모` → 패널: `처리 상태` select, `담당자`(maxLength 200), `내부 메모`(textarea 2000), 안내 `담당자와 메모는 수신자에게 공개되지 않습니다…` (ArtworkRequests.tsx:362-366).
- API: `POST /api/links/artwork-requests/{id}/work {workVersion, processingState, assignee, internalNote}` 204 (ArtworkRequestController.java:51-54; ArtworkRequestInbox.java:147-166): 상태 화이트리스트, 길이 초과 400; workVersion 불일치 409 → FE `요청이 변경되었습니다. 최신 내용을 확인한 뒤 다시 저장해 주세요.`; 수신자 새 반응이 오면 UNREAD + work_version 증가 → 열린 패널 저장 시 409 (ArtworkRequestService.java:347-353).

#### ART-05 이력 패널
- `이력` → `div.request-panel` h3 `{작품} · {이메일} 이력`, `이력 닫기`, `수신자 구매의사 표시 N회 · 철회 M회`, `ol.request-history`, 페이지 `이전 이력`/`다음 이력`(50건), `이 요청의 관리자 처리 기록` + `이전 기록`/`다음 기록` (ArtworkRequests.tsx:380-401).
- API: `GET …/{id}/recipient-history?page` (동일 recipient_id 또는 동일 holder_id로 연결, ArtworkRequestInbox.java:67-70,126-146), `GET …/{id}/work-history?page` (171-177). `GET …/{id}/history`(최근 200, ArtworkRequestController.java:38-42)는 UI 미사용.

#### ART-06 홀딩 자동 만료
- 30초 주기 작업, 배치 200건: HELD & holdUntil 경과 → EXPIRED, 작품 hold 해제, 사유 `홀딩 기한 만료` → 수신자 문구 `홀딩 기한이 지나 자동으로 해제되었어요.` (ArtworkHoldExpiry.java:13-19; ArtworkRequestService.java:305-313,266-270). 다른 액션 처리 시에도 즉시 만료 적용 (118).
- 테스트: 승인 시 종료시각을 2분 뒤로 → 약 2.5분 대기 후 인박스 `홀딩 확정` 사라짐, 수신자 화면 `홀딩 만료`.

#### ART-07 인박스 권한 범위
- `scope()`: AdminPrincipal이고 (owner 또는 canLinks) 아니면 403; owner는 전체 계정, 그 외는 `owner_sub` = 자기 계정 (ArtworkRequestInbox.java:55-60). Google 사용자는 SecurityConfig에서 이미 403.
- 테스트: org의 수신자 반응은 org2 인박스에 없음; org2가 org 요청 id로 `POST /api/links/artwork-requests/{id}` → 404; owner 계정은 `발신 계정` 필터 + 행에 `발신 계정:` 표시 (ArtworkRequests.tsx:300,328).

---

### 9. 결함 후보 / 코드-문구 불일치 (테스트 기대값 설정 시 주의)
1. `createLink` 오류 메시지 소실 → `Failed to create link` (FE/api.ts:30). 링크 제목 입력에 maxLength 없음(LinkCreate.tsx:163) vs 서버 50자.
2. 작품 선택(SELECTION) 링크의 설정 저장이 `select#settings-content[required]` 때문에 막힘 (LinkAdmin.tsx:457-465, ContentRepository.java:38).
3. 작품 요청 오류에서 서버 사유 미표시 (ArtworkRequests.tsx:55 vs ApiErrors.java:17-20).
4. 수신자 중복 발급 무제한(서버 유일 제약 없음, 콘솔 BulkImport 사전검사 없음) — LinkCreate textarea만 중복 차단.
5. 서버 이메일 검증이 클라이언트보다 느슨(`a@b` 허용, LinkService.java:160-164).
6. 콘텐츠 저장이 form 밖이라 가격 HTML 검증 미적용 (ContentCreate.tsx:220).
7. 가져온 콘텐츠는 제목/소개 편집 불가 (ContentCreate.tsx:242).
8. `/links/requests` 프런트 가드에 scope 없음 (App.tsx:92).
9. 폐기·만료 주소도 GET 시 `INITIAL_OPEN` 기록 (LinkController.java:358).
10. 콘텐츠 grant/SSE가 열람 한도 소진을 검사하지 않음 (ContentImageService.java:153-154).
11. 링크 삭제 확인 타이핑은 제목이 있을 때만 (LinkAdmin.tsx:540).
12. "패스키는 사람(이메일)에 귀속" 안내(LinkAdmin.tsx:315)와 실제(클레임한 holder, 이메일 미검증) 표현 차이.

### 10. 스테이지에서 어렵거나 위험한 항목과 시뮬레이션
| 항목 | 위험/난점 | 방법 |
|---|---|---|
| 패스키 등록/인증 | 실기기 불가 | CDP virtual authenticator(ctap2/internal/RK/UV). 기기 변경 = 새 context+새 인증기. 취소 = `WebAuthn.setUserVerified`(false) 또는 `removeVirtualAuthenticator` |
| 메일 | 실주소 발송 | `taijun+tag@localhost.localdomain`만, `waitMail`; 한 명 발급은 체크박스 기본 ON 주의 |
| 시도 제한 429 | 코드 15분 잠김, 인메모리 | 전용 수신자 코드 사용; 재배포 시 초기화 |
| 만료/홀딩 만료 | 시간 경과 | 1~2분 뒤 시각 설정 후 대기, 또는 과거 시각 PUT(허용) |
| 의례 TTL 120초 | 대기 필요 | API로 `/options` 후 121초 뒤 `/finish` → 400 |
| 이미지 grant 30분·미참조 정리 24h | 장시간 | 스킵 또는 별도 장시간 플로우 |
| URL 가져오기 성공 | 스테이지가 외부 fetch, 픽스처 필요 | 부정 케이스만(사설 IP, 스킴) |
| `/admin/artworks` 상태 변경 | 전 계정 실작품 영향 | `[E2E]` 작품만, owner 계정 |
| 동시 클레임 409 | 경합 타이밍 | 두 context에서 `/options` 후 `/finish` 순차 호출(API) – 두 번째가 409 |
| 클립보드 복사 | 권한 | `context.grantPermissions(['clipboard-read','clipboard-write'])` |
| 네이티브 confirm | 콘텐츠 삭제·홀딩 취소·작품상태 변경 | `page.once('dialog', d => d.accept())` |
| 정리 | 실데이터 | 링크 삭제(제목 타이핑) → 콘텐츠 삭제; 작품요청 있는 원본 콘텐츠는 삭제 불가(409) → [E2E] 표식으로 남김 |

---

## 파트 C. 초대장(Invitations) — E2E 기능 인벤토리

대상 커밋: `669c849` (main, 2026-12-18). 근거는 모두 repo 내 파일:줄.
범위 밖: `ticket/controller/InviteController` + `ticket/service/InviteService`는 **입장권 소지자의 "일행 초대"**(invite quota/group) 기능이며 초대장과 무관 → 다른 담당이 다룸. 초대장 확정 게스트에게 입장권 발급은 `POST /api/links/invitations/{id}/tickets` (INV-12)로 여기서 다룬다.

### 0. 공통 사실 (테스터가 먼저 알아야 할 것)

#### 구성 파일
- FE 라우트: `frontend/apps/link/src/App.tsx:93-95` (`/links/invites`, `/links/invites/new`, `/links/invites/:inviteId/edit`, 모두 `RequireAdmin scope="canLinks"`), `App.tsx:105-106` (`/i/:code`, `/i/:slug/:code`, 공개).
- 헤더 메뉴: `frontend/shared/src/components/Header.tsx:16` → `['/links/invites', '초대 관리']`.
- FE 컴포넌트: `components/InviteAdmin.tsx`, `InviteEdit.tsx`, `AccessInvite.tsx`, `InvitationCard.tsx`, `invitationNotices.ts`, API는 `api.ts:174-285`.
- BE: `controller/InvitationController.java` (관리자), `controller/InvitationGuestController.java` (게스트), `service/InvitationService.java`, `service/InvitationPasskeyService.java`, `repository/Invitation{,Guest}Repository.java`, 마이그레이션 `V73__invitation_standalone.sql`, `V74__invitation_tickets.sql`.
- 백엔드 테스트(시나리오 참고용): `src/test/java/com/plink/InvitationTest.java` (127 작성·발송, 160 패스키 후 응답, 185 마감, 192 검증, 216 타 계정 격리, 231 자료, 277 세션 유지, 317 변경 메일, 378 입장권 발급, 437 입장권 권한, 449 선착순/대기, 490 메일 실패, 508 삭제).

#### 권한
- `/api/links/**` → `LINKS` scope 필요 (`config/SecurityConfig.java:111`). Google OIDC(tenancy) 사용자는 scope 무관 통과 (`SecurityConfig.java:62-67`).
- `/api/links/i/**` → permitAll (게스트) (`SecurityConfig.java:90`). CSRF는 켜져 있음(`SecurityConfig.java:143` 예외 목록에 없음) → 게스트 POST도 `mutate()`가 CSRF 토큰을 붙여야 함. Playwright에서 `fetch`로 직접 POST 시 XSRF 쿠키/헤더 필요.
- 입장권 발급만 추가로 `TICKETS` scope (`InvitationController.java:86-88`, 메시지 `입장권을 발급하려면 입장권 관리 권한이 필요해요.`, 403). FE는 `session.user.canTickets`로 패널을 가림 (`InviteAdmin.tsx:116-117,144`).

#### 소유권 격리
- 모든 관리자 엔드포인트는 `invitations.owned(id, owner)` → 타 계정 초대장은 **404 `초대장을 찾을 수 없어요.`** (`InvitationService.java:82-85`). 목록은 `owner_sub`로 필터 (`InvitationRepository.java:98-111`).
- 게스트 ID는 해당 초대장 소속이어야 함 → 아니면 404 `받는 분을 찾을 수 없어요.` (`InvitationService.java:347-350`).
- 자료(linkId)는 같은 owner의 보호 링크만 (`InvitationService.java:176-178`, 400 `함께 보낼 자료를 다시 골라 주세요.`).
- **주의(잠재 결함)**: 입장권 이벤트(`event_session`)에는 owner 컬럼이 없음 (`EventSessionRepository.java:75-87`) → `sessionId`로 시스템의 어떤 이벤트든 연결 가능 (`InvitationService.java:566-567`), 드롭다운은 `/api/admin/sessions` 전체 목록 (`TicketAdminController.java:113-120`, FE `api.ts:265`).

#### 주소 형식
- 게스트 주소: `{APP_BASE_URL}/i/{slug}/{code}` (로컬 관리자 계정, slug 있을 때) 또는 `{APP_BASE_URL}/i/{code}` (Google tenancy 등 slug 없음) — `service/LinkAddresses.java:57-63`. stage: `https://passlink-stage.ddak.app/i/<slug>/<code>`.
- slug 불일치 → GET info 404 (`LinkAddresses.java:66-69`, `InvitationGuestController.java:47`). slug 없이 `/i/{code}`로 열면 FE가 `data.path`로 `replace` 리다이렉트 (`AccessInvite.tsx:41`).
  - 주의: passkey/rsvp POST(`InvitationGuestController.java:66-80`)는 slug를 검사하지 않음(code만 사용).
- code: `linkService.generateShortCode()` 중복 재시도 (`InvitationService.java:302-303`), DB `short_code VARCHAR(32) UNIQUE` (V73).

#### 메일 (stage: 로컬 SMTP → `/var/mail/taijun`)
- 발송기: `ticket/service/MailEmailSender.java:32-57` — `SimpleMailMessage`, From=`plink.ticket.mail-from` (기본 `no-reply@passlink.local`). 동기 발송, 실패는 false 반환(예외 미전파: `InvitationService.java:772-779`).
- **grep 주의**: 한글 Subject는 RFC 2047(`=?UTF-8?B?...?=`)로, 본문은 base64/QP로 인코딩되어 mbox에 들어감 → `grep '초대장이 도착했어요' /var/mail/taijun`은 0건이 정상. Python `mailbox.mbox` + `email.header.decode_header` / `get_payload(decode=True)`로 디코드해서 매칭할 것. 대안: 앱 로그 `Sent "<subject>" to <addr>` (`MailEmailSender.java:54`).
- 수신 주소: `taijun+<tag>@localhost.localdomain` 사용 (가드: 게스트 이메일 검증은 `@` 1개, 공백 없음, ≤255 — `InvitationService.java:294-299`; `+` 허용, 소문자화됨).
- 시간 포맷: `yyyy년 M월 d일 (E) HH:mm`, venue zone(Asia/Seoul) (`ticket/config/TicketProperties.java:101-104`).

| 메일 | Subject (정확히) | 본문 핵심/링크 | 코드 |
|---|---|---|---|
| 초대장 발송/재발송 | `[{eventTitle}] 초대장이 도착했어요` | 1행 `[{eventTitle}]에 초대합니다.`, `일시:`/`진행 시간:`/`장소:`/`지도: https://map.naver.com/p/search/{place URL-encoded, 공백 %20}`/`요금:`/`참가 방식: 선착순|추첨`/`정원: N명`, 안내 문구, `안내 사항` 목록, `아래 주소를 휴대폰에서 열고 본인 확인을 마치면 참석 여부를 알려 주실 수 있어요.` (+자료 있으면 ` 함께 보내 드린 자료도 그 화면에서 볼 수 있어요.`), `응답 마감: …`, **게스트 URL 단독 줄**, `이 주소는 회원님에게만 발급된 것이라 다른 사람에게 전달해도 열리지 않습니다.`, `문의: …` | `InvitationService.java:726-758` |
| 대기→확정 | `[{eventTitle}] 참석이 확정됐어요` | `기다려 주셔서 감사해요. 자리가 나서 [{eventTitle}] 참석이 확정됐어요.` … `참석이 어려워지셨다면 아래 주소를 열어 불참으로 바꿔 주세요. 다음 대기자에게 자리가 넘어가요.` + 게스트 URL | `InvitationService.java:679-693, 760-769` |
| 변경 알림 | `[{eventTitle}] 초대장 내용이 바뀌었어요` | `[{eventTitle}] 초대장에서 아래 내용이 바뀌었어요.` + `- {라벨}: {이전|없음} → {이후|없음}` 줄들 + `바뀐 초대장 전체는 아래 주소에서 볼 수 있어요.`(마감 전이면 ` 참석 여부가 달라졌다면 같은 화면에서 바꿔 주세요.`) + 게스트 URL | `InvitationService.java:225-278` |
| 입장권 발급(INV-12) | `[{ticket event name}] 입장권이 발급되었어요` | `아래 링크를 휴대폰에서 열고 본인 확인을 마치면 입장권이 활성화됩니다.` + `{APP_BASE_URL}/tickets/{sessionId}/{token}` + `이 링크는 72시간 안에 등록해야 하며, 먼저 등록한 기기에만 묶입니다.` | `ticket/service/TicketService.java:112, 190-193, 223-226`; TTL 기본 72h `TicketProperties.java:14` |

변경 알림의 eventTitle은 **변경 후** 제목. 변경 라벨: `행사 이름`, `일시`, `진행 시간`, `장소`, `요금`, `참가 방식`, `정원`(`N명`), `응답 마감`, `문의`, 자료(`함께 보내 드린 자료: 빠졌어요` / `…: {title} 추가` / `…: A → B`), `안내 문구: 빠졌어요` 또는 `안내 문구가 바뀌었어요:\n  …`, `안내 사항: 빠졌어요` 또는 `안내 사항이 바뀌었어요:\n  …` (`InvitationService.java:225-252`).

#### 패스키 (게스트 본인 확인)
- 게스트는 링크 수신자와 같은 holder/패스키 체계를 사용 (`InvitationPasskeyService.java`). UV REQUIRED, 등록 시 residentKey REQUIRED, **platformOnly=false** (`InvitationPasskeyService.java:118`, `ticket/service/PasskeyClaim.java:70-72`) → 초대장은 모바일 전용 정책 미적용. `MobileGateInterceptor`는 `/api/tickets/**`에만 걸림 (`ticket/config/TicketWebConfig.java:16`) → `TICKET_MOBILE_ONLY=ADVISE`는 INV-12의 "입장권 받기" 이후 화면에만 영향.
- Playwright(Chrome): CDP `WebAuthn.enable` + `WebAuthn.addVirtualAuthenticator({protocol:'ctap2', transport:'internal', hasResidentKey:true, hasUserVerification:true, isUserVerified:true})`. 같은 virtual authenticator(같은 context)에서 재방문해야 "기존 패스키" 경로 재현 가능. 다른 사람 시나리오는 별도 context + 별도 authenticator.
- 세션 grant: 패스키 성공 시 세션 속성 `plink.invitation.opened`에 guestId 추가 (`InvitationService.java:437-445`). 같은 브라우저 세션에서 페이지 재방문 시 패스키 없이 초대장 바로 표시 (`InvitationGuestController.java:60-61`, `AccessInvite.tsx:40`). 새 context(쿠키 없음)면 다시 패스키 요구.

---

#### INV-01 초대장 목록 (초대 관리)
- 액터: 조직자(LINKS). 라우트: `/links/invites` (`InviteAdmin.tsx:15-86`).
- UI: 제목 `초대 관리` + 개수 `span.count` (`:36`); 우상단 `a.btn-primary` `초대장 만들기` → `/links/invites/new` (`:37`); 빈 상태 `아직 만든 초대장이 없어요.` + `a.btn-secondary` `첫 초대장 만들기` (`:47-50`); 안내 바 `.picked-bar .picked-meta` (`:39-41`); 로딩 `초대 목록을 불러오고 있어요.`; 에러 `초대 목록을 불러오지 못했어요.` (`p.error-text[role=alert]`).
- 행: `ul.entity-list > li.openable(.is-open)` > `button.invite-row[aria-expanded]` (클릭 시 상세 토글, `:54-56`). 메타 `.invite-meta` 안 `<small>일시|장소|자료|받는 분</small>` (`:59-64`, 받는 분 `N명`).
- 집계 pill (`.invite-counts`, `:66-73`): 선착순+정원이면 `확정 {confirmed}/{capacity}` (`.pill-ok`), 대기>0이면 `대기 {n}` (`.pill-pending`); 아니면 `참석 {attending}[/{capacity}]`; 항상 `불참 {n}` (`.pill-off`), `미응답 {n}` (`.pill-wait`).
- 저장 후 복귀: `?open={id}`로 해당 행 자동 펼침 + `location.state.notice` (`p.notice-text[role=status]`) (`:21-23,42`).
- BE: `GET /api/links/invitations` (`InvitationController.java:40-41`) → `InvitationService.summaries` (`InvitationService.java:88-116`). 정렬 `updated_at DESC, id DESC`; **비활성(REVOKED) 게스트는 모든 카운트에서 제외** (`InvitationRepository.java:106`). `confirmed=min(attending,cap)`, `waitlist=max(0,attending-cap)`은 FIRST_COME+capacity일 때만 (`InvitationService.java:109-112`).

#### INV-02 초대장 만들기
- 액터: 조직자. 라우트 `/links/invites/new` (`InviteEdit.tsx`). 제목 `초대장 만들기`, FormHead 설명 `행사를 적고 저장한 뒤 받는 분을 추가하면, …` (`:147-154`).
- 필드(정확한 id / 라벨 / 제한):
  - `#invite-title` `행사 이름` maxLength 80, 필수 (`:161-164`). 빈칸 제출 → FE `행사 이름을 입력해 주세요.` + focus (`:118`).
  - `#invite-starts` `일시` datetime-local, `min=now` (`:165-170`); 에러 `#invite-starts-error` `행사 일시는 지금 이후로 골라 주세요.`.
  - `#invite-duration` `진행 시간` max 60; `#invite-place` `장소` max 120 (입력 시 힌트 안 `네이버 지도 검색` 링크 `https://map.naver.com/p/search/{encodeURIComponent}`) (`:171-179`, `invitationNotices.ts:296-298`); `#invite-fee` `요금` max 60.
  - 참가 방식 `fieldset.invite-choice` > `.segmented[role=radiogroup][aria-label=참가 방식]` > `input[type=radio][name=invite-admission]` 라벨 `정하지 않음` / `선착순` / `추첨` (`:184-194`).
  - `#invite-capacity` `정원` number 1..100000, placeholder `제한 없음`, 단위 `명` (`:195-202`). 노트 `#invite-capacity-note` 문구: 선착순+정원 → `먼저 참석을 누른 {N}명까지 확정되고, 그 뒤는 대기로 받아요. 확정된 분이 불참으로 바꾸면 대기 1번이 바로 확정되고, 확정 메일이 가요.`; 추첨+정원 → `추첨은 아직 시스템이 하지 않아요. 정원은 받는 분에게 안내로만 보여요.`; 기본 → `선착순을 고르고 정원을 넣으면, …`; 오류 → `정원은 1명 이상의 숫자로 입력해 주세요.` (`:203-208`).
  - `#invite-message` `안내 문구` textarea max 500 (`:209-213`).
  - 안내 사항 `fieldset.invite-notices`: 프리셋 체크박스 5개 `label.form-check.invite-notice` (문구는 `invitationNotices.ts:2-8`), `+ 직접 입력` 버튼(`.invite-notice-add`, 합계 <10일 때만), 직접 입력 `input[aria-label="직접 입력한 안내 사항 {n}"]` max 180, `빼기` 버튼 (`:214-233`).
  - `#invite-reply-by` `응답 마감` datetime-local `min=now`, `max=startsAt` (`:234-240`); 에러 `#invite-reply-error`: `응답 마감은 지금 이후로 골라 주세요.` / `응답 마감은 행사 일시 전으로 골라 주세요.`; 힌트 `지금 이후, 행사 일시 전으로 정해요. 마감이 지나면 받는 분이 응답할 수 없어요.`.
  - `#invite-material` `함께 보낼 자료` select: `보내지 않음` + 내 보호 링크(만료된 링크는 신규 선택 불가, 기존 첨부분만 ` (만료됨)` 표시) (`:96-98,241-250`).
  - `#invite-contact` `문의` max 120, **신규 시 계정 이메일 자동 채움** (`:88,251-255`).
- 버튼: `a.btn-secondary` `취소` → `/links/invites`; `button.btn-primary[type=submit]` `초대장 만들기` (busy `저장하고 있어요…`) (`:268-271`). 폼은 `noValidate`.
- 미리보기: `aside.invite-preview[aria-label="받는 분이 보게 될 초대장"]`, 라벨 `미리보기 · 받는 분이 보게 될 초대장`, `InvitationCard preview` (`.invitation-card.is-preview`) — 입력 따라 실시간 갱신, 버튼 비활성 (`:274-277`).
- 저장 후: `/links/invites?open={id}` 이동, notice `초대장을 만들었어요. 이제 받는 분을 추가해 보내 주세요.` (`:28,130`).
- BE: `POST /api/links/invitations` → 201 (`InvitationController.java:52-56`). 필드 파싱 `:149-177` (시간: ISO instant 또는 local→Asia/Seoul `:180-192`; 파싱 실패 `행사 일시를 확인해 주세요.` / `응답 마감을 확인해 주세요.`; capacity 숫자 아님 `정원은 숫자로 입력해 주세요.`).
- BE 검증 (`InvitationService.java:139-180`, 모두 400):
  - `행사 이름을 입력해 주세요.` / `행사 이름은 80자 이내로 입력해 주세요.`; `장소는 120자 이내로…`; `안내 문구는 500자 이내로…`; `진행 시간은(는) 60자 이내로…`, `요금은(는) 60자…`, `문의은(는) 120자…` (`:804-808`).
  - 과거 일시(신규 또는 값 변경 시) `행사 일시는 지금 이후로 정해 주세요.`; 과거 마감 `응답 마감은 지금 이후로 정해 주세요.`; 마감>일시 `응답 마감은 행사 일시 전으로 정해 주세요.` (`:150-161`).
  - admission ∉ {FIRST_COME, LOTTERY} `참가 방식은 선착순 또는 추첨으로 골라 주세요.` (`:162-165`).
  - 안내 사항 >10 `안내 사항은 10개까지…`, 한 줄 >180 `안내 사항 한 줄은 180자 이내로…` (`:166-170`); 줄바꿈은 공백으로 치환 (`InvitationController.java:172-175`).
  - capacity <1 또는 >100000 `정원은 1명에서 100000명 사이로 입력해 주세요.` (`:171-173`).
  - 자료: 타인/없는 링크 `함께 보낼 자료를 다시 골라 주세요.`; 새로 붙이는 만료 링크 `만료된 링크는 자료로 붙일 수 없어요. 링크의 만료일을 먼저 늘려 주세요.` (`:174-180`).
- 테스트 팁: FE 검증 우회해서 BE 메시지 확인하려면 `page.request`/`fetch`로 직접 POST (CSRF 필요).

#### INV-03 초대장 수정 (+ 변경 알림 메일)
- 라우트 `/links/invites/:inviteId/edit` (진입: 상세의 `a.btn-tiny` `수정`, `InviteAdmin.tsx:279`). 제목 `초대장 수정`, FormHead `고쳐도 이미 보낸 메일은 다시 나가지 않아요. 받는 분이 초대장을 다시 열면 바뀐 내용이 보여요.` (`InviteEdit.tsx:151-153`). 제출 버튼 `저장`.
- 이미 지난 일시/마감은 **값을 바꾸지 않으면** 그대로 허용 (FE `:105-109`, BE `InvitationService.java:151-158`).
- 변경 알림 체크박스: 비활성 아닌 게스트가 ≥1명일 때만 `label.form-check` `받은 분 {n}명에게 변경 사항을 메일로 알리기` (기본 해제) (`InviteEdit.tsx:61-62,73,260-266`). 요청 `notifyGuests: editing && invited>0 && checked` (`:128`).
- BE: `PUT /api/links/invitations/{id}` (`InvitationController.java:58-68`) 응답에 `changed`, `notified`, `notifyFailed`.
  - 변경 없음 → 메일 없음, `changed:false` (`InvitationService.java:210-211`).
  - 알림 대상: **REVOKED 제외 전원**(불참/미응답 포함) (`:213-216`).
- 저장 후 notice (`InviteEdit.tsx:27-37`): 미요청 `초대장을 저장했어요. 받은 분께 따로 알리지 않았어요.`; 변경 없음 `바뀐 내용이 없어서 알림 메일을 보내지 않았어요.`; 성공 `초대장을 저장하고, 받은 분 {n}명에게 변경 알림 메일을 보냈어요.`; 일부 실패 `초대장을 저장했어요. 변경 알림 메일 {sent}건을 보냈고, {failed}건은 보내지 못했어요. …`.
- 부수효과 (수정 시 항상, 체크와 무관):
  - 새 자료(linkId 변경) → 기존 비활성 아닌 게스트 전원에게 그 링크의 개인 주소 발급 (메일 없음) (`:201-206, 710-720`).
  - 정원 증가/선착순 변경으로 대기→확정된 게스트에게 `참석이 확정됐어요` 메일 (`:198, 207`). 같은 저장에서 변경 알림도 체크했다면 그 게스트는 메일 2통.
  - 정원 감소로 확정→대기로 밀린 게스트: **메일 없음**, 입장권은 자동 무효(`syncTickets`, `:209, 609-616`).
- 리스크: 수정 시 `fields`는 전체 교체 → API로 일부 필드만 보내면 나머지가 null로 지워짐 (`InvitationRepository.java:56-64`). 문의(contact)가 바뀌면 변경 라벨 `문의`.

#### INV-04 초대장 삭제
- 상세의 `button.btn-tiny.btn-danger-text` `삭제` → `window.confirm('초대장을 삭제할까요? 받는 분과 응답, 받는 분들의 자료 주소도 함께 지워져요.')` (`InviteAdmin.tsx:252-256,280`). 성공 notice `초대장을 삭제했어요.` (`:77`). Playwright: `page.once('dialog', d => d.accept())`.
- BE: `DELETE /api/links/invitations/{id}` → 204 (`InvitationController.java:70-74`). 각 게스트의 자료 recipient 삭제 + 발급된 입장권 **비활성화(삭제 아님)** 후 invitation 삭제(게스트 CASCADE) (`InvitationService.java:281-287`, V73 `ON DELETE CASCADE`). 게스트에게 취소 메일은 **없음**. 삭제 후 게스트 주소 → GET 404 → FE `초대장을 열 수 없어요` / `초대장을 찾을 수 없어요. 전달받은 주소를 확인해 주세요.` (`AccessInvite.tsx:43,73`).

#### INV-05 초대장 상세 패널
- 목록 행 클릭 시 아래에 `.invite-detail` (`InviteAdmin.tsx:177-353`). 로딩 `불러오고 있어요.`, 실패 `초대장을 불러오지 못했어요.`.
- 정보 `.invite-info`: 안내 문구(`p.invite-message` 또는 `안내 문구 없음`), `dl` 항목 `진행 시간`/`요금`/`참가 방식`/`정원`/`안내 사항 {n}개`/`문의`/`함께 보낸 자료`(링크 `/links/{linkId}`, 만료 시 ` · 만료됨, 받는 분이 열 수 없어요`, 없으면 `없음`), `응답 마감 {시각}`(+` · 마감됨`) (`:263-277`).
- 도구 `.invite-tools`: `수정`, `삭제` (`:278-281`).
- BE: `GET /api/links/invitations/{id}` → `{invitation, guests}` (`InvitationController.java:43-50`). guest row 필드 `id,email,label,url,revoked,claimed,openedAt,rsvp,rsvpAt,hasMaterial,ticket(ISSUED|BOUND|REVOKED|null),standing,standingPosition` (`InvitationService.java:397-426`). 게스트 정렬 `id DESC` (최근 추가가 위) (`InvitationGuestRepository.java:41-43`).

#### INV-06 받는 분 1명 추가 (+초대 메일)
- UI `form.invite-add-one` 제목 `받는 분 추가` (`InviteAdmin.tsx:285-306`): `input[type=email][aria-label="받는 분 이메일"]` (placeholder `name@example.com`), `input[aria-label="메모"]` (placeholder `메모 (선택)`), 체크박스 `추가하면서 초대장을 메일로 보내기`(기본 **체크**), 제출 버튼 `추가하고 보내기`(체크 해제 시 `추가`), 이메일 비면 disabled.
- 결과 `.issued-link`: `code` 안에 게스트 URL, 버튼 `복사`→`복사됨`(1.5s), `이 주소는 받는 분 한 사람의 것입니다.`; mailFailed 시 `메일을 보내지 못했어요. 메일 설정을 확인하거나, 이 주소를 직접 전달해 주세요.`; 자료 만료로 스킵 시 `자료 링크가 만료돼 이 분의 자료 주소는 만들지 못했어요.` (`:297-305`).
- notice: `{email} 주소로 초대장을 보냈어요.` / `받는 분을 추가했지만 메일을 보내지 못했어요. 아래 주소를 직접 전달해 주세요.` / `받는 분을 추가했어요. 아래 주소를 전달해 주세요.` (`:207-209`).
- BE: `POST /api/links/invitations/{id}/guests` body `{email,label,notify}` → 201, `deliveredVia: EMAIL|LINK`, `mailFailed`, `materialSkipped` (`InvitationController.java:107-119`; `InvitationService.java:293-310`).
  - 이메일 검증 실패 `받는 분 이메일을 입력해 주세요.`; 메모 >255 `메모는 255자 이내로 입력해 주세요.` (`:294-301`).
  - **중복 이메일 검사 없음**: 같은 주소를 두 번 추가하면 별도 code의 게스트 2명 생성 (`:302-305`). (일괄 추가의 FE 검사는 파일 안 중복만.)
  - **추가는 마감/행사 시각 지나도 허용**, 정원과 무관.
  - 자료가 있으면 게스트별 link_recipient 생성(메일 없음) (`:306, 710-720`).
- 메일: `[{eventTitle}] 초대장이 도착했어요` (위 표).

#### INV-07 명단으로 여러 명 추가 (CSV 일괄)
- UI `details.invite-add-bulk` > `summary` `명단으로 여러 명 추가` (펼쳐야 보임) > 공용 `BulkImport` (`InviteAdmin.tsx:307-317`, `shared/src/components/BulkImport.tsx:119-245`).
  - 제목 `CSV 일괄 발급`, `label.file-pick` 안 `input[type=file][accept=".csv,.tsv,.txt,text/csv"]` 텍스트 `CSV 파일 선택`, `.file-name`(`선택한 파일 없음`), `양식 내려받기`(파일명 `초대-받는분-양식.csv`), `textarea.bulk-text` (붙여넣기), 미리보기 `.bulk-preview table` (행 확인 열 `발급` 또는 문제), `.bulk-tally` (`발급 N`, `{문제} n · 건너뜀`), 체크박스 `추가하면서 초대장을 메일로 보내기` (**기본 해제**, `BulkImport.tsx:132`), 버튼 `{n}건 발급하기` (busy `발급 중…`), 결과 `.bulk-result` `성공 {issued}건 · 실패 {failed}건` + `ul.bulk-errors` `{row}행 {email} - {error}`.
  - 열 매칭: email ← `email|이메일|메일`, label ← `label|메모|이름|name|비고` (`InviteAdmin.tsx:310-313`).
  - FE 문제 분류: `필수 값 없음`, `이메일 형식 확인`, `파일 안에서 중복` (`BulkImport.tsx:20,71-82`). 기존 게스트 중복검사(`checkTaken`)는 초대장에 **미사용**.
- 상세 notice: `{issued}명을 추가했어요[ · {failed}건 실패].[ 메일 {n}건은 보내지 못했어요. 표에서 주소를 복사해 직접 전달해 주세요.]` (`InviteAdmin.tsx:219-220`).
- BE: `POST /api/links/invitations/{id}/guests/bulk` body `{notify, rows:[{email,label}]}` (`InvitationController.java:121-126`; `InvitationService.java:313-345`). 빈 rows `초대할 행이 없어요.`, >500 `한 번에 500행까지 올릴 수 있어요.`; 행별 독립 처리, 결과 `issued/failed/mailFailed/results[{row,email,ok,url|error,deliveredVia}]`.

#### INV-08 게스트 표 · 주소 복사 · 다시 보내기
- 표 `.console-table-box > table.console-table` 헤더 `받는 분 | 응답 | 응답 시각 | 열람 | 입장권 | (관리, visually-hidden)` (`InviteAdmin.tsx:329-350`). 비활성 행 `tr.is-off`. 메모는 `small.cell-note`.
  - 응답 pill (`:88-94`): `확정 {n}번` / `대기 {n}번` / `참석` / `불참` / `미응답`; 비활성은 `비활성`.
  - 열람: `본인 확인`(claimed) / `열어 봄`(openedAt, 패스키 없이 GET만 해도 기록 `InvitationGuestController.java:51`, 최초 1회만 `InvitationGuestRepository.java:90-92`) / `아직`.
  - 입장권 (`:97-102`): `등록함`(BOUND) / `발급함`(ISSUED) / `무효`(REVOKED) / `-`.
  - 빈 표 `아직 받는 분이 없어요. 위에서 이메일을 넣어 추가하면 초대장이 나가요.`.
- 행 버튼(`td.row-actions`): `주소 복사`→`복사됨` (clipboard; 실패 시 `주소를 복사하지 못했어요. 주소를 직접 선택해 복사해 주세요.`), `다시 보내기`(비활성 아닐 때만), `비활성화`/`다시 사용`, `삭제`.
- 다시 보내기 BE: `POST /api/links/invitations/{id}/guests/{guestId}/resend` → `{delivered}` (`InvitationController.java:137-141`; `InvitationService.java:377-379`). notice `{email} 주소로 다시 보냈어요.` / `메일을 보내지 못했어요. 주소를 복사해 직접 전달해 주세요.` (`InviteAdmin.tsx:241-243`). 같은 `초대장이 도착했어요` 메일, 같은 URL.
  - **제한 없음**: 횟수/간격 제한 없음, 그리고 **BE는 REVOKED 게스트도 재발송 허용**(UI만 숨김) — 잠재 결함/테스트 포인트.
- Playwright clipboard: `context.grantPermissions(['clipboard-read','clipboard-write'])`.

#### INV-09 게스트 비활성화 / 다시 사용 (revoke)
- 버튼 `비활성화` ↔ `다시 사용` (`InviteAdmin.tsx:343`); notice `{email} 초대장을 비활성화했어요.` / `{email} 초대장을 다시 열었어요.` (`:235-239`).
- BE: `POST /api/links/invitations/{id}/guests/{guestId}/status` body `{revoked:true|false}` (`InvitationController.java:128-135`; `InvitationService.java:353-364`). 상태 REVOKED ↔ (BOUND|ISSUED), 자료 recipient도 같이 전환. 대기자 승격 메일 + 입장권 동기화.
- 게스트 측 효과: GET info `revoked:true` → `사용할 수 없는 초대장이에요. 보낸 분에게 문의해 주세요.` (`AccessInvite.tsx:79`); 패스키 시작 410 `사용할 수 없는 초대장이에요.` (`InvitationPasskeyService.java:102`); RSVP 410 (`InvitationService.java:488`); 이미 열린 세션도 info에서 invitation 미포함 (`InvitationGuestController.java:60`); 자료 세션 grant 해제 (`InvitationService.java:468`).
- 엣지(테스트 가치 높음): REVOKED는 standings에서 빠지지만 rsvp/rsvpAt은 유지 → `다시 사용` 시 **원래 응답 시각 순번으로 복귀**해 대기자를 추월하고 확정자 한 명을 대기로 밀어낼 수 있음; 밀려난 사람은 메일 없음, 입장권 무효화 (`InvitationService.java:650-665, 609-616`).

#### INV-10 게스트 삭제
- `삭제` → confirm `{email} 님을 받는 분에서 지울까요? 이 분의 응답과 자료 주소도 함께 지워져요.`; notice `받는 분을 지웠어요.` (`InviteAdmin.tsx:245-250`).
- BE: `DELETE /api/links/invitations/{id}/guests/{guestId}` → 204 (`InvitationController.java:143-147`; `InvitationService.java:366-374`): 자료 recipient 삭제, 입장권 비활성화, 대기자 승격 메일, 동기화. 게스트 URL → 404.

#### INV-11 게스트 초대장 열기 (패스키 본인 확인)
- 액터: 초대받은 게스트(익명 브라우저). 라우트 `/i/:slug/:code`, `/i/:code` (`AccessInvite.tsx`).
- 화면: 로딩 `초대장을 확인하고 있어요.`; 카드 `.access-card.passkey-card`, `p.secure-label` `INVITATION`, `h2` = 행사 이름 (`:72-78`).
  - 미확인: `p.passkey-status` `본인 확인 후 초대장을 볼 수 있어요 · {마스킹 이메일} 님에게 발송` (`:81-84`). `ClaimConsent what="초대장"` (`shared/src/components/ClaimConsent.tsx`): `.claim-notice` `처음 등록한 휴대폰에서만 열려요`, 체크박스 `label.claim-agree` `제가 받은 초대장이 맞아요`, 주 버튼 `이 휴대폰으로 받기`(new) 또는 `내 패스키로 받기`(existing), 보조 `button.claim-other` `이미 패스링크 패스키가 있어요` / `처음이에요 · 새로 만들기`. 체크 전 버튼 disabled. (폼 submit 시 미동의면 `먼저 받은 초대장이 맞는지 확인해 주세요.` `:96`.)
  - 어떤 버튼이 주가 되는지: 서버 `suggest`(이메일로 기존 holder 추정, `InvitationGuestController.java:56`) 또는 localStorage 플래그 (`shared/src/passkeyClaim.ts:19-23`) → 테스트마다 storage 초기화 필요.
  - 확인된 초대장: `본인 확인이 끝난 초대장이에요`, `#passkey-notice` `처음 등록한 패스키로 열어 주세요.`, 버튼 `내 패스키로 초대장 열기` (busy `기기에서 패스키 확인을 완료해 주세요…`) (`:85-100`).
  - 패스키 미지원 브라우저 `패스키를 지원하는 브라우저에서 열어 주세요. …` (`:91`).
  - 등록된 패스키 없음/취소(NotAllowedError/AbortError, claimed): `이 초대장에 등록된 패스키가 이 기기에 없어요. 패스키를 지웠거나 휴대폰을 바꿨다면, 보낸 분에게 다시 보내 달라고 요청해 주세요.` (`:11-14,64-66`). new 선택 중 InvalidStateError면 existing으로 자동 재시도 (`:54-59`).
- BE:
  - `GET /api/links/i/{code}` | `/api/links/i/{slug}/{code}` → `{title, issuedTo(마스킹), claimed, suggest?, revoked, issuer, path, invitation?}` (`InvitationGuestController.java:42-64`). 없는 code/slug 불일치 404.
  - `POST …/passkey/options` body `{choice:'new'|'existing'}` → `{mode:'register'|'authenticate', options}` (`InvitationGuestController.java:66-70`; `InvitationPasskeyService.java:94-130`). claimed면 그 holder의 패스키만 요청.
  - `POST …/passkey/finish` (credential JSON) → `{invitation}` + 세션 grant (`InvitationGuestController.java:72-75`; `InvitationPasskeyService.java:133-172`).
- 규칙/에러 (`InvitationPasskeyService.java`): 대기 ceremony TTL 120초 (`:30,139-141` `인증 시간이 지났어요. 버튼을 눌러 다시 시도해 주세요.`); 응답 >64KB 거부 (`:142-144`); 다른 사람이 먼저 바인딩 409 `이미 다른 분이 확인한 초대장이에요.` (`:146-153,177`); 바인딩된 holder 아닌 패스키 403 `이 초대장에 등록된 패스키가 아니에요.` (`:157-158`); 레이트리밋: 코드당 10/클라이언트당 50 per 15분, **존재하는 코드는 즉시 환불되어 사실상 미존재 code 추측만 소모** (`:79-105`), 초과 429 `시도가 너무 많아요. 15분 뒤에 다시 시도해 주세요.`.
  - 첫 바인딩은 영구(전달된 링크는 먼저 연 사람 것). 바인딩 시 자료 recipient도 같은 holder로 bind (`InvitationService.java:477-479`).
- 세션 유지: 같은 브라우저 세션 재방문 시 패스키 없이 초대장 표시 (`InvitationTest.java:277`).

#### INV-12 게스트 RSVP (참석/불참, 변경)
- `InvitationCard.tsx` (게스트 화면). 버튼 그룹 `.invitation-answers[role=group][aria-label="참석 여부"]` 버튼 `참석할게요`(ATTENDING) / `이번엔 어려워요`(DECLINED), 선택된 것 `aria-pressed=true` + `.btn-primary` (`:19,74-80`). 같은 값 재클릭은 FE에서 무시 (`:36`).
- 상태 문구 `p.invitation-status[role=status]` (`:43-47,81-88`): `참석이 확정됐어요.` / `정원이 차서 대기 {n}번째예요. 자리가 나면 차례대로 확정되고, 메일로 알려 드려요.` / `참석으로 알려 드렸어요.` / `불참으로 알려 드렸어요.` + ` 마감 전까지는 바꿀 수 있어요.`; 미응답 `참석 여부를 알려 주세요.` 또는 정원 찼으면 `정원이 찼어요. 참석을 누르면 대기로 올려 드려요.`; + ` 응답 마감은 {시각}이에요.`. 마감 후 버튼 숨김, `응답 마감이 지났어요.{기존 응답}`.
- 메타 `dl.invitation-meta`: `일시`, `진행 시간`, `장소`(+`a.invitation-map` `지도 보기` → 네이버 지도), `요금`, `참가 방식`, `정원 {n}명` + `span.invitation-seats` ` · 남은 자리 {n}` / ` · 마감, 대기 접수 중` (`:52-63`); 안내 문구 `p.invitation-message`; `section.invitation-notices` `안내 사항`; `p.invitation-contact` `문의 {mailto/tel 링크}` (`:7-11,112-116`).
- **인원수(동반/plus-one) 입력 없음** — 게스트 1명 = 1자리.
- BE: `POST /api/links/i/{[slug/]code}/rsvp` body `{answer:'ATTENDING'|'DECLINED'}` → 게스트용 초대장 JSON (`InvitationGuestController.java:77-80`; `InvitationService.java:482-499`).
  - 세션 grant 없음 403 `패스키로 초대장을 다시 연 뒤에 응답해 주세요.`; REVOKED 410 `사용할 수 없는 초대장이에요.`; 마감 후 409 `응답 마감이 지났어요.` (`Invitation.open()` = replyBy null 또는 미래, `model/Invitation.java:38-40`); 잘못된 값 400 `참석 또는 불참을 골라 주세요.`.
  - 같은 답 반복은 `rsvp_at` 유지(선착순 순번 보존); 다른 답으로 바꾸면 `rsvp_at` 갱신 → 불참→참석 재전환 시 **줄 맨 뒤** (`InvitationGuestRepository.java:84-87`).
  - 행사 시각이 지나도 replyBy가 없으면 응답 가능(마감은 replyBy만 봄).

#### INV-13 선착순 정원 · 대기열 · 대기자 승격 메일
- 조건: admission=FIRST_COME **그리고** capacity 설정 (`Invitation.java:30`). LOTTERY는 표시만(추첨 로직 없음, `InviteEdit.tsx:206`).
- 순위 계산은 저장 안 하고 매번 계산: REVOKED 제외 ATTENDING을 `rsvp_at ASC (null 마지막), id ASC`로 정렬, 앞 capacity명 CONFIRMED, 나머지 WAITLIST(1부터) (`InvitationService.java:650-665`).
- 게스트 응답: `seatsLeft`, `standing`, `waitlistPosition` (`InvitationService.java:506-513`).
- 승격 메일 `[{eventTitle}] 참석이 확정됐어요` 트리거 (`InvitationService.java:674-693`): 확정자 불참 전환(RSVP), 게스트 비활성화/삭제, 정원 증가·참가 방식 변경(수정 저장). **본인 응답으로 바로 확정된 경우는 메일 없음**(화면에 표시, `except` 파라미터 `:496`). 강등(확정→대기)은 메일 없음.
- 동시성: 트랜잭션/락 없음 — 동시 참석 클릭 시 순번은 rsvp_at(ms)+id 정렬이라 결정적이지만, "승격 메일" 판단은 before/after 스냅샷이라 경쟁 시 누락/중복 가능 (`:493-497`). 라이브 stage에서 재현은 어려움.
- 테스트 시나리오: 정원 1, 게스트 A·B(각자 별도 브라우저 컨텍스트+가상 인증기). A 참석→`참석이 확정됐어요.`, B 참석→`정원이 차서 대기 1번째예요…`, 관리자 표 `확정 1번`/`대기 1번`, 목록 `확정 1/1`, `대기 1`. A 불참→B에게 `참석이 확정됐어요` 메일(B URL 포함), B 화면 새로고침 시 확정.

#### INV-14 응답 마감
- 설정/검증은 INV-02. 마감 후: 게스트 버튼 사라짐, RSVP 409; 관리자 상세 ` · 마감됨` (`InviteAdmin.tsx:276`); 변경 메일 문구에서 `참석 여부가 달라졌다면…` 생략 (`InvitationService.java:274`).
- 과거로 직접 설정 불가 → 테스트는 **현재+2~3분으로 설정 후 대기**(stage 시계 기준; 서버 venue zone Asia/Seoul, FE는 브라우저 로컬 TZ를 `toISOString`으로 보냄 `api.ts:153-157`). 마감을 다시 미래로 늘리면 재오픈됨.

#### INV-15 함께 보낼 자료(보호 링크) 연동
- 선택: INV-02 `#invite-material`. 게스트별 개인 recipient 주소 자동 발급(메일 없음, `LinkService.issue`는 메일 안 보냄 `LinkService.java:158-185`).
- 게스트 화면 `.invitation-material`: `함께 보낸 자료` + 제목, `a.btn-secondary` `자료 보기`(→ `/s/{slug}/{code}`) 또는 `지금은 열 수 없어요`(링크 만료/recipient 비활성) (`InvitationCard.tsx:91-101`; `InvitationService.java:625-635`).
- 같은 세션이면 자료 링크가 **두 번째 패스키 없이 열림**: `GET /api/links/s/...` 응답 `granted:true` (`LinkController.java:386`) → `POST /api/links/s/{code}/passkey/session` (`PasskeyController.java:26-29`, `PasskeyService.java:245-253`). 단 링크에 비밀번호가 있으면 grant 불가.
- 자료 링크 삭제 시 invitation.link_id = NULL (V73 `ON DELETE SET NULL`).

#### INV-16 확정 게스트에게 입장권 발급
- 액터: 조직자(LINKS + **TICKETS**). 상세 패널 `section.invite-tickets[aria-labelledby=invite-tickets-{id}]` 제목 `입장권` (`InviteAdmin.tsx:112-174`).
  - 권한 없음: `입장권 발급은 입장권 관리 권한이 있는 계정에서 할 수 있어요.`.
  - 미연결: `select[aria-label="입장 이벤트"]` 첫 옵션 `초대장 내용으로 새 입장 이벤트 만들기`(value `new`) + 기존 이벤트들(`/api/admin/sessions`) (`:155-158`). 연결됨: `입장 이벤트 <a href="/tickets/admin/{sessionId}">{name}</a> · 발급 {n}장` (`:151-153`).
  - 체크박스 `입장권을 메일로도 보내기`(기본 체크) (`:160-163`).
  - 버튼 `확정된 {n}명에게 입장권 발급` / 대상 0명이면 `발급할 분이 없어요`(disabled) (`:164-165`). 대상 = 비활성 아님 + ATTENDING + WAITLIST 아님 + 입장권 ISSUED/BOUND 아님 (`:105-106`).
  - `new` 선택인데 행사 일시 없음: `새 입장 이벤트를 만들려면 초대장의 행사 일시를 먼저 정해 주세요.` (`:167-169`).
  - 결과 notice: `{sessionName}: 입장권 {issued+restored+linked}장을 발급했어요.` [+ ` 메일 {n}건은 보내지 못했어요. 받는 분이 초대장 화면에서 입장권을 열 수 있어요.`] [+ ` {n}명은 발급하지 못했어요: {email: reason / …}`] (`:134-138`).
- BE: `POST /api/links/invitations/{id}/tickets` body `{sessionId?|createEvent?:true, notify?:bool(기본 true)}` → `{sessionId, sessionName, issued, restored, linked, mailFailed, failed[]}` (`InvitationController.java:82-104`; `InvitationService.java:556-606`).
  - 이벤트 결정: 이미 연결된 이벤트 우선; 다른 sessionId/createEvent 요청 시 이미 발급한 입장권이 있으면 400 `이미 입장권을 발급한 뒤에는 이벤트를 바꿀 수 없어요.` (`:560-561`); createEvent는 startsAt 필수 400 `새 입장 이벤트를 만들려면 초대장의 행사 일시를 먼저 정해 주세요.` → `event_session(name=eventTitle, venue=place, starts_at)` **실제 이벤트 생성** (`:562-564`); 잘못된 sessionId 400 `입장권을 발급할 이벤트를 다시 골라 주세요.`; 미지정 400 `입장권을 발급할 이벤트를 골라 주세요.` (`:571`).
  - 대상: `admitted` = 비활성 아님 + ATTENDING + (선착순 정원이면 CONFIRMED) (`:537-542`).
  - 중복 처리: 이미 그 이벤트 티켓 보유 → 무효였으면 **복구(restored, 메일 없음)**, 유효면 skip (`:582-590`); 같은 이벤트에 같은 이메일의 유효 티켓 존재 → 연결(linked, 메일 없음) (`:591-596`); 그 외 신규 발급 `TicketService.issue(..., notify)` (`:597-600`), 메일 `[{eventName}] 입장권이 발급되었어요` + `{APP_BASE_URL}/tickets/{sessionId}/{token}`. 개별 실패는 `failed`에 `email: reason`(예: 좌석/필드 카탈로그 제약 `TicketService.java:284-310`).
  - 가격: 이 경로는 `revenue.applyListPrice` 적용(초대 무료 아님) — `TicketService.java:178-180` (최근 커밋 3a9eae9). 이벤트에 가격표가 있으면 매출에 잡힘 → 검증 포인트.
- 게스트 측: 초대장에 `.invitation-material.invitation-ticket` `입장권` + `입장권이 발급됐어요`/`등록한 입장권이 있어요`, 버튼 `a.btn-primary` `입장권 받기`/`입장권 열기` → 티켓 URL (`InvitationCard.tsx:102-111`; `InvitationService.java:520-529`, `TicketService.java:121-125`). 티켓 페이지는 `/tickets/...` (ticket 앱, MobileGate ADVISE 적용).
- 자동 무효화(`syncTickets`, `InvitationService.java:609-622`): 불참 전환, 비활성화, 삭제, 대기로 강등, 초대장 삭제 → 티켓 REVOKED. 다시 자격 회복 시 자동 복구 안 됨 — **다음 발급 버튼 클릭 때** restored(메일 없음).
- 잠재 이슈: 이벤트 소유권 미검사(§0), restored 시 게스트에 알림 없음, 티켓 claim TTL 72h 경과 후 미등록 티켓 상태.

#### INV-17 통계/내보내기
- 통계: 목록 pill(INV-01)과 상세 표(INV-08)만. **초대장 게스트 CSV 내보내기 기능 없음** (InviteAdmin에 export 없음; BulkImport는 양식 다운로드만).

---

### 테스트 리스크 / 시뮬레이션 메모 (stage = 실데이터)
1. **실제 메일 발송**: 게스트 이메일은 반드시 `taijun+inv-<run>@localhost.localdomain`만 사용. 다른 주소 입력 금지. 기본값이 "메일 보내기 체크"인 곳(INV-06, INV-16) 주의; 일괄 추가는 기본 해제.
2. **정리(cleanup)**: 테스트 초대장은 마지막에 `삭제`(게스트/자료 주소 함께 삭제). INV-16 `createEvent`는 **ticket console에 실제 이벤트를 남김**(모든 TICKETS 관리자에게 보임) → 테스트 이벤트 생성 시 이름에 `[E2E]` 접두사, 종료 후 ticket console에서 삭제. 기존 실 이벤트를 드롭다운에서 고르지 말 것(실제 티켓 발급·매출 기록). 발급된 티켓은 초대장 삭제로는 비활성화만 됨.
3. **패스키**: CDP virtual authenticator 필수. 게스트마다 별도 BrowserContext + authenticator(다른 holder). 첫 바인딩은 영구 — 관리자 계정과 같은 context에서 게스트 패스키 등록하지 말 것(holder 생성됨, 이메일 기반 `suggest`가 이후 테스트에 영향).
4. **세션 grant**: RSVP는 패스키를 연 그 세션 쿠키가 있어야 함. 쿠키 없는 `request` 컨텍스트로 RSVP하면 403 — 이 자체가 음성 테스트.
5. **시간 의존**: 마감(INV-14)은 미래로만 설정 가능 → 2~3분 대기. 과거 일시 유지 동작은 이미 지난 초대장이 필요(실데이터에 없으면 재현 불가).
6. **메일 확인**: `/var/mail/taijun`은 인코딩됨 → 디코드 스크립트로 Subject/본문 파싱 후 URL 추출 (정규식 `https://passlink-stage\.ddak\.app/i/[^\s]+`, 티켓은 `/tickets/\d+/[A-Za-z0-9_-]+`). 메일 실패 경로(`mailFailed`/`deliveredVia: LINK`)는 SMTP 중단 없이는 재현 어려움 — 백엔드 테스트 `InvitationTest.java:490` 참고.
7. **권한 매트릭스**: LINKS만 가진 계정(입장권 패널 숨김 + API 403), TICKETS만 가진 계정(`/links/invites` 접근 불가 → RequireAdmin), 두 번째 관리자 계정으로 타 초대장 ID 직접 GET/PUT/DELETE/게스트 조작 → 404. stage에 테스트용 계정 생성이 필요하면 계정 관리 권한 필요.
8. **레이트리밋**: 없는 code로 패스키 options 10회 → 429 (15분 지속, 같은 IP의 다른 테스트에도 per-client 50 한도 영향).
9. **알려진 의심 동작(회귀 기록용)**: 중복 이메일 게스트 허용(INV-06), REVOKED 게스트 재발송 API 허용(INV-08), 재활성화 시 순번 복귀로 확정자 밀어냄(INV-09), 이벤트 소유권 미검사(INV-16), passkey/rsvp POST는 slug 미검사(§0), 수정 PUT은 전체 필드 교체.

---

## 파트 D. 입장권 콘솔 · 보유자 입장권 · 쿠폰 · 입장료/매출 · 통계 · 일행 초대 (E2E 기능 인벤토리)

조사 기준: `qa/e2e-2026-12-18` 브랜치 작업 트리(HEAD `669c849`, 매출 커밋 `3a9eae9` 포함). 읽기 전용 조사.
경로 약어: `BE/` = `src/main/java/com/plink/`, `T/` = `frontend/apps/ticket/src/`, `S/` = `frontend/shared/src/`.

범위 밖(다른 에이전트): 게이트 스캐너·게이트 단말·부스 단말/부스 매니저, 장내 채팅·알림판·행사장 정보·얼굴 입장·일정 편집 UI의 세부. 여기서는 그것들이 탭/전제조건으로 보이는 방식만 적는다.

---

### 0. 공통 사실 (모든 항목에 적용)

#### 0.1 라우트와 권한
| 라우트 | 컴포넌트 | 가드 |
|---|---|---|
| `/tickets` | `TicketAdmin` (이벤트 목록) | `RequireAdmin scope="canTickets"` (`T/App.tsx:36`) |
| `/tickets/admin/:sessionId?tab=…` | `TicketAdmin` (이벤트 콘솔) | 동일 (`T/App.tsx:43-44`) |
| `/tickets/admin` | `/tickets`로 `replace` 리다이렉트(쿼리 유지) | `T/App.tsx:18-21,42` |
| `/tickets/sessions/new` | `SessionCreate` | 동일 (`T/App.tsx:45`) |
| `/tickets/login` | 공용 `Login` | 없음 |
| `/tickets/:sessionId/:token[?view=…]` | `TicketPage` (보유자) | 없음 (토큰+패스키) |

- 서버: `/api/admin/**` 는 `scope(SCOPE_TICKETS, allowTenancyUsers=true)` (`BE/config/SecurityConfig.java:108`). `grants()`(`:62-68`)는 **Google OIDC 로그인 사용자면 SCOPE_TICKETS 없이도 통과**시킨다. 반면 프런트의 `canTickets`는 `AuthController.session`(`BE/controller/AuthController.java:43`)에서 실제 authority `SCOPE_TICKETS`가 있을 때만 true → OIDC 사용자는 UI에선 "권한이 없어요"(`S/components/RequireAdmin.tsx`)를 보지만 API는 열려 있는 불일치 가능성(스테이지에 Google 로그인이 설정돼 있는지 확인 필요).
- `canTickets=false`인 로컬 관리자: UI는 `권한이 없어요` / `NO ACCESS` 화면, API는 403. 미로그인: UI는 `/tickets/login?next=…`로 이동, API는 401 `{"error":"로그인이 만료됐어요. 다시 로그인해 주세요."}` (`SecurityConfig.java:117-121`).
- `/api/tickets/**` 는 `permitAll` (`SecurityConfig.java:92`) — 보유자 경로는 토큰+패스키로 컨트롤러가 직접 판단.
- **CSRF 켜짐**(`SecurityConfig.java:143`, 게이트/ws/log만 예외). 프런트 `mutate()`(`S/auth.tsx:36-41`)가 `GET /api/auth/session`의 `csrfToken`/`csrfHeader`를 헤더로 붙인다. Playwright `request` 컨텍스트로 API를 직접 칠 때도 같은 쿠키 jar에서 `/api/auth/session` → 헤더 설정 필요(보유자 POST 포함).

#### 0.2 **소유권 격리 없음** (중요 발견)
- `EventSession` 모델에 소유자 필드가 없다(`BE/ticket/model/EventSession.java`). `GET /api/admin/sessions`는 `sessions.findAll()`(`TicketAdminController.java:113-129`) — **canTickets가 있는 모든 관리자 계정이 모든 이벤트를 보고/수정/삭제** 가능. `requireSession(id)`(`TicketService.java:706-709`)는 존재만 확인.
- 티켓 ID 단독 엔드포인트(`/api/admin/tickets/{ticketId}/status|link|history|group|invite-quota|movement`, `DELETE /tickets/{id}`, `/fields/{fieldId}`, `/offers/{offerId}`, `/booths/{boothId}`)는 세션 범위 확인조차 없다. 대량 작업(`/sessions/{id}/tickets/status|resend|invite-quota`, `/tickets/price`, `/coupons/status`)은 `t.sessionId == sessionId`로 다른 이벤트 행을 skip.
- 대조군: 링크 앱의 Invitation은 `ownerSub`로 격리(`BE/controller/InvitationController.java:36-45`). E2E "계정 A가 만든 이벤트를 계정 B가 못 본다"는 **현재 코드상 실패(=B도 본다)가 정상 동작**이다. 테스트는 "격리되지 않음"을 문서화하는 방향으로 작성하거나 known-issue로 표시.
- `GET /api/admin/tickets/{id}/link`는 **미등록 입장권의 bearer 링크**를 그대로 돌려준다 → 어떤 관리자든 남의 입장권을 먼저 등록(claim)할 수 있음. 스테이지 실데이터 입장권의 링크를 열어 등록하지 말 것.

#### 0.3 스테이지 환경에서의 값 (TicketProperties 기본값 vs 스테이지)
`BE/ticket/config/TicketProperties.java`, `src/main/resources/application.yml:81-104`
| 설정 | 기본 | 스테이지 | 영향 |
|---|---|---|---|
| `claim-ttl-hours` (`:14`) | 72 | **87600** | 메일 본문에 "이 링크는 87600시간 안에 등록해야…" 그대로 찍힘. `claimExpired` 화면/410 사실상 재현 불가 |
| `mobile-only` (`:41`) | ADVISE | ADVISE | 데스크톱도 통과(헤더만). 단, 새 패스키 등록은 `authenticatorAttachment=platform` 강제 |
| `presentation-ttl-seconds` (`:23`) | 90 | (기본 추정) | QR 그랜트 수명 90초 |
| `code-period-seconds` (`:25`) | 10 | | QR 10초 회전 |
| `presentations-per-hour` (`:37`) | 60 | | 입장/퇴장/쿠폰 QR 합산 시간당 60회 |
| `rebind-max-per-ticket` (`:39`, `TICKET_REBIND_MAX`) | 2 | | 보유자 복구 최대 2회(콘솔 재발급도 카운트 소모) |
| `allowed-aaguids` (`:43`) | [] | 미확인 | 설정돼 있으면 CDP 가상 인증기(AAGUID 0) 등록이 403 |
| `venue-zone` | Asia/Seoul | | 날짜 경계 |
- 패스키 RP: `rp.id = APP_BASE_URL host = passlink-stage.ddak.app`, `origins = {APP_BASE_URL}` (`BE/ticket/config/TicketRelyingPartyConfig.java:35-37`). → 테스트는 반드시 `https://passlink-stage.ddak.app` 오리진으로(포트 직결 `:11080` 불가).
- 보유자 열람 확인(viewer mark): 12시간(`TicketPasskeyService.java:38`) 단, Tomcat 세션 30분 유휴/서버 재배포 시 소멸(`docs/ticket-view-session.md`).

#### 0.4 메일 (스테이지: 로컬 SMTP → `/var/mail/taijun`)
- 발송: `MailEmailSender.send`(`BE/ticket/service/MailEmailSender.java:31-55`) `SimpleMailMessage`, From=`MAIL_FROM`. 한글 제목은 RFC2047 인코딩(`=?UTF-8?B?…?=`), 본문 base64/QP 가능 → mbox 파싱 시 Python `mailbox.mbox` + `email.header.decode_header`/`get_payload(decode=True)` 사용.
- 수신자: `taijun+<태그>@localhost.localdomain`(서버 정규식 `[^@\s]+@[^@\s]+\.[^@\s]+` 통과, `EmailOtpService.java:47-56`; 소문자화됨).
- 링크 형식: `https://passlink-stage.ddak.app/tickets/{sessionId}/{token}`, token=`base64url(16B)` 22자 `[A-Za-z0-9_-]{22}` (`Secrets.java:13,18-22`, `TicketService.java:112-114,304`). 서버 `resolve`는 길이 16~64만 허용(`TicketService.java:719`). ticketRef=12자 영숫자(`:305`).
- SMS: `plink.sms.endpoint` 미설정이면 실패 → `deliveredVia`는 `EMAIL`(휴대폰 입력해도 `EMAIL+SMS` 안 됨).

| 상황 | 제목 (정확) | 본문 요지 | 코드 |
|---|---|---|---|
| 콘솔 단건 발급(notify) | `[{이벤트명}] 입장권이 발급되었어요` | `아래 링크를 휴대폰에서 열고 본인 확인을 마치면 입장권이 활성화됩니다.\n\n{url}\n\n이 링크는 {TTL}시간 안에 등록해야 하며, 먼저 등록한 기기에만 묶입니다.\n링크를 다른 사람에게 전달하지 마세요.` | `TicketService.java:190-193,223-226` |
| 일괄 발급 후 "메일 보내기"(first=true) | `[{이벤트명}] 입장권이 발급되었어요` | 위와 같되 **TTL 문장 없음** | `TicketService.java:417-420` |
| 링크 다시 보내기 | `[{이벤트명}] 입장권 링크를 다시 보내 드려요` | `…처음 받은 링크와 같은 링크입니다.` (claim 기한 연장 안 함) | `:421-423` |
| 콘솔 "새 링크로 재발급"(notify) | `[{이벤트명}] 입장권 링크` | `아래 링크를 휴대폰에서 열고 등록해 주세요. 이전 링크는 더 이상 사용할 수 없습니다.` | `:342-345` |
| 보유자 복구/기기 변경 | `[{이벤트명}] 입장권 재발급 링크` | `새 기기에서 아래 링크를 열고 다시 등록해 주세요. 이전 링크와 이전 기기의 패스키는 지금부터 사용할 수 없습니다.\n\n{url}\n\n요청하지 않았다면 즉시 안내 데스크에 알려 주세요.` (커밋 후 발송) | `:533-538` |
| 보유자가 일행 초대 | `[{이벤트명}] 초대 입장권이 도착했어요` | `{초대자 마스킹}님이 초대했어요.` + 발급 본문 + TTL 문장 | `:194-197` |
| 초대 메일 다시 보내기 | `[{이벤트명}] 초대 입장권을 다시 보내 드려요` | 같은 링크, **claim 기한 재연장** | `:236-253` |
| 초대 취소 | `[{이벤트명}] 초대가 취소되었어요` | `{마스킹}님이 초대를 취소했어요. 받은 입장권 링크는 더 이상 사용할 수 없어요.` | `InviteService.java:478-479` |

#### 0.5 WebAuthn/모바일/위치 시뮬레이션 공통 레시피
- **CDP 가상 인증기**: `WebAuthn.enable` → `WebAuthn.addVirtualAuthenticator({protocol:'ctap2', transport:'internal', hasResidentKey:true, hasUserVerification:true, isUserVerified:true, automaticPresenceSimulation:true})`. 서버는 `residentKey=REQUIRED, userVerification=REQUIRED, authenticatorAttachment=PLATFORM`(ADVISE/ENFORCE일 때)로 요청(`PasskeyClaim.java:62-77`) → `transport:'usb'`면 브라우저가 후보 없음으로 `NotAllowedError` → 화면 `인증이 취소되었어요. 다시 시도해 주세요.`(`T/ticket/passkey.ts:178-182`).
- "다른 기기" = 새 BrowserContext + 별도 가상 인증기. "동기화된 패스키(같은 Apple/Google 계정)" = `WebAuthn.getCredentials`로 꺼내 다른 컨텍스트에 `WebAuthn.addCredential`.
- `existing` 선택 시 `authenticatorAttachment:'cross-platform'`이면 403 `입장권은 휴대폰에 저장된 패스키로만 받을 수 있어요…`(`TicketPasskeyService.java:297-300`, `PasskeyClaim.java:120-122`).
- 모바일 UA: Playwright `devices['Pixel 7']`/`iPhone 14`. 서버는 `Sec-CH-UA-Mobile`이 있으면 그것을 우선(`?1`/`?0`), 없으면 UA에 `android|iphone|ipad|mobile` 포함 여부(`MobileGateInterceptor.java:51-57`). Chromium UA override 시 client hint 헤더가 바뀌지 않거나 빠질 수 있으니 `extraHTTPHeaders: {'Sec-CH-UA-Mobile':'?1'}` 또는 CDP `Emulation.setUserAgentOverride`에 `userAgentMetadata.mobile=true`를 함께 주는 것을 권장. 스테이지는 ADVISE라 데스크톱도 동작(응답 헤더 `X-Mobile-Advice: desktop`만 붙음, 프런트는 이 헤더를 읽지 않음).
- 인앱 브라우저: UA에 `kakaotalk|instagram|naver|line/|fban|fbav|daumapps` → 응답 헤더 `X-InApp-Browser`(`MobileGateInterceptor.java:23,35-40`); 프런트는 자체 정규식(`T/components/TicketPage.tsx:53-57`)으로 경고 문구 표시.
- 위치: `context.grantPermissions(['geolocation'])` + `context.setGeolocation({latitude, longitude, accuracy})`. 프런트는 `getCurrentPosition` 3.5s/4s 타임아웃, 실패 시 빈 값(`T/ticket/passkey.ts:40-58`).
- 시계: 일차/날짜 기준 시각 테스트는 서버 시각 기준(`VenueDay`), 브라우저 시계 조작(`page.clock`)으로는 서버 판정을 못 바꾼다 → 이벤트의 일정/`dayCloseHour`를 "지금" 기준으로 설정해서 상태를 만든다.

#### 0.6 스테이지 실데이터 안전 수칙 (권장)
- 전용 이벤트 생성(예: `E2E-QA 2026-12-18 <run-id>`), 필요하면 `테스트 이벤트` 켜기(이메일 비마스킹 + 콘솔 입·퇴장 가능). 실제 이벤트의 입장권·쿠폰은 건드리지 않기.
- 수신자는 전부 `taijun+e2e-…@localhost.localdomain`. 실제 주소로 발급/재전송 금지(메일이 실제로 나감).
- 정리: 이벤트 설정 › `이 이벤트 삭제` (이름 타이핑 확인) → `DELETE /api/admin/sessions/{id}?force=true`.
- 콘솔은 `/ws/admin/sessions/{id}` 실시간 + 30초 폴링(`TicketAdmin.tsx:513-549`) → 다른 운영자 동작이 화면에 섞일 수 있음.

---

### 1. 콘솔 구조 — 탭 키 전체 목록

`?tab=` 값은 `ConsoleTab`(`T/components/EventNav.tsx:4`), 제목은 `TAB_TITLES`(`T/components/TicketAdmin.tsx:47-50`). 잘못된/없는 값은 `overview`(`:358-359`). 왼쪽 메뉴 링크는 `?tab={key}` (`S/components/ConsoleNav.tsx:49-50`, `aria-current="page"` / `className="on"`), 메뉴 `aria-label="이벤트 메뉴"`.

| tab 키 | 메뉴 라벨(EventNav) | 화면 제목 | 그룹 | 담당 |
|---|---|---|---|---|
| `overview` | 개요 | `오늘 진행 중이에요`/`종료된 이벤트예요`/`행사까지 N일 남았어요`/`곧 시작해요` (`:38-45`) | – | 이 문서 STAT-02 |
| `stats` | 통계 | 통계 | – | STAT-01 |
| `tickets` | 발급 현황 (배지=발급 수, `aria-label="발급 N장"`) | 발급 현황 | 입장권 | TIX |
| `issue` | 발급 | 입장권 발급 | 입장권 | TIX (`&mode=bulk`이면 CSV, `:607-608`) |
| `revenue` | 매출 | 매출 | 입장권 | REV |
| `movements` | 실시간 입·퇴장 (당일만 배지 `지금 장내 N명`) | 실시간 입·퇴장 | 현장 운영 | TIX-21 |
| `gates` | 게이트 (배지 `x/y`, `게이트 y곳 중 x곳 연결`) | 게이트 | 현장 운영 | 게이트 에이전트 |
| `booths` | 부스 | 부스 | 현장 운영 | 부스 에이전트 (COUPON 전제조건만) |
| `coupons` | 쿠폰 (`&booth={boothId}`, `:375-378`) | 쿠폰 | 현장 운영 | COUPON |
| `chat` | 장내 채팅 | 장내 채팅 | 장내 소통 | 다른 에이전트 |
| `ads` | 알림판 (배지 `승인 대기 N건`) | 알림판 | 장내 소통 | 다른 에이전트 |
| `venue` | 행사장 정보 | 행사장 정보 | 관람객 안내 | 다른 에이전트 |
| `settings` | 이벤트 설정 (`&sec=` 섹션 스크롤, `:361,369-372`) | 이벤트 설정 | 설정 | TIX/REV/GROUP |

`settings`의 섹션 id(`SETTINGS_TABS`, `:84-87`): `settings-event`(이벤트 정보), `settings-schedule`(일정), `settings-policy`(재입장 · 퇴장), `settings-face`(얼굴 입장), `settings-crowd`(혼잡도), `settings-invite`(초대), `settings-fields`(발급 항목), `settings-price`(입장료), `settings-delete`(이벤트 삭제). 상단 빠른 이동 `nav.settings-quick[aria-label="설정 항목"]`. `sec=` 값은 id에서 `settings-` 뺀 것(예 `?tab=settings&sec=price`, `sec=fields`, `sec=crowd`). 폼 변경 시 하단 `div.save-bar[role=region][aria-label="저장하지 않은 변경"]`에 `되돌리기` / `변경 사항 저장`(`:2230-2236`) — details/policy/face/crowd/invite 5개 폼은 이 바로 한꺼번에 저장(`SETTINGS_ORDER`, `:83`), 일정·발급 항목·입장료는 각자 즉시 저장.

보유자 페이지 `?view=` 값: `ticket`(기본) `coupons` `chat` `ads` `venue` `group` (+`&invite=1`) (`T/components/TicketPage.tsx:36-37,146-157`).

---

### 2. 백엔드 엔드포인트 인덱스 (이 영역)

#### `TicketAdminController` (`BE/ticket/controller/TicketAdminController.java`, prefix `/api/admin`)
| 메서드 경로 | 줄 | 요약 |
|---|---|---|
| GET `/sessions` | 113 | 전체 이벤트 + ticketCount/boundCount/insideCount (소유 필터 없음) |
| POST `/sessions` | 131 | 생성(name, venue, startsAt ISO, gateOpensAt ISO) 201 |
| PUT `/sessions/{id}` | 147,160 | 이름·장소·시작·입장시각·testEvent (일정 있으면 시작/입장 무시) |
| PUT `/sessions/{id}/policy` | 187 | 재입장·혼잡·날짜기준·위치·얼굴·좌석/등급 카탈로그·초대 (SessionPolicyService) |
| POST `/sessions/{id}/tickets` | 203 | 단건 발급(email, phone, seat, tier, values, notify, pass, price) 201 |
| POST `/sessions/{id}/tickets/bulk` | 257 | 일괄 발급(rows ≤500, notify) |
| POST `/sessions/{id}/tickets/resend` | 332 | 같은 링크 재전송(ticketIds ≤5000, first) |
| POST `/sessions/{id}/tickets/status` | 343 | 대량 비활성/복구 |
| POST `/sessions/{id}/tickets/invite-quota` | 353 | 대량 초대 인원 |
| PUT `/tickets/{ticketId}/invite-quota` | 360 | 단건 초대 인원(null=등급 기본값) |
| POST `/sessions/{id}/tickets/check` | 385 | 이미 live 입장권이 있는 이메일(≤20000) |
| GET `/tickets/{ticketId}/group` | 403 | 콘솔 일행 |
| GET `/tickets/{ticketId}/history` | 411 | 입·퇴장 50건 + 쿠폰 |
| POST `/tickets/{ticketId}/status` | 436 | 단건 비활성/복구 |
| DELETE `/tickets/{ticketId}?force=` | 446 | 삭제 |
| POST `/tickets/{ticketId}/link` | 456 | 새 링크(회전), body `{notify}` |
| GET `/tickets/{ticketId}/link` | 470 | 보관된 링크 조회(무변경) |
| POST `/sessions/{id}/fields` | 492 | 발급 항목 추가 201 |
| PUT `/fields/{fieldId}` | 522 | 이름/값 목록 수정 |
| DELETE `/fields/{fieldId}` | 549 | 항목 삭제 |
| PUT `/sessions/{id}/zones` | 584 | 장소별 수용 인원 |
| DELETE `/sessions/{id}?force=` | 617 | 이벤트 삭제 |
| GET `/sessions/{id}/tickets?page&size&q&filter&day` | 650 | 목록(size 1~200, filter ALL/UNCLAIMED/BOUND/INSIDE/REVOKED/LIVE/INVITED) |
| GET `/sessions/{id}/tickets/summary` | 707 | 상태별 카운트, 사용 중 좌석/등급/값 |
| GET `/sessions/{id}/booths` | 794 | 부스+쿠폰 종류 통계 |
| POST `/booths/{boothId}/offers` | 815 | 쿠폰 종류 추가 201 |
| POST `/offers/{offerId}/active` | 826 | 중지/재개 |
| DELETE `/offers/{offerId}` | 833 | 종류 삭제 |
| POST `/sessions/{id}/booths` | 839 | 부스 생성(+단말 1대 자동) |
| DELETE `/booths/{boothId}` | 852 | 부스 삭제(단말 포함) |
| POST `/sessions/{id}/coupons` | 873 | 쿠폰 발급(offerId, ticketIds[]/match, quantity) 201 |
| GET `/sessions/{id}/coupons` | 908 | 쿠폰 목록 + counts |
| POST/PUT/DELETE `/sessions/{id}/gates`, `/gates/{gateId}/…` | 956-1148 | 게이트(다른 에이전트) |
| GET `/sessions/{id}/occupancy` | 1152 | 장내/최근/게이트별/장소별 |
| GET `/sessions/{id}/anomalies` | 1165 | 반복 거부·불가능 이동·오프라인 충돌 (**UI 미사용, API 전용**) |
| POST `/tickets/{ticketId}/movement` | 1183 | 콘솔 입·퇴장(테스트 이벤트 전용) |

#### 기타 콘솔 컨트롤러
- `CouponAdminController` (`/api/admin`): PUT `/offers/{offerId}` `:42`, POST `/sessions/{id}/coupons/status` `:49`, GET `/sessions/{id}/coupons/export` `:64`.
- `RevenueController` (`/api/admin/sessions/{id}`): GET `/prices` `:25`, PUT `/prices` `:32`, POST `/tickets/price` `:39`, GET `/revenue` `:51`.
- `EventStatsController`: GET `/api/admin/sessions/{id}/stats?from&to` `:29`.
- `ScheduleAdminController` (`BE/ticket/schedule/ScheduleAdminController.java`): GET `/api/admin/sessions/{id}/schedule` `:15`, PUT `/days` `:21`, POST `/passes` `:26`, PUT `/passes/{passId}` `:31`, DELETE `/passes/{passId}` `:37`.

#### 보유자 컨트롤러 (`/api/tickets/{sessionId}/{token}`)
- `TicketController` (`BE/ticket/controller/TicketController.java`): GET `` `:47` (보기), POST `/passkey/options` `:80`, POST `/passkey/finish` `:92`, POST `/present` `:104`, POST `/coupons/{couponId}/present` `:118`, POST `/recover` `:134`, GET `/crowding` `:160`, GET `/face` `:166`, POST `/face/consent|enroll|withdraw` `:178,189,197` (얼굴은 다른 에이전트).
- `InviteController` (`…/invites`): GET `:22`, POST `:27`, PUT `/{ticketId}/name` `:35`, POST `/{ticketId}/resend` `:42`, DELETE `/{ticketId}` `:48`.
- 모든 `/api/tickets/**`에 `MobileGateInterceptor` (`BE/ticket/config/TicketWebConfig.java:16`).
- 실시간: `/ws/tickets/{sessionId}/{token}`(등록+열람 확인된 경우만), 콘솔 `/ws/admin/sessions/{id}`.

---

### 3. 이벤트(세션) 관리

#### TIX-01 콘솔 진입과 `canTickets` 권한
- 행위자: 주최측 관리자 / 권한 없는 관리자 / 익명.
- 라우트: `/tickets`, `/tickets/admin/:id`, `/tickets/sessions/new`.
- UI: 권한 없음 → `<h2>권한이 없어요</h2>`, eyebrow `NO ACCESS`, `로그인 계정: {email}` (`S/components/RequireAdmin.tsx`). 미로그인 → `/tickets/login?next=%2Ftickets…` 리다이렉트. 존재하지 않는 id → `p.console-none` `이 이벤트를 찾을 수 없어요. 이벤트 목록으로 돌아가세요.` (`TicketAdmin.tsx:1280-1282`).
- 백엔드: `SecurityConfig.java:108` + `grants` `:62-68`; 세션 정보 `GET /api/auth/session`.
- 규칙/엣지: 계정 권한이 바뀌면 다음 요청에서 `AdminSessionCheck`가 세션을 갱신(`SecurityConfig.java:145`). OIDC 사용자 불일치(0.1). 소유권 격리 없음(0.2).
- 테스트: canTickets=false 계정(계정 관리에서 만들어야 함—스테이지 계정 생성은 owner 권한 필요, 실데이터 주의). API 403 확인은 `request.get('/api/admin/sessions')`.

#### TIX-02 이벤트 목록
- 행위자: 관리자. 라우트 `/tickets` (세션 미선택).
- UI: 제목 `이벤트 관리` + `span.count`; `Link.btn-primary` `이벤트 추가` → `/tickets/sessions/new` (`TicketAdmin.tsx:1270-1277`). `EventTable`(`T/components/EventTable.tsx`): 기간 라디오 `input[name="event-period"]` 값 `all`/`active`/`past` 라벨 `전체`/`오늘·예정`/`종료`(`:36-38,57-65`), 검색 `input[type=search][placeholder="이벤트명·장소 검색"]`, 체크 `테스트 이벤트 보기`(`:72-75`, 기본 숨김 추정), 표 `table.console-table.event-table` 열 `상태 이벤트 일시 입장 시작 장소 발급 등록 장내`, 이벤트명 링크 `/tickets/admin/{id}`(`:96`), 테스트 표시 `span.pill.pill-warn` `테스트`. 비었을 때 `첫 이벤트를 만들어 보세요` + `이벤트 만들기`(`:42-49`).
- 백엔드: GET `/api/admin/sessions` (`TicketAdminController.java:113`).
- 엣지: 상태 라벨 `오늘/예정/종료`는 `eventWhen`(`T/console/model.ts`, 서울 +9h, `dayCloseHour` 반영). 실데이터 이벤트가 섞여 있으므로 검색으로 자기 이벤트만 좁혀서 검증.

#### TIX-03 이벤트 생성
- 라우트 `/tickets/sessions/new` (`T/components/SessionCreate.tsx`).
- UI: `FormHead` 제목 `이벤트 추가`; `input#name[name=name]` 라벨 `이벤트 이름`(required, placeholder `2026 봄 콘서트 1회차`), `input#venue[name=venue]` `장소 선택`, `input#startsAt[type=datetime-local]` `시작 시각`(required), `input#gateOpensAt[type=datetime-local]` `개찰 시각 선택`; 버튼 `이벤트 만들기`(진행 중 `만드는 중…`), `취소`(→`/tickets`). 에러 `p.error-text[role=alert]`.
- 백엔드: POST `/api/admin/sessions` (`TicketAdminController.java:131-140`). 필수 `name`(`이벤트 이름을 입력해 주세요.`), `startsAt` ISO(`시작 시각을 ISO 형식으로 입력해 주세요.`), `gateOpensAt` ISO(`개찰 시각을…`).
- 주의/엣지:
  - **생성 후 새 이벤트가 아니라 `/tickets` 목록으로 이동**(`SessionCreate.tsx:34`). 테스트는 목록에서 이름으로 찾아 클릭.
  - 생성 시점에는 개찰>시작 검증이 **없다**(수정 시에만 `입장 시각은 시작 시각보다 앞서야 해요.` `:174-177`).
  - 생성 폼에는 **수용 인원·가격·위치 정책·모바일 정책·다일 일정 필드가 없다**. 이들은 생성 후 설정에서: 장소별 정원(TIX-09), 입장료(REV-01), 위치(TIX-08, UI 없음), 일정/입장권 종류(TIX-06). 모바일 정책은 이벤트 단위가 아니라 서버 전역 env(`TICKET_MOBILE_ONLY`).
  - datetime-local은 브라우저 로컬 TZ로 해석 → Playwright `timezoneId: 'Asia/Seoul'` 고정 권장.

#### TIX-04 이벤트 콘솔 프레임 (EventBar/EventNav/탭 이동)
- 라우트 `/tickets/admin/{id}?tab=…`.
- UI: `div.event-bar[role=region][aria-label="이벤트"]` — 이벤트 전환 `button.eb-switch-button[aria-haspopup=menu]` → `div.eb-menu[role=menu]` 항목 `다른 이벤트`(현재 탭 유지 `/tickets/admin/{other}?tab={tab}`), `모든 이벤트`, `이벤트 추가` (`T/components/EventBar.tsx:38-59`); 메타 `입장 HH:MM부터`, `span.eb-test` `테스트`; 통계 `dl.eb-stats` `발급`/`장내`(당일만)/`게이트 x/y`; 실시간 표시 `span.eb-live.live-{open|retrying|…}` `실시간`/`재연결 중`/`연결 중`; 종료 전 & issue 탭 아닐 때 `Link.btn-primary.eb-issue` `입장권 발급`(`:86-92`).
- 메뉴 `nav.event-nav[aria-label="이벤트 메뉴"]`, 모바일 토글 `button.event-nav-toggle`.
- 백엔드: 진입 시 병렬 GET `tickets/summary`, `occupancy`, `gates`, `booths`, `ads/summary` (`TicketAdmin.tsx:409-413`), 일정 GET `/schedule`(`:260`), 30초 폴링 + `/ws/admin/sessions/{id}`.
- 테스트: 탭은 URL만으로 진입 가능(`page.goto('/tickets/admin/ID?tab=revenue')`). 뒤로가기 시 이전 탭 복원.

#### TIX-05 이벤트 정보 수정 / 테스트 이벤트 전환
- 라우트 `?tab=settings` 섹션 `#settings-event` + `#settings-schedule`(시작/입장 시각 입력은 일정 섹션에 있으나 `form="settings-details"` 소속).
- UI: `form#settings-details`; `input#event-name[name=name]` `이름`, `input#event-venue[name=venue]` `장소`, 체크 `input[name=testEvent]` `테스트 이벤트`(InfoTip); `input#event-starts[name=startsAt]` `시작 시각`, `input#event-gate[name=gateOpensAt]` `입장 시작 (선택)` (`TicketAdmin.tsx:1849-1910`). 저장은 save-bar `변경 사항 저장`. 테스트 이벤트를 켜면 확인 대화상자 제목 `테스트 이벤트로 바꿀까요?` 확인 `테스트 이벤트로 저장`(`:2316-2331`). 성공 알림 `이벤트 정보를 저장했어요. 발급된 입장권에도 바로 반영됩니다.`
- 백엔드: PUT `/api/admin/sessions/{id}` (`:147-184`). 일정(days)이 있으면 startsAt/gateOpensAt 변경 무시(`:169-173`). testEvent 변경 감사 로그(`:151-156`).
- 테스트 이벤트 효과: 목록·쿠폰에서 이메일 비마스킹(`:739-741`, `CouponAdminController.java:70,83`), 콘솔 입·퇴장 허용(TIX-19). 실이벤트는 `a***@domain` 마스킹(`TicketService.mask` `:829-834`).

#### TIX-06 다일 일정과 "입장권 종류(pass)" — 발급/목록 연동
- 일정 편집 UI 자체는 `ScheduleSettings`(`T/components/ScheduleSettings.tsx`, 다른 에이전트 영역). 이 영역과 닿는 부분만:
  - 일정 시작: `여러 날 진행하기` 버튼 → 시작일/종료일 date 입력, 일자별 `{DAY} 이름/입장 시작/입장 마감` 입력(aria-label), `운영/휴관` 스위치, `일정 저장`(`:75-123`), `하루짜리로 바꾸기`. 입장권 종류: `종류 추가`(이름 기본 `종류 N`), `input[aria-label="입장권 종류 이름"]`, 날짜 칩 그룹 `aria-label="{name} 입장 가능한 날"` 내 `전 일정`/일자 버튼, `저장`, `삭제`(발급분 있으면 비활성) (`:137-187`).
  - 서버 규칙(`BE/ticket/schedule/ScheduleService.java`): 일 ≤800(`:41,81`), 종류 ≤20(`:42,112`), 종류 이름 ≤30·중복 불가, 일정에 없는 날짜 거부 `일정에 없는 날짜예요: …`, 발급된 종류 삭제 409 `이 종류로 발급된 입장권이 N장 있어서 지울 수 없어요.`(`:125-131`), 일자 이름 ≤20, 마감≤시작 거부.
- 발급 화면: 종류가 있으면 `select#ticket-pass` 라벨 `입장권 종류`, 옵션 `전 일정`(=null), 하단 `입장 가능: …` (`T/components/IssuePanel.tsx:184-189`). CSV 열 `입장권 종류`(별칭 `종류`,`pass`,`패스`) — 종류 이름으로 매칭(`IssuePanel.tsx:385`). 서버 `passOf` → `resolvePass`(id 또는 이름, 없으면 400 `입장권 종류 '…'을(를) 찾을 수 없어요.`) (`TicketAdminController.java:227-230`, `ScheduleService.java:140-147`).
- 발급 현황: 종류 열 `입장권 종류`(null=`전 일정`), 열린 날 2개 이상이면 칩 그룹 `div.chip-row.ticket-days[aria-label="입장 가능한 날로 보기"]` 버튼 `모든 날` / `{label} {M.D (요일)} 입장 가능` → `?day=YYYY-MM-DD` (`TicketAdmin.tsx:1383-1392`, 서버 `:663-669` 잘못된 날짜 400 `날짜 형식을 확인해 주세요.`).
- 초대받은 입장권은 초대자의 pass를 상속(`TicketService.java:182-185`).
- 보유자 표시는 TIX-27.

#### TIX-07 재입장·퇴장 정책 & 날짜 기준 시각(day-close hour)
- UI `#settings-policy` 폼(`TicketAdmin.tsx:1911-1987`): `select#policy-mode[name=reentryMode]` `재입장` 옵션 `불가`(DISABLED)/`횟수 제한`(LIMITED)/`무제한`(UNLIMITED); `input#policy-max[name=reentryMax]` `재입장 횟수`; `input#policy-grace[name=reentryGraceMinutes]` `퇴장 후 유효(분)`; `input#policy-cooldown[name=reentryCooldownSeconds]` `중복 스캔 무시(초)`; `select#policy-unmatched[name=unmatchedExit]` `퇴장 미스캔` (`안내 데스크에서만 정리`/`다시 들어올 때 자동 보정`/`시간이 지나면 자동 퇴장`, `model.ts UNMATCHED_LABEL`); 체크 `퇴장 스캔 필수`(`exitScanRequired`); `select#day-close-hour[name=dayCloseHour]` `날짜 기준 시각`(0~23, `자정`/`새벽 N시`/`오후 N시` 표기 `hourLabel`); 체크 `이 시각이 지나면 자동 퇴장`(`dayCloseExit`). 빈 숫자칸 클라이언트 거부 `{라벨}에는 0 이상의 숫자를 입력해 주세요.` 성공 `정책을 저장했어요. 다음 스캔부터 적용됩니다.`
- 백엔드: PUT `/policy` → `SessionPolicyService.update` (`BE/ticket/service/SessionPolicyService.java:62-96`): 모드/미스캔 enum 검증, reentryMax 0~1000, grace 0~10080, cooldown 0~3600, dayCloseHour 0~23(`날짜 기준 시각은 0시부터 23시 사이예요.`), 일정 있는 경우 시각 변경이 그날 마감<시작을 만들면 400(`ScheduleService.checkDayTurn` `:202-212`), 저장 후 첫날 시작 시각 재동기화(`syncStart`). 전부 검증 후 한 트랜잭션.
- 날짜 경계 의미: `VenueDay.of(t) = (서울시각 − closeHour)의 날짜` (`BE/ticket/service/VenueDay.java:19-21`). 자동 퇴장은 `TicketMaintenance.closeYesterday` 5분 주기(초기 150초) (`TicketMaintenance.java:105-110`).
- 보유자 화면 영향: `남은 재입장 N회`(LIMITED일 때, `TicketPage.tsx:765-767`, 서버 `TicketService.reentryRemaining` `:823-827`).
- 테스트 난점: 자동 퇴장/날짜 넘김은 실제 시간 경과 필요 → 현재 시각 직후로 `dayCloseHour`를 맞추고 ≥5분 대기, 또는 생략.

#### TIX-08 위치 바인딩 (geoMode OFF/ADVISE/ENFORCE) — **UI 없음, API 전용**
- 프런트 전체에 `geoMode`/`venueLat` 입력이 없다(검색 결과 0건). 설정은 PUT `/api/admin/sessions/{id}/policy` body `{geoMode:'ENFORCE', venueLat, venueLon, geoRadiusMeters}`로만 가능. 검증: 모드 enum(`위치 정책은 OFF, ADVISE, ENFORCE 중 하나여야 해요.`), 위경도 범위, 반경 0~100000 (`SessionPolicyService.java:132-146`).
- 동작: `GeoCheck.active` = 모드≠OFF && 좌표 있음(`BE/ticket/service/GeoCheck.java:29-32`). 보유자 화면 `event.geoCheck`(`TicketService.java:787`)가 true일 때만 QR 열기 전에 위치 요청. 판정: 위치 없음 → `ok=null` note `위치 정보 없음`; accuracy>500m → `위치 정확도 부족`; 거리>반경 → `ok=false` `공연장 반경 밖` (`GeoCheck.java:34-47`). ENFORCE에서 ok=false는 403 `공연장 근처에서만 입장 코드를 열 수 있어요.`, **위치 없음·정확도 부족(권한 거부, 4초 시간 초과 포함)도 403** `위치를 확인하지 못해 입장 코드를 열 수 없어요. 브라우저의 위치 권한을 켜고 공연장 근처에서 다시 시도해 주세요.` (`GeoCheck.enforce`, 2026-12-19 결정). 거부된 뒤 다시 누르면 캐시 없이 새 위치를 읽는다. ADVISE·OFF는 그대로: 그랜트에 geoOk/거리만 기록, 응답 `locationNote`. 콘솔 `입장 처리`는 위치와 무관.
- 등록(claim)·VIEW에는 위치를 묻지 않음(`T/ticket/passkey.ts:89-95`).
- 테스트: API로 ENFORCE 설정 → `context.setGeolocation` 먼 좌표 + accuracy 50 → `입장하기` 시 에러 문구; 가까운 좌표 → QR. 권한 거부·정확도 부족은 ENFORCE에서 거부되는지 확인.

#### TIX-09 혼잡도 기준 · 장소별 수용 인원(capacity)
- 이벤트 단위 총 정원 개념은 없다. "수용 인원"은 게이트 `zone`(장소)별 정원.
- UI `#settings-crowd`(`TicketAdmin.tsx:2029-2071`): `input#crowd-busy[name=crowdBusyPercent]` `'혼잡' 기준 (%)`, `input#crowd-steady[name=crowdSteadyPercent]` `'보통' 기준 (%)`, 장소별 `input#zone-{zone}[name="zone:{zone}"]` `{zone} 정원`(게이트 zone이 있어야 보임, 부스 단말 제외 `:1263-1266`). 저장은 두 요청 순차(`/policy` → `/zones`), 두 번째 실패 시 `혼잡 기준(%)은 저장했지만 장소별 정원은 저장하지 못했어요.` (`:1075-1102`). 성공 `혼잡도 기준을 저장했어요.`
- 백엔드: 혼잡 1~100, steady<busy(`'보통' 기준은 '혼잡' 기준보다 낮아야 해요.`) (`SessionPolicyService.java:116-125`); PUT `/zones` 0/null=삭제, >1,000,000 400(`TicketAdminController.java:584-605`); 저장 시 `CROWDING` 실시간 푸시. 보유자 `GET /crowding`(`TicketController.java:160-164`, 화면 `Crowding` 컴포넌트, 1분 폴링).
- 테스트: 게이트를 하나 만들어야 zone 입력이 나타남(게이트 생성은 다른 에이전트 영역이지만 `#gate-new-zone` 입력 + `게이트 추가`로 간단히 가능).

#### TIX-10 발급 항목(좌석·등급·추가 항목)
- UI `#settings-fields`(`TicketAdmin.tsx:2141-2203`): 고정 카드 `등급`(TIER)·`좌석`(SEAT)은 `CatalogEditor`(placeholder `예: VIP · 입력하고 추가` / `예: A-12 · 입력하고 추가`), 값 넣으면 필드 자동 생성(라벨 `등급`/`좌석`, `:748-760`), `{등급|좌석} 쓰지 않기` → 확인 `'{label}' 항목을 지울까요?` 버튼 `항목 삭제`. 추가 항목: `input#field-label[name=label]` `이름`(maxLength 40, placeholder `구역, 트랙, 식사…`) + `항목 추가` → 알림 `항목을 추가했어요. 발급 화면에서 바로 쓸 수 있습니다.`; 카드별 `항목 삭제`.
- 백엔드: POST `/sessions/{id}/fields`(`:492-520`): 라벨 필수·≤40, kind SEAT/TIER/CUSTOM, 같은 이름(대소문자 무시) 409 `같은 이름의 항목이 이미 있어요.`, SEAT/TIER 각 1개 409 `'{label}' 항목이 이미 그 역할을 맡고 있어요.`, 최대 20개. PUT `/fields/{id}` 이름 변경 시 모든 입장권 attributes 키도 이름 변경(`TicketService.renameField` `:676-698`). DELETE는 발급분 값 유지(`:549-555`). 카탈로그 최대 2000개, 쉼표/줄바꿈 분리(`SessionPolicyService.catalogue` `:208-216`).
- 발급 시 검증: 값 목록이 있으면 목록 밖 값 400 `이 이벤트의 {label} 목록에 없는 값이에요: {v}` (`TicketService.java:464-472`); 좌석은 `(session_id, seat)` 유니크 → 409 `{seat} 좌석은 이미 발급되었어요.` (`:312-316`). 발급 화면은 사용 중 좌석을 선택지에서 표시/제외(`takenSeats`), 상단 `남은 좌석 N석`/`제한 없음`(`IssuePanel.tsx:59,91`).

#### TIX-20 이벤트 삭제
- UI `#settings-delete` 버튼 `이 이벤트 삭제`(`TicketAdmin.tsx:2217-2228`; 당일이면 `오늘 진행 중인 이벤트입니다. 이벤트가 끝난 뒤에 지우는 것을 권해요.`) → 확인 제목 `이벤트를 삭제할까요?`, details `발급된 입장권/등록 완료/입장 이력/현재 장내/등록된 단말`, **이벤트 이름 타이핑** `input#confirm-text`(라벨 `확인을 위해 {name} 를 입력해 주세요`), 버튼 `영구 삭제`(`:2655-2671`, `S/components/ConfirmDialog.tsx`). 성공 → `이벤트를 삭제했어요.` + `/tickets`.
- 백엔드: DELETE `/sessions/{id}?force=` (`:617-637`): force 없이 발급/입장 이력 있으면 409 `발급된 입장권 N장(입장 이력 M건)이 있어요. 정말 지우려면 force=true로 다시 요청해 주세요.` UI는 항상 `force=true`(`:790`). 이미지 파일도 삭제.
- 테스트 정리 단계로 사용. 삭제 후 그 이벤트 입장권 링크 → 404 `입장권을 찾을 수 없어요.`

---

### 4. 발급 (콘솔)

#### TIX-11 단건 발급
- 라우트 `?tab=issue` (탭 `button#issue-tab-single[role=tab]` `한 명씩`; 패널 `#issue-panel-single`) (`IssuePanel.tsx:60-111`). 상단 통계 `p.issue-stats`.
- UI(`IssuePanel.tsx:151-241`): `input#ticket-to[name=email][type=email]` `받는 사람 이메일`(required); (종류 있으면) `select#ticket-pass`; 항목별 `select|input#field-{fieldId}[name="field:{label}"]`(값 목록 있으면 select, 옵션 `선택 안 함`); `input#ticket-price` `입장료` 힌트 `비워 두면 {N원}` 또는 `선택 · 매출 보고서용`(숫자만, 9자리); `input#ticket-phone[name=phone]` `휴대폰 선택 · 문자로도 보내요`; 체크 `label.issue-notify` `입장권 링크를 메일로 보내기`(휴대폰 입력 시 `…메일·문자로 보내기`, 기본 체크); 버튼 `발급하기`(진행 `발급 중…`). 하단 링크 `이벤트 설정 › 발급 항목`(`?tab=settings&sec=fields`).
- 결과 카드 `section.issue-done`(`:254-330`): 제목 `h3#issue-done-title` = `{email} 에게 보냈어요` / `문자로 보냈어요` / `링크를 만들었어요`; notify인데 메일 실패 시 `메일을 보내지 못했어요. 아래 링크나 QR로 직접 전해 주세요.`; `dl.issue-done-facts` `입장권`(ref, `.mono`)·항목값·`전달`(`메일`/`문자`/`메일·문자`/`직접 전달`, `model.ts DELIVERY`)·등록 기한(`M. D. HH:MM까지 (N시간)`—스테이지는 약 87600시간); 링크 + `링크 복사`(`복사했어요`); QR `figure.issue-done-qr`(링크 QR); `이어서 발급`, `발급 현황에서 보기`(→ `?tab=tickets` + 해당 행 상세).
- 백엔드: POST `/sessions/{id}/tickets` (`TicketAdminController.java:203-213`) → `TicketService.issue`(`:173-221`)/`create`(`:273-319`).
- 규칙/엣지:
  - **이벤트×이메일당 live(비 REVOKED) 1장**: 409 `{email} 주소로 발급된 입장권이 이미 있어요. 기존 입장권을 삭제하거나 비활성화한 뒤 다시 발급해 주세요.` (`:284-287`, 판정은 `issued_to_email` 기준 `TicketRepository.java:168-169`). 세션 행 잠금으로 동시 발급 직렬화.
  - 이메일 형식 400 `이메일 주소 형식을 확인해 주세요.`; 휴대폰 9~20자리 아니면 400 `휴대폰 번호를 확인해 주세요.`(`:500-507`).
  - `notify:false` → 메일 없음, `deliveredVia=LINK`. 메일 실패해도 입장권은 커밋됨(링크는 결과 카드에 1회 노출 + 이후 `링크 보기`).
  - 응답 `url`, `claimExpiresAt` 포함. 토큰은 HMAC + 암호화 보관(`tokenCipher`)이라 나중에 조회 가능.
  - 가격: `price`(또는 `입장료`/`금액` 키) 있으면 그 금액, 없으면 가격표(등급→기본) (REV-02).
- 테스트: `taijun+tix11-{run}@localhost.localdomain`로 발급 → `/var/mail/taijun`에서 제목 `[{이벤트명}] 입장권이 발급되었어요`, 본문 URL 추출 및 TTL 문장 `87600시간` 확인. 같은 주소 재발급 409 문구.

#### TIX-12 일괄 발급 (CSV/붙여넣기)
- 라우트 `?tab=issue&mode=bulk`, 탭 `button#issue-tab-bulk` `여러 명 한꺼번에 (CSV)`, 패널 `#issue-panel-bulk`. 3단계 `ol.issue-steps[aria-label="단계"]`.
- 1단계(`IssuePanel.tsx:478-530`): 파일 드롭/선택 영역 `CSV 파일을 끌어다 놓거나 눌러서 고르세요`(파일 input — Playwright `setInputFiles`), 또는 `textarea#issue-bulk-text.bulk-text`(라벨 `명단 붙여넣기`, visually-hidden) + `다음: 확인하기`. 오른쪽 `aside.issue-columns` `이 이벤트의 열` + `양식 내려받기`(파일명 `입장권-발급-양식.csv`).
  - 인식 열(`:376-388`): `이메일`(email/이메일/메일, 필수), 각 발급 항목 라벨(좌석: seat/좌석, 등급: tier/등급/권종), `휴대폰`(phone/휴대폰/전화/연락처), 종류 있을 때 `입장권 종류`, `입장료`(입장료/금액/가격/결제 금액/price/amount).
- 2단계(`:597-665`): 제목 `{파일명|붙여넣은 명단} · N행`, `ul.issue-tally[aria-label="확인 결과"]` `발급 N` + 문제별 `… · 건너뜀`. 문제 종류(`S/components/BulkImport.tsx:20,71-83`): `필수 값 없음`, `이메일 형식 확인`, `파일 안에서 중복`, `이미 있는 주소`(사전 POST `/tickets/check`). 필터 `건너뛸 행만 (N)`/`전체 (N)`, `다른 파일로 바꾸기`, `이전`, 제출 `N장 발급하기`. 안내 `메일은 발급한 뒤 결과에서 따로 보내요.`
- 3단계(`:531-595`): `N장 발급했어요`/`한 장도 발급하지 못했어요`; 숫자 `발급 · 아직 안 보냄`/`미리 건너뜀`/`발급 중 실패`; `발급한 N명에게 메일 보내기` → 확인(메시지 `방금 발급한 입장권마다 받는 사람에게 링크를 보내요. 보낸 메일은 되돌릴 수 없어요.`, 버튼 `메일 보내기`) → `N명에게 메일을 보냈어요`; `발급되지 않은 행` 목록 + `발급 안 된 행 내려받기`(파일 `발급-안-된-N행.csv`), `다른 명단 넣기`, `발급 현황에서 보기`.
- 백엔드: POST `/tickets/bulk` (`TicketAdminController.java:257-302`): 행 없음 400 `발급할 행이 없어요.`, **>500행 400 `한 번에 500행까지 올릴 수 있어요.`**(프런트에 청크 분할 없음), 행별 독립 성공/실패(`error` = 서버 reason). **UI는 항상 `notify:false`로 발급**(`IssuePanel.tsx:419`) 후 POST `/tickets/resend` `{ticketIds, first:true}`로 메일(`TicketAdmin.tsx:597-604`) → 이 메일에는 TTL 문장이 없음(0.4 표).
- 엣지: 가격 셀 잘못되면 그 행만 400 `입장료는 0원 이상의 숫자로 입력해 주세요.`; 좌석 중복/목록 밖 값/없는 종류는 행 실패. `/tickets/check` 20,000건 제한.

#### TIX-13 링크 다시 보내기 (같은 링크)
- UI: 발급 현황 선택 바 `링크 다시 보내기`(REVOKED 제외), 상세 `링크 다시 보내기`(`TicketAdmin.tsx:1397-1398,1561-1562`). 알림 `N장에 입장권 링크를 다시 보냈어요.` + 건너뛴 사유. 이중 클릭 방지(`resending` ref).
- 백엔드: POST `/sessions/{id}/tickets/resend` (`:332-337`) → `TicketService.resendLinks`(`:401-448`). 건너뜀 사유: `이 이벤트의 입장권이 아니에요.`, `비활성화된 입장권이에요.`, `링크를 보관하기 전에 발급되어 다시 볼 수 없어요. 새 링크로 재발급해 주세요.`, `메일·문자를 보내지 못했어요.` 수신자=holderEmail 우선. **claim 기한 연장 없음**, 바인딩 유지.
- 테스트: 메일 제목 `[{이벤트명}] 입장권 링크를 다시 보내 드려요`, URL이 최초와 동일한지 비교.

#### TIX-14 발급 현황(목록·필터·검색·상세)
- 라우트 `?tab=tickets`.
- UI(`TicketAdmin.tsx:1343-1594`): `ListFilter`(`T/components/ListTools.tsx:54-72`) 검색 `input[type=search][placeholder="참조·좌석·등급·이메일·휴대폰으로 찾기"]`(280ms 디바운스), 칩 `div.inner-tabs[role=tablist] > button[role=tab]` `전체`/`미등록`/`등록 완료`/`장내`/`비활성`/(있을 때)`초대받은 입장권` (filter 값 ALL/UNCLAIMED/BOUND/INSIDE/REVOKED/INVITED). 표 `table.console-table.ticket-list`: 헤더 체크 `aria-label="이 페이지 전체 선택"`, 행 체크 `aria-label="{ref} 선택"`, 참조 버튼 `button.ticket-ref[aria-expanded]`, 열 `입장권`/(`입장권 종류`)/(항목들)/(`입장료` — `미기록` 또는 `N원`)/`상태`(`span.pill` `미등록`/`등록 완료`/`비활성`)/`입장 상태`(`미입장`/`장내 · HH:MM`/`퇴장 · HH:MM`)/`받는 사람`(+초대 메모)/`전달`/`링크 보기`(`button.btn-tiny`). 페이지네이션 `nav.pager[aria-label="쪽 이동"]` `첫 쪽`/`마지막 쪽`, 50장/쪽. 비활성 행 `tr.is-off`.
- 선택 바 `div.bulk-bar[role=region][aria-label="선택한 입장권 작업"]`: `N장 선택됨`, `링크 다시 보내기`, `쿠폰 주기`, `입장료 기록`, (비활성 포함 시) `다시 사용하기`, `비활성화`(danger), `선택 해제`. 검색/필터/페이지 바뀌면 선택 초기화(`:434`).
- 상세 `aside.ticket-detail[aria-label="{ref} 상세"]`, 닫기 `button.sheet-close[aria-label="상세 닫기"]`: 태그, `dl.ticket-detail-facts` `받는 사람`/`등록`(시각/`등록됨`/`아직 안 함`)/`전달`(+`재발급 N회`)/`휴대폰`/(초대받은 경우 `초대한 사람` 링크 버튼, `부를 이름`)/(아니면 `초대 인원` GROUP-02)/`입장 N회 (재입장 M)`; 섹션 `입·퇴장 기록`(최대 8건, `입장/퇴장/거부/중복/양도` 라벨 `model.ts OUTCOMES`), `쿠폰`(`사용함`/`무효`/`미사용`); 액션 `링크 보기`, `링크 다시 보내기`, (테스트 이벤트) `입장 처리`/`퇴장 처리`, (부스 쿠폰 있을 때) `쿠폰 주기`; 위험 영역 `되돌리기 어려운 작업`: `새 링크로 재발급`, `다시 사용하기`/`비활성화`, `삭제`.
- 백엔드: GET `/sessions/{id}/tickets` (`:650-701`, size 1~200, 잘못된 filter 400 `알 수 없는 필터예요: …`), `/tickets/summary`(`:707-736`), `/tickets/{id}/history`(`:411-433`), 실시간/30초 갱신.
- 엣지: 실이벤트는 이메일 마스킹(`a***@x`). 검색 `q`는 참조/좌석/등급/이메일/휴대폰.

#### TIX-15 링크 보기 (보관 링크 조회, 무변경)
- UI: 행 `링크 보기` 또는 상세 `링크 보기` → 상세 안 `IssuedLink`(`T/components/IssuedLink.tsx`) `code`(URL), `링크 복사`(`복사됨`), `열기`(새 탭), `문자로 보내기`(`sms:`), (Web Share 가능 시) `공유 (카카오톡 등)`; 안내 `이 입장권의 링크입니다. 보는 것만으로는 아무것도 바뀌지 않아요.` (`TicketAdmin.tsx:1523-1525`).
- 백엔드: GET `/tickets/{id}/link` (`:470-486`). 토큰 미보관(구버전) 404 `이 입장권은 링크를 보관하기 전에 발급되어 다시 볼 수 없어요. 재발급하면 그때부터는 언제든 볼 수 있습니다.`
- 위험: 반환 URL은 미등록이면 그대로 claim 가능한 bearer 링크(0.2).

#### TIX-16 새 링크로 재발급 (콘솔, 링크 회전)
- UI: 상세 위험 영역 `새 링크로 재발급 이전 링크와 등록한 기기가 끊겨요` → 확인 제목 `새 링크로 재발급하고 보낼까요?`, details 입장권/받는 사람/상태, 버튼 `재발급하고 보내기`(`TicketAdmin.tsx:1577-1578,2344-2361`). UI 경로는 항상 `notify:true`. 알림 `새 링크를 발급했어요. 이전 링크는 더 이상 열리지 않습니다.`, 새 링크가 상세에 표시.
- 백엔드: POST `/tickets/{id}/link` `{notify}` → `reissueForConsole`(`TicketService.java:328-359`) → `rotate`(`:368-389`): 바인딩 해제, 열린 QR 그랜트 폐기, 새 토큰·새 claim 기한, status REVOKED 유지/그 외 ISSUED, **reissue_count +1**(`TicketRepository.rotateToken` `:412-420`), 얼굴 템플릿 삭제, 실시간 연결 끊기. 메일 제목 `[{이벤트명}] 입장권 링크`.
- 엣지: 콘솔 재발급에는 횟수 제한이 없지만 보유자 복구 한도(2)를 소모 → 콘솔로 2번 재발급 후 보유자 `기기를 바꿨어요`는 429. 이전 링크 → 404 `입장권을 찾을 수 없어요.`(보유자 화면 `입장권을 열 수 없어요`). 등록됐던 브라우저의 열람 표시는 binding 불일치로 즉시 무효.

#### TIX-17 비활성화 / 다시 사용하기 (revocation & restore)
- UI: 단건 상세 `비활성화 링크가 열리지 않고 게이트가 거부해요`(**확인 대화상자 없음**), `다시 사용하기 링크와 게이트가 다시 받아들여요`. 대량: 선택 바 `비활성화` → 확인 `입장권 N장을 비활성화할까요?`(메시지 `…이미 장내에 있는 사람을 내보내지는 않아요…`, 버튼 `비활성화`) (`:2618-2627`), `다시 사용하기`. 알림 `{ref} 비활성화했어요. 링크가 열리지 않고 게이트도 거부합니다.` / `N장을 비활성화했어요…` / `N장을 다시 사용할 수 있어요.`
- 백엔드: POST `/tickets/{id}/status` `{revoked}` (`:436-440`), POST `/sessions/{id}/tickets/status` (`:343-347`). `TicketService.setRevoked`(`:594-627`, 대량 `:636-668`): 비활성 → 그랜트 폐기 + REVOKED; 복구 → 비활성 아니면 409 `비활성화된 입장권이 아니에요.`, 같은 주소 live 입장권 있으면 409 `{emails} 주소로 사용 중인 입장권이 이미 있어요. 한 주소에는 이벤트마다 입장권 하나만 쓸 수 있어서 다시 사용할 수 없어요…`; 복구 상태 = 등록돼 있었으면 BOUND, 아니면 ISSUED. 대량 복구는 전부-아니면-무(선택 내 중복 주소 포함).
- 보유자 영향: 모든 `/api/tickets/{s}/{t}/**`가 410 `사용할 수 없는 입장권이에요.`(`TicketService.resolve` `:727-729`) → 화면 `입장권을 열 수 없어요` + `메일로 받은 링크를 휴대폰에서 직접 열어 주세요.`(`TicketPage.tsx:542-551`). 열려 있던 QR은 그랜트 폐기로 게이트 거부. 복구 후 바인딩은 유지되므로 같은 브라우저 세션이 살아 있으면 바로 다시 보임.
- 매출: 비활성 입장권은 매출에서 제외, `비활성화 N장 제외`(REV-04).

#### TIX-18 입장권 삭제
- UI: 상세 `삭제 같은 이메일로 다시 발급할 수 있게 돼요` → 확인 `입장권을 삭제할까요?`; 입장 이력 있으면 참조(ref) 타이핑 요구 + 경고 `이 입장권과 게이트를 지난 기록까지 함께 사라집니다…`; 버튼 `입장권 삭제`(`:2629-2653`). 알림 `{ref} 입장권을 삭제했어요. [게이트 기록 N건도 함께 지웠습니다.] 이제 {email} 주소로 다시 발급할 수 있어요.`
- 백엔드: DELETE `/tickets/{id}?force=` (`:446-450`) → `TicketService.delete`(`:560-583`): 이동 기록 있고 force 아니면 409 `이 입장권은 게이트를 N번 통과한 기록이 있어요. 기록까지 함께 지우려면 다시 한 번 확인해 주세요.` UI는 entryCount>0이면 force=true. 채팅 차단 정리.
- 보유자: 404 `입장권을 찾을 수 없어요.`

#### TIX-19 콘솔 입·퇴장 처리 (테스트 이벤트 전용)
- UI: `테스트 이벤트`일 때만 상세에 `입장 처리`/`퇴장 처리`(`TicketAdmin.tsx:1563-1570`), 사유 자동 `콘솔 입장 처리 (테스트)`. 알림 `{ref} 입장 처리했어요.`
- 백엔드: POST `/tickets/{id}/movement` `{direction:IN|OUT, reason}` (`:1183-1198`): 실이벤트 403 `콘솔 입·퇴장 처리는 테스트 이벤트에서만 할 수 있어요.`, 방향 검증, 사유 필수. `AdmissionService.staffMove`(method STAFF → 실시간 탭 `콘솔 처리`/장소 `장소 미지정`).
- **E2E 핵심 도구**: 게이트 단말 없이 보유자 "장내" 상태를 만들어 쿠폰/채팅/알림판 열림, 매출 "입장" 집계, 일행 상태를 검증할 수 있다. (재입장 정책이 staffMove에 적용되는지는 `AdmissionService` 확인 필요.)

#### TIX-21 실시간 입·퇴장 탭 / occupancy / anomalies
- UI `?tab=movements`(`TicketAdmin.tsx:2679-2810`): KPI `지금 장내`/`입장한 사람`/`발급`/`입장 거부`; `장소별 혼잡도`(+ `이벤트 설정` 링크 `?tab=settings&sec=crowd`, 게이트 없으면 `등록된 게이트가 없어요.`); `게이트별` 표 `게이트 입장 퇴장 거부 마지막`; `최근 기록` 표 `시각 구분 입장권 게이트 비고`. 개요에서 당일이면 `실시간 입·퇴장 보기` 버튼(`:1305-1307`).
- 백엔드: GET `/occupancy` (`:1152-1162`, 최근 30건), GET `/anomalies` (`:1165-1173`; 거부 3회 이상, 60분 내 불가능 이동, 오프라인 충돌) — **프런트에서 호출하지 않음**(API 테스트만 가능).

---

### 5. 보유자 입장권 (휴대폰)

공통: 라우트 `/tickets/{sessionId}/{token}`, `TicketPage`(`T/components/TicketPage.tsx`). 페이지는 줌 고정(`holdZoom`). 최초 로딩 `입장권을 확인하고 있어요.`

#### TIX-22 링크 첫 열기 (미등록 화면)
- 행위자: 링크를 받은 사람(익명).
- 백엔드: GET `/api/tickets/{s}/{t}` (`TicketController.java:47-63`) → 미등록이면 전체 뷰(`TicketService.view` `:746-804`: ticketRef, seat, tier, `holderEmailMasked`, `claimExpired`, invitation, event{name, venue, startsAt, gateOpensAt, faceEnabled, geoCheck, schedule, claimByPhone…}, presence, coupons) + `suggest`(`new`/`existing`, 같은 연락처로 이전에 등록한 이력 기반 `PasskeyClaim.suggestion` `:45-47`). 잘못된 토큰/다른 세션 404 `입장권을 찾을 수 없어요.`(구분 불가).
- UI(`TicketPage.tsx:716-891`): 카드 `div.access-card.ticket-card`, 제목 `{seat} 좌석` 또는 `입장권`, `dl.ticket-meta` `일시`/`장소`/`등급`/`등록 이메일`(마스킹); 하단 `h3` `입장권 등록` + `ClaimConsent`(`S/components/ClaimConsent.tsx`): 안내 `h3` `처음 등록한 휴대폰에서만 열려요`, 문단 `등록한 뒤에는 이 입장권을 다른 사람에게 전달해도 열리지 않아요…`, 작은 글씨 `같은 Apple 계정이나 Google 계정으로 패스키가 동기화된 내 다른 기기에서는 열 수 있어요.`; **동의 체크** `label.claim-agree > input[type=checkbox]` `제가 받은 입장권이 맞아요`(체크 전 버튼 비활성); 주 버튼 `button.btn-primary` `이 휴대폰으로 받기`(new) 또는 `내 패스키로 받기`(existing) — 진행 중 `기기에서 패스키 확인을 완료해 주세요…`; 보조 `button.claim-other` `이미 패스링크 패스키가 있어요` / `처음이에요 · 새로 만들기`. 시리얼 `Serial`(ticketRef). 패스키 미지원 `패스키를 지원하는 브라우저에서 열어 주세요…`; 인앱 경고 `카카오톡 등 앱 안의 브라우저에서는 지문·얼굴 인증을 쓸 수 없어요. 오른쪽 위 메뉴에서 기본 브라우저로 열기를 선택해 주세요.`
- 우선 선택: 서버 `suggest=existing` 또는 localStorage `passlink.passkey.made=1`이면 existing 먼저(`S/passkeyClaim.ts:9-23`).
- 엣지: `claimExpired`이면 `등록 기한이 지났어요. 주최 측에 새 링크를 요청해 주세요.`(`TicketPage.tsx:866-867`) — 스테이지 TTL 10년이라 재현 불가(DB 직접 수정 필요). 미등록 상태에서는 쿠폰·좌석 등도 보임(잠금 없음).

#### TIX-23 패스키 등록(Claim) — 새 패스키 / 기존 패스키
- 전제: WebAuthn 플랫폼 인증기(UV), secure context(https).
- 흐름(`T/ticket/passkey.ts:65-176`): POST `/passkey/options` `{choice}` → `navigator.credentials.create|get` → POST `/passkey/finish`. 화면 오버레이 `CeremonySeal`(`T/components/CeremonySeal.tsx`) 단계 `인증 요청을 받는 중` → `이 기기에서 지문·얼굴 확인` → `이 기기에만 입장권 봉인`, 진행 `이 휴대폰에 입장권을 묶는 중`, 완료 `이 휴대폰에서만 열리는 입장권이 됐어요`, 실패 `등록을 마치지 못했어요`. 성공 알림 `입장권을 등록했어요.`, localStorage `passlink.passkey.made=1`.
- 서버(`TicketPasskeyService.java`):
  - options(`:146-208`): 미등록이고 claim 기한 지남 → 410 `등록 기한이 지났어요. 새 링크를 요청해 주세요.`; `choice=existing` → 이름 없는 discoverable assertion(`PasskeyClaim.startExisting` `:110-113`); 그 외 → 새 사용자 핸들·라벨 `패스링크 · M월 d일 HH:mm`, residentKey REQUIRED, UV REQUIRED, platform-only(mobileOnly≠OFF) (`PasskeyClaim.startNew` `:62-78`). pending은 HTTP 세션에 120초(`:39,66-85`).
  - finish(`:236-273`): pending 없음/만료/다른 티켓 → 400 `인증 시간이 지났어요. 버튼을 눌러 다시 시도해 주세요.`; 자격증명 >64KB 400; 등록 검증 실패 403 `패스키 등록을 확인하지 못했어요. 다시 시도해 주세요.`; AAGUID 허용목록 위반 403 `휴대폰의 지문·얼굴 인증으로 등록해 주세요. 데스크톱 인증기는 사용할 수 없어요.`(`:290-301`); existing이 cross-platform이면 403(0.5); **이미 등록됨 409 `이미 등록이 끝난 입장권이에요.`**(행 잠금 후 재확인, 먼저 끝낸 쪽이 가짐 `:304-309`); 그 사이 비활성 410. 성공 시 `bind`(status BOUND, holder_email=issued_to_email, claim_expires_at NULL `TicketRepository.java:370-375`), 실시간 채널 끊기, 현재 브라우저에 viewer mark.
  - 한 사람 = 한 holder(사용자 핸들), 여러 입장권/링크에 같은 패스키로 `existing` 등록 가능.
  - 프런트: new 선택인데 기기에 이미 자격증명이 있어 `InvalidStateError`면 자동으로 existing으로 재시도(`TicketPage.tsx:425-439`, `S/passkeyClaim.ts:29-32`) — 단 서버가 excludeCredentials를 비우므로 실제로는 거의 안 일어남.
- 테스트: CDP 가상 인증기(0.5). 동의 체크 → `이 휴대폰으로 받기` → 성공 후 화면에 `입장하기` 버튼과 `장외` pill. 두 컨텍스트가 같은 링크를 동시에 등록 → 한쪽 409. `existing` 경로: 첫 입장권으로 만든 자격증명을 가진 인증기로 두 번째 입장권을 `내 패스키로 받기`.

#### TIX-24 등록 후 다시 열기 · 다른 기기에서 열기 (잠금 화면)
- 서버: 등록된 입장권 + viewer mark 없음 → `{claimed:true, locked:true, event{name,startsAt,venue}}`만(`TicketService.java:750-760`). mark는 세션 속성 `plink.ticket.viewer.{ticketId}` = `만료|holderId@boundAt` 12시간(`TicketPasskeyService.java:100-132`). 세션 쿠키 기반이라 30분 유휴·재배포·다른 브라우저/시크릿에서 풀림(`docs/ticket-view-session.md`).
- UI(`TicketPage.tsx:556-607`): 제목 `본인 확인이 필요해요`, `일시`/`장소`, 안내 `이미 등록된 입장권이에요. 등록한 휴대폰의 지문·얼굴 인증을 거쳐야 좌석과 입장 정보가 보여요.`, 버튼 `패스키로 열기`; 접이식 `button.manage-toggle[aria-expanded]` `휴대폰을 바꿨거나 패스키가 없어요`. **진입 시 자동으로 한 번 VIEW 세리머니 실행**(패스키 지원 + 인앱 아님, `:489-497`) — 오버레이 `확인 요청을 만드는 중`/`본인 확인 중`/`입장권을 열었어요`.
- 서버 VIEW: options `{intent:'VIEW'}` → 보유자 핸들로 allowCredentials 지정(`PasskeyClaim.startHolder` `:125-130`) → finish에서 다른 holder의 패스키면 403 `이 입장권에 등록된 패스키가 아니에요.`(`TicketPasskeyService.java:346-348`), 미등록 자격증명 403 `등록되지 않은 패스키예요.`
- "다른 기기"(패스키 없음): 자동 세리머니가 후보 없음으로 실패 → `인증이 취소되었어요. 다시 시도해 주세요.` 표시 후 잠금 화면 유지. 게이트 QR·쿠폰·일행·얼굴·WebSocket 모두 403 `패스키로 본인 확인을 먼저 해 주세요.`(`TicketController.java:70-74`).
- 테스트: (a) 등록한 컨텍스트에서 새로고침 → 잠금 없이 열림. (b) 같은 컨텍스트에서 쿠키 `JSESSIONID` 삭제 → 잠금 화면 → 가상 인증기로 자동 VIEW 성공. (c) 새 컨텍스트+빈 인증기 → 실패 문구. (d) 동기화 시뮬레이션: 자격증명 복사한 인증기로 새 컨텍스트에서 열림.

#### TIX-25 기기 변경 · 복구 (보유자 재발급)
- 두 경로, 같은 엔드포인트 POST `/recover` (`TicketController.java:134-147`):
  1. 등록 기기에서 `입장권 관리`(접이식 `button.manage-toggle`) → `기기를 바꿨어요` → 확인 제목 `새 기기로 옮길까요?`, 버튼 `새 링크 보내기` / 취소 `그대로 두기`(`TicketPage.tsx:835-857`). viewer mark가 있으니 연락처 불필요.
  2. 잠금 화면 `휴대폰을 바꿨거나 패스키가 없어요` → `input#recover-contact`(라벨 `입장권을 받은 이메일 또는 휴대폰 번호`, placeholder `you@example.com 또는 01012345678`) → `새 링크 받기`(`:589-603`).
- 결과 화면: `새 링크를 보냈어요` + `{마스킹 이메일} 로 새 입장권 링크를 보냈어요.` + 경로별 힌트(`:527-541`). 이 탭은 이후 재로딩 안 함.
- 서버: `contactMismatch`(`TicketService.java:480-492`) — 빈 값 `입장권을 받은 이메일이나 휴대폰 번호를 입력해 주세요.`, 이메일 불일치 `입장권을 받은 이메일과 일치하지 않아요…`, 숫자<9 `이메일이나 휴대폰 번호를 다시 확인해 주세요.`, 휴대폰 없는 입장권 `이 입장권에는 휴대폰 번호가 없어요…`, 번호 불일치 `입장권을 받은 휴대폰 번호와 일치하지 않아요…`(+82/010 동일 취급). 모두 403. `reissue`(`:515-549`): 비활성 410, **reissue_count ≥ 2 → 429 `재발급 가능 횟수를 모두 사용했어요. 안내 데스크에서 도움을 받아 주세요.`**, 새 링크는 항상 보유자(또는 발급) 이메일로만, 응답 `{reissued, sentTo(마스킹), remaining}`. 메일 제목 `[{이벤트명}] 입장권 재발급 링크`. 이전 링크 즉시 404, 이전 기기 viewer/실시간 무효, 얼굴 삭제.
- 미등록 입장권에서도 `/recover` 호출 가능(연락처 일치 시) — UI 노출 없음.
- 테스트: 연락처 오입력 문구 → 정답 → 메일함에서 새 링크 → 새 컨텍스트에서 재등록. 3번째 시도 429(콘솔 재발급 횟수 합산 주의).

#### TIX-26 입장/퇴장 QR (회전 코드)
- 전제: 등록 + 이 브라우저 viewer mark, 이벤트 미종료·일정상 오늘 입장 가능(아니면 버튼 비활성), 얼굴 등록 상태 아님.
- UI: 장외면 `입장하기`, 장내면 `퇴장하기`(`TicketPage.tsx:795-800`). 열린 화면 `div.access-card.code-panel`: eyebrow `입장`/`퇴장`, 제목 `게이트 단말에 비춰 주세요`, `canvas.code-canvas[aria-label="입장 QR 코드"]`, 링 SVG `svg.code-life`, 타이머 `p.code-timer[role=status]` `{N}초 후 만료 · {M}초 후 갱신`, 힌트 `화면 밝기를 최대로 올리면 인식이 빨라요. 캡처한 QR은 다음 코드가 만들어지는 순간 무효가 됩니다.`, `닫기`. 게이트가 읽으면 `읽혔어요` + `ScanFlash` 오버레이(게이트 에이전트 영역), 3.4초 후 닫힘. 오프라인 `연결이 잠시 끊겼어요. 이 QR은 그대로 보여 주면 돼요.`
- 서버: POST `/present` `{direction, lat?, lon?, accuracy?}` (`TicketController.java:104-115`): 미등록 409 `입장권 등록을 먼저 완료해 주세요.`, viewer 아님 403 → 프런트가 잠금 확인 후 VIEW 세리머니 1회 → 재시도(`TicketPage.tsx:446-459`); `presentForViewer`(`TicketPasskeyService.java:217-233`) BOUND 아니면 409 `사용할 수 없는 입장권이에요.`, ENFORCE 위치 403; `PresentationService.issue`(`BE/ticket/service/PresentationService.java:73-110`): **시간당 60회 초과 429 `QR은 1시간에 60번까지 열 수 있어요. N분 뒤에 다시 열어 주세요.`**, 새 그랜트 발급 시 이전 그랜트 폐기(한 번에 하나), TTL 90초, 응답 `{grantId, secret, direction, prefix:'PLK2S', periodSeconds:10, expiresAt, serverTime[, locationNote]}`.
- 코드 형식(폰에서 생성, `T/ticket/codes.ts:69-87`): `PLK2S.{grantId}.{counter}.{base36초}.{nonce12}.{HMAC-SHA256 앞16바이트 hex 대문자}`. 서버 검증 `PresentationService.verify`(`:186-244`): 10+3초 지난 코드 `지난 코드예요…`, 20초 이상 미래 거부, counter 단조 증가, nonce 1회.
- 엣지: 일정상 오늘 불가면 `p.ticket-not-today`에 서버 메시지(예 `오늘은 이 입장권으로 입장할 수 없어요. {종류} · 다음 입장일은 M.D (요일)이에요.` / `입장 시작 전이에요. 오늘은 HH:MM부터 입장할 수 있어요.` / `오늘 입장이 마감됐어요.`) + `입장하기` disabled(`ScheduleService.refusal` `:164-200`). 퇴장은 항상 허용.
- 테스트: QR 캔버스는 `page.evaluate`로 `toDataURL` 후 jsQR 디코드 가능. 게이트 스캔 없이 검증할 수 있는 것: 형식, 10초 회전(`page.clock` 금지—서버 시각 기반 `serverTime` 보정이 있어 브라우저 시계 조작 시 깨짐), 만료 후 자동 닫힘, 429(61회 열기—실 스테이지 부하/잠금 유의).

#### TIX-27 다일 입장권 · 날짜 기준 시각 (보유자 표시)
- 서버: `event.schedule = ScheduleService.holderView`(`:275-303`): `pass`(이름|null), `days[]{date,label,weekday,opensAt,closesAt,closed,today,past,admits}`, `state` `OPEN`/`CLOSED`/`ENDED`, `message`, `endsAt`, `next`. "오늘"은 `VenueDay.of(now, Asia/Seoul, dayCloseHour)`.
- UI `TicketDays`(`TicketPage.tsx:1122-1154`): `section.ticket-days-strip[aria-label="입장 가능한 날"]`, 종류 `span.ticket-pass`, 4일 초과 시 `YYYY.M.D – YYYY.M.D · N일`, 항목 `li.is-{today|today-off|on|off}[aria-current=date]` 문구 `오늘`/`오늘 · 입장 불가`/`휴관`/`지남`/`입장 가능`/`입장 불가` + `HH:MM–HH:MM`. 종료 시 `종료된 이벤트예요. 이 입장권으로는 더 이상 입장할 수 없어요.`(`:789-790`) 그리고 하단 탭바·일행·관리 메뉴 숨김(`:628,804`). 잠금/미등록 화면의 일시는 열린 날 2일 이상이면 `M. D. (요일) – M. D. (요일)`(`whenText` `:103-113`).
- 테스트: 일정을 어제/오늘/내일로 만들고 종류를 "내일만"으로 발급 → 오늘 `입장하기` 비활성 + 다음 입장일 메시지. `dayCloseHour`를 현재 시각 이후로 설정하면 "오늘"이 전날로 계산되는지 확인.

#### TIX-28 모바일 정책 (TICKET_MOBILE_ONLY)
- 서버 1층(UA 조언): `MobileGateInterceptor`(`BE/ticket/config/MobileGateInterceptor.java:29-49`) — 모든 `/api/tickets/**`에 `Accept-CH: Sec-CH-UA-Mobile, Sec-CH-UA-Platform`; OFF면 끝; 인앱이면 `X-InApp-Browser`; 비모바일이면 ENFORCE → **403 `입장권은 휴대폰에서만 사용할 수 있어요. 메일로 받은 링크를 휴대폰에서 열어 주세요.`**, ADVISE → `X-Mobile-Advice: desktop`만.
- 2층(인증기): OFF가 아니면 새 등록은 platform 인증기만, existing은 cross-platform 거부(`TicketPasskeyService.java:169,297-300`).
- UI: ENFORCE 데스크톱 → 최초 GET 403 → `입장권을 열 수 없어요` + 위 문구. ADVISE는 화면 차이 없음(프런트가 `X-Mobile-Advice`를 읽지 않음 — "데스크톱 안내" 같은 UI 기대 금지).
- 스테이지는 ADVISE → ENFORCE 동작은 스테이지에서 재현 불가(서버 env 변경 필요). ADVISE 테스트: 데스크톱 컨텍스트로 응답 헤더 `x-mobile-advice: desktop`, 모바일 에뮬레이션 + `Sec-CH-UA-Mobile: ?1` 시 헤더 없음.

#### TIX-29 사용할 수 없는 링크 화면
- 404 `입장권을 찾을 수 없어요.`(잘못된/회전된/삭제된/다른 세션 id, 길이 16~64 밖), 410 `사용할 수 없는 입장권이에요.`(비활성) → `h2` `입장권을 열 수 없어요` + `p.error-text[role=alert]` 서버 문구 + `메일로 받은 링크를 휴대폰에서 직접 열어 주세요.`(`TicketPage.tsx:542-551`). 이미 화면이 열린 상태에서 5xx/네트워크 오류는 `offline` 표시로 유지(`:221-228`, `api.ts unreachable`).

#### TIX-30 보유자 하단 탭과 장내 타일 (다른 영역과의 경계)
- 등록되고 미종료일 때 `nav.ticket-tabs[aria-label="입장권 메뉴"]` 버튼 `입장권`/`쿠폰`(배지=사용 가능 장수, aria `쿠폰 · N장`)/`채팅`/`알림판`/(행사장 안내 있을 때)`행사장` (`TicketPage.tsx:652-675`). 채팅·알림판은 첫 입장 전 `disabled`, aria `{라벨} · 입장 후 이용`, 본문 `입장한 뒤에 볼 수 있어요.`. 입장권 화면의 `section.room-tiles` `장내 소식`(미입장 `입장하면 장내 채팅과 알림판이 열려요.`). 운영팀 알림 배너 `aside.ticket-alert` `운영팀 알림`, 닫기 `aria-label="알림 닫기"`. 혼잡도 `Crowding`은 등록+관리 패널 닫힘일 때. 얼굴 등록은 `입장권 관리` 안 `FaceEnrolment`(얼굴 서비스 스테이지 미가동 — 다른 에이전트).
- `view` 쿼리로 직접 진입 가능(`?view=coupons` 등).

---

### 6. 일행 초대 (GROUP)

#### GROUP-01 콘솔: 초대 설정 (등급별 초대 인원 · 일행 상태 공개)
- UI `#settings-invite`(`TicketAdmin.tsx:2072-2140`): `legend` `등급별 초대 인원` — 등급마다 `input#quota-{tier|none}[name="quota:{tier}"]`(등급 없음 = `quota:` 빈 키), 등급 목록이 비면 안내 + `발급 항목` 링크 버튼; `legend` `일행끼리 입장 상태 보기` — `select#invite-status[name=inviteStatus]` 옵션 `안 보여줌`(OFF)/`초대한 사람만`(INVITER)/`일행 모두`(GROUP) (`model.ts INVITE_STATUS_LABEL`); 초대가 하나도 없으면 흐리게 + `초대 인원을 정하면 쓸 수 있어요…`. save-bar로 저장 → `초대 설정을 저장했어요.`
- 서버: PUT `/policy` `{inviteStatus, inviteQuotas}` (`SessionPolicyService.java:164-194`): 상태 enum(`일행 입장 현황 공개는 OFF, INVITER, GROUP 중 하나여야 해요.`), 등급 수 ≤2000, 등급명 ≤200, 인원 0~100(`InviteService.MAX_QUOTA` `:46`). 보낸 맵이 기존을 통째로 대체.

#### GROUP-02 콘솔: 입장권별 초대 인원 · 일행 블록
- UI: 상세 `초대 인원`(`InviteQuotaControl`, `TicketAdmin.tsx:202-233`) 표시 `등급 기본값 N명`/`개별 N명` + `· N명 초대함`, `input[type=number][aria-label="이 입장권의 초대 인원"]`(0~100) + `명` + `저장`, (개별값 있을 때) `기본값으로`; 초과 사용 시 `이미 N명을 초대해서 더 초대할 수 없어요. 보낸 초대는 그대로예요.` 알림 `이 입장권의 초대 인원을 N명으로 정했어요.` / `초대 인원을 등급 기본값 N명으로 되돌렸어요.` 일행이 있으면 `GroupBlock`(`:159-195`)에서 구성원 클릭 시 해당 입장권 상세로 이동(`openById`, 다른 페이지면 ref로 검색 `:482-495`). 목록 필터 `초대받은 입장권`, 행 `inviteNote`.
- 서버: PUT `/tickets/{id}/invite-quota` `{quota|null}` (`TicketAdminController.java:360-364`; quota 키 누락 400 `초대 인원을 입력해 주세요.`, 정수 아님/범위 밖 400) → `InviteService.setQuota`(`:108-127`; 초대받은 입장권 409 `초대받은 입장권은 다시 초대할 수 없어서 초대 인원을 정할 수 없어요.`). 대량 POST `/sessions/{id}/tickets/invite-quota`(`:353-357` → `setQuotas` `:133-151`, invitee/타 이벤트 skip) — **UI 없음**. GET `/tickets/{id}/group` → `consoleGroup`(`:157-200`, 테스트 이벤트면 이메일 전체).

#### GROUP-03 보유자: 일행 보기
- 전제: 등록 + viewer. 그 외 403 `등록을 마친 입장권에서 볼 수 있어요.` / `패스키로 본인 확인을 먼저 해 주세요.`(`InviteService.java:69-78`).
- UI: 입장권 화면 `GroupTile`(관련 있을 때만, `TicketGroup.tsx:134-195`) `section.group-tiles` `h3#group-tile-title` `일행`, `초대하기`; `?view=group` 화면(`TicketGroup.tsx:~495-610`): `button.group-back` `입장권`, `h2` `일행`, 초대자에게 `초대하기`(`button.btn-primary.group-invite`) 또는 `N명 모두 초대했어요`, 당일 전 배너 `{날짜} 당일부터 일행의 입장 상태가 여기에 보여요.`, 상태 공개 안내(`입장 상태는 초대한 분만 볼 수 있어요` / `이 이벤트는 일행을 보여 주지 않아요` 등), 구성원 행 메뉴 버튼 `.group-menu-button`. 일행 열린 동안 30초 폴링.
- 서버: GET `/invites` → `InviteService.view`(`:225-260`): quota/used/remaining/canInvite/canCancel/cancelsLeft/status/invitedBy/statesShown(첫날부터 & 정책)/members(초대자는 자신이 초대한 사람의 이메일 전체, 그 외 마스킹; state `NOT_ENTERED`/`INSIDE`/`OUTSIDE`).

#### GROUP-04 보유자: 일행 초대하기
- UI: 시트 `section.group-sheet[role=dialog]` `h2#invite-sheet-title` `일행 초대하기`, `input#invite-email[type=email]` `이메일`(placeholder `friend@example.com`, 오류 `#invite-email-msg`), `input#invite-name` `부를 이름 선택`(maxLength 12, placeholder `예: 민지`), 안내 `그분 이름의 입장권이 메일로 가고, 직접 등록하면 일행에 들어와요. 등록 전에는 취소할 수 있어요.`, 버튼 `초대 입장권 보내기`(`보내는 중…`), 닫기 `button.sheet-x[aria-label="닫기"]` (`TicketGroup.tsx:289-320`). `?view=group&invite=1`이면 시트가 열린 채 진입.
- 서버: POST `/invites` `{email, name}` → `InviteService.invite`(`:403-428`) + `admit`(초대자 행 잠금, `:430-442`): 초대받은 입장권 403 `초대받은 입장권으로는 다시 초대할 수 없어요.`; quota 0 403 `이 입장권에는 초대 권한이 없어요.`; 초대자 비활성/미등록 403 `이 입장권으로는 초대할 수 없어요.`; 정원 참 409 `초대할 수 있는 인원을 모두 채웠어요.`; 같은 주소 live 입장권 409 `이 주소로는 이미 이 이벤트의 입장권이 있어요.`; 이름 제어문자/12자 초과 400. 발급된 입장권: invitee, 가격 0원(`TicketService.java:180`), 초대자의 pass 상속. 메일 `[{이벤트명}] 초대 입장권이 도착했어요`.

#### GROUP-05 보유자: 부를 이름 바꾸기
- UI: 구성원 메뉴 `부를 이름 바꾸기` → 시트 `h2#rename-sheet-title`(이메일), `input#rename-input` `부를 이름` + 카운터 `#rename-count` `n/12`, 힌트 `일행 모두에게 이 이름으로 보여요. 비우면 가린 이메일로 돌아가요.`, `저장`(+ 이름 지우기 보조 버튼) (`TicketGroup.tsx:345-366,470`).
- 서버: PUT `/invites/{ticketId}/name` (`InviteService.rename` `:350-358`), 내 초대가 아니면 404 `초대를 찾을 수 없어요.`

#### GROUP-06 보유자: 초대 메일 다시 보내기
- UI: 메뉴 `초대 메일 다시 보내기`(소진 시 `초대 메일 다시 보내기 (모두 보냄)`, `TicketGroup.tsx:473`). 등록 전만.
- 서버: POST `/invites/{ticketId}/resend` (`InviteService.resend` `:365-392`): 등록됨 409 `이미 등록을 마친 초대예요.`, 비활성 409 `운영팀이 비활성화한 초대는 다시 보낼 수 없어요.`, **최대 3회**(429 `초대 메일은 3번까지 다시 보낼 수 있어요. 이미 모두 보냈어요.`), **10분 간격**(429 `조금 전에 다시 보냈어요. N분 뒤에 다시 보낼 수 있어요.`) — `RESEND_MAX`/`RESEND_GAP` `:212-213`. 같은 링크, claim 기한 재연장(`TicketService.resendInvite` `:236-253`).
- 테스트 난점: 10분 대기 필요 → 1회 성공 + 즉시 재시도 429 문구까지만.

#### GROUP-07 보유자: 초대 취소
- UI: 메뉴 `초대 취소`(danger, `canCancel` 아니면 비활성) → 확인 제목 `{이름} 님 초대를 취소할까요?`, 버튼 `초대 취소`(`TicketGroup.tsx:476,601-603`).
- 서버: DELETE `/invites/{ticketId}` (`InviteService.cancel` `:450-483`): 한 번이라도 등록된 적 있으면(`first_bound_at`) 409 `이미 등록을 마친 초대는 취소할 수 없어요.`, 비활성 409, **취소 횟수 ≤ 초대 인원** 409 `초대를 더 취소할 수 없어요. 취소할 수 있는 횟수를 모두 썼어요.`; 초대 입장권 삭제 + 메일 `[{이벤트명}] 초대가 취소되었어요`. 취소된 링크 → 404.

#### GROUP-08 초대받은 사람의 입장권
- UI: 미등록 초대 링크는 환영 화면 `div.invite-hero` `{마스킹} 님이 초대했어요`, `h2` `{이벤트명}에 함께 가요`, `일시`/`장소`/`일행 N명이 함께해요`, 힌트 `이 휴대폰에 등록하면 초대한 분의 일행으로 입장권이 묶여요.`, 하단 `이 입장권은 내 이름으로 발급됐어요. 등록하면 초대한 분의 일행으로 묶여요.`(`TicketPage.tsx:713-742,871-878`); 등록 후 배너 `{마스킹} 님이 초대한 입장권이에요`. 서버 `invitation{by, groupSize}`(`TicketService.java:811-821`).
- 콘솔 쪽 링크 앱 "초대장→입장권"(커밋 476d857)은 다른 에이전트(초대장) 영역.

---

### 7. 쿠폰 (COUPON)

#### COUPON-01 전제: 부스 만들기 (부스 에이전트 영역, 최소 정보)
- UI `?tab=booths` 폼: `label` `이름` `input[name=name]`(maxLength 80, `예: 커피 스탠드`), `위치 안내` `input[name=note]`(120), 버튼 `부스 추가` → `{이름} 부스를 만들었어요.` (`TicketAdmin.tsx:858-868,1836-1839`).
- 서버 POST `/sessions/{id}/booths` (`:839-849`) — 부스 단말 1대(`{이름} 1`) 자동 생성. DELETE `/booths/{id}`는 단말·쿠폰도 삭제(확인 `'{name}' 부스를 지울까요?` / `부스 삭제`).

#### COUPON-02 쿠폰 종류(offer) 관리
- UI `?tab=coupons`(`T/components/ConsoleCoupons.tsx`): 상위 탭 `div.console-tabs[role=tablist][aria-label="쿠폰 보기"]` `쿠폰 종류 {n}` / `발급 내역 {n}`(상태는 URL 아님, 로컬 state `:28`); 부스 칩 `div.chip-row[aria-label="부스"]` `부스 전체`/`{부스명} {n}`(→ `&booth={id}`), `부스 관리` 링크. 종류 목록: `+ 쿠폰 종류 추가` → 인라인 폼 `쿠폰 이름` `input[name=title]`(required, 80, `예: 웰컴 드링크`), `상세 안내` `input[name=detail]`, `추가`/`취소` (`:173-192`); 행 버튼 `발급 내역`(발급 0이면 비활성), `수정`(→ `저장`/`취소`), `중지`/`다시 발급`, (발급 0일 때) `삭제`(window.confirm `'{title}' 쿠폰 종류를 지울까요?`). 알림 `{title} 발급을 중지했어요. 이미 준 쿠폰은 그대로 쓸 수 있어요.` 등. 부스 없음 `먼저 부스를 만들어 주세요. 부스 화면에서 추가할 수 있어요.`
- 서버: POST `/booths/{boothId}/offers` (`TicketAdminController.java:815-823` → `CouponService.defineOffer` `:63-76`: 이름 필수·≤80, 같은 부스 같은 이름 409 `{부스명}에 같은 이름의 쿠폰이 이미 있어요.`); PUT `/offers/{id}` (`CouponAdminController.java:42-46` → `updateOffer` `:82-92`, 이미 준 쿠폰 문구는 불변); POST `/offers/{id}/active` (`:826-831`); DELETE `/offers/{id}` 발급 이력 있으면 409 `이미 발급한 쿠폰이라 지울 수 없어요. 더 발급하지 않으려면 중지하세요.`(`CouponService.java:107-114`).
- `window.confirm`은 Playwright `page.on('dialog', d => d.accept())` 필요.

#### COUPON-03 쿠폰 발급 (콘솔)
- 진입: 쿠폰 탭 헤더 `쿠폰 발급`(활성 종류 없으면 비활성 + `사용 중인 쿠폰 종류를 먼저 추가하세요`, `TicketAdmin.tsx:1309-1316`), 발급 현황 선택 바 `쿠폰 주기`, 상세 `쿠폰 주기`.
- 시트 `div.modal.modal-sheet[role=dialog][aria-labelledby=coupon-sheet]` `h3#coupon-sheet` `쿠폰 발급`, 닫기 `aria-label="닫기"`, Escape 닫힘: `select#give-booth` `부스`, `select#give-offer` `쿠폰`, `받는 사람에게 보이는 안내`, `input#give-quantity` `1인당 장수`(1~20), `select#coupon-scope` `받는 사람` 옵션 `사용 중인 입장권 전체 (N장)`(all) / 조건(match; 항목 없으면 disabled) / `골라서 주기`(some); match → `select#match-field` `항목`(`항목 고르기`), `select#match-value` `값`(`값 고르기`); some → `input[type=search][aria-label="받을 입장권 찾기"][placeholder="참조·좌석·이메일로 찾기"]`(LIVE 필터 30건), 선택 칩 `button.pick-chip[aria-label="{ref} 선택 해제"]`, 행 `label.pick-row`; 하단 `취소`/`쿠폰 발급`(`:2362-2548`). 시트 내 오류 `발급할 쿠폰을 골라 주세요.`/`쿠폰을 받을 입장권을 선택해 주세요.`/`조건으로 쓸 항목과 값을 골라 주세요.`/`1인당 장수는 1장부터 20장까지예요.`
- 결과 알림: `{title} 쿠폰을 입장권 {T}장에 모두 {G}장 발급했어요[ (1인당 N장까지)][ · 이미 다 가진 {A}명은 그대로예요.]` / `모두 이미 {title} 쿠폰을 N장 이상 가지고 있어 새로 발급하지 않았어요.`(`:943-956`).
- 서버: POST `/sessions/{id}/coupons` (`TicketAdminController.java:873-905`): offerId 숫자 아니면 400 `발급할 쿠폰을 골라 주세요.`; match 항목 없음 400 `조건으로 쓸 항목을 찾을 수 없어요.`, 값 없음 `조건 값을 골라 주세요.`, 일치 없음 `'{항목}: {값}'인 입장권이 없어요.`(비활성 제외) → `CouponService.issue`(`:137-200`): quantity 1~20, 다른 이벤트 종류 400, **중지된 종류 409 `'{title}' 쿠폰은 발급이 중지되어 있어요.`**, 대상 없음 400 `쿠폰을 줄 입장권이 없어요.`, 지정 입장권이 비활성 400 `{ref}은(는) 비활성화된 입장권이에요.`. **quantity는 "보유 목표치"(top-up, 사용/미사용 포함, VOID 제외)** — 두 번 실행해도 두 배가 되지 않음. 전체 대상(ticketIds 비움)은 비 REVOKED 전부(**미등록 입장권 포함**).

#### COUPON-04 발급 내역(쿠폰 목록)
- UI(발급 내역 탭): 검색 `input#coupon-q[type=search]`(`입장권·좌석·이메일·쿠폰 찾기`), 상태 칩 `div.chip-row[aria-label="상태"]` `전체`/`미사용`/`사용함`/`무효`, `select#coupon-offer`(`쿠폰 종류 전체`), `a.btn-secondary.coupon-csv[download]` `CSV`; 표 체크 `이 페이지 전체 선택`/`{ref} {title} 선택`, 참조 `button.ticket-ref`; 상세 `aside.ticket-detail[aria-label="{title} 상세"]` `기록` (`ConsoleCoupons.tsx:285-415`).
- 서버: GET `/sessions/{id}/coupons?page&size&q&boothId&offerId&status` (`TicketAdminController.java:908-945`; status는 ISSUED/REDEEMED/VOID 외 400 `쿠폰 상태가 올바르지 않아요.`), `counts` 포함. `redeemedAtGate` null이면 운영자 처리.

#### COUPON-05 상태 일괄 변경: 사용 처리 · 무효화 · 되살리기
- UI: 선택 바 `div.bulk-bar[aria-label="선택한 쿠폰"]` `N장 선택`, `사용 처리`(ISSUED 포함 시), `되살리기`(VOID 포함 시), `무효화`(confirm `쿠폰 N장을 무효로 할까요? 관람객 화면에서 바로 사라져요.`), `선택 해제`; 상세 `사용 처리`/`되살리기`/`무효화`(confirm `{ref}의 '{title}' 쿠폰을 무효로 할까요?`).
- 서버: POST `/sessions/{id}/coupons/status` `{couponIds(1~1000), status}` (`CouponAdminController.java:49-61`; 범위 밖 400 `쿠폰을 1장부터 1,000장까지 골라 주세요.`) → `CouponService.setStatuses`(`:747-772`): 다른 이벤트 쿠폰 skip; 전이 ISSUED→REDEEMED(운영자, gate null), ISSUED/REDEEMED→VOID, VOID→ISSUED(조건부); 응답 `{changed, skipped, status}`. **복구 규칙**(`restorable` `:783-791`): 무효 이후 top-up으로 대체된 쿠폰(`replacedSinceVoid`)은 복구 skip, 복구 시 보유량이 20 이상이면 skip, 종류가 삭제된 쿠폰은 복구 허용.
- 보유자 영향: VOID는 보유자 목록에서 사라짐(`forTicket` `:668-688`), 이미 연 QR은 `운영팀이 거둔 쿠폰이에요.`로 거부.
- 테스트: 1장 발급 → 무효 → 재발급(top-up으로 새 1장) → 옛 쿠폰 되살리기 → skipped=1 확인.

#### COUPON-06 쿠폰 CSV 내보내기
- UI: `CSV` 링크(현재 필터 쿼리 그대로) — Playwright `page.waitForEvent('download')`.
- 서버: GET `/sessions/{id}/coupons/export` (`CouponAdminController.java:64-92`): `Content-Disposition: attachment; filename="coupons-{id}.csv"`, UTF-8 BOM, 헤더 `쿠폰,부스,입장권,좌석,이메일,상태,받은 시각,사용 시각,사용한 곳`, 상태 `미사용`/`사용함`/`무효`, 시각 서울 `yyyy-MM-dd HH:mm`, 사용한 곳 null→`운영자 처리`, 실이벤트 이메일 마스킹, 수식 주입 방지(`=+-@\t\r` 앞에 `'`), 최대 50,000행.
- 참고: **입장권(발급 현황) CSV 내보내기는 없다.** 그 밖의 CSV는 클라이언트 생성 `입장권-발급-양식.csv`, `발급-안-된-N행.csv`(`S/components/BulkImport.tsx:93-110`, 수식 주입 방지 없음).

#### COUPON-07 보유자 쿠폰 지갑과 쿠폰 QR
- 전제: 등록 + viewer + 비활성 아님. 쿠폰은 입장 전에도 보이며 QR도 열 수 있음(입장 조건 없음); 부스 단말이 사용 처리(부스 에이전트).
- UI `?view=coupons` `CouponWallet`(`T/components/CouponWallet.tsx`): `h2` `쿠폰`, `쓸 수 있는 쿠폰 N장`, 탭 `div.wallet-tabs[aria-label="쿠폰 보기"]` `보유쿠폰 N`/`사용함 N`(`:59-63`), 안내 `쿠폰마다 QR이 따로 있어요. 그 부스 단말에 비추면 한 장씩 쓰여요.`, 같은 부스·제목·상세는 묶음 `li.stub` `{title} ×N`, 열기 `button.stub-main`, QR `button.stub-qr[aria-label="{title} QR 열기"]`; 시트 `section.wallet-sheet[role=dialog]` `h3#wallet-sheet-title`, `발급일시`, `남은 장수 N장 · 한 번에 한 장씩 써요`, `QR 열고 쓰기`(`button.wallet-use`), (입장 후)`부스 소식 보기`, `닫기`. 사용함 항목 `li.stub.stub-used` `사용함 HH:MM`.
- 쿠폰 QR 화면: `div.code-panel.coupon-code`, 헤드 `쿠폰 · {부스}` `{title}` `{n}장 중 1장`, 제목 `{부스} 단말에 비춰 주세요`, `canvas[aria-label="쿠폰 QR 코드"]`, 힌트 `QR은 10초마다 바뀌어 캡처해 넘길 수 없어요. 읽히면 이 쿠폰 한 장만 쓰여요.`, `닫기`; 사용 후 `쿠폰을 사용했어요`/`이미 사용한 쿠폰이에요`, `이 쿠폰이 N장 더 남아 있어요.`, `방금 보인 QR은 폐기됐어요.`, `한 장 더 쓰기`/`쿠폰 목록` (`TicketPage.tsx:1016-1076`). 실시간 `COUPON` 메시지 시 `CouponFlash` `쿠폰을 받았어요`/`쿠폰을 사용했어요`/`이미 사용한 쿠폰이에요`.
- 서버: POST `/coupons/{couponId}/present` (`TicketController.java:118-127`): 미등록/비활성 409 `입장권 등록을 먼저 완료해 주세요.`, viewer 아님 403 → 프런트가 VIEW 후 재시도(`TicketPage.tsx:465-481`); `CouponService.openCode`(`:327-344`): 다른 입장권의 쿠폰 404 `쿠폰을 찾을 수 없어요.`, 사용됨 409 `이미 사용한 쿠폰이에요.`, VOID 409 `운영팀이 거둔 쿠폰이에요.`; 그랜트 direction `CPN`, **입장 QR과 같은 시간당 60회 한도 공유**, 새 그랜트가 열려 있던 입장 QR을 폐기.
- 게이트에서 쿠폰 QR은 거부, 부스에서 입장 QR은 `입장 QR이에요…`로 거부(`CouponService.java:366`) — 게이트/부스 에이전트.

#### COUPON-08 콘솔 입장권 상세의 쿠폰 기록
- `GET /tickets/{id}/history`의 `coupons[]` → 상세 `쿠폰` 섹션(`TicketAdmin.tsx:1543-1557`). 쿠폰 목록 행 → 입장권 상세 이동은 없음.

---

### 8. 입장료 · 매출 (REV) — 커밋 3a9eae9

#### REV-01 입장료(가격표) 설정
- UI `?tab=settings&sec=price` `PriceSettings`(`T/components/Revenue.tsx:47-130`): `input#price-base` `기본 입장료`(placeholder `예: 15,000`, 힌트 `등급 가격이 없는 입장권은 이 금액으로 기록돼요. 비워 두면 금액을 기록하지 않아요.`), 등급이 있으면 `등급별 입장료` 각 `input#price-tier-{tier}`(등급 목록에 없는 가격은 `· 등급 목록에 없음`), 힌트 `초대·무료 등급은 0을 넣으면 무료로 기록돼요.`, 버튼 `입장료 저장`(`저장 중…`). **즉시 저장**(save-bar 아님).
- 서버: GET/PUT `/api/admin/sessions/{id}/prices` (`RevenueController.java:25-35`) → `RevenueService.savePrices`(`:54-74`): 전체 교체, 빈 값=가격 없음, 금액 파싱 `15,000원`/`₩`/공백 허용, 정수 0~100,000,000, 그 외 400 `입장료는 0원 이상의 숫자로 입력해 주세요.`(`:80-97`). **등급명 32자 초과는 조용히 무시**(`:60`) — 발급 항목 등급값(40자 라벨, 값 길이 제한 별도)과 불일치 가능한 엣지.
- **가격표 변경은 이후 발급분에만 적용**(기발급 금액 불변).

#### REV-02 발급 시 금액 기록
- 규칙: 콘솔 발급은 트랜잭션 안에서 `applyListPrice`(등급 가격 → 기본 가격 → null) (`TicketService.java:180`, `RevenueService.java:102-107`), 이후 요청에 `price`/`입장료`/`금액`이 있으면 그 값으로 덮어씀(`TicketAdminController.java:207-211,220-224,278-282`; 잘못된 값은 발급 전에 거부). **보유자 초대 입장권은 0원 고정**. 등급 매칭은 정확 일치.
- UI: 단건 `#ticket-price`(비우면 힌트의 가격표 금액), CSV `입장료` 열(비우면 가격표). 발급 현황 `입장료` 열은 가격표가 있거나 금액 있는 행이 있을 때만 표시.

#### REV-03 입장료 일괄 기록 (할인·현장 판매)
- UI: 발급 현황 선택 바 `입장료 기록` → `PriceDialog`(`Revenue.tsx:132-170`) `form.modal[role=dialog]` `h3#price-dialog-title` `입장권 N장의 입장료 기록`, 메시지 `할인·현장 판매처럼 가격표와 다르게 받은 금액을 적어요. 무료는 0, 비워 두면 '미기록'이 돼요.`, `input#price-dialog-amount` `받은 금액`, 버튼 `취소` / `{N원}으로 기록` 또는 `미기록으로 바꾸기`(`기록 중…`). 알림 `N장의 입장료를 {N원}으로 기록했어요.` / `N장의 입장료를 미기록으로 바꿨어요.`
- 서버: POST `/sessions/{id}/tickets/price` `{ticketIds(1~5000), amount}` (`RevenueController.java:39-47`; 빈 목록 400 `입장권을 골라 주세요.`, 초과 400 `한 번에 5,000장까지 바꿀 수 있어요.`) → `record`(`RevenueService.java:115-121`, 다른 이벤트 입장권 무시, `changed` 반환). 비활성 입장권도 금액 변경 가능.

#### REV-04 매출 보고서
- UI `?tab=revenue` `RevenueReport`(`Revenue.tsx:207-333`): 헤더 InfoTip(`TicketAdmin.tsx:52-56`), `article.revenue-report` `매출 보고서` `h3#revenue-title`(이벤트명), `인쇄 · PDF로 저장`(`window.print`), 가격 미설정/미기록 안내(`이벤트 설정 › 입장료` 링크, `발급 현황` 링크, `입장료가 기록되지 않은 입장권 N장은 0원으로 계산했어요.`), KPI `section.kpi-grid.revenue-kpis[aria-label="요약"]` `총 매출`(note `유효한 입장권 N장 · 비활성화 M장 제외`)/`입장 기준 매출`/`노쇼 금액`/`유료 평균 단가`(note `유료 N장 · 무료 M장 · 미기록 K장`); 표 `등급별`(열 `등급 가격표 장수 매출 입장 입장 매출 노쇼 노쇼 금액`, 합계 tfoot), `입장권 종류별`(종류가 있을 때; 종류 없는 입장권은 `전 일정`, 삭제된 종류 `삭제된 입장권 종류`), `발급일별`; 하단 고지 `매출은 각 입장권에 기록된 입장료의 합이에요…`.
- 서버: GET `/revenue` (`RevenueController.java:51-55`) → `RevenueService.report`(`:158-239`): REVOKED 제외 후 revoked/revokedAmount 별도, `admitted` = `admission_event.result='ADMITTED'`가 1건 이상, 미기록은 0원으로 합산하되 `unpriced` 집계, `paid`/`averagePaid`(0원 초과만), `invited`, 발급일은 서울 날짜(`created_at`).
- 테스트: 기본 10,000/VIP 30,000 설정 → 일반 1·VIP 1·직접 5,000 1·초대 1 발급 → 1명 테스트 이벤트 `입장 처리`(TIX-19) → 총 매출 45,000, 입장 기준 매출/노쇼 금액 분리, 1장 비활성 후 제외 확인.

---

### 9. 통계 (STAT)

#### STAT-01 통계 탭
- UI `?tab=stats` `EventStats`(`T/components/EventStats.tsx`): KPI `등록`/`입장한 사람`/`최대 동시 체류`(+`입장권 없이 들어온 사람 포함`)/`평균 체류`(`입장부터 퇴장까지 한 번 머문 시간`)/`쿠폰 사용`/`안내 메일`; 섹션 `h3#stats-hourly` `시간대별 입장 · 퇴장`(범례 `입장`/`퇴장`, 차트 `div.stats-bars[role=img]`; 기록 없으면 `게이트를 지난 사람이 생기면 시간대별로 여기에 쌓여요.`), `h3#stats-funnel` `발급에서 입장까지`(단계 `발급`/`링크 열어 봄`/`등록 (패스키)`/`입장`, 하단 `등록하지 않은 입장권 N장 · 발급 현황`, 비었을 때 `입장권 발급` 링크), `h3#stats-booths` `부스 쿠폰 사용`, `h3#stats-gates` `게이트별`(열 `게이트 입장 거절 얼굴`), `h3#stats-room` `장내 소통`(`채팅 메시지 · 신고`, `알림판 조회`, `초대 · 취소`). InfoTip `통계` (`TicketAdmin.tsx:57-60`). 로딩 `숫자를 모으고 있어요.`
- 서버: GET `/api/admin/sessions/{id}/stats?from&to` (`EventStatsController.java:29-36`) → `DataQueryService.overview(Range.of(id, from, to))`에서 `logs` 제거. 프런트는 **from/to를 보내지 않음**(기간 선택 UI 없음, `EventStats.tsx:122`). 요약(summary)이 바뀔 때 다시 읽음.
- 엣지: `링크 열어 봄`은 활동 로그(`ticket.page` view) 기반 → 테스트에서 링크 GET 1회 후 증가 확인 가능. 연락처 등 개인정보 없음.

#### STAT-02 개요 탭
- UI `?tab=overview` `EventOverview`(`T/components/EventOverview.tsx`): 제목(1장 참조), KPI `등록 대기`/`등록 완료`/`지금 장내`(당일 전 `당일 집계` + `행사 당일부터 실시간으로 보여요`)/`게이트 연결`(없으면 `미설정` + `게이트 추가하기`), `h3#overview-todo` `이벤트 준비`/`확인할 일`, `적용 중인 입장 정책: … · 이벤트 설정`, `h3#overview-zones` `장소별 혼잡도`(+`자세히`, `게이트 설정하기`), `h3#overview-recent` `최근 입·퇴장`(+`전체 기록`).
- 서버: summary/occupancy/gates (TIX-04와 동일 호출).

---

### 10. 테스트 난이도 · 위험 요약

| 항목 | 위험/난점 | 시뮬레이션 |
|---|---|---|
| 패스키 등록/열람/existing/동기화 | 실기기 생체인증 | CDP 가상 인증기(internal, UV), 컨텍스트별 인증기, getCredentials/addCredential로 동기화 흉내 |
| AAGUID 허용목록 | 스테이지 설정 미확인 → 가상 인증기 403 가능 | 첫 등록 실패 문구로 판별 |
| 모바일 ENFORCE | 스테이지는 ADVISE, 재현 불가 | ADVISE 헤더만 검증; ENFORCE는 로컬 `run-dev`에서 env 변경 |
| claim TTL 만료 | 87600h | 스테이지 불가(DB 수정 필요) — 메일 문구 `87600시간`만 확인 |
| 보유자 복구 한도 | 2회, 콘솔 재발급이 공유 | 전용 입장권으로 순서 통제 |
| 메일 검증 | 한글 제목 MIME 인코딩, 공유 mbox | 태그(`+run-id`)로 필터, mailbox 파서, 폴링 대기 |
| 위치 ENFORCE | UI 없음 | API로 policy 설정 + `context.setGeolocation` |
| 게이트 스캔이 필요한 상태(장내, 쿠폰 사용) | 단말/카메라 필요 | 테스트 이벤트 + `입장 처리`(TIX-19), 쿠폰은 콘솔 `사용 처리`; 실제 스캔은 게이트 에이전트 플로우와 연계 |
| 일정/날짜 기준 시각/자동 퇴장 | 서버 시계 기준, 5분 배치 | 일정을 현재 시각 기준으로 구성, 자동 퇴장은 대기 또는 생략 |
| QR 회전·만료 | 서버 시각 보정 | 실시간 대기(10초/90초), `page.clock` 쓰지 말 것 |
| 시간당 60회 QR | 실제 61회 요청 필요 | 별도 입장권으로 1회성 검증 |
| 초대 재전송 10분 간격 | 대기 | 즉시 재시도 429만 검증 |
| 소유권 격리 | 미구현 | 두 계정으로 "보인다"를 확인(현재 동작 문서화) |
| 실데이터 오염 | 다른 운영자 화면에 노출 | 전용 이벤트, 이름 접두어, 끝나면 이벤트 삭제(force) |
| 세션 30분 유휴/재배포 | 잠금 화면 재출현 | 테스트 중 배포 금지, 쿠키 삭제로 의도적으로 재현 |

---

## 파트 E. 게이트 단말 · 부스 — E2E 기능 인벤토리

대상 저장소: `/home/taijun/plink-demo` (읽기 전용 조사, 2026-12-18 기준 `qa/e2e-2026-12-18` 브랜치 = `main` 669c849).
경로 약어: `FE` = `frontend/apps/ticket/src`, `BE` = `src/main/java/com/plink/ticket`.

### 0. 공통 사실 (테스트 설계 전 반드시 읽을 것)

#### 0.1 라우트
| 라우트 | 컴포넌트 | 인증 |
|---|---|---|
| `/tickets/admin/:sessionId?tab=gates` | `TicketAdmin` 게이트 탭 | 관리자 로그인 (`RequireAdmin scope="canTickets"`, `FE/App.tsx:42`) |
| `/tickets/admin/:sessionId?tab=booths` | `TicketAdmin` 부스 탭 | 동일 |
| `/tickets/gate/:setupToken` | `GateSetup` (`FE/App.tsx:38`) | 없음 (링크+인증번호) |
| `/tickets/gate` | `GateScanner` (`FE/App.tsx:37`) | localStorage 의 단말 자격 |
| `/tickets/booth/:token` | `BoothManager` (`FE/App.tsx:40`) | 관리자 링크 + 메일 OTP(최초) + 패스키 |
| `/tickets/:sessionId/:token` | `TicketPage` (홀더) — QR 생성원, `Crowding`, `ScanFlash` | 홀더 패스키 |

콘솔 탭 이름: `gates: '게이트'`, `booths: '부스'` (`FE/components/TicketAdmin.tsx:47-50`). 사이드 내비 배지: 게이트 `"{연결}/{전체}"`, aria `게이트 N곳 중 M곳 연결` (`FE/components/EventNav.tsx:29-31`).

#### 0.2 QR 디코딩 방식 — 테스트 주입 관점 핵심
- **디코더는 `jsQR`** (`jsqr@^1.4.0`, `frontend/package.json:15`). BarcodeDetector / zxing 사용 없음.
- 게이트 단말: `navigator.mediaDevices.getUserMedia({video:{facingMode: facing, width:{ideal:1920}, height:{ideal:1080}}, audio:false})` (`FE/components/GateScanner.tsx:511-514`) → `<video>` → 숨김 `<canvas>` 에 `drawImage` → `getImageData` → `jsQR(..., {inversionAttempts:'dontInvert'})` 를 매 `requestAnimationFrame` 마다 (`GateScanner.tsx:531-559`).
- 부스 관리자 폰의 스캔 탭: 동일 방식의 훅 `useQrReader` (`FE/ticket/qr.ts:79-160`, ideal 1280x720).
- `dontInvert` ⇒ **밝은 배경 위 어두운 QR만** 읽힘 (반전 QR 불가).
- `facingMode` 는 `ideal` 성격이라 Chrome fake device 에서도 열림. 기본값: 게이트 `'user'`(`localStorage['plink.gate.camera']`, `GateScanner.tsx:140-141`), 부스 관리자 스캔 `'environment'`(`localStorage['plink.booth.camera']`, `FE/components/booth/BoothScan.tsx:116-118`). 전면일 때 `<video className="mirrored">` 는 CSS 반전뿐이라 canvas 디코딩에는 영향 없음.
- **수동 코드 입력 폴백 없음.** 게이트·부스 어느 화면에도 코드 텍스트 입력란이 없다. 카메라가 안 열리면 `카메라를 열 수 없어요. 권한을 허용하고 HTTPS로 접속했는지 확인해 주세요.` 표시 후 스캔 중지 (`GateScanner.tsx:522-528`). → 카메라 경로를 거치지 않는 테스트는 API 직접 호출(`POST /api/gates/{gateId}/scan`)로만 가능.
- 같은 문자열 재인식 억제: 3초 창, 계속 보이면 창이 밀림 (`GateScanner.tsx:546-554`, `qr.ts:63-64,134-142`). 처리 중 `inFlight` 1200ms (`GateScanner.tsx:349`), 판정 후 휴지 `hold()` = 승인/퇴장 3500ms, 그 외 4200ms (`GateScanner.tsx:53-55`). 부스 관리자 스캔은 HOLD 2600ms + inFlight 800ms (`BoothScan.tsx:102,170`).

#### 0.3 QR 페이로드 형식 (테스트에서 직접 생성 가능)
- 형식: `PLK2S.{grantId}.{counter}.{timeBase36}.{nonce}.{mac}` (6개 필드, `.` 구분). 생성: `FE/ticket/codes.ts:229-247`, 검증: `BE/service/PresentationService.java:186-244`.
  - `grantId`: 12자 대문자 base32 (`Secrets.randomAlnum(12)`, `PresentationService.java:89`).
  - `counter`: grant 의 `serverTime` 이후 경과 주기 수 + 1 (단조 증가, `> grant.lastCounter` 필요 `:241`).
  - `timeBase36`: 서버 기준 epoch 초를 36진 대문자로.
  - `nonce`: 12자 `[A-Z2-7]`, 1회용 (`nonces.tryUse`, `:242`).
  - `mac`: `HMAC-SHA256(key = grant.secret 의 UTF-8 바이트, data = "{grantId}|{counter}|{time}|{nonce}")` 의 hex 앞 32자 대문자 (`Secrets.macShort`, `BE/service/Secrets.java:24-40`).
- grant 는 홀더 페이지가 `POST /api/tickets/{sid}/{token}/present` (`BE/controller/TicketController.java:104-115`, body `{direction:'IN'|'OUT', lat?, lon?, accuracy?}`) 또는 쿠폰용 `POST .../coupons/{couponId}/present` (`:118-127`) 로 받음. 응답: `{grantId, secret, direction, prefix:'PLK2S', periodSeconds, expiresAt, serverTime}` (`PresentationService.java:100-109`). 쿠폰 grant 는 `direction:'CPN'`.
- 기본 수치 (`BE/config/TicketProperties.java:22-39`, `application` env): grant 수명 `presentationTtlSeconds=90`, 회전 `codePeriodSeconds=10`, 시계오차 `clockSkewSeconds=20`, 스캔 유예 `SCAN_GRACE_SECONDS=3`(`PresentationService.java:31`) ⇒ 서명 시각이 현재보다 13초 넘게 과거면 거절, 20초 넘게 미래면 거절. 티켓당 grant 발급 60회/시간 (`presentationsPerHour`, 초과 시 429 `QR은 1시간에 60번까지 열 수 있어요. N분 뒤에 다시 열어 주세요.`, `:78-82`). 새 grant 를 열면 이전 열린 grant 는 revoke (`:85`).
- 홀더 화면 QR 렌더: `qrcode` 라이브러리 `QRCode.toCanvas(canvas, code, {errorCorrectionLevel:'M', margin:2, width:520, color:{dark:'#122145', light:'#ffffff'}})` (`FE/components/TicketPage.tsx:940-943`), 요소 `canvas.code-canvas` (`TicketPage.tsx:1058`, `:1093`, 쿠폰은 `aria-label="쿠폰 QR 코드"`).

**테스트에서 코드 얻는 3가지 방법**
1. 홀더 컨텍스트에서 `page.waitForResponse(/\/present$/)` 로 grant JSON(시크릿 포함)을 가로채 Node 에서 직접 민팅 (위 HMAC 규칙). 음성 케이스(서명 오류, 지난 코드, 미래 코드, 카운터 역행)를 정밀하게 만들 수 있음. 검증 순서상 MAC/시각/카운터 오류는 nonce·grant 를 소모하지 않으므로 한 grant 로 여러 음성 케이스 후 양성 1회 가능 (`PresentationService.java:195-243`).
2. 홀더 페이지의 `canvas.code-canvas` 를 `toDataURL()` 로 떠서 그대로 스캐너에 보여 줌 (실사용과 동일).
3. API 직접: `POST /api/gates/{gateId}/scan` 헤더 `X-Gate-Token`, `X-Gate-Device`, body `{code}` (`FE/ticket/api.ts:192-227`).

**스캐너에 QR 먹이는 방법 (권장 순)**
- (권장) `context.addInitScript` 로 `navigator.mediaDevices.getUserMedia` 를 덮어써 숨김 canvas 의 `captureStream(30)` 을 반환하고, `window.__showQr(dataUrl)` 로 그 canvas 에 흰 배경+QR 를 그리게 한다. 코드가 10초마다 바뀌고 1회용이며 grant 가 90초짜리라 런타임에 그때그때 그려야 하므로 이 방식이 가장 안정적. 실제 jsQR 디코딩 경로를 그대로 탄다.
- Chrome `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-video-capture=qr.y4m`(또는 `.mjpeg`): 동작은 하지만 파일이 브라우저 기동 시 고정 → 코드마다 브라우저 재기동 + ffmpeg 변환이 13초 안에 끝나야 함. 정적 시나리오(잘못된 형식 QR, 부스에 입장 QR 등 "거부" 확인)에는 적합. 퍼미션은 `context.grantPermissions(['camera'])`.
- 카메라 없이 판정 UI 만 보려면 불가(수동 입력 없음) → API 수준 테스트로 분리.

#### 0.4 단말 자격과 저장 키 (localStorage)
| 키 | 내용 | 출처 |
|---|---|---|
| `plink.gate.credentials` | `{gateId, gateToken}` | `GateSetup.tsx:15,60`, `GateScanner.tsx:94,181-189`, `booth/BoothTerminal.tsx:144,168` |
| `plink.gate.device` | `crypto.randomUUID()` 단말 식별자 → 헤더 `X-Gate-Device` | `FE/ticket/api.ts:181-199` |
| `plink.gate.queue:{gateId}` | 오프라인 큐 `[{code, method:'QR', capturedAt}]` | `GateScanner.tsx:99-116` |
| `plink.gate.queue` | 구 공유 키 — 접속 시 삭제(결정된 동작) | `GateScanner.tsx:118-124,606` |
| `plink.gate.camera` | `'user'|'environment'` | `GateScanner.tsx:95,569-575` |
| `plink.gate.face` | `'off'` 이면 얼굴 레인 끔, 그 외 켬(기본 켬) | `GateScanner.tsx:96,152-153,834` |
| `plink.booth.camera` | 관리자 폰 카메라 방향 | `BoothScan.tsx:100` |

→ 테스트는 `addInitScript` 로 `plink.gate.credentials`/`plink.gate.device` 를 미리 넣어 셋업 화면을 건너뛸 수 있음(단, 서버의 bound_device 와 일치해야 함).

#### 0.5 단말 인증 규칙 (모든 `/api/gates/{gateId}/**` 공통) — `BE/service/GateAuthService.java:277-340`
- 미등록 gateId → 401 `등록되지 않은 단말이에요.` (`:290-291`)
- 토큰 불일치 → 401 `단말 인증에 실패했어요.` (`:292-294`)
- 토큰 만료 → 401 `단말 유효기간이 지났어요. 관리 화면에서 유효기간을 갱신해 주세요.` (`:295-298`)
- `X-Gate-Device` 누락 + 이미 바인딩됨 → 401 `단말 정보를 확인할 수 없어요. 게이트 화면을 새로 고쳐 주세요.` (`:299-308`)
- 바인딩 없음 → **첫 요청 기기에 자동 바인딩** (`:309-317`)
- 다른 기기가 바인딩 + 최근 10분 내 활동 → 409 `이 게이트는 다른 단말에서 사용 중이에요. 관리 화면에서 연결을 해제한 뒤 다시 시도해 주세요.` (`:322-324,337-340`); 10분 이상 조용하면 **자동 인계** (`TAKEOVER_AFTER`, `:263,322-334`).

---

### 1. 게이트 (입장 단말)

#### GATE-01 게이트 등록 (설정 링크·인증번호 동시 발급)
- **Actor**: organiser admin
- **Route**: `/tickets/admin/:sessionId?tab=gates`
- **UI** (`FE/components/TicketAdmin.tsx:1719-1773`):
  - 요약 `p.console-summary` `연결됨 N · 연결 안 됨 N · 유효기간 임박 N`
  - `details.console-card.add-card` → `summary` `첫 게이트 추가`(게이트 0개, 기본 펼침) / `게이트 추가`
  - 숨김 `input[name=role][value=ADMISSION]`
  - `#gate-new-label` (`name=label`, 라벨 `이름`), `#gate-new-zone` (`name=zone`, required, 라벨 `장소`, placeholder `예: 메인홀`), `#gate-new-direction` (`name=direction`, 기본 `BIDIRECTIONAL`; 옵션 `입장·퇴장 겸용`/`입장 전용`/`퇴장 전용`)
  - `details.more-fields` `게이트 ID 직접 정하기` → `#gate-new-id` (`name=gateId`, pattern `[A-Za-z0-9_\-]{1,32}`, placeholder `예: main-door-1`)
  - 제출 버튼 `게이트 추가` (`.btn-secondary`)
  - 성공 시 폼 아래 `div.issued-link`: `{gateId} · 이 링크를 태블릿에서 열고 아래 인증번호를 입력하면 연결됩니다.`, `<code>{setupUrl}</code>`, `p.code-timer` `인증번호 {6자리}`, `.share-row` 버튼 `QR로 연결` / `링크 복사` (`TicketAdmin.tsx:1702-1717`)
- **Endpoint**: `POST /api/admin/sessions/{id}/gates` (`BE/controller/TicketAdminController.java:956-986`) → `GateSetupService.register` (`BE/service/GateSetupService.java:193-205`) → `open` (`:63-81`). 응답 `{gateId, setupUrl, setupCode, expiresAt, direction}`.
- **규칙**:
  - gateId 형식 위반 400 `게이트 ID는 영문·숫자 32자 이내여야 해요.`, 중복 409 `이미 등록된 게이트 ID예요.` (`TicketAdminController.java:961-966`); 비우면 `g-xxxxxxxx` 자동 (`GateSetupService.java:196-200`).
  - 장소 필수 400 `게이트가 있는 장소를 입력해 주세요.` (`:971`). 방향 검증 400 `게이트 방향은 IN, OUT, BIDIRECTIONAL 중 하나여야 해요.` (`GateAuthService.java:342-349`).
  - 단말 토큰은 생성 시 발급·암호화 보관, 만료 = now + `gateTokenDays` (stage 3650일) (`GateAuthService.java:257-260`).
  - 설정 링크 = `{APP_BASE_URL}/tickets/gate/{token}` (`GateSetupService.java:50-52`), 인증번호 6자리, 만료 = now + `gateSetupHours` (**stage 87600h ≈ 10년**) (`:67-69`).
- **Preconditions**: 관리자 로그인, 이벤트 존재. stage 데이터가 실데이터이므로 **테스트 전용 이벤트(`testEvent=true`)에서만** 생성할 것.

#### GATE-02 설정 QR 모달 · 인증번호 보기 · 설정 링크 재발급
- **Actor**: organiser admin
- **UI**:
  - 게이트 카드 `article.gate-card` (미연결 `is-offline`, 임박 `is-expiring`) (`TicketAdmin.tsx:1604-1700`). 헤드 `h3` 이름, 태그 `pill` (`입·퇴장 겸용`/`입장 전용`/`퇴장 전용` 또는 `부스 단말`).
  - 상태 `div.gate-status` (`.on` 이면 연결) `연결됨` + `단말 {앞8자}… · 최근 HH:MM` / `연결 안 됨` + `태블릿에서 설정 링크를 열어 주세요` (`:1641-1648`).
  - 미연결 & 코드 있을 때 `dl.gate-facts` 의 `인증번호` → `dd.mono.setup-code` 기본 `••• •••`, 토글 버튼 `보기`/`가리기` (`.btn-tiny`, `aria-pressed`) (`:1665-1677`).
  - 미연결 카드 버튼 `QR로 연결`(`.btn-primary`), `링크 복사`(`.btn-secondary`; 토스트 `설정 링크를 복사했어요.` `:1052-1056`); 링크 없으면 `설정 링크 재발급` (`:1680-1691`).
  - 모달 `GateSetupQr` (`FE/components/GateSetupQr.tsx`): `div.modal.gate-qr[role=dialog][aria-labelledby=gate-qr-title]`, 제목 `{name} 연결`, 안내 `태블릿 카메라로 QR을 비추면 설정 화면이 열려요. 열린 화면에 아래 인증번호를 입력하세요.`, `img[alt="{name} 설정 링크 QR 코드"]` (qrcode 560px, ECL M), `p.gate-qr-pin` `인증번호 <b>{code}</b>`, `설정 링크는 {M/D HH:MM}까지 쓸 수 있어요.`, 버튼 `링크 복사`(→`복사했어요`)/`닫기`, Esc·배경 클릭 닫힘.
  - 카드 메뉴: 트리거 `button[aria-haspopup=menu][aria-label="{이름} 관리"]`, 항목 `button[role=menuitem]` (`FE/../shared/src/components/RowMenu.tsx:72-83`) — `이름 바꾸기`, `쿠폰 부여 설정`, `설정 링크 재발급`, `유효기간 연장`, `유효기간 없애기`(만료일 있을 때), `단말 연결 해제`(연결 시만 활성), `토큰 폐기`(danger), `게이트 삭제`/`단말 삭제` 또는 `부스 삭제 (마지막 단말)` (`TicketAdmin.tsx:1622-1638`).
- **Endpoints**: `GET /api/admin/sessions/{id}/gates` (`TicketAdminController.java:1117-1149`; `setupUrl`, `setupCode` 를 복호화해 반환), `POST /api/admin/gates/{gateId}/setup` (`:989-992` → `GateSetupService.open` `:63-81`).
- **규칙**: 재발급 시 새 토큰·새 코드, 시도횟수 0으로 리셋 (`GateRepository.saveSetup`, `BE/repository/GateRepository.java:143-148`) ⇒ 이전 링크는 404. 토스트 `{gateId}의 설정 링크를 새로 발급했어요.` (`TicketAdmin.tsx:871-876`).

#### GATE-03 태블릿 등록 화면 `/tickets/gate/:setupToken`
- **Actor**: gate terminal (태블릿)
- **UI** (`FE/components/GateSetup.tsx`):
  - 로딩 `p.loading[role=status]` `확인하고 있어요.`
  - 실패 `h2` `설정 링크를 열 수 없어요` + `p.error-text[role=alert]` 서버 메시지 + `관리 화면에서 설정 링크를 새로 발급받아 주세요.`
  - 정상: eyebrow `GATE SETUP`, `h2` 라벨, `dl.ticket-meta` `게이트`/`방향`(`입장 전용`/`퇴장 전용`/`입·퇴장 겸용`) 또는 부스면 `역할` `부스 단말 · 쿠폰 확인`, `구역`.
  - 이미 바인딩된 경우 `p.warn-text[role=alert]` `이미 다른 단말이 연결되어 있어요. 관리 화면에서 연결을 해제한 뒤 진행해 주세요.`
  - `#setup-code` (`label` `인증번호 6자리`, numeric, maxLength 6, 숫자 외 제거), 버튼 `이 단말 연결하기` / 진행 중 `연결 중…` (`.btn-primary`)
  - 하단 `연결하면 이 브라우저에만 단말 자격이 저장됩니다. 게이트 하나에는 단말 한 대만 연결할 수 있어요.`
  - 성공 → `localStorage['plink.gate.credentials']` 저장 후 `/tickets/gate` 로 replace 이동 (`:60-61`).
- **Endpoints**: `GET /api/gates/setup/{setupToken}` (`BE/controller/GateController.java:50-53` → `GateSetupService.describe` `:84-96`), `POST /api/gates/setup/{setupToken}` body `{code, deviceId}` (`GateController.java:56-60` → `complete` `:105-128`, `handTo` `:136-162`).
- **규칙 / 엣지**:
  - **1회용 아님**: 만료 전까지 재사용 가능(교체 태블릿용), 단 현재 바인딩 해제 후에만 (`GateSetupService.java:98-102`).
  - 만료/없는 토큰 → 404 `설정 링크를 찾을 수 없거나 기한이 지났어요.` (`:207-215`, `Gate.setupOpen` `BE/model/Gate.java:26-28`).
  - deviceId 공백 → 400 `단말 정보를 확인할 수 없어요.` (`:108-110`).
  - **시도 5회 제한**: 시도마다 선차감, 성공 시 환불 (`MAX_ATTEMPTS=5` `:32`, `:113-116,123`; `GateRepository.java:156-165`). 초과 → 429 `인증 시도가 많아 잠겼어요. 관리 화면에서 설정 링크를 새로 발급해 주세요.` 오답 → 403 `인증번호가 일치하지 않아요.` (`:117-122`). 잠김 해제는 재발급뿐.
  - 다른 기기가 바인딩 → 409 `이 게이트는 다른 단말에서 사용 중이에요. 관리 화면에서 연결을 해제한 뒤 다시 시도해 주세요.` (`:126-127,140-142,152-154`). 같은 deviceId 로 재시도는 허용(`bindDeviceIfFree` 조건 `bound_device IS NULL OR = ?`, `GateRepository.java:80-84`).
  - 패스키 없음. 기기 바인딩은 `X-Gate-Device`(브라우저 프로필의 UUID) 기준.
- **Preconditions**: 없음(공개 라우트). Playwright 새 컨텍스트는 새 deviceId 를 가짐.

#### GATE-04 단말 화면 진입 / 미연결 안내
- **Actor**: gate terminal
- **Route**: `/tickets/gate`
- **UI**: 자격이 없거나 `GET /api/gates/{gateId}` 실패 시 `section.gate-screen.gate-setup .setup-card` — `h2` `이 태블릿을 게이트로 연결해 주세요`, `ol.setup-steps` 3단계 (`관리 화면에서 설정 링크를 만들어요.` / `그 링크를 이 태블릿에서 열어요.` / `인증번호를 입력하면 연결돼요.`), 오류 `p.gate-error[role=alert]` (서버 메시지 그대로, 예 `단말 인증에 실패했어요.`), 버튼 `다시 확인`(`.btn-ghost`, 새로고침) (`GateScanner.tsx:643-658`).
- **Endpoint**: `GET /api/gates/{gateId}` (`GateController.java:62-92`) → `{gateId,label,zone,direction,sessionId,sessionName,exitScanRequired,faceEnabled,deviceBound,role,booth,offers,grants,tokenExpiresAt}`.
- **비고**: 401 이어도 `plink.gate.credentials` 는 지우지 않음 → `다시 확인`은 같은 오류 반복. 재등록은 새 설정 링크로.

#### GATE-05 카메라 QR 스캔 (입장 단말)
- **Actor**: gate terminal + ticket holder
- **UI** (`GateScanner.tsx:669-845`):
  - 루트 `section.gate-screen` (+ 판정 중 `gate-{tone}` 클래스).
  - 상단 상태줄 `div.gate-result[role=status][aria-live=polite]` (+ `verdict-{tone}`): `strong` 헤드라인, `span.result-detail`, `code.gate-ledger-line`; 대기 문구 `입장권을 비춰 주세요` (부스 `쿠폰 QR을 비춰 주세요`, 부여모드 `쿠폰을 줄 입장 QR을 비춰 주세요`); 처리 건수 `span.result-count` `이 단말 N건`.
  - 뷰포트 `div.gate-viewport` 안 `video`(`.mirrored` 전면), `canvas[hidden]`, `.gate-frame`, `.gate-scanline`(읽는 중일 때), 판정 오버레이 `GateVerdict` = `div.gate-verdict.verdict-{admit|exit|repeat|deny}[role=status][aria-live=assertive]` → `strong.verdict-headline`, `span.verdict-mark`, `span.verdict-detail`, `code.verdict-ledger`(타이핑 애니메이션), `span.verdict-rest`(휴지 막대) (`FE/components/GateVerdict.tsx:88-106`).
  - 카메라 전환 `button.gate-flip` `aria-label="지금 전면 카메라입니다. 앞뒤 전환"`(후면이면 `후면`) (`:779-792`).
  - 스캔 중지 시 `p.gate-idle` `스캔 시작을 누르면 QR을 인식합니다.` (+ ` 얼굴 인식은 따로 켤 수 있어요.`).
  - 하단 `footer.gate-controls`: `span.gate-direction.gate-{in|out|bidirectional|booth}` `입장`/`퇴장`/`입·퇴장`/`부스`; `span.gate-label` (이름 + 이벤트명); `span.gate-queued` `오프라인 대기 N건`; 만료 임박 버튼 `.gate-queued.gate-expiry` `유효기간 N일 남음 · 갱신`; `span.gate-live` `읽는 중`/`멈춤`(`.gate-live-off`); 버튼 `스캔 중지`/`스캔 시작`; (조건부) `쿠폰 부여`/`쿠폰 부여 끝내기` (`aria-pressed`, `.btn-mode-on`); `얼굴 인식 끄기`/`얼굴 인식 켜기`.
- **Endpoint**: `POST /api/gates/{gateId}/scan` body `{code}` (`GateController.java:218-240`) → 입장 단말은 `AdmissionService.admit` (`BE/service/AdmissionService.java:94-106`), 거부는 `recordDenied`(REQUIRES_NEW, `:383-401`) 로 원장에 DENIED 행 기록 후 403.
- **동작**: 방향은 **단말이 결정**, 코드의 direction 과 대조 (`AdmissionService.java:350-367`). 접속 즉시 카메라 자동 시작 (`scanning` 기본 true, `:151`).
- **Preconditions**: HTTPS(stage OK), 카메라 권한, 바인딩된 단말 자격, 홀더 티켓 claim(패스키) 완료 + 홀더 페이지에서 `입장`/`퇴장` QR 오픈.

#### GATE-06 판정 종류 (verdicts) — 메시지 사전
프런트 매핑: 성공 응답 `outcome` → `HEADLINES` `ADMITTED:입장(admit)`, `EXITED:퇴장(exit)`, `DUPLICATE:중복 스캔(repeat)`, `DENIED:거부(deny)` (`GateScanner.tsx:57-62`). 4xx 는 catch 에서 헤드라인 `거부` + 서버 `error` 메시지 (`:340-345`). 성공 detail = `{ticketRef} · {seat}[ · message]`, ledger = `기록됨 HH:MM:SS · {게이트명}[ · 입장 N회차]` / 거부 `거부됨 …` (`:260-264,308-317`).

| 경우 | HTTP | 화면 문구 (detail) | 근거 |
|---|---|---|---|
| 입장 성공 | 200 ADMITTED | 헤드라인 `입장`, 자동지급 시 mark `쿠폰 지급 · {제목들}` | `AdmissionService.java:202-219`, `GateScanner.tsx:311-317` |
| 퇴장 성공 | 200 EXITED | `퇴장` | 동 |
| 형식 아님 / 잘못된 필드 | 403 | `입장권 코드가 아니에요.` | `PresentationService.java:188-193,203-208` |
| grant 없음 | 403 | `만료된 코드예요. 다시 인증해 주세요.` | `:195` |
| **이미 사용한 코드(중복 스캔)** | 403 | `이미 사용한 코드예요.` | `:196`, nonce `:242` |
| 새 QR 을 열어 이전 grant 폐기됨 | 403 | `만료된 코드예요. 다시 인증해 주세요.` | `:199` |
| grant 90초 경과 | 403 | `코드 유효 시간이 지났어요. 다시 인증해 주세요.` | `:200` |
| 서명 불일치 | 403 | `코드 서명이 올바르지 않아요.` | `:210-212` |
| 13초 넘은 지난 코드(스크린샷) | 403 | `지난 코드예요. 화면의 새 코드를 보여 주세요.` | `:218-220` |
| 20초 넘는 미래 코드 | 403 | `코드 시각이 올바르지 않아요. 화면을 새로 고쳐 주세요.` | `:223-225` |
| 카운터 역행 | 403 | `이미 지난 코드예요.` | `:241` |
| 쿠폰 QR 을 입장 게이트에 | 403 | `쿠폰 QR이에요. 입장권 화면의 입장·퇴장 QR을 보여 주세요.` | `AdmissionService.java:100` |
| 미등록(미claim) 티켓 | 403 | `등록이 완료되지 않은 입장권이에요.` | `:143` |
| 비활성(revoked) 티켓 | 403 | `사용할 수 없는 입장권이에요.` | `:144` |
| 다른 이벤트(wrong session) | 403 | `다른 이벤트의 입장권이에요.` | `:145` |
| 입장 전용 게이트에 퇴장 코드 | 403 | `입장 게이트예요. 입장하기로 다시 시도해 주세요.` | `:351-356` |
| 퇴장 전용 게이트에 입장 코드 | 403 | `퇴장 게이트예요. 퇴장하기로 다시 시도해 주세요.` | 동 |
| 겸용 게이트, 장내인데 입장 코드 | 403 | `이미 장내에 있어요. 퇴장하기로 다시 시도해 주세요.` | `:360-365` |
| 겸용 게이트, 장외인데 퇴장 코드 | 403 | `장내 기록이 없어요. 입장하기로 다시 시도해 주세요.` | 동 |
| 입장 전용, 이미 장내 | 403 | `이미 장내에 있는 입장권이에요. 퇴장을 먼저 처리하거나 안내 데스크에서 확인해 주세요.` | `:282-284` |
| 퇴장 전용, 장내 아님 | 403 | `장내 입장 기록이 없어요.` | `:338-342` |
| 이벤트 종료 | 403 | `종료된 이벤트예요.` | `BE/schedule/ScheduleService.java:168` |
| 오늘 입장 불가 일(다일권) | 403 | `오늘은 이 입장권으로 입장할 수 없어요. {권종} · 다음 입장일은 {날짜}이에요.` / `이 입장권으로 입장할 수 있는 날이 지났어요.` | `:170-178` |
| 오늘 오픈 전 | 403 | `입장 시작 전이에요. 오늘은 {HH:MM}부터 입장할 수 있어요.` | `:180-182` |
| 오늘 마감 후 | 403 | `오늘 입장이 마감됐어요.` | `:183-185` |
| 단일일 이벤트 `gateOpensAt` 전 | 403 | `입장 시작 시간 전이에요.` | `AdmissionService.java:293-295` |
| 얼굴 전용 이벤트에 QR | 403 | `이 이벤트는 얼굴 인식으로만 입장할 수 있어요.` | `:296-298` |
| 재입장 얼굴 필수 | 403 | `재입장은 얼굴 인식으로만 가능해요.` | `:303-305` |
| 재입장 금지 | 403 | `재입장이 허용되지 않는 이벤트예요.` | `:306` |
| 재입장 횟수 소진 | 403 | `재입장 횟수를 모두 사용했어요.` | `:307-309` |
| 재입장 유효시간 경과 | 403 | `재입장 유효 시간이 지났어요.` | `:310-313` |
| (얼굴만) 쿨다운 내 재인식 | 200 DUPLICATE | `중복 스캔` · `방금 처리된 입장권이에요.` | `:192-200` |
| (얼굴만) 겸용 게이트에서 이미 장내 | 200 DUPLICATE | `이미 장내에 있어요. 퇴장은 QR로 해 주세요.` | `:163-171` |
| 네트워크 끊김 / 5xx | — | 헤드라인 `오프라인 기록` · `연결이 돌아오면 서버와 맞춥니다.` (tone repeat) | `GateScanner.tsx:331-339`, `unreachable` `FE/ticket/api.ts:68-70` |

- **주의**: QR 경로에서는 `중복 스캔`(DUPLICATE) 헤드라인이 **나오지 않는다** — QR grant 는 항상 direction 을 지니고(`requestedDirection != null`) 1회 소모되므로 재스캔은 `거부 · 이미 사용한 코드예요.` 가 됨. DUPLICATE 는 얼굴 레인 전용.
- 홀더 측 반응: 게이트 판정이 live 채널 `MOVEMENT` 로 홀더 폰에 푸시되어 `ScanFlash` 표시 — `div.scan-flash.verdict-{tone}[role=status]`, 헤드라인 `입장이 확인됐어요`/`퇴장이 확인됐어요`/`이미 처리된 스캔이에요`/`입장이 거부됐어요`, QR 이 떠 있었으면 `.flash-spent` + `이 코드는 방금 사용되어 폐기됐어요.`, `dl.flash-state` `상태 장내/장외`, `시각`, `게이트`, `구역`, `code.flash-ledger` `기록됨 HH:MM:SS · {게이트}` (`FE/components/ScanFlash.tsx`; 발행 `AdmissionService.java:76-92`). 거부(403)는 `announce` 를 타지 않으므로 홀더 폰에 `입장이 거부됐어요` 플래시가 뜨지 않음(원장에만 기록).

#### GATE-07 입·퇴장 방향, 재입장, 짝 없는 퇴장 보정
- **Actor**: gate terminal (정책은 organiser 가 이벤트 설정 `policy` 섹션에서 지정 — 설정 UI 는 다른 영역)
- **규칙** (`AdmissionService.java`):
  - presence 불변식: IN 은 OUTSIDE 에서만, OUT 은 INSIDE 에서만, 티켓 행 잠금으로 직렬화 (`:27-34,369-374`).
  - 이미 장내인데 IN: `unmatchedExit` 기본 `LENIENT` 이고 `autoExitAfterMinutes` 이상 지났거나 **장소일(venue day)이 바뀌었으면** 자동 `EXITED` 보정 행(`짝 없는 퇴장 보정 (LENIENT|STRICT|날짜 변경)`) 후 입장 (`:271-292`, `forgiveDue` `:261-265`, `dayChanged` `:255-258`; STRICT 여도 날짜 변경은 용서).
  - 재입장 검사는 같은 날 두 번째 이후 입장에만; 새 장소일이면 재입장 카운트 리셋 (`:299-316,327-336`).
  - 결과 바디에 `inside`, `entryCount`, `reentryRemaining` (`:446-460`).
- **E2E 포인트**: IN → OUT → IN(재입장 허용/금지/횟수/유예) 시퀀스, 겸용 게이트의 방향 추론. 각 단계마다 홀더가 새 QR 을 열어야 함(코드 1회용).
- **테스트 헬퍼**: 테스트 이벤트 한정 콘솔 수동 이동 `POST /api/admin/tickets/{ticketId}/movement` body `{direction:'IN'|'OUT', reason}` (`TicketAdminController.java:1183-1197`, 비테스트 이벤트는 403 `콘솔 입·퇴장 처리는 테스트 이벤트에서만 할 수 있어요.`) → 사전 상태 셋업에 유용.

#### GATE-08 다일권(day pass)·일정 기반 입장 제한
- **Actor**: gate terminal
- **규칙**: `ScheduleService.refusal` (`BE/schedule/ScheduleService.java:164-187`) — 일정(day) 이 하나라도 있으면 활성. 오늘(장소 시간대 `venueZone=Asia/Seoul`, `dayCloseHour` 기준 `VenueDay`) 이 휴관/권종 불가 → 거부; 당일 `opensAt`/`closesAt` 밖 → 거부; 퇴장은 항상 허용(`AdmissionService.java:173-178`).
- **E2E 난점**: 실제 "오늘" 기준이라 시계를 바꿀 수 없음 → 테스트 이벤트의 일정 자체를 조작해야 함(오늘을 휴관/다른 권종 전용으로, 또는 opensAt 을 23:59 로). 오프라인 재생은 **capturedAt 시점 기준**으로 판정 (`:134-152,222-236`).

#### GATE-09 오프라인 큐 · 재동기화 · 충돌
- **Actor**: gate terminal
- **동작** (`GateScanner.tsx`):
  - `/scan` 이 `TypeError`(fetch 실패) 또는 **5xx** 면 오프라인 취급 (`FE/ticket/api.ts:68-70`) → `localStorage['plink.gate.queue:{gateId}']` 에 `{code, method:'QR', capturedAt:ISO}` 추가, 판정 `오프라인 기록`(tone repeat) · `연결이 돌아오면 서버와 맞춥니다.`, ledger `보류됨`, 하단 `span.gate-queued` `오프라인 대기 N건` (`:318-339,807`).
  - 부스 단말 또는 쿠폰 부여 모드에서는 큐잉하지 않고 `연결 안 됨` · `서버에 연결되지 않아 쿠폰을 처리하지 못했어요. 연결을 확인하고 다시 비춰 주세요.`, ledger `보류 안 함` (`:325-330`).
  - flush: 게이트 연결 직후, 15초 주기, `online` 이벤트 시; 동시 실행 방지 플래그; 보낸 만큼만 큐에서 제거 (`:577-614`). 부스 단말이면 큐를 비우기만 함 (`:585`).
  - 응답 `flagged > 0` → `p.gate-error` `오프라인 기록 N건이 장내 상태와 어긋나 조사 큐로 넘어갔어요.` (`:597-599`).
- **Endpoint**: `POST /api/gates/{gateId}/sync` body `{events:[...]}` (`GateController.java:167-186`) → `OfflineSyncService.replay` (`BE/service/OfflineSyncService.java:50-115`).
- **서버 규칙**:
  - 부스 단말 403 `부스 단말은 입장 기록을 보낼 수 없어요.` (`:54-57`).
  - `capturedAt` 문자열 순 정렬 후 이벤트별 독립 트랜잭션 (`:58-60,73`).
  - `verify(code, captured=true)`: grant 만료·폐기는 면제, 서명/카운터/nonce 는 그대로; 서명 시각이 grant 수명 밖이면 `코드 시각이 입장권 인증 시간과 맞지 않아요.`, `offlineMaxMinutes`(기본 120분) 초과면 `오프라인 기록이 너무 오래되었어요.` (`PresentationService.java:226-240`).
  - 쿠폰 QR → `쿠폰 QR은 입장 기록이 될 수 없어요.` (`OfflineSyncService.java:80-83`).
  - 판정 시각 = 단말 capturedAt 을 서명시각 [-skew, +period+grace] 로 클램프, 미래 불가, 마지막 원장 이벤트 이전 불가 (`PresentationService.java:133-150`, `AdmissionService.java:228-236`).
  - 거부된 이벤트는 `DENIED` + `오프라인 동기화 충돌: {사유}` 행, offline=true, flagged=true (`OfflineSyncService.java:95-106`). 응답 `{received, applied, flagged, conflicts:[{capturedAt, reason}]}`.
  - 콘솔 확인: `GET /api/admin/sessions/{id}/anomalies` 의 `offlineConflicts` (`TicketAdminController.java:1165-1173`).
- **시뮬레이션**: `context.setOffline(true)` (fetch → TypeError) 또는 `page.route('**/api/gates/*/scan', r => r.fulfill({status:502}))`. 이후 `setOffline(false)` → `online` 이벤트로 즉시 flush, 또는 15초 대기. 충돌 만들기: 오프라인으로 IN 큐잉 → 같은 홀더가 다른 게이트(온라인)로 입장 → 복구 시 재생 IN 이 `이미 장내에…` 로 flagged.
- **결정된 동작**: 구 공유 키 `plink.gate.queue` 는 연결 시 삭제(재생 안 함) (`GateScanner.tsx:118-124`).

#### GATE-10 얼굴 인식 레인 (face service 미가동 시 거동 포함)
- **Actor**: gate terminal
- **UI**: 하단 버튼 `얼굴 인식 끄기`/`얼굴 인식 켜기` (입장 단말 & `faceEnabled !== false` & 부여모드 아님) (`GateScanner.tsx:830-840`). 상태는 `plink.gate.face` 에 저장.
- **동작**: 2초마다(처리 중/휴지 아니면) `GET /api/gates/{id}/face/challenge` → 프레임 2장 캡처(1280px, ≤360KB, `FE/ticket/camera.ts:23-49`) → `POST /api/gates/{id}/face` `{frames, challenge}` (`GateScanner.tsx:441-496`; `GateController.java:115-157`). 결과는 QR 과 동일 판정 경로 `admitFace` (`AdmissionService.java:114-119`), detail 앞에 `얼굴 확인 · `.
- **프런트 오류 처리**: 404 = 빈 레인/모르는 얼굴 → 무시; 400/413 = 프레임 문제 → 무시; 403 = `거부` 표시; 그 외(409, 5xx 등) 3회 누적 시 얼굴 레인 자동 끔 + `p.gate-error` `얼굴 인식 서비스에 연결하지 못해 잠시 껐어요. QR은 그대로 동작합니다. 아래 "얼굴 인식 켜기"로 다시 켤 수 있어요.` (`:464-490`).
- **서버**: 부스 단말 409 `부스 단말은 QR만 읽어요.` (`GateController.java:133-136`); 이벤트 faceEnabled=false 면 409 `이 이벤트는 얼굴 입장을 쓰지 않아요.` (`BE/face/FaceService.java:221,241`); 프레임 최대 5장/각 400KB (`BE/controller/Frames.java:15-38`).
- **⚠ stage(서비스 URL 설정됨·미가동)에서 실제 거동** — 코드 추적 결과:
  - `HttpFaceEmbedder.post` 가 연결 실패를 503 `얼굴 인식 서비스를 사용할 수 없어요. 안내 데스크에서 도움을 받아 주세요.` 로 변환 (`BE/face/HttpFaceEmbedder.java:59-62`).
  - 그런데 `FaceService.identify` 가 `embed` 의 **모든** `ResponseStatusException`(503 포함)을 "얼굴 없음"으로 잡아 `NO_FACE` 시도 기록 후 **404 로 재던짐** (`FaceService.java:247-254`).
  - ⇒ 단말은 매 틱 404 를 받아 조용히 무시 → "3회 실패 시 끄고 안내" 로직(`GateScanner.tsx:483-490`)이 **절대 발동하지 않음**. 화면상 아무 일도 없고, 대신 **2초마다 face attempt 행(NO_FACE, 사유=서비스 불가 문구)이 실 DB 에 쌓임**. 404 라 원장 DENIED 행은 안 생김(`GateController.java:152-154`).
  - `faceRequired` 이벤트는 QR 입장이 403 으로 막히므로(`AdmissionService.java:296-298`) stage 에서 사실상 **입장 불가**; `reentryRequiresFace` 도 재입장 불가.
  - 버그 후보로 보고 권장 (서비스 장애가 "얼굴 없음"으로 은폐됨).
- **테스트 권고**: 얼굴 레인 비검증 테스트는 `addInitScript(() => localStorage.setItem('plink.gate.face','off'))` 로 끄고 시작(실 DB 오염 방지). 얼굴 장애 은폐 확인 테스트는 `faceEnabled=true` 테스트 이벤트에서 `page.waitForResponse('**/face')` 의 status=404 및 화면 무변화 확인.

#### GATE-11 단말 유효기간 — 표시, 자가 갱신, 콘솔 연장/무제한
- **Actor**: gate terminal / organiser admin
- **단말 UI**: 남은 일수 ≤ 5 일 때만 `button.gate-queued.gate-expiry` `유효기간 N일 남음 · 갱신`(지났으면 `지남`), title `유효기간을 연장합니다` (`GateScanner.tsx:808-814`). 남은 1~5일이면 12시간에 한 번 **조용히 자동 갱신** (`:222-234`, `RENEW_WITHIN_DAYS=5` `:42`). 실패 시 `유효기간을 갱신하지 못했어요.`.
- **콘솔 UI**: 카드 `유효기간` `dd.tone-{ok|warn|off|wait}` `{날짜}까지`/`기한 없음` + `N일 남음`/`지남`/`없음` (`TicketAdmin.tsx:1650-1653`; `validity` `FE/console/model.ts:135-140`, ≤3일 warn). 임박 카드 버튼 `유효기간 연장`. 메뉴 `유효기간 연장`, `유효기간 없애기`. 토스트 `{gateId}의 유효기간을 {날짜}까지 연장했어요. 단말은 그대로 쓰면 됩니다.` / `{gateId}의 유효기간을 없앴어요. 관리 화면에서 다시 기간을 줄 수 있습니다.` (`TicketAdmin.tsx:925-934`).
- **Endpoints**: 단말 `POST /api/gates/{gateId}/renew` (`GateController.java:101-109`, 유효+바인딩 기기만 가능), 콘솔 `POST /api/admin/gates/{gateId}/renew[?days=N]` (`TicketAdminController.java:1015-1031`; `days<0` 400 `유효기간은 0일 이상이어야 해요.`, `0`=무기한, 생략=설정값). 토큰·바인딩은 불변 (`GateRepository.java:134-136`).
- **stage 주의**: `TICKET_GATE_TOKEN_DAYS=3650` ⇒ 평소 갱신 버튼 안 보임. 보려면 콘솔 API 로 `?days=3` 설정 → 단말 새로고침 시 버튼이 보이지만 곧바로 자동 갱신(3650일로)되어 사라질 수 있음(버튼 확인은 자동갱신 응답을 `route` 로 지연/차단해서). **만료 상태(401)는 API 로 과거 날짜를 줄 수 없어 stage 에서 재현 불가** (DB 조작 필요).

#### GATE-12 단말 해제 · 토큰 폐기(revoke) · 삭제 · 이름 변경
- **Actor**: organiser admin (영향: gate terminal)
- **UI**: 카드 메뉴 → `ConfirmDialog` (`TicketAdmin.tsx:2586-2613`)
  - 해제: 제목 `'{이름}' 단말 연결을 해제할까요?`, 메시지 `연결된 태블릿이 이 게이트에서 풀려 더 이상 스캔하지 못합니다. 같은 태블릿이나 다른 단말을 설정 링크로 다시 연결할 수 있어요.`, 확인 `연결 해제` → 토스트 `{gateId}의 단말 연결을 해제했어요.`
  - 토큰 폐기: 제목 `'{이름}' 토큰을 폐기할까요?`, 메시지 `지금 연결된 단말은 이 순간부터 스캔하지 못합니다. 다시 쓰려면 새 설정 링크로 연결해야 해요.`, 확인 `토큰 폐기` → 토스트 `{gateId} 토큰을 새로 발급했어요. 단말은 설정 링크로 다시 연결해야 합니다.`
  - 삭제: 제목 `이 게이트를 삭제할까요?`/`이 단말을 삭제할까요?`, 확인 `삭제` → 토스트 `게이트를 삭제했어요 · {이름}`.
  - details 행: `게이트|부스 단말`, `ID`, `연결된 태블릿`.
  - 이름 바꾸기: `GateNameDialog` 제목 `이름 바꾸기`, `#gate-name-input`(maxLength 40, placeholder `예: 계산대 1`), 버튼 `취소`/`저장` (`FE/components/GateDialogs.tsx:12-65`) → 토스트 `이름을 바꿨어요 · {label}`.
- **Endpoints**: `POST /api/admin/gates/{id}/release` (`TicketAdminController.java:1068-1074` → `GateRepository.releaseDevice` `:107-109`), `POST /api/admin/gates/{id}/token` (`:995-1002` → `rotateToken` `GateRepository.java:111-116`: 새 토큰 + 바인딩 해제), `DELETE /api/admin/gates/{id}` (`:1102-1114`; 부스의 마지막 단말은 409 `부스의 마지막 단말은 지울 수 없어요. 부스를 삭제하면 함께 지워져요.`), `PUT /api/admin/gates/{id}` (`:1080-1096`; 이름 1~40자 400 `이름은 1자부터 40자까지 정해 주세요.`).
- **단말 쪽 결과**: 폐기/삭제 후 다음 요청 401(`단말 인증에 실패했어요.`/`등록되지 않은 단말이에요.`) → 미연결 화면(GATE-04).
- **⚠ 불일치 후보**: "연결 해제"는 `bound_device` 만 NULL 로 하고 토큰은 그대로 → 원래 태블릿의 다음 요청이 `GateAuthService.java:309-317` 에 의해 **자동으로 다시 바인딩**되어 계속 스캔 가능. 확인 메시지("더 이상 스캔하지 못합니다")와 다름. 실제로 차단하는 것은 `토큰 폐기`뿐. E2E 로 확인 권장(해제 후 기존 태블릿에서 스캔 → 성공 여부).
- **결정된 동작(버그 아님)**: 부스 관리자 해지 시 그 관리자 기기에 넘겨준 단말 토큰을 회전(BOOTH-05 참고).

#### GATE-13 쿠폰 부여 설정 · 단말의 쿠폰 부여 모드 · 입장 시 자동 지급
- **Actor**: organiser admin (설정) / gate terminal (부여)
- **콘솔 UI**: 카드 버튼 `쿠폰 부여 설정` 또는 메뉴 동일 → 시트 `div.modal.modal-sheet[aria-labelledby=grant-sheet]` 제목 `쿠폰 부여 설정`, 부스별 `fieldset.grant-group > legend`, 오퍼별 체크박스 `label.check-line` (+ `발급 중지` pill), 입장 단말이면 `입장 시 자동` 체크박스(`.grant-auto`), 닫기 `button.sheet-close[aria-label=닫기]`, 푸터 `취소`/`저장`; 오퍼 없으면 `정해 둔 쿠폰이 없어요.` (`TicketAdmin.tsx:2242-2310`). 저장 토스트 `{이름} 단말이 쿠폰 N종을 부여할 수 있어요.` / `{이름} 단말은 이제 쿠폰을 부여하지 않아요.` (`:883-900`).
- **Endpoint**: `PUT /api/admin/gates/{gateId}/grants` body `{items:[{offerId, auto}]}` (`TicketAdminController.java:1037-1053` → `CouponService.setGateGrants` `BE/service/CouponService.java:433-447` (`auto` 는 부스가 아니고 IN 을 지원하는 단말만 유효)).
- **단말 UI(부여 모드)**: `gate.grants` 가 비어있지 않을 때만 버튼 `쿠폰 부여` 노출(켜면 `쿠폰 부여 끝내기`, `aria-pressed`) (`GateScanner.tsx:821-829`). 모드 중 배너 `span.gate-mode-banner` `쿠폰 부여 모드`, 대기 문구 `쿠폰을 줄 입장 QR을 비춰 주세요` + `.booth-shelf .booth-offer`. 얼굴 레인 정지. QR 인식 → 선택 대화상자 `div.coupon-pick[role=dialog][aria-labelledby=coupon-pick-title]` 제목 `부여할 쿠폰`, 티켓 `좌석 · 참조`, 드레인 막대 `.coupon-pick-clock`, 행마다 `span.stepper[role=group][aria-label="{제목} 개수"]` 버튼 `aria-label="{제목} 하나 빼기"`(−)/`"{제목} 하나 더"`(+), `output`; 푸터 `부여 안 함` / `쿠폰을 골라 주세요`→`N장 부여`→`처리 중…` (`:733-776`). Esc=취소. 성공 판정 헤드라인=쿠폰 요약, mark `쿠폰 부여`, ledger `부여됨`, 카운터 `부여 N장`. 시간 초과(서버 90초 - 1초) → `선택 시간 지남` · `부여한 쿠폰은 없어요. 입장 QR을 다시 비춰 주세요.` (`:409-422`). 실패 `부여 못 함`.
- **Endpoints**: `POST /api/gates/{id}/grant` `{code}` (`GateController.java:189-196` → `CouponService.grantByCode` `:459-493`, 응답 `outcome:'CHOOSE', pick, ttlMs:90000, choices[{offerId,title,detail,booth,held,max}]`), `POST /api/gates/{id}/grant/confirm` `{pick, items:[{offerId,count}]}` (`GateController.java:199-216` → `grantPicked` `:506-562`).
- **규칙**: 부여 가능 오퍼 없음 409 `이 단말에서 줄 수 있는 쿠폰이 없어요.`; 쿠폰 QR 403 `쿠폰 QR이에요. 쿠폰을 받을 때는 입장권 화면의 QR을 보여 주세요.`; 타 이벤트/비활성/미등록 티켓 거부; 코드는 읽는 순간 소모(`:483`); 1인당 오퍼별 최대 `MAX_PER_TICKET`(=20) 409 `'{제목}'은(는) 한 사람에게 20장까지 줄 수 있어요.`; 선택 0 → 400 `부여할 쿠폰을 골라 주세요.`; 허용 외 오퍼 409 `이 단말에서 줄 수 없는 쿠폰이에요.` (`CouponService.java:459-562`; `PICK_WINDOW=90s` `:279`). 부여 모드는 새로고침 시 꺼짐(`:166-168`).
- **입장 시 자동 지급**: `auto` 오퍼는 입장(IN) 성공 시 미보유자에게 1장, 같은 트랜잭션 (`CouponService.autoGrantOnEntry` `:564-576`, `AdmissionService.java:211-218`); 판정 mark `쿠폰 지급 · {제목}`.

#### GATE-14 혼잡도 표시 (홀더 화면)
- **Actor**: ticket holder (데이터 원천은 게이트)
- **Route**: `/tickets/:sessionId/:token` (claim 된 티켓, 관리 모드 아님 — `TicketPage.tsx:886`)
- **UI** (`FE/components/Crowding.tsx`): `div.access-card.crowding-card`, `b` `지금 붐비는 정도`, `span.crowding-live` `실시간`(title `게이트를 지날 때마다 갱신됩니다`), `ul.crowding-list > li` 구역명, `span.pill.pill-{off|warn|ok}` `혼잡`/`보통`/`여유`/`비어 있음`, `strong` `N명`, `div.zone-bar > span.level-{busy|steady|quiet|empty}`(width %), 정원 있을 때 `정원 N명 중 P%`, 하단 `p.crowding-basis` `정원이 정해진 곳은 정원 대비, 그 밖은 가장 붐비는 곳 기준` / `막대는 가장 붐비는 곳 기준`. 구역이 0개면 카드 자체가 렌더되지 않음.
- **Endpoints**: `GET /api/tickets/{sid}/{token}/crowding` (`TicketController.java:160-164` → `LiveSnapshots.crowding` `BE/live/LiveSnapshots.java:41-80`), WS `/ws/tickets/{sid}/{token}` 메시지 `type:'CROWDING'` (스캔마다 푸시 `AdmissionService.java:90`), 60초 폴링 + 화면 복귀 시 재조회.
- **규칙**: 구역 = 게이트의 `zone`; 입장 수 − (그 입장 구역 기준) 퇴장 수 (`AdmissionRepository.byZone` `BE/repository/AdmissionRepository.java:280-314`). 레벨 기준선 기본 BUSY≥75%, STEADY≥40% (세션 설정 가능), 0명=EMPTY (`LiveSnapshots.java:43-44,69-70`). 정원은 이벤트 설정 `crowd` 섹션(다른 영역).
- **E2E**: 테스트 이벤트에 zone 이 다른 게이트 2개 → 홀더 A 입장 후 홀더 B 화면의 카드가 WS 로 즉시 갱신되는지.

#### GATE-15 콘솔의 단말 현황 표시
- **Actor**: organiser admin
- **UI**: 게이트 탭 요약 `연결됨 N · 연결 안 됨 N · 유효기간 임박 N`, 카드 정렬(미연결 → 임박 → 정상, `TicketAdmin.tsx:1597-1599`), 카드 `쿠폰` 행 `없음`/`N종 · 입장 시 자동 M`, EventNav 배지 `{up}/{all}` + 경고 (`EventNav.tsx:29-31`), 개요의 게이트 수치(`TicketAdmin.tsx:1288-1296`).
- **Endpoint**: `GET /api/admin/sessions/{id}/gates` (`TicketAdminController.java:1117-1149`), 실시간 점유 `GET /api/admin/sessions/{id}/occupancy` (`:1152-1162`).

---

### 2. 부스

#### BOOTH-01 부스 생성 · 삭제 (콘솔)
- **Actor**: organiser admin
- **Route**: `/tickets/admin/:sessionId?tab=booths`
- **UI** (`TicketAdmin.tsx:1776-1841`): 요약 `부스 N · 단말 연결됨 N · 연결 안 됨 N`; 부스별 `section.booth-card[aria-labelledby=booth-{boothId}]` — `h3` 이름, 설명 `{위치} · 쿠폰 N종 · 지급 N · 관리자 N명`, 버튼 `쿠폰 보기`(link `?tab=coupons&booth=`), `단말 추가`, `삭제`(`.btn-tiny-danger`); 단말 없으면 `아직 단말이 없어요. …`; 부스 삭제된 단말 섹션 `부스가 지워진 단말`. 추가 폼 `details.add-card` `부스 추가` → `form.inline-form` `label 이름 input[name=name]`(required, max 80, `예: 커피 스탠드`), `label 위치 안내 input[name=note]`(max 120, `예: 로비 왼쪽`), 버튼 `부스 추가` → 토스트 `{name} 부스를 만들었어요.`
- **Endpoints**: `GET /api/admin/sessions/{id}/booths` (`TicketAdminController.java:794-812`), `POST /api/admin/sessions/{id}/booths` (`:839-849`; **첫 단말 `{이름} 1` 자동 생성** `BoothManagerService.addTerminal` `BE/service/BoothManagerService.java:657-661`), `DELETE /api/admin/booths/{boothId}` (`:852-866`, 소속 단말 일괄 삭제; 토스트 `{name} 부스와 그 쿠폰을 지웠어요.`).
- **규칙**: 이름 필수 400 `부스 이름을 입력해 주세요.`. 부스 단말 zone = note 또는 name (32자 절단) (`BoothManagerService.java:667-677`).

#### BOOTH-02 부스 단말 추가 (+ 담당자 동시 초대)
- **Actor**: organiser admin
- **UI**: 부스 카드 `단말 추가` → `GateNameDialog` 제목 `{부스} · 단말 추가`, `#gate-name-input`(기본 `{부스} N`), `#gate-name-manager` (`담당자 이메일 (선택)`, type email, placeholder `staff@example.com`), `label.tm-notify` 체크박스 `메일로 보내기`(기본 체크, 이메일 비면 비활성), 버튼 `취소`/`추가하고 연결 QR 보기` (`GateDialogs.tsx:12-65`; 호출 `TicketAdmin.tsx:2573-2584`). 성공 시 즉시 `GateSetupQr` 모달(GATE-02) + 초대 링크 패널. 초대 실패 시 `단말은 만들었지만 {email} 님을 초대하지 못했어요. {사유}` (`TicketAdmin.tsx:815-837`).
- **Endpoints**: `POST /api/admin/sessions/{id}/gates` body `{label, zone, role:'BOOTH', boothId}` (`TicketAdminController.java:956-986`; 부스 미지정 400 `부스 단말은 부스를 지정해야 해요.`, 방향 강제 BIDIRECTIONAL), 이어서 `POST /api/admin/booths/{boothId}/managers` (BOOTH-05).
- **규칙**: 부스 마지막 단말은 삭제 불가 → 메뉴가 `부스 삭제 (마지막 단말)` 로 바뀜 (`TicketAdmin.tsx:840-843,1635-1637`).

#### BOOTH-03 부스 단말 등록 · 쿠폰 사용 처리 스캔
- **Actor**: booth terminal (+ ticket holder 의 쿠폰 QR)
- **Route**: `/tickets/gate/:setupToken` → `/tickets/gate`
- **UI**: 설정 화면 `역할` `부스 단말 · 쿠폰 확인` (`GateSetup.tsx:91-93`). 스캐너는 `section.gate-screen.gate-tabbed`, 대기 문구 `쿠폰 QR을 비춰 주세요`, 선반 `.booth-shelf .booth-offer` `{제목} <b>N장 남음|모두 사용</b>`, 하단 방향 칩 `부스`(`.gate-booth`), 라벨 = 부스명 + `{단말명} · {이벤트}`, 카운터 `이 단말 N건 · 사용 N장`. 얼굴 버튼 없음. 판정 `couponVerdict` (`FE/ticket/verdicts.ts:9-26`): 성공 헤드라인 = **쿠폰 제목**, mark `이 부스 쿠폰은 이게 마지막` 또는 `남은 쿠폰 {제목} N장 · …`, ledger `사용됨`; 이미 사용 → `이미 사용함`(repeat), ledger `이미 사용`. 성공 후 오퍼 수량 재조회.
- **Endpoint**: `POST /api/gates/{gateId}/scan` → 부스면 `CouponService.redeemByCode` (`GateController.java:231`; `CouponService.java:357-397`).
- **규칙/거부 문구**: 입장 QR 403 `입장 QR이에요. 관람객 화면의 쿠폰에서 쓸 쿠폰의 QR을 열어 달라고 해 주세요.`; 타 이벤트 `다른 이벤트의 쿠폰이에요.`; 비활성 `사용할 수 없는 입장권이에요.`; 미등록 `등록을 마치지 않은 입장권의 쿠폰은 쓸 수 없어요.`; 쿠폰 없음 `쿠폰을 찾을 수 없어요.`; **다른 부스 쿠폰** `{부스명} 쿠폰이에요. 이 부스에서는 쓸 수 없어요.`; 무효 쿠폰 `운영팀이 거둔 쿠폰이에요.`; 이미 사용 → 200 `outcome:'ALREADY'`. 거부는 코드 소모 안 함, 핸드오버 도달 시 코드 소모. 부스 단말은 얼굴(409)·오프라인 큐(클라이언트 미큐잉 + 서버 403) 불가.
- **Preconditions**: 홀더가 해당 부스 쿠폰을 보유하고 홀더 화면 쿠폰 지갑에서 쿠폰 QR 오픈(`POST .../coupons/{couponId}/present`, `CouponService.openCode`).

#### BOOTH-04 부스 단말의 콘솔 탭
- **Actor**: booth terminal
- **UI**: 하단 탭바 `nav.booth-tabs.booth-tabs-dark[aria-label="부스 관리"]`, 버튼(`aria-current=page` 활성, 라벨 `span`) 순서 `스캔`·`현황`·`쿠폰 종류`·`발급`·`쿠폰 목록`·`알림판` (`TERMINAL_TABS`, `FE/components/booth/BoothConsole.tsx:14-24,30-49`). 쿠폰 부여 선택 중엔 비활성 (`GateScanner.tsx:844`). `스캔` 외 탭으로 가면 카메라 정지, `BoothConsole className="gate-console"` 렌더 (`GateScanner.tsx:616-667`). 내용은 관리자 콘솔과 동일(BOOTH-08, 10~14), 단 `현황` 탭에 `담당 단말` 카드 없음.
- **Endpoints**: `/api/gates/{gateId}/booth/{dashboard|offers|offers/{id}|offers/{id}/active|tickets|issue|coupons|coupons/status|ads|ads/{id}|ads/{id}/end|ads/images|ads/{id}/image}` (`BE/controller/BoothTerminalController.java:28-187`), 헤더 인증(GATE 공통). 입장 단말이 호출하면 403 `부스 단말에서만 쓸 수 있어요.`, 부스 삭제됨 403 `이 단말에 연결된 부스가 없어요.` (`BoothManagerService.java:369-378`).
- **엣지**: 콘솔 요청이 401/403/410 → `lostConsole`: 스캔 탭 복귀 후 `setGate(null)` → 미연결 화면 + 서버 메시지(`단말 인증이 끝났어요. 관리 화면에서 다시 연결해 주세요.` 기본) (`GateScanner.tsx:635-641`).

#### BOOTH-05 부스 관리자 초대 · 링크 재발급 · 해지 · 단말 지정 (콘솔)
- **Actor**: organiser admin
- **UI** (`FE/components/BoothManagers.tsx`):
  - 단말 카드 `담당` 행: 담당자 이메일 칩 `span.gate-manager`, 좁은 화면 `button.tm-count[aria-label="{단말} 담당 N명 보기"]` `담당 N` / 작은 `초대` 버튼 `aria-label="{단말} 관리자 초대"` (`:269-293`); 카드 액션 `button.tm-invite` `관리자 초대` (`:296-301`). 단말에 담당자+연결기기가 있으면 비활성, title `담당자가 이 단말을 쓰고 있어요. 단말 연결을 해제하면 다시 초대할 수 있어요.` (`:56,130`).
  - 초대 대화상자 `form.modal.tm-dialog[aria-labelledby=tm-invite-title]` 제목 `{단말} 관리자 초대`, 안내 `초대받은 사람은 자기 휴대폰으로 이 단말 이름으로 쿠폰을 주고 사용 처리해요.`, `#tm-invite-email`(label `이메일`), 체크 `메일로 보내기`(기본 ON), 버튼 `취소`/`초대`(`초대 중…`), 완료 후 링크 + `복사`/`닫기` (`:361-420`). 토스트 `{email} 로 초대 메일을 보냈어요.` / `{email} 의 초대 링크를 만들었어요.`
  - 링크는 **한 번만** 표시: `div.booth-manager-link` `{email} 의 링크예요. 메일로도 보냈어요. 다시 볼 수 없으니 필요하면 지금 복사해 두세요.` + `<code>` + `복사`/`닫기` (`:316-327,348-358`).
  - 담당자 행 메뉴 `RowMenu label="{email} 관리"`: `링크 다시 보내기`, `다른 단말로 옮기기`/`단말 지정`, `해지`(danger) (`:135-147,260`).
  - 확인창: 해지 `{email} 의 관리자 권한을 해지할까요?` / `이 순간부터 '{부스}' 부스를 관리할 수 없어요. 열려 있던 화면도 바로 닫혀요. 이미 준 쿠폰은 그대로예요.` 확인 `해지`; 재발급 `{email} 에게 새 링크를 보낼까요?` / `새 링크를 메일로 보내요. 지금까지 쓰던 링크는 더 이상 열리지 않아요. 패스키는 그대로라 새 링크에서 바로 로그인할 수 있어요.` 확인 `새 링크 보내기` (`:222-238`).
  - 이동 대화상자 `form.modal.tm-dialog[aria-labelledby=tm-move-title]` `#tm-move-select`(label `담당 단말`, 옵션 `{단말} · 담당자 사용 중|연결됨|연결 안 됨`, `없음 · 본인 이름으로 기록`), 버튼 `옮기기`/`지정` (`:425-462`).
  - 부스 하단: `단말 미지정 관리자`, `details` `해지된 관리자 N명 보기` (`:303-345`).
- **Endpoints** (`BE/controller/BoothManagerAdminController.java`, base `/api/admin`): `GET /booths/{boothId}/managers` (`:20-23`), `POST /booths/{boothId}/managers` `{email, notify, gateId|newTerminal:{label}}` (`:26-37`), `PUT /booth-managers/{managerId}` `{gateId|null}` (`:40-43`), `POST /booth-managers/{managerId}/reissue` `{notify}` (`:49-53`), `DELETE /booth-managers/{managerId}` (`:55-58`).
- **규칙** (`BoothManagerService.java`):
  - 초대: 이메일 정규화, 이미 관리자면 409 `{email}은(는) 이미 이 부스의 관리자예요.`; 해지됐던 주소는 같은 행 재오픈; 다른 부스 단말 400 `이 부스의 단말을 골라 주세요.`; 담당+기기연결 단말 409 `이 단말은 담당자가 있고 기기가 연결돼 있어요. 단말 연결을 해제한 뒤 초대해 주세요.`; 토큰 32바이트 base64url, 해시만 저장, 링크 `{APP_BASE_URL}/tickets/booth/{token}`; notify 면 커밋 후 메일 제목 `[{이벤트}] {부스} 부스 관리자로 초대되었어요` (`:167-209,330-339,645-654`).
  - 재발급: 해지된 관리자 409 `해지된 관리자예요. 다시 초대해 주세요.`; 새 토큰, claim 초기화(다시 OTP+패스키), **넘겨준 단말 토큰 회수** (`:216-239`). UI 는 항상 `notify:true` 로 호출 (`BoothManagers.tsx:167`) → 매번 메일 발송.
  - 해지: 상태 REVOKED, 이후 링크 410, **관리자 기기에 넘긴 단말 토큰 회전(결정된 동작)** (`:247-257,320-328`; `GateSetupService.takeBack` `:182-187`, `GateRepository.replaceTokenIf` `:125-128`).
  - 지정/이동: 다른 단말로 옮기면 기존 단말 토큰 회수 (`:263-281`).

#### BOOTH-06 관리자 링크 최초 등록 (메일 OTP → 패스키)
- **Actor**: booth manager
- **Route**: `/tickets/booth/:token`
- **UI** (`FE/components/BoothManager.tsx:110-213`): `section.booth-manager` eyebrow 이벤트명, `h2` 부스명, `부스 관리자 · {위치}`, 패스키 미지원 시 `이 브라우저에서는 패스키를 쓸 수 없어요. 최신 Safari나 Chrome에서 링크를 열어 주세요.`, 안내 `초대받은 이메일({마스킹})로 본인 확인을 한 뒤, 이 휴대폰에 패스키를 등록해요. …`
  1. `#bm-email` (label `초대받은 이메일`) → `인증번호 받기` → 토스트 `인증번호를 보냈어요. 메일함을 확인해 주세요.`
  2. `#bm-code` (label `인증번호 6자리`, `autocomplete=one-time-code`) → `확인`(6자리 아니면 비활성), `이메일 다시 입력`
  3. 패스키: 주 버튼 `이 휴대폰에 패스키 등록하기` 또는 `내 패스키로 확인하기`(서버 suggest 에 따라), 보조 `button.claim-other` `이미 패스링크 패스키가 있어요` / `처음이에요 · 새로 만들기`; 진행 문구 `요청을 만드는 중…`/`이 기기에서 지문·얼굴을 확인해 주세요…`/`서버가 확인하는 중…`. 성공 토스트 `로그인했어요.` → 콘솔.
- **Endpoints** (`BE/controller/BoothManagerController.java`, base `/api/booth/{token}`): `GET ''` (`:46-50`), `POST /otp` `{email}` (`:52-56`), `POST /otp/verify` `{email, code}` → `{verified, suggest}` (`:58-63`), `POST /passkey/options` `{choice?:'existing'}` (`:65-69`), `POST /passkey/finish` (`:71-75`).
- **규칙** (`BE/service/BoothManagerPasskeyService.java`, `EmailOtpService`):
  - 토큰 길이 32~64 아니면/없으면 404 `부스 관리자 링크를 찾을 수 없어요.`, 해지 410 `관리자 권한이 해지된 링크예요. 주최 측에 문의해 주세요.`, 부스 삭제 404 (`BoothManagerService.java:95-104`).
  - 초대 이메일과 다르면 400 `초대받은 이메일이 아니에요.`; 이미 claim 409 `이미 등록을 마친 초대예요. 패스키로 로그인해 주세요.` (`:97-126`).
  - OTP: 10분 유효, 재요청 60초 간격(429 `잠시 후에 다시 요청해 주세요.`), 코드당 5회, 24시간 20회 (`BE/service/EmailOtpService.java:24-34,62,111-115`; 오답 `인증번호가 일치하지 않아요.`).
  - 메일 인증 없이 options → 403 `이메일 인증을 먼저 완료해 주세요.` (`:195-197`). 같은 주소에 기존 패스키 있으면 assertion 으로 증명 (`:199-205`). 등록은 resident key + UV required, 플랫폼 제한 없음 (`:211-235`). AAGUID 허용목록이 설정돼 있으면 403 `휴대폰의 지문·얼굴 인증으로 등록해 주세요. 데스크톱 인증기는 사용할 수 없어요.` (`:326-332`).
  - finish: 세션 pending 120초, 다른 기기가 먼저 claim 409 `이미 다른 기기에서 등록을 마친 초대예요.`, 재발급 사이 409 `링크가 바뀌었어요. 새 링크로 다시 열어 주세요.` (`:271-314`).
- **Preconditions/난점**: **초대 이메일 수신함 필요**(stage 는 로컬 SMTP — 테스트용 수신함 접근 경로 확보 필요, 링크 자체는 초대 API 응답에 포함되므로 OTP 만 문제). 패스키는 Playwright CDP `WebAuthn.enable` + `WebAuthn.addVirtualAuthenticator({protocol:'ctap2', transport:'internal', hasResidentKey:true, hasUserVerification:true, isUserVerified:true})` 로 대체 가능(AAGUID 허용목록이 stage 에 설정돼 있으면 가상 인증기 거부 가능 — 확인 필요).

#### BOOTH-07 관리자 재로그인 · 세션 · 해지/잘못된 링크 화면
- **Actor**: booth manager
- **UI**: claim 후 재방문 `이 부스를 관리하려면 등록한 패스키로 로그인해 주세요.` + `패스키로 로그인` (`BoothManager.tsx:204-209`). 해지(410) `관리자 권한이 해지됐어요` / `이 부스를 더 이상 관리할 수 없어요. 다시 맡게 되면 주최 측에 새 링크를 요청해 주세요.`; 404 `링크를 열 수 없어요` / `열 수 없는 링크예요. 주최 측에 새 링크를 요청해 주세요.` (`:80-92`). 콘솔 중 401 → 로그인 화면 + `패스키로 다시 로그인해 주세요.` (`:62-73`).
- **규칙**: 로그인 표식은 세션에 12시간(`SIGNED_MILLIS = VIEW_MILLIS = 12h`, `BoothManagerPasskeyService.java:42`; `TicketPasskeyService.java:38`), holderId+tokenHash 에 묶여 재발급 즉시 무효 (`:140-159`). 모든 콘솔 API 가 매 요청 링크 재해석 → 해지 즉시 410 (`BoothManagerController.java:79-83`).
- **E2E**: 콘솔 열린 상태에서 운영자가 해지 → 관리자 화면 다음 조작에서 해지 화면으로 전환.

#### BOOTH-08 관리자 콘솔: 현황 탭
- **Actor**: booth manager / booth terminal
- **UI** (`FE/components/booth/BoothOverview.tsx`): 헤더 `header.bm-head` (이벤트, 부스명, 위치). `div.bm-kpis .kpi` 라벨 `입장권`/`지금 장내`/`지급한 쿠폰`/`사용된 쿠폰`; 카드 `쿠폰 종류` + `관리` 버튼, 행 `지급 N · 사용 N · 가진 사람 N[ · 무효 N]`, 꺼진 오퍼 `꺼짐` pill; 버튼 `QR 스캔하기`/`쿠폰 발급하기`; `최근 기록` + `새로 고침`(`읽는 중…`), 행 상태 pill `미사용`/`사용함`/`무효` (`shared.ts:18-20`). 관리자 탭 순서 `현황`·`쿠폰 종류`·`발급`·`스캔`·`쿠폰 목록`·`알림판` (`MANAGER_TABS`, `BoothConsole.tsx:14`). 로드 실패 `부스 정보를 불러오지 못했어요.` + `다시 불러오기`.
- **Endpoint**: `GET /api/booth/{token}/dashboard` (`BoothManagerController.java:85-90` → `BoothManagerService.dashboard` `:381-424`; 최근 10건).

#### BOOTH-09 관리자 폰을 담당 단말로 전환
- **Actor**: booth manager
- **UI** (`FE/components/booth/BoothTerminal.tsx`): 현황 탭 상단 `section.console-card.bm-terminal` `담당 단말`, pill `연결됨`/`연결 안 됨`, `p.bm-terminal-name`, 안내 `이 화면에서 처리한 쿠폰은 '{name}' 단말 이름으로 기록돼요. …`, 버튼 `이 기기를 '{name}' 단말로 쓰기`(`연결 중…`). 성공 → `plink.gate.credentials` 저장 후 `/tickets/gate`.
- **Endpoint**: `POST /api/booth/{token}/terminal` `{deviceId}` (`BoothManagerController.java:93-97` → `BoothManagerService.useAsTerminal` `:289-313` → `GateSetupService.handTo`).
- **규칙**: claim 안 됨 403 `패스키 등록을 마친 관리자만 단말을 연결할 수 있어요.`; 담당 단말 없음 409 `담당 단말이 정해지지 않았어요. 주최 측에 문의해 주세요.`; 다른 기기 바인딩 409 `이 단말은 다른 기기에서 사용 중이에요. 주최 측에 연결 해제를 요청해 주세요.`; 넘긴 토큰 HMAC 기록 → 해지/재발급/이동 시 회수.

#### BOOTH-10 쿠폰 종류 탭 (오퍼 CRUD)
- **Actor**: booth manager / booth terminal
- **UI** (`FE/components/booth/BoothOffers.tsx`): 폼 제목 `새 쿠폰 종류`/`'{제목}' 고치기`, `#bm-offer-title`(label `쿠폰 이름`, max 80, `예: 웰컴 드링크`), `#bm-offer-detail`(label `상세 안내 (선택)`, max 200), 버튼 `만들기`/`저장`/`취소`. 목록 `우리 부스 쿠폰 N종`, pill `발급 중`/`중지`, 행 버튼 `고치기`, `중지`/`다시 발급`, `삭제`(확인창 `'{제목}' 쿠폰 종류를 지울까요?`). 토스트 `{제목} 쿠폰을 만들었어요. 바로 발급할 수 있어요.` 등.
- **Endpoints**: `POST /offers`, `PUT /offers/{offerId}`, `POST /offers/{offerId}/active`, `DELETE /offers/{offerId}` (`BoothManagerController.java:99-122`; 단말판 `BoothTerminalController.java:52-83`).
- **규칙**: 이름 80자 400 `쿠폰 이름은 80자까지예요.`, 같은 부스 중복 이름 409 `같은 부스에 같은 이름의 쿠폰이 이미 있어요.` (`CouponService.java:67-90`); 지급된 종류는 삭제 불가 409 `이미 발급한 쿠폰이라 지울 수 없어요. 더 발급하지 않으려면 중지하세요.` (`CouponService.java:107-113`); 다른 부스 오퍼는 404 `쿠폰 종류를 찾을 수 없어요.` (`BoothManagerService.java:446-450`).

#### BOOTH-11 발급 탭 (일괄 발급)
- **Actor**: booth manager / booth terminal
- **UI** (`FE/components/booth/BoothIssue.tsx`): `무엇을` — `#bm-issue-offer`(label `쿠폰`), `#bm-issue-quantity`(label `1인당 장수`, 1~20); `누구에게` — `div.bm-radios[role=radiogroup][aria-label=받을 사람]` 의 `input[type=radio][name=bm-target]`: `전체 입장권 (N장)`/`지금 장내 (N명)`/`명단에서 고르기`; 고르기 시 `input.bm-search[aria-label="입장권 번호나 이메일로 찾기"]`, `장내만` 체크, `이 쪽 모두 선택`/`이 쪽 선택 해제`, `선택 비우기`, 행 pill `장내`/`이미 N장`; 제출 `button.bm-submit` `입장권 N장에 발급하기`/`받을 입장권을 골라 주세요` → 확인창 `'{제목}' 쿠폰을 발급할까요?` 확인 `발급`. 결과 토스트 `'{제목}' 쿠폰을 입장권 N장에 모두 M장 발급했어요…` / `모두 이미 … 새로 발급하지 않았어요.`. 오퍼 없음 `발급할 쿠폰이 없어요…`/`발급 중인 쿠폰이 없어요…`.
- **Endpoints**: `GET /tickets?q&page&size&inside&offerId` (`BoothManagerController.java:124-133`), `POST /issue` `{offerId, target:'ALL'|'INSIDE'|'PICKED', ticketIds?, quantity}` (`:135-146`).
- **규칙** (`BoothManagerService.java:539-567`): 장내 0명 400 `지금 장내에 있는 입장권이 없어요.`; PICKED 빈 목록 400 `쿠폰을 줄 입장권을 골라 주세요.`, 1000 초과 400 `한 번에 1,000장까지 고를 수 있어요.`; 대상 없음 400 `발급 대상을 골라 주세요.`; 실제 발급은 보유량까지 채우는 top-up (`CouponService.issue`).

#### BOOTH-12 스캔 탭 (관리자 폰 카메라: 사용 처리 / 지급)
- **Actor**: booth manager (+ holder)
- **UI** (`FE/components/booth/BoothScan.tsx`): `div.bm-mode[role=radiogroup][aria-label="스캔해서 할 일"]` 버튼 `role=radio` `사용 처리`(기본)/`지급`; 지급 시 `#bm-scan-offer`(label `줄 쿠폰`); 안내 `관람객이 보여 주는 쿠폰 QR을 비추면 그 쿠폰을 사용 처리해요.` / `관람객 입장권의 QR을 비추면 고른 쿠폰을 1장 줘요.`; `div.bm-camera` 안 `video[aria-label="카메라 화면"]`, 상태 `카메라를 여는 중…`/`카메라가 꺼져 있어요.`/`줄 쿠폰을 먼저 골라 주세요.`, 오류 `카메라를 열 수 없어요. 카메라 권한을 허용하고 HTTPS 주소로 열었는지 확인해 주세요.`, 판정 오버레이 `GateVerdict`; 버튼 `카메라 끄기`/`카메라 켜기`, `카메라 전환`; `방금 처리한 것` 목록 `li.bm-result.verdict-{tone}`(최대 12). 실패 헤드라인 `사용 못 함`/`지급 못 함`, 네트워크 `서버에 연결되지 않았어요. 연결을 확인하고 다시 비춰 주세요.`(큐잉 없음).
- **Endpoint**: `POST /api/booth/{token}/scan` `{code, action:'REDEEM'|'GIVE', offerId?}` (`BoothManagerController.java:148-154` → `BoothManagerService.scan` `:574-597`). 응답에 `message`(`… 사용 처리했어요.`/`… 지급했어요.`/`이미 사용한 쿠폰이에요.`, `:688-697`).
- **규칙**: REDEEM = BOOTH-03 과 동일 규칙; GIVE + offerId → 즉시 1장(`grantPicked`), 비활성 오퍼 409 `'{제목}' 쿠폰은 발급이 중지되어 있어요.`, 켜진 오퍼 없음 409 `지금 줄 수 있는 쿠폰이 없어요. 쿠폰 종류를 켜 주세요.`; action 없음 400 `지급인지 사용 처리인지 골라 주세요.`. 기록 카운터는 담당 단말이 있으면 그 단말 이름(`desk`, `:619-623`).
- **참고**: `POST /api/booth/{token}/scan/confirm`(`:157-172`)은 UI 에서 호출되지 않음(GIVE 시 항상 offerId 전송) — 미사용 경로.
- 부스 **단말**의 `스캔` 탭은 이 컴포넌트가 아니라 GateScanner 카메라(BOOTH-03).

#### BOOTH-13 쿠폰 목록 탭 (무효화 / 되돌리기)
- **Actor**: booth manager / booth terminal
- **UI** (`FE/components/booth/BoothCoupons.tsx`): `div.chip-row[role=tablist][aria-label="쿠폰 상태"]` 탭 `전체 N`/`미사용 N`/`사용함 N`/`무효 N` (`aria-selected`), 검색 `aria-label="입장권 번호, 이메일, 쿠폰 이름으로 찾기"`, `이 쪽 모두 선택`/`선택 해제`, `무효화 N`(danger), `되돌리기 N`, 행 체크박스 `aria-label="{ticketRef} {title} 선택"`, 사용처 표시(`부스 관리자` = `mgr:` 키, 또는 단말명, `운영자 처리`), 확인창 확인 `무효화`/`되돌리기`, 안내 `사용한 쿠폰은 바꿀 수 없어요. …`.
- **Endpoints**: `GET /coupons?status&q&page&size` (`BoothManagerController.java:174-182`), `POST /coupons/status` `{ids, status:'VOID'|'ISSUED'}` (`:184-189`).
- **규칙** (`BoothManagerService.java:704-765`): status 필터 ISSUED/REDEEMED/VOID 외 400; 변경은 VOID/ISSUED 만, 1~1000장 (`쿠폰을 1장부터 1,000장까지 골라 주세요.`), 자기 부스 쿠폰만.

#### BOOTH-14 알림판 탭 (부스 공지 — 주최 승인 필요)
- **Actor**: booth manager / booth terminal (승인은 organiser 의 `ads` 탭 — 다른 영역)
- **UI** (`FE/components/booth/BoothBoard.tsx`): 제목 `새 글 올리기`/`글 고치기`; 분류 `div.bm-mode[role=radiogroup][aria-label=분류]` `할인·혜택`/`체험·프로그램` (`AD_CATEGORY` `FE/ticket/api.ts:330`); `#bb-title`(제목, max 80), `#bb-body`(내용, max 1000), 사진 `지금 찍기`(`input[type=file][capture=environment]`)/`사진 고르기`/`사진 빼기`, `#bb-place`(위치), `#bb-start`(시작, 비우면 승인 즉시), `#bb-end`(끝); 제출 `승인 요청`/`고쳐서 다시 요청`; 목록 `우리 부스 글 N`, 상태 pill `승인 대기`/`반려`(+`반려 사유: …`)/`운영팀이 내림`/`게시 예약`/`끝남`/`게시됨`, 버튼 `고치기`/`내리기`/`삭제`.
- **Endpoints**: `GET|POST /ads`, `PUT|DELETE /ads/{adId}`, `POST /ads/{adId}/end`, `POST /ads/images`(multipart `file`), `GET /ads/{adId}/image` (`BoothManagerController.java:193-233`; 단말판 `BoothTerminalController.java:133-187`) → `CommunityService.booth*`.

---

### 3. stage 에서 테스트할 때의 위험과 시뮬레이션

1. **실데이터**: 반드시 전용 테스트 이벤트(`testEvent=true`)를 만들어 그 안에서 게이트/부스/티켓을 생성하고, 끝나면 게이트 `토큰 폐기` 또는 삭제. 특히 stage 는 `TICKET_GATE_SETUP_HOURS=87600` 이라 **미연결 게이트의 설정 링크+인증번호가 사실상 영구 자격증명**으로 남음(콘솔 목록 API 가 복호화해 반환, `TicketAdminController.java:1129-1133`).
2. **얼굴 레인 DB 오염**: `faceEnabled` 이벤트에서 단말을 열어두면 2초마다 face attempt 행이 쌓임(GATE-10). `plink.gate.face='off'` 로 시작.
3. **홀더 QR 생성 전제**: 홀더 티켓 claim(메일로 받은 링크 + 패스키; 입장권에는 OTP 없음 — D 파트 TIX-22~23) 필요 → 가상 인증기 사용. 티켓당 grant 60회/시간 제한, grant 90초, 코드 13초 유효 — 테스트 스텝 간 지연 주의.
4. **OTP 메일**: 메일 OTP는 부스 관리자 claim에만 있다(입장권 claim은 링크+패스키). 둘 다 메일 수신이 필요하며, stage에서는 `taijun+<tag>@localhost.localdomain` → `/var/mail/taijun`(e2e/lib.mjs `waitMail()`)로 해결된다.
5. **시간 의존 규칙**(다일권/오픈·마감/재입장 유예/자동 퇴장 보정/오프라인 120분/토큰 만료): 시계 조작 불가 → 테스트 이벤트의 일정·정책 값을 조작해서 재현, 토큰 만료(과거 날짜)는 API 로 불가.
6. **단말 인계 10분**: 두 기기 경합 테스트는 409 만 검증 가능, 인계는 10분 대기 필요.
7. **오프라인**: `context.setOffline` 은 해당 컨텍스트 전체(WS 포함)에 적용 — 홀더는 별도 컨텍스트로. 5xx 도 오프라인으로 간주되므로 서버 500 버그가 큐잉으로 가려질 수 있음(`FE/ticket/api.ts:68-70`).
8. **카메라**: 권장 = `getUserMedia` 를 canvas `captureStream` 으로 대체하는 init script. QR 은 흰 바탕/어두운 모듈(`dontInvert`).

### 4. 발견 사항 / 버그 후보 요약
- (F1) 얼굴 서비스 장애(503)가 `FaceService.identify` 에서 404 "얼굴 없음"으로 변환되어 단말의 장애 감지·자동 끄기가 작동하지 않고, NO_FACE 시도 기록만 계속 쌓임 (`BE/face/FaceService.java:247-254`, `BE/face/HttpFaceEmbedder.java:59-62`, `FE/components/GateScanner.tsx:464-490`). faceRequired 이벤트는 stage 에서 입장 불가.
- (F2) `단말 연결 해제` 확인 문구는 "더 이상 스캔하지 못합니다"이나, 토큰이 유효하므로 원래 태블릿이 다음 요청에서 자동 재바인딩됨 (`GateRepository.java:107-109`, `GateAuthService.java:309-317`, `TicketAdmin.tsx:2597`).
- (F3) QR 경로에서 `중복 스캔`(DUPLICATE) 판정은 도달 불가 — 재스캔은 `거부 · 이미 사용한 코드예요.` (`AdmissionService.java:180-200`, `PresentationService.java:196,242`). 인벤토리/테스트 기대값을 이에 맞출 것.
- (F4) `/api/booth/{token}/scan/confirm` 은 UI 미사용 (`BoothScan.tsx:150`, `BoothManagerController.java:157-172`).
- (F5) 콘솔의 관리자 `링크 다시 보내기`는 항상 메일 발송(`notify:true` 고정, `BoothManagers.tsx:167`).
- (F6) 게이트 401 시 `plink.gate.credentials` 가 남아 `다시 확인`이 같은 오류를 반복(동작상 무해, 재등록은 새 링크 필요) (`GateScanner.tsx:192-197,643-658`).
- (F7) 게이트 거부(403)는 홀더 폰 live 플래시를 발행하지 않음 → `ScanFlash` 의 `입장이 거부됐어요` 는 QR 거부로는 보이지 않음(얼굴 403 도 동일) (`AdmissionService.java:76-92` 는 성공/DUPLICATE 에서만 호출).

---

## 파트 F. 라이브 이벤트 기능 인벤토리 (채팅·알림판·일정·행사장·혼잡도·얼굴)

범위: 입장권 세션 주변의 "라이브" 기능. 콘솔(주최자)과 관람객 입장권 화면 양쪽.
경로 약어: `BE` = `src/main/java/com/plink/ticket`, `FE` = `frontend/apps/ticket/src`.
모든 라인 번호는 2026-12-18 `qa/e2e-2026-12-18` 브랜치(HEAD 669c849) 기준.

---

### 0. 공통 전제 / 테스트 인프라 관점 요약

#### 0.1 라우트와 탭 키
- 관람객: `/tickets/{sessionId}/{token}` (`FE/App.tsx:45`). 탭은 쿼리 `?view=` — `ticket | coupons | chat | ads | venue | group` (`FE/components/TicketPage.tsx:36-37,147-149`). 기본(파라미터 없음) = `ticket`.
  - 행사장 섹션 상세: `?view=venue&section={sectionId}`, 지도 핀 포커스: `&pin={placesSectionId}-{index}` (`TicketVenue.tsx:83-90`).
  - 하단 탭바: `nav.ticket-tabs[aria-label="입장권 메뉴"]`, 각 버튼 `aria-label` = 라벨(`입장권`,`쿠폰`,`채팅`,`알림판`,`행사장`), 잠긴 경우 `"{라벨} · 입장 후 이용"` + `disabled`, 새 소식 있으면 `"{라벨} · 새 소식"` (`TicketPage.tsx:652-676`). 활성 탭은 `aria-current="page"`, class `on`.
  - 탭바 자체는 `ticket.claimed && schedule.state !== 'ENDED'`일 때만 (`TicketPage.tsx:628`).
- 콘솔: `/tickets/admin/{sessionId}?tab=` — `chat`(장내 채팅), `ads`(알림판), `venue`(행사장 정보), `settings`(이벤트 설정; 하위 섹션 앵커 `#settings-schedule`, `#settings-face`, `#settings-crowd`) (`FE/components/EventNav.tsx:4,38-43`, `TicketAdmin.tsx:358-359, 84-86`). 사이드 메뉴 `nav.event-nav[aria-label="이벤트 메뉴"]`. 알림판 메뉴에 승인대기 배지 `badgeLabel="승인 대기 N건"` (`EventNav.tsx:39-40`).
- 콘솔 설정 저장 버튼은 공통 `변경 사항 저장`(저장 중 `저장 중…`) (`TicketAdmin.tsx:2235`).

#### 0.2 인증 전제 (모든 관람객 라이브 기능의 공통 게이트)
- 관람객 API `/api/tickets/{sessionId}/{token}/**`는 Spring Security상 permitAll이고(`config/SecurityConfig.java:92`), 컨트롤러/서비스가 **토큰 + "이 브라우저가 패스키로 본인확인했는가"(viewer mark)**를 확인. viewer mark 유효기간 12시간(`BE/service/TicketPasskeyService.java:38,100-107`), 재바인딩(기기 변경) 시 즉시 무효(`:114-116`).
- 콘솔 API `/api/admin/**`는 `TICKETS` 권한(또는 Google OIDC 테넌시 사용자) 필요(`SecurityConfig.java:108, 62-68`). **세션 단위 소유권 검사는 없음** — `requireSession`은 존재 여부만 확인(`BE/service/TicketService.java:706-709`). 즉 `org2` 계정으로 `org` 이벤트의 채팅/알림판/행사장/일정 조작이 가능(설계상 단일 조직 가정인지 확인 필요). 크로스 계정 테스트 시 "403 기대"로 작성하면 실패함.
- 콘솔 변경 요청은 CSRF 필요(`SecurityConfig.java:143`; FE는 `mutate()` 사용). Playwright에서 `request` API로 직접 호출하려면 XSRF 토큰 처리 필요 → UI 경유 권장.
- `TICKET_MOBILE_ONLY=ADVISE`: 데스크톱 UA면 거부하지 않고 응답 헤더 `X-Mobile-Advice: desktop`만 붙임(`BE/config/MobileGateInterceptor.java:41-46`). 모바일 판정은 `Sec-CH-UA-Mobile: ?1` 또는 UA에 android/iphone/ipad/mobile (`:50-56`). → 관람객 플로우는 모바일 에뮬레이션(`devices['Pixel 7']` 등) 권장. 인앱 브라우저 UA면 `X-InApp-Browser` 헤더(`:36-40`).

#### 0.3 "입장(entered)" / "장내(inside)" / "PRESENT" 상태 정의
- **entered** = `presence.entryCount > 0` (한 번이라도 게이트 통과). 채팅·알림판은 entered부터 열리고 퇴장해도 닫히지 않음(`BE/community/CommunityService.java:83-86, 96-99, 374-376`).
- **inside** = 현재 장내. 얼굴 등록은 inside면 거부(`BE/face/FaceService.java:130-133`).
- **PRESENT** = 입장/퇴장 코드를 "여는" 의도(intent). 위치(geolocation)는 이 때만, 그리고 이벤트가 geo 체크를 켰을 때만 요청(`FE/ticket/passkey.ts:89-95`, `TicketPage.tsx:446-448`). 서버 측 `GeoCheck.active` = `geoMode != OFF && venueLat/Lon 존재`(`BE/service/GeoCheck.java` active(), `TicketService.java:787`에서 `event.geoCheck`로 노출). ENFORCE + 반경 밖이면 403 `공연장 근처에서만 입장 코드를 열 수 있어요.`(`TicketPasskeyService.java:186-193, 227-230`). 정확도>500m는 unknown 처리(통과).
  - **결정사항 대조**: 행사장 탭(`TicketVenue.tsx`)·채팅·알림판 어디에도 `navigator.geolocation` 호출 없음(grep 결과 `passkey.ts:41-57` 단 한 곳). "길찾기(navigating)" 기능 자체가 코드에 없음. → "PRESENT일 때만 위치 요청" 결정과 일치.
- 테스트에서 entered 만들기: **테스트 이벤트**(`testEvent=true`)면 콘솔 `발급 현황` 행 상세의 `입장 처리`/`퇴장 처리` 버튼(`TicketAdmin.tsx:1565-1569, 703-709`) → `POST /api/admin/tickets/{ticketId}/movement {direction, reason}` (`BE/controller/TicketAdminController.java:1183-1197`, 테스트 이벤트 아니면 403). 이 경로는 method=`STAFF`이므로 얼굴 등록 차단 조건(`countQrMovements>0`)에 걸리지 않음(`BE/repository/AdmissionRepository.java:339-344`). 단 gate가 없어 zone이 null → **혼잡도 카드에는 안 잡힘**(`AdmissionService.java:86`; crowding은 zone별 집계).

#### 0.4 라이브 업데이트 메커니즘 (Playwright 대기 전략에 중요)
- **WebSocket**(SSE 아님). 두 채널, 모두 서버→클라 단방향(`BE/live/LiveWebSocketConfig.java:33-44`):
  - 관람객: `wss://…/ws/tickets/{sessionId}/{token}` — 토큰 + viewer mark를 핸드셰이크에서 확인, 실패 시 close 1008(`BE/live/TicketSocketHandler.java:82-120`). 접속 즉시 `CROWDING`, `PRESENCE` 스냅샷 송신(`:117-119`). viewer mark 만료 후에는 다음 메시지 시점에 소켓을 닫음(`BE/live/LiveEvents.java:263-269`).
  - 콘솔: `wss://…/ws/admin/sessions/{id}` — 로그인 세션의 TICKETS 권한 확인, 접속 시 `OCCUPANCY` 송신, 5초마다 권한 재검사(`BE/live/ConsoleSocketHandler.java:31-104`).
  - Origin은 `APP_BASE_URL`(https://passlink-stage.ddak.app)로 고정(`LiveWebSocketConfig.java:29-30,39-43`) — 다른 origin에서 열면 403.
- 메시지 타입(모두 `{type, ...payload}` JSON):
  | type | 대상 | 발행 위치 |
  |---|---|---|
  | `CHAT` `{lastId}` | 전원 | `CommunityService.java:326-328` (post/핀/숨김해제/차단해제) |
  | `CHAT_LIKE` `{messageId,likes,dislikes}` | 전원 | `:271-273` |
  | `CHAT_HIDE` `{messageId}` 또는 `{ticketId}`(차단) | 전원 | `:311, 502, 535-536` |
  | `CHAT_REPORT` `{messageId}` | 콘솔만 | `:314` |
  | `ADS` `{}` | 전원 | `:479,729,744,766,774,781,821,838,845,852` |
  | `ALERT` `{}` | 전원 | `:482,492,503` |
  | `VENUE` `{}` | 전원 | `BE/venue/VenueService.java:310-312` |
  | `CROWDING` 스냅샷 | 전원 | `AdmissionService.java:90`, `TicketAdminController.java:607-610`, `TicketMaintenance.java:127,163` |
  | `PRESENCE`/`MOVEMENT`/`COUPON` | 해당 티켓+콘솔 | `AdmissionService.java:88-89`, `CouponService.java:554,644` |
  | `OCCUPANCY` | 콘솔만 | `AdmissionService.java:91` 등 |
  - **일정(schedule) 변경은 아무 메시지도 발행하지 않음** (`BE/schedule/ScheduleService.java` 전체에 publish 없음) → 관람객 화면은 티켓 재조회 시에만 반영.
  - 발행은 트랜잭션 커밋 후, 별도 lane 스레드(`LiveEvents.java:36-41,140-146`). 다중 인스턴스는 Postgres LISTEN/NOTIFY 릴레이(`PostgresLiveRelay.java`).
- 클라이언트: `openLive()` 경로당 소켓 1개 공유, 재연결 1s→2s→…→30s 백오프, `visibilitychange`로 즉시 재연결(`FE/ticket/live.ts:126-214`). 메시지는 "변경 알림"이고 실제 내용은 REST 재조회.
  - 관람객 `TicketPage`: CHAT*/ADS/ALERT/VENUE 수신 시 400ms coalesce 후 tick 증가 → 각 탭 재조회(`TicketPage.tsx:169-172, 246-270`).
  - 콘솔 `ConsoleChat`/`ConsoleAds`/`ConsoleVenue`: 600ms coalesce 후 재조회(`ConsoleChat.tsx:63-83`, `ConsoleAds.tsx:88-92`, `ConsoleVenue.tsx:66`).
  - **폴링 fallback**: 관람객 채팅 20초(`TicketChat.tsx:127-130`), 혼잡도 60초 + visibility(`Crowding.tsx:33-40`). **관람객 알림판/행사장/커뮤니티 요약과 콘솔 채팅/알림판/행사장은 폴링 없음** → WS가 막히면 새로고침 전까지 갱신 안 됨.
- Playwright 대기 권장: `page.on('websocket', ws => ws.on('framereceived', …))`로 특정 `type` 프레임 대기 후 DOM 단언(`expect(locator).toHaveText` 기본 재시도). 혹은 `page.waitForResponse(/\/community\/chat/)`. 고정 sleep 대신 응답 대기. 소켓 핸드셰이크에 세션 쿠키가 실리므로 같은 BrowserContext에서 열어야 함.

---

### 1. COMM — 장내 채팅 / 커뮤니티

#### COMM-01 커뮤니티 요약 & 장내 소식 타일 (관람객)
- 액터: 관람객(폰), 등록·본인확인 완료 티켓.
- 화면: `/tickets/{sid}/{token}` 기본 탭. `section.room-tiles` 제목 `장내 소식`(`#room-title`). entered면 `button.room-tile` 2개: `장내 채팅`(새 글이면 `<em>새</em>`, 고정 공지 `span.room-notice` "공지 …", 마지막 메시지 author+body), `알림판`(topAd booth+title). entered 전: `p.room-locked` `입장하면 장내 채팅과 알림판이 열려요.` (`TicketPage.tsx:810-830`).
- API: `GET /api/tickets/{sid}/{token}/community` (`BE/community/CommunityController.java:24-27`) → `CommunityService.summary` (`:370-406`). 절대 거부하지 않음; viewer 아니면 `entered:false`만. 반환: `entered, chatOpen, alert?, inside, latestChatId, notice, lastMessage, adCount, latestAdId, topAd`.
- 재조회 트리거: WS CHAT/CHAT_LIKE/CHAT_HIDE/ADS/ALERT, presence 변화(`TicketPage.tsx:282-292`).
- "새" 배지: localStorage `plink.seen.{sessionId}.{token앞12자}` = `{chat,ads,alert}` (`TicketPage.tsx:40-43,173-182`). 테스트 간 상태 오염 주의 → 새 context 사용.

#### COMM-02 관람객 채팅 열람
- 액터: 관람객. 탭 `?view=chat`. entered 아니면 탭 버튼 disabled + 본문 `입장한 뒤에 볼 수 있어요.` (`TicketPage.tsx:684-686`).
- UI(`FE/components/TicketChat.tsx`): 루트 `.chat-room`; 헤더 `h2` `채팅`, `장내 N명`; 내 별명 `span.cr-me[title="채팅에서 보이는 내 이름"]`; 규칙 토글 `button.cr-icon[aria-label="채팅 규칙"]` → `ul.cr-rules`; 고정바 `.cr-pins > button.cr-pin-bar`(펼치면 `ul.cr-pin-list` 안 `li.notice` "공지", `li.hot` "인기"); 목록 `div.cr-list[aria-label="메시지"]`(aria-live polite), 빈 상태 `아직 메시지가 없어요. 첫 인사를 남겨 보세요.`; 각 줄 `article#chat-{id}.cr-line(.mine)(.first)`, 운영 메시지는 `p.cr-staff` `<b>운영팀</b>`; 말풍선 `button.cr-bubble[aria-label="{작성자|내} 메시지: {본문}. 메뉴 열기"]`; 인용 `.cr-quote`; 인기 표시 `.cr-hot` `인기`; 반응 `.cr-reacts button[aria-label="좋아요 N(, 누름)"]` / `[aria-label="싫어요 N…"]`.
- API: `GET …/community/chat?after=0` (`CommunityController.java:29-33`) → `CommunityService.chat` (`:142-170`). 최근 80줄(PAGE, `:45`), 숨김/차단 작성자 줄 제외(`CommunityRepository.java:41`). 응답 `me{nickname,canWrite,blocked,banned,nextAt}`, `cooldownSeconds,maxLength,hotLikes,inside,notice,hot,messages[]`.
- 접근 규칙(`CommunityService.member`, `:88-109`): 미등록/취소 티켓 403 `등록을 마친 입장권에서 볼 수 있어요.`; viewer 아님 403 `패스키로 본인 확인을 먼저 해 주세요.`; entryCount==0 403 `입장한 뒤에 볼 수 있어요.`
- 신원/프라이버시: 관람객은 `"{색} {동물}"` 별명만 보임 — `SHA-256("chat:"+sessionId+":"+ticketId)`로 결정적 생성(`:115-134`), 좌석/이메일 노출 없음. **DM 없음, 프로필 사진 업로드 없음**(아바타는 별명 첫 글자 + `boothColor` 색, `TicketChat.tsx:198,263`). 같은 이벤트 내 별명 충돌 가능(16색×32동물=512조합).
- 리스크: 차단된 본인도 자기 과거 메시지를 못 봄(SHOWN 조건이 본인 포함 제외, `CommunityRepository.java:41`) — UI 문구 `내 메시지는 다른 관람객에게 보이지 않아요`(`TicketChat.tsx:332`)와 미묘하게 다름.

#### COMM-03 관람객 채팅 쓰기(+답장, 쿨다운, 길이 제한)
- UI: `form.cr-compose`; 입력 `input#chat-text`(라벨 `메시지`, placeholder `메시지 보내기` / 쿨다운 중 `{n}초 뒤에 보낼 수 있어요` / 초과 시 `{n}자 넘었어요`); 전송 `button.cr-send[aria-label="보내기"]`(빈 값·초과 시 disabled); 쿨다운 중 전송 버튼 대신 `span.cr-timer[role=timer][aria-label="{n}초 남음"]`(`TicketChat.tsx:300-337`). 답장: 말풍선 → 시트 `section.cr-sheet[role=dialog][aria-label="메시지 메뉴"]` → `답장하기` → `.cr-replying` `{작성자}에게 답장`, 취소 `button[aria-label="답장 취소"]`.
- 쓰기 불가 시: 차단 `p.cr-blocked.banned` `운영자가 이 입장권의 채팅을 차단했어요.`; 그 외 `p.cr-blocked` + 서버 사유(`지금은 채팅이 닫혀 있어요.` / `운영팀이 이 입장권의 채팅 쓰기를 막았어요.`) (`TicketChat.tsx:329-336`, `CommunityService.java:104-107`).
- API: `POST …/community/chat {body, replyTo}` (`CommunityController.java:35-41`) → `CommunityService.post` (`:209-237`).
- 서버 규칙:
  - 공백만 → 400 `메시지를 입력해 주세요.`; 코드포인트 기준 `maxLength` 초과 → 400 `{max}자까지 보낼 수 있어요.` (`:215-219`).
  - 쿨다운: 티켓 row 잠금 후 마지막 작성+cooldown 이전이면 **429** `{n}초 뒤에 보낼 수 있어요.` (`:220-226`). 동시 더블탭 방지.
  - 답장 대상은 같은 세션·비숨김·비차단이어야 함, 아니면 400 `답장할 메시지를 찾을 수 없어요.` (`:227-232`).
  - 기본값(설정 미저장 이벤트): enabled=true, **cooldown 60초**, maxLength 200, hotLikes 20, hotMinutes 10, reportHide 3 (`CommunityRepository.java:371`). → **테스트 전 콘솔에서 입력 간격 0으로** 낮추지 않으면 연속 전송 테스트가 60초씩 걸림.
  - FE 입력 maxLength는 `maxLength*2`(서버가 최종 판단, `TicketChat.tsx:310`).
- UI 문구 불일치(버그 후보): 규칙에 `입장한 관람객만 볼 수 있고, 장내에 있을 때만 쓸 수 있어요`(`TicketChat.tsx:185`, 콘솔 `ConsoleChat.tsx:241`)라고 하지만 **서버는 퇴장 후에도 쓰기 허용**(inside 검사 없음, `CommunityService.java:35-37,96-99`). 테스트로 "퇴장 후 전송 성공"이 재현됨 → 기대값을 서버 기준으로 둘지 결정 필요.

#### COMM-04 좋아요/싫어요 & 인기 자동 고정
- UI: 시트의 `좋아요{ N}`/`싫어요{ N}` 버튼(`aria-pressed`), 목록의 `.cr-reacts` 버튼. 본인 메시지·차단 상태면 비활성/숨김(`TicketChat.tsx:281,286,344`).
- API: `POST …/chat/{messageId}/like`, `…/dislike` (`CommunityController.java:43-53`) → `CommunityService.like/dislike` (`:239-264`).
- 규칙: 쓰기 권한 필요(muted/closed/banned면 403, `:283-287`); 본인 메시지 400 `내 메시지에는 누를 수 없어요.`(`:290-296`); 숨김/차단 메시지 404. 토글 방식이며 dislike가 like를 취소(상호 배타, `CommunityRepository.java:189-196`).
- 인기 고정: like로 `likes >= hotLikes`가 되면 **한 번만** `pinned_until = now + hotMinutes` (`CommunityService.java:247-251`, `CommunityRepository.pinIfNeverPinned :274-279`). 공지는 대상 아님. 한 번 고정됐다 내려간 메시지는 다시 자동 고정 안 됨.
- WS: 일반은 `CHAT_LIKE`(줄 패치), 고정 발생 시 `CHAT`.
- 테스트: 여러 티켓(각자 별도 context + 가상 authenticator + entered) 필요. hotLikes를 1~2로 낮춰서 검증.

#### COMM-05 신고 & 자동 가림
- UI: 시트 `신고하기`(class `danger`, 본인·운영 메시지·차단 상태면 숨김) → `window.confirm('이 메시지를 신고할까요? 신고가 모이면 운영팀 확인 전까지 가려져요.')` (`TicketChat.tsx:167-172, 355-357`). Playwright `page.on('dialog', d => d.accept())` 필요.
- API: `POST …/chat/{messageId}/report` (`CommunityController.java:55-59`) → `CommunityService.report` (`:298-317`).
- 규칙: 쓰기 권한 필요; 운영 메시지 400 `운영팀 메시지는 신고할 수 없어요.`; 본인 400 `내 메시지는 신고할 수 없어요.`; 같은 티켓 중복 신고는 조용히 무시(`reported:true`, 카운트 불변, `:306-307`). `reports >= reportHide`면 자동 숨김 + `CHAT_HIDE` 전원, 아니면 `CHAT_REPORT` 콘솔만(`:309-315`).
- 콘솔 "다시 보이기" 시 신고 카운트 초기화(`:499-501`).

#### COMM-06 콘솔 공지 보내기(고정 / 알림판 동시 게시 / 입장권 화면 알림)
- 액터: 주최자. `?tab=chat`, 카드 `공지 보내기`.
- UI(`ConsoleChat.tsx:132-146`): `textarea#chat-notice`(라벨 `공지 내용`, maxLength 500, placeholder `예: 오후 2시 라이브 드로잉이 메인홀 무대에서 시작해요.`), 체크박스 라벨 `채팅 맨 위에 고정`(기본 체크), `알림판에도 올리기`, `입장권 화면에 알림`(+InfoTip), 제출 `button.btn-primary` `공지 보내기`. 토스트: `공지를 보내고 모든 입장권 화면에 알렸어요.` / `공지를 보내고 채팅 맨 위에 고정했어요.` / `공지를 보냈어요.`
- API: `POST /api/admin/sessions/{id}/chat/notice {body,pin,alsoAd,alert}` (`CommunityAdminController.java:26-31`) → `CommunityService.notice` (`:465-484`).
- 규칙: 1~500자(UTF-16 length) 아니면 400 `공지는 1자부터 500자까지예요.`; 고정/알림 기간은 365일(`NOTICE_PIN`, `:47`); `pin` 미지정 시 true(`!FALSE.equals`, 컨트롤러 `:30`). `alsoAd`면 NOTICE 분류·pinned 알림판 글을 즉시 PUBLISHED로 생성(제목 80자 초과 시 79자+"…", `:476-480`).

#### COMM-07 입장권 화면 운영팀 알림 배너 (ALERT)
- 액터: 관람객 — **입장 전 포함** 이벤트 티켓을 연 모든 viewer(`CommunityService.java:381-385`).
- UI: `aside.ticket-alert[role=status]` `운영팀 알림 {HH:MM}` + 본문, 닫기 `button[aria-label="알림 닫기"]`(로컬 seen 처리, 서버 상태 불변) (`TicketPage.tsx:635-647`). 채팅 탭에서는 안 보임(`:680`). 페이지 열린 중 새 알림 도착 시 `navigator.vibrate(200)` (`:317-327`).
- 콘솔 토글: 메시지 행 `입장권에 알림`/`알림 내리기`(공지 행만), `지금 고정된 것` 카드의 `알림 내리기` (`ConsoleChat.tsx:207-212, 265-268`). 상태 표시 `입장권에 알리는 중`.
- API: `POST /api/admin/sessions/{id}/chat/{messageId}/alert {alert}` (`CommunityAdminController.java:35-40`) → `setAlert` (`CommunityService.java:486-493`); 공지가 아니면 400 `공지만 입장권 화면에 알릴 수 있어요.`. 숨긴 공지는 알림에서도 빠짐(`CommunityRepository.activeAlert :142-145`).
- 테스트: 관람객 context에서 WS `ALERT` 프레임 → `/community` 재조회 → 배너 표시 대기. 닫기 후 새로고침해도 안 보여야 함(localStorage).

#### COMM-08 콘솔 메시지 피드 & 모더레이션(가리기/고정)
- UI(`ConsoleChat.tsx:148-234`): 카드 제목 `메시지`/`참여자` 내부 탭 `div.inner-tabs[role=tablist][aria-label="채팅 보기"]` 버튼 `메시지`,`참여자`(role=tab, aria-selected). 필터 칩 `div.chip-row[aria-label="보기"]` — `전체`, `신고됨 {n}`, `가려짐 {n}`, `고정됨`(aria-pressed). 테이블 `table.console-table.chat-feed` 열 `보낸 사람 | 메시지 | 반응 | 상태 | 작업`; 행 class `is-off`(숨김/차단) / `is-flag`(신고); 상태 pill `가려짐`/`신고 N`/`공지 고정`/`인기 고정`/`운영`/`보임`, 추가 `차단됨`, `채팅 제한됨`, `입장권에 알리는 중`. 행 버튼(`.btn-tiny`): `가리기`/`다시 보이기`, `고정`/`고정 내리기`(숨김 아닐 때), `입장권에 알림`/`알림 내리기`(공지), `채팅 제한`/`제한 풀기`, `차단`/`차단 해제`(티켓 작성 메시지만). 보낸 사람 셀에 별명 + 시각 + **ticketRef**(콘솔만 노출).
- 오른쪽 `지금 고정된 것`(`#chat-pinned`) 리스트 `ul.pinned-list li.notice|hot` (`:252-274`).
- API: `GET /api/admin/sessions/{id}/chat?filter=ALL|REPORTED|HIDDEN|PINNED` (`CommunityAdminController.java:20-23`, 최신 200줄, `CommunityService.java:429-463`); `POST …/chat/{mid}/hidden {hidden}` (`:42-47` → `setHidden :495-504`); `POST …/chat/{mid}/pinned {pinned}` (`:49-54` → `setPinned :506-513`; 공지는 365일, 일반은 hotMinutes).
- 규칙/엣지: 다른 세션 메시지 id → 404(`consoleMessage :581-584`). 숨긴 메시지 고정은 서버가 막지 않음(UI만 숨김). 숨김 해제 시 신고수 리셋. **콘솔은 폴링 없음** — WS 의존.

#### COMM-09 채팅 제한(mute) / 차단(ban) & 참여자 목록
- UI: 메시지 행 또는 `참여자` 탭(`ConsoleChatPeople.tsx`): 검색 `input[type=search][aria-label="입장권 번호, 별명, 이메일로 찾기"]`(디바운스), 테이블 `table.chat-people` 열 `별명 | 메시지 | 마지막 | 상태 | 작업`, pill `차단`/`채팅 제한`/`참여 중`, 버튼 `채팅 제한`/`제한 풀기`, `차단`/`차단 해제`, 페이저 단위 `명`(PAGE_SIZE) (`:49-87`). 차단은 `ConfirmDialog` — 제목 `{별명}을(를) 채팅에서 차단할까요?` / `{별명}의 차단을 풀까요?`, 확인 버튼 `차단`/`차단 해제`, details `입장권: {ref}` (`ConsoleChat.tsx:277-289`). 토스트 `…의 채팅 쓰기를 막았어요. 읽기는 계속돼요.` / `…을(를) 채팅에서 차단했어요. 메시지가 관람객에게서 사라졌어요.`
- API: `POST /api/admin/sessions/{id}/chat/mute {ticketId, muted}` (`CommunityAdminController.java:57-65`; ticketId 숫자 아니면 400 `입장권을 골라 주세요.`) → `setMuted` (`CommunityService.java:515-520`, 다른 세션 티켓 404). `POST …/chat/ban {ticketId, banned}` (`:75-81`) → `setBanned` (`:527-539`, 상태가 실제로 바뀔 때만 WS 발행). `GET …/chat/people?q=&page=&size=` (`:68-72` → `chatPeople :546-575`, size 1~100 clamp; 이메일로 검색은 되지만 응답에 이메일 미포함; 대상 = 글 쓴 적 있거나 mute/ban된 티켓, `CommunityRepository.people :339-361`).
- 효과: mute = 쓰기/반응/신고 불가, 읽기 가능. ban = mute + 그 티켓의 모든 메시지가 다른 관람객에게서 숨겨짐(데이터는 보존, 해제 시 복원), 그 메시지를 인용한 답장의 인용문은 `가려진 메시지예요.`(`CommunityService.java:196-197`).
- 테스트: 관람객 A(작성자)·B(관찰자) 두 context. ban 후 B 화면에서 A 줄 사라짐(WS `CHAT_HIDE {ticketId}` → 재조회), A 화면에 `.cr-blocked.banned`.

#### COMM-10 채팅 규칙 설정(열기/닫기, 쿨다운, 길이, 인기, 자동가림)
- UI: 오른쪽 카드 `채팅 규칙` 폼(`ConsoleChat.tsx:238-251`): `input[name=enabled]` 체크 `채팅 열기`, `input[name=cooldownSeconds]`(라벨 `입력 간격(초)`, 0~3600), `name=maxLength`(`최대 글자`, 10~500), `name=hotLikes`(`인기 고정 좋아요`), `name=hotMinutes`(`고정 시간(분)`, 1~600), `name=reportHide`(`자동 가림 신고 수`), 제출 `저장하고 바로 적용`. 토스트 `채팅 규칙을 저장했어요. 바로 적용돼요.`
- API: `PUT /api/admin/sessions/{id}/chat/settings` (`CommunityAdminController.java:83-86`) → `saveSettings` (`CommunityService.java:586-599`). 범위: cooldown 0~3600, maxLength 10~500, hotLikes 1~10000, hotMinutes 1~600, reportHide 1~1000; 위반 시 400 `{라벨}는 {min}부터 {max}까지예요.`; 숫자 아님 400 `…는 숫자여야 해요.` (`:601-610`). 빈 값은 기존값 유지.
- 주의: 설정 저장은 WS 발행 없음 → 관람객 화면 `me.canWrite`는 다음 채팅 재조회(최대 20초 폴링) 때 반영. 테스트에서 채팅 닫기 후 즉시 관람객 단언하면 flaky → `page.reload()` 또는 20초 대기.

---

### 2. LIVE — 알림판(광고/소식), 혼잡도, 실시간 채널

#### LIVE-01 관람객 알림판 목록/상세 (조회수 집계)
- 액터: 관람객, entered 필요(탭 disabled 아니면 본문 `입장한 뒤에 볼 수 있어요.`, `TicketPage.tsx:687-689`).
- UI(`FE/components/TicketAds.tsx`): `.ad-board` 헤더 `h2` `알림판`, `부스·운영팀 소식 N건`; 분류 칩 `div.chip-row[aria-label="분류"]` `전체`/`할인·혜택`/`체험·프로그램`/`운영 공지`(aria-pressed); 목록 `ul.ad-list > li > button(.pinned)`; 태그 `.ad-tag.pin` `고정`, `.ad-tag.{sale|program|notice}`, `.ad-tag.fresh` `새 글`; 썸네일 `img.ad-thumb`. 상세 `article.ad-detail`, 뒤로 `button.ad-back[aria-label="알림판으로"]`, 남은시간 `.ad-when`(`HH:MM까지 · N시간 M분 남음`/`종일`), `p.ad-meta` `{HH:MM} 올림 · 조회 N`. 빈 상태 `아직 올라온 소식이 없어요.` / `이 분류의 소식이 없어요.`
- API: `GET …/community/ads` (`CommunityController.java:61-64`), `GET …/community/ads/{adId}` (`:66-70`), `GET …/community/ads/{adId}/image` (`:72-76`). 서비스 `CommunityService.ads/ad/holderImage` (`:332-348, 873-879`).
- 노출 조건: `review_status=PUBLISHED AND hidden=FALSE AND starts_at<=now AND (ends_at IS NULL OR ends_at>now)`, 정렬 pinned DESC, starts_at DESC (`CommunityRepository.java:416-428`).
- **클릭/조회 추적**: 상세 GET 시 (adId,ticketId) 첫 조회만 `view_count+1`; 중복 판별은 **인메모리 Set**(재시작 시 초기화, 20만 초과 시 전체 clear) (`CommunityService.java:341-363`). 별도 클릭 트래킹·외부 링크 클릭 로깅 없음.
- 이미지: 홀더용은 해당 글이 지금 보일 때만 제공, `?v={imageId앞8자}` 캐시버스팅(`api.ts:326`).
- 갱신: WS `ADS`만(폴링 없음). 테스트에서 콘솔 승인 직후 관람객 목록 반영은 `framereceived type=ADS` 대기.

#### LIVE-02 콘솔 알림판 관리(운영 글 작성/수정/내리기/삭제/사진)
- 액터: 주최자, `?tab=ads`.
- UI(`FE/components/ConsoleAds.tsx`): 요약 `p.console-summary` `게시 중 N · 승인 대기 N · 전체 N`; `운영 글 쓰기` 버튼 → `form.ad-form` 제목 `운영 글 쓰기`/`글 고치기`; 필드 `select[name=category]`(라벨 `분류`: `할인·혜택`/`체험·프로그램`/`운영 공지`, 기본 NOTICE), `select[name=boothId]`(`올린 곳`, `운영팀`+부스 목록), `input[name=title]`(`제목`, 80), `textarea[name=body]`(`내용`, 1000), 사진 `사진 (선택)` → `label.ad-form-photo-pick` `사진 고르기`(hidden `input[type=file]`, accept jpeg/png/webp/heic/heif; 업로드 중 `올리는 중…`), `사진 빼기`; `input[name=place]`(`위치 (선택)`, 60), `input[name=pinned]` `맨 위에 고정`, `input[name=startsAt]` `시작`(datetime-local), `input[name=endsAt]` `끝 (비우면 종일)`; 버튼 `올리기`/`저장`, `취소`. 상태 필터 `div.chip-row[aria-label="승인 상태"]` `전체`/`승인 대기`/`게시됨`/`반려`(+카운트). 테이블 열 `상태 | 제목 | 올린 곳 | 분류 | 게시 기간 | 조회 | 작업`; pill `승인 대기`/`반려`/`게시 중`/`예약`/`끝남`/`내림`; 행 버튼 `승인`(미게시), `수정`, `내리기`/`다시 게시`, `삭제`(confirm `'{제목}' 글을 지울까요? 되돌릴 수 없어요.`).
- API(`BE/community/CommunityAdminController.java`): `GET /ads?status=ALL|PENDING|PUBLISHED|REJECTED`(:89-92, 잘못된 값 400 `글 상태가 올바르지 않아요.`), `POST /ads`(:107-111, 201), `PUT /ads/{adId}`(:113-116), `POST /ads/{adId}/hidden {hidden}`(:118-123), `DELETE /ads/{adId}`(:125-129), `POST /ads/images` multipart `file`(:131-135, 201 `{imageId}`), `GET /ads/{adId}/image`(:137-140), `GET /ads/summary`(:95-98).
- 검증(`CommunityService.input :686-706`): 분류 SALE/PROGRAM/NOTICE(부스는 NOTICE 불가) 아니면 400 `분류를 골라 주세요.`; 제목 1~80 `제목은 1자부터 80자까지예요.`; 내용 1~1000 `내용은 1자부터 1,000자까지예요.`; 위치 ≤60; 시각 ISO-8601 아니면 `시각 형식이 올바르지 않아요.`; ends<=starts면 `끝나는 시각은 시작보다 뒤여야 해요.`; pinned는 콘솔만. 부스 지정 시 같은 이벤트 부스여야(`:784-789`, 다른 이벤트 400 `다른 이벤트의 부스예요.`).
- 사진(`BE/community/AdImageService.java`): ≤15MB, JPEG/PNG만 실제 디코드 허용(webp/heic는 FE `shrinkPhoto`가 브라우저에서 JPEG로 변환 가능할 때만 통과, `FE/ticket/photo.ts:5-27`), ≤4천만 화소, 긴 변 1600px로 재인코딩(메타데이터 제거), 동시 2장 세마포어(15초 대기 후 503 `사진을 올리는 사람이 많아요…`) (`:38-45, 77-94, 96-141`). 첨부는 같은 세션·같은 업로더(콘솔=boothId null)·미사용 이미지만(`attachable :149-157`, 위반 400 `사진을 다시 올려 주세요.`).
- 콘솔이 부스 글을 수정하면 즉시 PUBLISHED(`updateAd :733-746`).

#### LIVE-03 부스 글 승인/반려(리뷰 큐)
- 액터: 주최자(승인), 부스 단말/부스 관리자(작성).
- 콘솔 UI: `section.ad-review`(`#ad-review-title` `승인 대기 N`), 항목 버튼 `승인`(`.btn-tiny-primary`), `반려` → `form.ad-review-reject` `input#reject-{adId}`(placeholder `반려 사유 (선택) · 부스에 보여요`, 200) + `반려하기`/`취소`, `고쳐서 게시` (`ConsoleAds.tsx:178-217`). 토스트 `'{제목}' 글을 승인했어요. 관람객 알림판에 게시돼요.`
- API: `POST /api/admin/sessions/{id}/ads/{adId}/review {decision: APPROVE|REJECT, reason}` (`CommunityAdminController.java:101-105` → `CommunityService.review :752-770`; 사유>200 400; 그 외 decision 400 `승인인지 반려인지 골라 주세요.`).
- 부스 측 API: 부스 관리자 `/api/booth/{token}/ads` GET/POST/PUT/DELETE/`{adId}/end`/`images`/`{adId}/image` (`BE/controller/BoothManagerController.java:193-235`), 부스 단말 `/api/gates/{gateId}/booth/ads…` (`BoothTerminalController.java:133-185`). 부스 작성/수정은 항상 PENDING으로(`CommunityService.boothCreate/boothUpdate :815-840`), 자기 부스 글만(`boothAd :855-860`). 부스 FE: `FE/components/booth/BoothBoard.tsx`(탭 `알림판`, `BoothConsole.tsx:23`).
- 테스트: 부스 관리자 초대/로그인 플로우가 선행 필요(다른 영역). 최소한 콘솔 작성 글로 LIVE-01/02 커버 가능.

#### LIVE-04 혼잡도 카드 (관람객) & 혼잡 기준 설정 (콘솔)
- 관람객 UI: 기본 탭, `입장권 관리` 접힘 상태일 때 티켓 아래 `.access-card.crowding-card` `지금 붐비는 정도` + `실시간`; zone별 `li` 이름, pill `혼잡`/`보통`/`여유`/`비어 있음`, `{n}명`, 바 `.zone-bar span.level-{busy|steady|quiet|empty}`, 정원 있으면 `정원 {c}명 중 {p}%`; 하단 기준 문구 (`FE/components/Crowding.tsx:42-79`, `TicketPage.tsx:886`). zone이 하나도 없으면 렌더 안 함.
- API: `GET /api/tickets/{sid}/{token}/crowding` (`BE/controller/TicketController.java:160-164`) — **viewer 검사 없음**(토큰만), 미등록 티켓 링크로도 조회 가능. 스냅샷 `LiveSnapshots.crowding` (`BE/live/LiveSnapshots.java:41-80`): 정원 있으면 inside/정원, 없으면 가장 붐비는 zone 대비; level = 0명 EMPTY, `>=busy` BUSY, `>=steady` STEADY, else QUIET(기본 75/40).
- 콘솔 UI: `?tab=settings#settings-crowd` `혼잡도` — `input#crowd-busy[name=crowdBusyPercent]`(`'혼잡' 기준 (%)`), `input#crowd-steady[name=crowdSteadyPercent]`(`'보통' 기준 (%)`), zone별 `input#zone-{zone}[name="zone:{zone}"]`(`{zone} 정원`, placeholder `비워 두면 상대 표시`); zone 없으면 `게이트에 장소를 지정하면 여기에서 장소별 정원을 정할 수 있어요.` (`TicketAdmin.tsx:2029-2068`). 저장은 2요청 순차(`:1075-1102`).
- API: `PUT /api/admin/sessions/{id}/policy {crowdBusyPercent, crowdSteadyPercent}` (`TicketAdminController.java:187`; 검증 `SessionPolicyService.java:116-124`: 1~100, steady<busy, 위반 400 `'보통' 기준은 '혼잡' 기준보다 낮아야 해요.`), `PUT /api/admin/sessions/{id}/zones {zones:{name:cap}}` (`TicketAdminController.java:584-605`; ≤0이면 삭제, >1,000,000 400; 저장 후 WS `CROWDING` 전원).
- 테스트 전제: zone이 지정된 게이트로 실제 스캔 필요(스태프 입장은 zone null). 게이트 단말 셋업 + QR(y4m 가짜 카메라) 필요 → 비용 큼. 최소 테스트는 "zone 없음 → 카드 미표시"와 콘솔 검증 에러.

#### LIVE-05 라이브 채널 연결 자체 (인프라 테스트)
- 관람객 소켓: viewer 아닌 브라우저(본인확인 안 한 새 context)로 `/ws/tickets/{sid}/{token}` 열면 close 1008(`TicketSocketHandler.java:99-104`); 잘못된 토큰 1008(`:93-95`). 미등록 티켓은 viewer 없이 열림(등록 직후 재확인으로 닫힘, `:109-116`).
- 콘솔 소켓: 로그아웃 시 즉시 종료, 권한 회수 5초 내 종료(`ConsoleSocketHandler.java:31-45`).
- 연결 상태 UI: 오프라인 안내 `연결이 잠시 끊겼어요. 다시 연결되면 최신 상태로 바뀌어요.`(티켓 재조회 실패 기준, `TicketPage.tsx:782`).
- 시뮬레이션: `context.setOffline(true)`로 WS 끊김→재연결 백오프 확인; `page.routeWebSocket`(Playwright ≥1.48)로 업그레이드 차단 시 폴링 fallback(채팅 20초) 확인.

---

### 3. SCHED — 일정(여러 날 운영) & 입장권 종류

> 주의: "일정"은 **입장 가능한 날짜/시간(게이트 정책)**이다. 무대 프로그램(타임테이블)은 행사장 탭의 TIMETABLE 섹션(VENUE-05)이며 둘은 별개 데이터.

#### SCHED-01 콘솔 일정 편집(날짜 범위, 날짜별 입장 시간, 휴관)
- 액터: 주최자. `?tab=settings#settings-schedule` 섹션 `일정`(`TicketAdmin.tsx:1877-1908` → `FE/components/ScheduleSettings.tsx`).
- UI: 일정 없으면 `.schedule-empty` 안내 + `여러 날 진행하기` 버튼(`ScheduleSettings.tsx:71-81`). 있으면 `시작일`/`종료일` date 입력, `{n}일 · 운영 {m}일`, `하루가 바뀌는 시각 …`; 표의 각 날짜 행 입력 `aria-label="{M.D (요일)} 이름"`(20자), `… 입장 시작`, `… 입장 마감`(type=time), 운영 토글 `label.console-switch` `운영`/`휴관`; 긴 일정 접기 `앞의 N일만 보기`/`나머지 N일도 보기`; 버튼 `일정 저장`(변경 없으면 disabled), `취소`/`되돌리기`, `하루짜리로 바꾸기`(confirm `하루짜리 이벤트로 바꾸면 모든 입장권이 날짜와 상관없이 입장해요. …`). 토스트 `일정을 저장했어요. 입장권과 게이트에 바로 반영돼요.`
- API: `GET /api/admin/sessions/{id}/schedule` (`BE/schedule/ScheduleAdminController.java:15-18`), `PUT …/schedule/days {days:[{date,label,opensAt,closesAt,closed}]}` (`:21-24`) → `ScheduleService.saveDays` (`:74-107`).
- 규칙: 최대 800일(`:41,81`); 중복 날짜 400 `같은 날짜가 두 번 있어요.`; label 비면 `DAY n`, >20자 400; 시각은 `HH:MM` 정규식(`:39,343-348`) 아니면 `시각은 10:00처럼 적어 주세요.`; dayCloseHour 기준으로 마감<=시작이면 400 `{date} 입장 마감은 입장 시작보다 늦어야 해요.` (`:93-95`); 저장 시 사라진 날짜는 pass에서 제거, 이벤트 시작시각을 첫 운영일 오픈으로 동기화(`:100-105, 228-234`). dayCloseHour 변경도 같은 규칙으로 거부(`checkDayTurn :202-211`).
- WS 발행 없음.

#### SCHED-02 입장권 종류(pass) 관리
- UI(`ScheduleSettings.tsx:136-190`): `section.schedule-passes` `입장권 종류`; 행 `.pass-row` — `input[aria-label="입장권 종류 이름"]`(30), 날짜 칩 그룹 `[aria-label="{이름} 입장 가능한 날"]` 안 `전 일정` 토글과 각 날짜 버튼(`{label} {M.D (요일)}`, 휴관일 disabled), `저장`(`.btn-tiny-primary`), `삭제`(발급분 있으면 disabled + title `발급된 입장권이 있는 종류는 지울 수 없어요.`), 요약 `입장 가능: …`; `종류 추가` 버튼(이름 `종류 {n+1}`, days `[]`로 생성).
- API: `POST …/schedule/passes`, `PUT …/schedule/passes/{passId}`, `DELETE …/schedule/passes/{passId}` (`ScheduleAdminController.java:26-40`) → `ScheduleService.createPass/updatePass/deletePass` (`:109-134`).
- 규칙: 최대 20종(`:42,112`); 이름 필수·≤30·중복 금지(`:350-357`); days null=전 일정, 리스트면 이벤트에 있는 날짜만(`:360-374`, 없으면 `일정에 없는 날짜예요: …`); 발급된 티켓 있으면 삭제 409 `이 종류로 발급된 입장권이 N장 있어서 지울 수 없어요.` (`:124-134`).
- 엣지: `종류 추가`가 `days: []`(빈 리스트)로 만들므로 **새 종류는 어떤 날도 입장 불가** 상태로 생성됨(null=전일정과 다름). 의도 확인 필요.

#### SCHED-03 관람객 입장 가능일 스트립 & 오늘 상태("now")
- 액터: 관람객(등록 완료). 기본 탭 `section.ticket-days-strip[aria-label="입장 가능한 날"]`; pass명 `.ticket-pass`; 4일 창, 각 `li.is-{today|today-off|on|off}`(`aria-current="date"`=오늘), 문구 `오늘`/`오늘 · 입장 불가`/`휴관`/`지남`/`입장 가능`/`입장 불가`, 시간 `HH:MM–HH:MM` (`TicketPage.tsx:1123-1154`).
- 상태에 따른 버튼: schedule.state `OPEN`이 아니면(`shut`) `입장하기` disabled + `p.ticket-not-today` 사유 메시지; `ENDED`면 `p.ticket-ended` `종료된 이벤트예요. 이 입장권으로는 더 이상 입장할 수 없어요.` + 탭바 사라짐 (`TicketPage.tsx:625-628, 786-800`).
- 데이터: 티켓 조회 응답 `event.schedule` = `ScheduleService.holderView` (`TicketService.java:789`, `ScheduleService.java:275-303`). state: ENDED/OPEN/CLOSED, message는 `refusal()` 문구(`:164-188`): `종료된 이벤트예요.`, `오늘은 이 입장권으로 입장할 수 없어요. {pass · }다음 입장일은 {M.D (요일)}이에요.`, `이 입장권으로 입장할 수 있는 날이 지났어요.`, `입장 시작 전이에요. 오늘은 {HH:MM}부터 입장할 수 있어요.`, `오늘 입장이 마감됐어요.`
- "오늘"은 venue 타임존 + dayCloseHour 기준(`VenueDay.of`, `:170`). 테스트 시 브라우저 시계가 아니라 **서버 시계** 기준 → `page.clock`으로 못 바꿈. 테스트 이벤트의 일정을 "오늘(KST) 포함"으로 만들고 opensAt/closesAt을 현재 시각 앞뒤로 설정해 OPEN/CLOSED 분기 확인.

---

### 4. VENUE — 행사장 탭 (지도·도면·장소 목록·타임테이블·안내문·링크·이미지)

#### VENUE-01 콘솔 섹션 목록(추가/순서/공개/삭제)
- 액터: 주최자, `?tab=venue` (`FE/components/ConsoleVenue.tsx`).
- UI: `p.console-summary` `공개 {n} · 전체 {m}`; `섹션 추가`(aria-expanded) → `section[aria-label="추가할 섹션 종류"] .venue-kinds` 버튼: `지도`, `장소 목록`, `안내문`, `타임테이블`, `링크`, `이미지`(각 힌트 문구, `:16-23`). 테이블 열 `순서 | 섹션 | 종류 | 공개 | 작업`; 순서 `button[aria-label="{제목} 위로"]`/`[aria-label="{제목} 아래로"]`; 공개 토글 `label.console-switch.venue-visible` 체크박스(`공개`/`숨김`); `편집`, `삭제`(confirm `'{제목}' 섹션을 지울까요? 되돌릴 수 없어요.`). 빈 상태 `아직 섹션이 없어요. 섹션 추가로 지도, 화장실 위치, 주차 안내, 타임테이블을 올려 보세요.` (`:104-164`). 로컬 초안 존재 시 `이 브라우저에 저장하지 않은 작업이 있어요`.
- API(`BE/venue/VenueAdminController.java`): `GET /api/admin/sessions/{id}/venue`(:22-25), `POST …/venue {kind,title}`(:28-32, 201), `PUT …/venue/{sectionId} {title,content}`(:34-38), `POST …/venue/{sectionId}/visible {visible}`(:40-44), `PUT …/venue/order {ids}`(:46-49), `DELETE …/venue/{sectionId}`(:51-55), `POST …/venue/images` multipart(:57-61), `GET …/venue/images/{imageId}`(:63-66).
- 규칙(`BE/venue/VenueService.java`): 섹션 최대 30(`:42,79-81`); 새 섹션은 **숨김**으로 생성; 제목 1~40(`:302-307`); 순서 변경은 전체 id 집합이 정확히 일치해야 함, 아니면 409 `섹션 목록이 바뀌었어요. 새로고침한 뒤 다시 옮겨 주세요.` (`:131-147`); 모든 변경은 WS `VENUE` 발행(`:310-312`).
- **결정사항 대조**: 빈 상태 문구와 `안내문` 힌트에 "주차 안내"/"주차, 교통"이 남아 있음(`ConsoleVenue.tsx:19,159`) — 주차 등록 기능은 코드에 없고 TEXT로 적는 수준이므로 결정(주차 등록 보류)과 충돌은 아님, 문구만 확인. `LINK` 종류는 임의의 `https?://` URL 허용(`VenueContent.java:260-265`)이라 **외부 지도 링크를 막는 서버 규칙은 없음**(결정 "행사장 탭에 외부 지도 링크 없음"은 운영 정책일 뿐 강제 안 됨).

#### VENUE-02 콘솔 섹션 편집기(공통) & 로컬 초안
- UI: `form.venue-editor` 제목 `{종류} 편집`, 상태 `이 브라우저에 임시 저장 중 · 서버에는 저장 전`, pill `공개 중`/`숨김`; 초안 복원 배너 `.venue-draft` `저장하지 않은 작업이 있어요.` + `이어서 하기`/`버리기`; 공통 `섹션 이름` 입력(40); 버튼 `저장`, `목록으로`. 토스트 `'{제목}' 섹션을 저장했어요.` (`ConsoleVenue.tsx:203-299`).
- 초안: localStorage `plink.venueDraft:{base}/{id}` 600ms 디바운스, 변경 중 `beforeunload` 경고(`:177-235`). Playwright에서 편집 중 이동 시 `dialog`(beforeunload) 처리 필요.
- 안내문(TEXT): `textarea` 라벨 `내용`(5000자, `VenueContent.java:81`). 링크(LINK): `주소`(type=url, 500, placeholder `https://`), `설명 (선택)`(120) (`ConsoleVenue.tsx:266-277`).

#### VENUE-03 지도(MAP) — 층, 도면 이미지, 그리기(MapDrawer)
- UI(`ConsoleVenue.tsx:369-413`): 층 칩 `div.chip-row[aria-label="층"]`, `+ 층 추가`; `층 이름`(20, placeholder `예: 1층`), 이미지 없을 때 `캔버스 모양` select(`가로형`/`정사각형`/`세로형` = 700/1000/1400, `:305`); `도면 이미지 깔기 (선택)`/`도면 이미지 바꾸기`(hidden file input), `도면 이미지 빼기`, `층 빼기`(confirm `'{층}' 층을 뺄까요? …`).
- 그리기(`FE/components/MapDrawer.tsx`): 툴바 `[role=toolbar][aria-label="그리기 도구"]` 버튼 `선택 · 이동`, `사각형 영역`, `자유 영역`, `글자`, `동선 화살표`(aria-pressed) (`:13-19,179-183`); `되돌리기`; `격자에 맞추기` 체크; 자유영역 중 `영역 닫기`(3점 이상)/`그리기 취소`; 캔버스 `svg[role=img][aria-label="지도 그리기 영역"]`(viewBox 0 0 1000 H); 속성 패널 `aside[aria-label="속성"]`: `선택 해제`, `이름`/`글자` 입력, 색 스와치 `[role=group][aria-label="영역 색"]` 버튼(aria-label=색 이름), `관람객에게 보일 설명 (선택)`, 이름 표시 스위치, `맨 앞으로`/`맨 뒤로`, 꼭짓점 삭제, `지우기`.
- 서버 검증(`BE/venue/VenueContent.java`): 층 ≤10(`:93`), 층 id 정규식 `[A-Za-z0-9_-]{1,24}` 아니면 자동 재발급(`:97-101`); 도면은 이 이벤트의 이미지여야(`:102-103`, 400 `지도 이미지를 다시 올려 주세요.`); height 100~3000(`:104-108`); 도형 ≤300/층(`:122`), area 꼭짓점 3~60·색은 7개 팔레트만(`:40-41,132-141`), line 정확히 2점, label 1점; 좌표 0≤x≤1000, 0≤y≤height(`:159-177`, `도형이 지도 밖으로 나갔어요.`). 이름/설명 길이 30/200.
- 도면 업로드: 긴 변 2400px 재인코딩(`VenueService.java:41,159-172`), 크기/형식 규칙은 AdImageService.draw와 동일(15MB, JPEG/PNG). 지도에서 빠진 이미지는 다른 섹션이 안 쓰면 즉시 삭제, 미사용 업로드는 1일 후 정리(`:241-256`).
- 지도 층 변경 시 연결된 PLACES 핀 재정리(`refreshPlaces :111-123`).
- 테스트: 캔버스 그리기는 `page.mouse` 드래그(사각형)·클릭(자유영역/글자/선)로 가능. 좌표는 SVG viewBox 기준이라 `boundingBox()`로 환산.

#### VENUE-04 장소 목록(PLACES) — 태그, 지도 핀
- 콘솔 UI(`ConsoleVenue.tsx:444-530`): `위치를 찍을 지도` select, `관람객이 거를 수 있는 표시`(placeholder `예: 장애인용, 기저귀 교환대`); 지도판 `section.venue-pin-board[aria-label="지도"]`, 층 칩 `[aria-label="층 선택"]`, 핀 찍기 영역 `button.venue-pin-plan[aria-label="지도에서 위치 지정"]`(pinning 중만 활성); 장소 행 `input[aria-label="장소 이름"]`(40, required), `input[aria-label="위치 설명"]`(80, placeholder `찾아가는 설명 (예: 안내데스크 뒤)`), 태그 스위치들, 핀 버튼(`aria-pressed`, `핀 옮기기 ({층})` 등), 삭제 `button[aria-label="{이름} 삭제"]`; `장소 추가`.
- 서버(`VenueContent.places :179-208`): 장소 ≤100, 태그 ≤10개·각 20자, 장소 태그는 목록 태그에 있는 것만; 핀은 floorId가 연결 지도에 있고 x,y(0~100%) 둘 다 있을 때만 유지(아니면 null); 연결 지도가 없거나 다른 이벤트면 mapId=null.
- 관람객 UI(`TicketVenue.tsx:323-372`): 태그 필터 칩 `[aria-label="거르기"]` `{태그}만`(AND 조건), 층별 그룹 `h3`, `article.venue-place`, 지도 이동 `btn-tiny` `지도` → `?view=venue&section={mapId}&pin={placesId}-{idx}`; 빈 상태 `아직 등록된 곳이 없어요.`/`조건에 맞는 곳이 없어요.`

#### VENUE-05 타임테이블(TIMETABLE) — 프로그램 & "지금 진행 중"
- 콘솔 UI(`ConsoleVenue.tsx:612-671`): 날짜 행 `input[aria-label="날짜 이름"]`(20, placeholder `예: DAY 1`), `input[aria-label="날짜"][type=date]`, `빼기`; `날짜 추가`; `무대 (쉼표로 나눠 적어요)`(placeholder `예: 메인 스테이지, B홀, 야외무대`); 표 `table.venue-items-table` 열 `날짜 | 시작 | 끝 | 무대 | 일정 | 메모`, 셀 `select[aria-label="날짜"]`, `input[aria-label="시작"][type=time]`, `input[aria-label="끝"]`, `select[aria-label="무대"]`, `input[aria-label="일정 이름"]`(60), `input[aria-label="메모"]`(120), `삭제`; `일정 추가`; 날짜 없으면 `날짜를 먼저 추가해 주세요.`
- 서버(`VenueContent.timetable :210-245`): 날짜 ≤10, 무대 ≤12개·각 30자, 항목 ≤300, 항목마다 날짜 필수(`일정마다 날짜를 골라 주세요.`), 시각 `HH:MM`(`시각은 14:00처럼 적어 주세요.`), end>start(`끝 시각은 시작 시각보다 늦어야 해요.`), 저장 시 (day,start) 정렬.
- 관람객 UI(`TicketVenue.tsx`): 행사장 홈 상단 `button.venue-now` — `지금 진행 중`(`.venue-live`) 또는 `다음 일정`(`.venue-soon`), `전체 일정`, 최대 2개 항목, `다음 {HH:MM} · …` (`:164-192`). 오늘 날짜가 타임테이블에 없거나 진행/다음 항목이 없으면 렌더 안 함. 상세: 날짜 세그먼트 `[aria-label="날짜 선택"]`(오늘은 `오늘`), 무대 칩 `[aria-label="무대 선택"]` `전체`/무대명, 목록 `ol.venue-items li.is-{done|now|next}`, 진행 중 배지 `진행 중` (`:376-421`).
- **"now" 판정은 전적으로 클라이언트 시계**(`today()/nowHm()`, `:30-38`; `stateOf :47-56`, end 없는 항목은 같은 무대 다음 항목 시작까지 now). 재렌더 타이머 없음 → 화면을 열어둔 채 시간이 지나도 갱신 안 됨(탭 전환/WS VENUE 시 갱신). 
- 테스트: **Playwright `page.clock.setFixedTime()` / `context.clock.install()`로 완전 결정적 검증 가능**(서버 무관). 날짜 문자열은 로컬 타임존 기준 → `timezoneId: 'Asia/Seoul'` 지정.

#### VENUE-06 관람객 행사장 탭 — 목록·지도 보기·이미지·링크
- 액터: 관람객 — **등록+본인확인만 필요, 입장 불필요**(`VenueService.java:31-36, 213-223`). 공개 섹션이 1개 이상일 때만 탭 `행사장` 노출(`TicketPage.tsx:649,661`).
- 홈 UI(`TicketVenue.tsx:132-160`): `header.venue-title` 이벤트명, `h2` `행사장 안내`, 장소명; `nav.venue-list[aria-label="행사장 안내 목록"]` — 일반 섹션은 `button`(제목+요약), LINK는 `<a target=_blank rel="noopener noreferrer">`(url 비면 숨김).
- 섹션 상세: 뒤로 `button.venue-back[aria-label="행사장 안내로 돌아가기"]`, `h2` 제목. MAP: 층 세그먼트 `[aria-label="층 선택"]`, 목록 필터 칩 `[aria-label="표시할 장소"]`(`전체`+목록명), 도면 `div.venue-plan[role=img][aria-label="{층} 지도"]`, 핀 `button.venue-pin[aria-label="{목록} · {장소}"][aria-pressed]`, 영역 클릭(`.floor-area`), `지도 크게 보기`/`지도 작게 보기`, 선택 설명 `section.venue-picked`(`{영역} 안 · 설명`), 구역 목록 `section.venue-areas[aria-label="구역 목록"]` (`:198-319`). 빈 상태 `아직 지도가 준비되지 않았어요.`/`이 층의 지도는 아직 없어요.`/`이 층에는 표시할 곳이 없어요.` IMAGE: `figure > a[aria-label="{캡션|제목} 크게 보기"][target=_blank] > img`, `이미지를 누르면 크게 볼 수 있어요.` TEXT: `p.venue-text`.
- API: `GET /api/tickets/{sid}/{token}/venue` (`BE/venue/VenueController.java:22-25`), `GET …/venue/images/{imageId}` (`:27-31`; 공개 섹션이 쓰는 이미지만, `VenueService.holderImage :206-211`). 응답에서 숨겨진 지도를 가리키는 PLACES의 mapId는 null 처리(`:190-198`). 이미지 응답 `Cache-Control: private, max-age=3600`(`VenueAdminController.java:69-74`).
- 갱신: WS `VENUE` → 재조회(폴링 없음).
- **위치 권한**: 이 탭은 geolocation을 전혀 요청하지 않음(결정과 일치). 테스트에서 `context.grantPermissions([])` 상태로 행사장 탭 열어 권한 프롬프트/`navigator.permissions` 조회가 없음을 단언 가능(`page.on('console')`나 `addInitScript`로 `navigator.geolocation.getCurrentPosition` 스파이).

#### VENUE-07 (참고) CatalogEditor는 행사장 기능이 아님
- `FE/components/CatalogEditor.tsx`는 발급 항목(등급/좌석/추가 항목) 값 목록 편집기(`TicketAdmin.tsx:2140-2186`, `#settings-fields`). 부스/카탈로그 목록 기능이 아니므로 발급(issue) 영역 인벤토리에서 다룰 것. 부스 목록 자체는 행사장 탭에 없음(부스는 PLACES 섹션으로 수동 등록).

---

### 5. FACE — 얼굴 등록 / 동의 / 삭제 / 게이트 얼굴 인식

#### 5.0 스테이지 얼굴 서비스 상태 — URL 설정됨 + 서비스 다운일 때 동작
- 임베더 선택은 기동 시 1회: `service-url`이 비어 있으면 `LocalFaceEmbedder`(개발용 스탠드인), 아니면 `HttpFaceEmbedder` (`BE/face/FaceEmbedderConfig.java:18-26`). **런타임 fallback 없음.**
- `HttpFaceEmbedder.post`는 모든 예외(연결 거부 포함)를 **503** `얼굴 인식 서비스를 사용할 수 없어요. 안내 데스크에서 도움을 받아 주세요.`로 변환(`BE/face/HttpFaceEmbedder.java:76-89`). RestClient 타임아웃 미설정 — 127.0.0.1:10001 미기동이면 ECONNREFUSED로 즉시 실패하지만, 블랙홀이면 무한 대기 위험.
- **관람객 등록(enrol)**: 동의 단계는 임베더를 안 쓰므로 성공(동의 레코드 생성). `촬영하고 등록`은 503 → FE `p.error-text` 에 위 문구 표시. 트랜잭션 롤백으로 템플릿 미생성(`FaceService.java:121-187`). → 스테이지에서 "등록 성공" 경로는 **테스트 불가**, "서비스 장애 시 에러 문구" 경로만 테스트 가능.
- **게이트 인식(identify)**: `FaceService.identify`가 embed의 `ResponseStatusException`을 "얼굴 없음"으로 간주해 잡고 **404 absent**로 재던짐(`FaceService.java:247-254`; 시도 로그는 `NO_FACE`, 사유에 503 문구). 게이트 FE는 404를 "빈 레인"으로 보고 조용히 무시하며 실패 카운터도 0으로 리셋(`FE/components/GateScanner.tsx:466-469`) → **3회 연속 장애 시 자동으로 얼굴 인식 끄기(`:480-489`)가 절대 발동하지 않음**, 운영자는 장애를 모른 채 얼굴 레인이 영원히 무응답. 원래 의도(서비스 장애는 503로 구분)와 어긋나는 **버그 후보**. 또한 ledger에 DENIED도 안 남음(`GateController.java:147-156`, 404 제외).
- 시작 시 서비스 헬스체크 없음(`TicketStartupCheck`에 face 검사 없음).

#### FACE-01 얼굴 입장 상태 조회 & 표시 조건
- 액터: 관람객. 이벤트 `faceEnabled`일 때만 `입장권 관리`(`button.manage-toggle` `입장권 관리`, aria-expanded) 펼침 패널 안에 `FaceEnrolment` 렌더(`TicketPage.tsx:835-863`). 제목 `h3` `얼굴 입장 (선택)`.
- API: `GET /api/tickets/{sid}/{token}/face` (`BE/controller/TicketController.java:166-172`; 등록된 티켓은 viewer 필요, `:70-74`) → `FaceService.status` (`:199-211`): `enabled, consented, enrolled, inside, qrUsed, consentVersion("2026-09-01"), purposes("게이트 본인 확인, 중복 등록 방지")`.
- 등록 완료 시 기본 탭 문구 `얼굴이 등록되어 있어요. 게이트 카메라를 보고 지나가시면 됩니다 - QR은 필요하지 않아요.` 그리고 `입장하기` 버튼 대신 표시(`TicketPage.tsx:791-794`).

#### FACE-02 얼굴 정보 수집 동의
- UI(`FE/components/FaceEnrolment.tsx:103-115`): 동의 전 & QR 미사용 & 장외일 때 — 안내 `얼굴 정보는 민감정보입니다. 등록하지 않아도 패스키와 QR로 동일하게 입장할 수 있어요.`, `ul.consent-list`(수집 항목/이용 목적/보유 기간/거부 권리), 버튼 `위 내용에 동의하고 진행`. 성공 `p.notice-text` `동의를 기록했어요. 이제 얼굴을 등록할 수 있어요.`
- API: `POST …/face/consent {agreed:true}` (`TicketController.java:178-187`, viewer 필수) → `FaceService.consent` (`:102-119`): agreed 아니면 400 `동의하지 않으면 얼굴 등록을 진행할 수 없어요. 패스키만으로도 입장할 수 있습니다.`; 이벤트 face 꺼짐 409 `이 이벤트는 얼굴 입장을 쓰지 않아요.`; 보유기한 = (일정 종료 or 시작시각) + `faceRetentionDays`(`:56-59`).
- 동의 철회만 하는 별도 UI 없음(동의 후 미등록 상태에서는 `카메라 열기`만 보임).

#### FACE-03 셀피 촬영 & 등록
- UI: `카메라 열기` → `video.camera-preview`(muted playsInline autoplay, 전면 카메라 1280×720 ideal, `FE/ticket/camera.ts:51-59`), 안내 `정면을 보고 밝은 곳에서 촬영해 주세요.`, 버튼 `촬영하고 등록`(`.btn-primary`), `취소` (`FaceEnrolment.tsx:116-124`). 카메라 거부 시 `카메라를 열 수 없어요. 브라우저의 카메라 권한을 허용하고 다시 시도해 주세요.`; 비디오 준비 전 클릭 시 `카메라 화면이 아직 준비되지 않았어요. 잠시 후 다시 눌러 주세요.` 성공 `얼굴을 등록했어요. {날짜}에 자동 파기됩니다.`
- 캡처: 3프레임, 220ms 간격, JPEG, 긴 변 1280px, 프레임당 ≤360KB로 품질/크기 단계 축소(`camera.ts:1-49`).
- API: `POST …/face/enroll {frames:[dataURL…]}` (`TicketController.java:189-195`) — `Frames.decode`: 1~5장, 각 ≤400,000B, base64(dataURL 허용), 초과 413(`BE/controller/Frames.java:14-43`).
- 서버 규칙(`FaceService.enrol :121-187`): face 꺼짐 409; 패스키 바인딩 전 409 `패스키 등록을 먼저 마쳐 주세요.`; **장내면 409** `장내에 있는 동안에는 얼굴을 등록할 수 없어요. 퇴장 후에 등록해 주세요.`; **QR로 입·퇴장한 적 있으면 409** `이미 QR로 사용한 입장권이에요. 얼굴 등록은 QR을 쓰기 전에만 할 수 있어요.`; 동의 없음 403 `얼굴 정보 수집 동의가 필요해요.`; 품질<0.55 400 `사진 품질이 낮아요. …`; liveness<0.7 400 `실제 얼굴인지 확인하지 못했어요. …`; 같은 이벤트 다른 티켓과 유사도≥0.72 409 `이미 이 이벤트의 다른 입장권에 등록된 얼굴이에요. 안내 데스크에서 확인해 주세요.` (임계값 `TicketProperties.Face` 기본값). 템플릿은 AES 암호화 벡터만 저장(프레임 미저장), purgeAfter=보유기한.
- FE 표시 분기: `status.qrUsed` → `이미 QR로 사용한 입장권이에요. …`; inside → `지금은 장내에 있어 얼굴을 등록할 수 없어요. 퇴장한 뒤에 등록하면 다음 입장부터 사용할 수 있어요.` (`FaceEnrolment.tsx:125-133`).
- 시뮬레이션: Chrome 플래그 `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-video-capture=face.y4m`(e2e 기존 `qrClip` 패턴과 동일, `e2e/README.md`), `context.grantPermissions(['camera'])`. **로컬 스탠드인(LocalFaceEmbedder)은 바이트 해시 기반이라 "같은 바이트=같은 얼굴"**(`LocalFaceEmbedder.java:103-131`) — 하지만 스테이지는 HttpFaceEmbedder라 해당 없음. 스테이지에서는 503 경로만 기대. 로컬(dev, URL 미설정)에서는 y4m 프레임 → 품질 0.9/liveness 0.95 고정 통과, 동일 클립을 두 티켓에 등록하면 압축 결과가 바이트 단위로 같을 때만 DUPLICATE(캡처 타이밍 따라 달라질 수 있어 flaky).

#### FACE-04 얼굴 정보 삭제(동의 철회)
- UI: 등록 완료 시 `등록 완료. 게이트에서 폰을 꺼내지 않고 얼굴로 지나갈 수 있어요.` + `얼굴 정보 삭제`(`.btn-secondary`, **확인 대화상자 없음**) → `얼굴 정보를 파기했어요. 앞으로는 QR로 입장합니다.` (`FaceEnrolment.tsx:83-102`).
- API: `POST …/face/withdraw` (`TicketController.java:197-203`) → `FaceService.withdraw` (`:189-197`): 동의 철회 + 템플릿 즉시 DELETE, `{withdrawn:true, templatesDeleted:n}`. face 꺼진 이벤트에서도 호출 가능.
- 기타 삭제 경로: 콘솔에서 얼굴 입장 끄기 → 세션 전체 동의 철회+템플릿 삭제(`SessionPolicyService.java:89`, `FaceRepository.forgetSession :129-133`); 보유기한 경과 시 1시간 주기 purge(`TicketMaintenance.java:60-64`).

#### FACE-05 콘솔 얼굴 입장 설정
- UI: `?tab=settings#settings-face` `얼굴 입장` — `input[name=faceEnabled]` `얼굴 입장 사용`, 켜졌을 때 `input[name=faceRequired]` `얼굴로만 입장`, `input[name=reentryRequiresFace]` `재입장은 얼굴로만`, `지금 얼굴을 등록한 관람객 N명`; 끌 때 등록자 있으면 confirm `얼굴 입장을 끄면 관람객 N명이 등록한 얼굴 정보가 바로 삭제되고 되돌릴 수 없어요. 끌까요?` (`TicketAdmin.tsx:1164-1180, 1988-2027`). 저장 `변경 사항 저장`.
- API: `PUT /api/admin/sessions/{id}/policy {faceEnabled, faceRequired, reentryRequiresFace, faceLiveness?, faceChallengeOn?, faceRetentionDays?}` (`TicketAdminController.java:187`; 검증 `SessionPolicyService.java:147-162`: 꺼진 상태에서 required/reentry true면 400 `얼굴 입장을 켜야 얼굴로만 입장하게 할 수 있어요.`, retention 0~365).
- 리스크: `faceRequired`를 켜면 QR 입장이 막힘 → 스테이지(얼굴 서비스 다운)에서 실제 이벤트에 켜면 아무도 못 들어옴. 테스트 이벤트에서만.

#### FACE-06 게이트 얼굴 인식(검증)
- 액터: 게이트 단말(`/tickets/gate`). 얼굴 모드 토글 버튼 `.btn-ghost` `얼굴 인식 켜기`/`얼굴 인식 끄기`(localStorage `plink.gate.face`), 부스 단말·주기(giving) 모드·faceEnabled=false면 숨김 (`GateScanner.tsx:828-840`). 2초마다 challenge→2프레임 캡처→스캔(`:441-496`).
- API: `GET /api/gates/{gateId}/face/challenge`(헤더 `X-Gate-Token`, `X-Gate-Device`) (`BE/controller/GateController.java:115-123`), `POST /api/gates/{gateId}/face {frames, challenge}` (`:125-158`; 부스 단말 409 `부스 단말은 QR만 읽어요.`).
- 판정(`FaceService.identify :240-286`): 얼굴 없음/미등록 → 404(조용히 무시), liveness 미달 → 403 `실제 얼굴인지 확인하지 못했어요. 안내 데스크에서 도움을 받아 주세요.`, 점수<0.62 → 404 `등록된 얼굴을 찾지 못했어요. …`, 1·2위 차<0.05 → 403 `본인 확인이 어려워요. …`, 매칭 → `admissions.admitFace`. 403은 ledger DENIED 기록(`GateController.java:152-154`).
- 스테이지: 5.0 참조 — 항상 404로 수렴, 테스트 의미 없음(단, "얼굴 서비스 다운 시 QR 레인이 계속 동작"은 검증 가치 있음).

---

### 6. 테스트 난이도·리스크 요약 & 시뮬레이션 레시피

| 항목 | 난이도/리스크 | 방법 |
|---|---|---|
| entered 상태 만들기 | 중 | 테스트 이벤트 생성(`testEvent`) → 발급 → 관람객 등록(가상 authenticator) → 콘솔 `입장 처리`. 실제 이벤트에선 콘솔 이동 불가(403). |
| 다수 관람객(좋아요/신고/차단) | 중-상 | 티켓 N장 + context N개 + authenticator N개. 쿨다운 0, hotLikes/reportHide 1~2로 낮춤. |
| WS 기반 갱신 단언 | 중 | `ws.waitForEvent('framereceived', f => JSON.parse(f.payload).type==='ADS')`. 관람객 알림판·행사장·콘솔 화면은 폴링이 없으니 프레임 대기 필수. |
| 채팅 설정 변경 반영 | 낮음(flaky 주의) | WS 미발행 → `reload()`. |
| 셀피/게이트 얼굴 | 상(스테이지 불가) | y4m 가짜 카메라 + `grantPermissions(['camera'])`. 스테이지는 503(등록)/404(게이트)만 검증 가능. 성공 경로는 로컬 dev(URL 미설정)에서. |
| geolocation | 낮음 | `context.setGeolocation({latitude,longitude,accuracy})` + `grantPermissions(['geolocation'])`; 이벤트 geoMode=ENFORCE+venue 좌표 설정 시 반경 밖 좌표로 403 문구 확인. 행사장/채팅/알림판에서는 요청이 없어야 함(스파이로 단언). 권한 거부 시 4초 타임아웃 후 위치 없이 진행(`passkey.ts:40-57`). |
| 타임테이블 now | 낮음 | `page.clock.setFixedTime('2026-12-18T14:05:00+09:00')`, `timezoneId:'Asia/Seoul'`. |
| 일정 OPEN/CLOSED | 중 | 서버 시계 기준 — 테스트 이벤트 일정을 현재 KST 기준으로 생성. |
| 혼잡도 | 상 | zone 있는 게이트로 실제 QR 스캔 필요(스태프 이동은 zone 없음). |
| 이미지 업로드 | 낮음 | `setInputFiles` on hidden `input[type=file]`(알림판 `label.ad-form-photo-pick input`, 도면 `label.btn-tiny input`). JPEG/PNG 사용(webp는 브라우저 변환 의존). |
| confirm/beforeunload | 낮음 | `page.on('dialog', d => d.accept())` — 신고, 알림판 삭제, 섹션 삭제, 층 빼기, 하루짜리로 바꾸기, 얼굴 끄기. 차단은 커스텀 `ConfirmDialog`(브라우저 dialog 아님). |
| 실데이터 보호 | 상 | 콘솔 공지 `입장권 화면에 알림`은 **입장 전 포함 모든 티켓 화면**에 뜸 → 반드시 `[E2E]` 테스트 이벤트에서만. 세션 소유권 검사가 없으므로 id 오타로 실제 이벤트를 건드릴 수 있음 — 세션 id를 state에서만 가져올 것. |

### 7. 발견한 불일치·버그 후보 (테스트에서 걸릴 것)
1. 게이트 얼굴: 얼굴 서비스 503이 `identify`에서 404로 바뀌어 단말의 자동 꺼짐·장애 안내가 동작하지 않음 (`FaceService.java:247-254` vs `GateScanner.tsx:466-489`).
2. 채팅 규칙 문구 "장내에 있을 때만 쓸 수 있어요"(`TicketChat.tsx:185`, `ConsoleChat.tsx:241`) vs 서버는 퇴장 후에도 쓰기 허용(`CommunityService.java:35-37,96-99`).
3. `종류 추가`가 `days: []`로 생성 → 입장 가능일 없는 pass가 됨(`ScheduleSettings.tsx:147`, `ScheduleService.java:360-374`).
4. 콘솔 API 세션 소유권 검사 없음(`TicketService.java:706-709`, `SecurityConfig.java:108`).
5. `GET …/crowding`은 viewer 검사 없이 토큰만으로 응답(`TicketController.java:160-164`) — 다른 관람 정보는 모두 viewer 필요한 것과 비일관.
6. 채팅 설정 저장 시 WS 미발행 → 관람객 화면 최대 20초 지연.
7. 차단된 본인도 자기 과거 메시지를 볼 수 없음(UI 문구와 미세 차이, `CommunityRepository.java:41`).
8. 행사장 빈 상태/힌트 문구에 "주차 안내" 잔존(`ConsoleVenue.tsx:19,159`); LINK 섹션은 외부 지도 링크를 서버에서 막지 않음(`VenueContent.java:260-265`).
9. 공지 길이는 UTF-16 길이, 채팅은 코드포인트 길이로 검사(`CommunityService.java:469` vs `:217`) — 이모지 경계값 테스트 시 차이.
10. 타임테이블 "지금 진행 중"은 화면을 열어둔 채로는 갱신되지 않음(타이머 없음, `TicketVenue.tsx:164-192`).

---

## 흐름 후보

여러 행위자에 걸쳐 기능을 이어 붙인 end-to-end 흐름 후보다. 공통 약속은 다음과 같다.
- **컨텍스트**: 관리자는 데스크톱 context, 보유자·게스트·수신자는 `Pixel 7` context와 각자의 가상 인증기, 게이트·부스 단말은 태블릿 viewport context와 가짜 카메라를 쓴다.
- **메일**: 주소는 `taijun+<flow>-<run>-<role>@localhost.localdomain`이고 `waitMail()`로 읽는다.
- **이름**: 모든 생성물은 `[E2E] <flow> <run>`으로 시작하고, 흐름이 끝나면 §2.10 순서로 정리한다.
- **(−)**: 음성(거부·제한) 단계다. **기대값 주의**는 §4의 발견 때문에 직관과 다른 결과가 나올 수 있다는 뜻이다.

### 계정·공통

**F01. 계정 만들기와 권한 매트릭스** — 행위자: owner, 새 계정
owner가 `/admin`에서 계정을 만들고(임시 비밀번호), 새 계정으로 로그인한다. 권한을 `canLinks`만 켠다. 그러면 `/links`는 열리고 `/tickets`·`/admin`은 `권한이 없어요`가 나온다(−). API는 403이다(−). owner가 `canTickets`를 켜면 새 계정의 열린 세션도 다시 로그인하지 않고 바로 따라간다. slug를 바꾼 뒤 계정을 삭제하면, 삭제된 계정의 세션은 다음 요청에서 끊긴다(−). owner 자신의 권한 변경과 자기 삭제는 거부된다(−).
기능: ACC-01, ACC-06, ACC-07, ACC-10, ACC-20, ACC-21, ACC-22, ACC-23, ACC-24, ACC-25, TIX-01

**F02. 로그인 실패, 잠금, 로그아웃** — 행위자: 익명, 1회용 계정
틀린 비밀번호와 없는 이메일은 같은 401 문구를 받는다(−). 존재하지 않는 run 전용 이메일로 5회 실패하면 6번째는 429다(−). 1회용 계정은 잠긴 동안 맞는 비밀번호도 거부된다(−). `/links/login?next=//evil.example`로 로그인하면 `/links`로 간다(open redirect 방어). 로그아웃하고 콘솔에 들어가면 로그인 화면으로 간다. 로그인 요청 로그에 비밀번호가 가려져 있는지 `/admin/data/logs`에서 본다.
기능: ACC-01, ACC-02, ACC-03, ACC-04, ACC-05, ACC-06, DATA-03, DATA-04

**F03. 공개 페이지 둘러보기(데스크톱과 휴대폰)** — 행위자: 익명
`/`가 `/ticketmain`으로 redirect되는지, `/linkmain`, `/ticketmain#guide`, `/linkguide`, `/ticketguide`, `/guide`, 옛 주소들, 브랜드별 로그인 페이지를 1440px와 Pixel 7에서 연다. 콘솔 오류 0, 예상 밖 4xx/5xx 0, 가로 넘침 0, og:title, 콘솔 화면의 `X-Robots-Tag: noindex`, 모바일 메뉴 열기와 Esc 닫기를 확인한다. Walkthrough 4단계를 따라간다. 모르는 경로(빈 main)와 Privacy route 없음은 기록한다(−).
기능: FRONT-01, FRONT-02, FRONT-03, FRONT-04, FRONT-05, FRONT-06, FRONT-07, FRONT-08, FRONT-09, FRONT-10, ACC-10, ACC-11, ACC-12

### 링크 도구

**F04. 콘텐츠 링크: 발급 → 메일 → 휴대폰 패스키 → 열람 → 기록** — 행위자: 주최(org), 수신자
org가 콘텐츠를 직접 작성하고 작품 이미지를 올린다. 그 콘텐츠를 대상으로 링크를 만들고 한 명에게 메일로 발급한다. 수신자 context에서 메일의 `/s/e2e-org/<code>`를 열고, 동의를 체크한 뒤 새 패스키로 받는다. 콘텐츠와 비공개 이미지가 보이는지 확인한다. 이미지 URL을 쿠키 없는 context에서 열면 거부돼야 한다(−). 관리자 화면에서 `열람 기록` 탭과 `개요` 탭 숫자가 반영됐는지 본다.
기능: LINK-01, LINK-23, CONT-02, CONT-03, CONT-05, CONT-06, LINK-03, LINK-07, LINK-21, LINK-13, LINK-14, LINK-20, LINK-10, LINK-06, LINK-09

**F05. 링크: 다른 기기 차단과 기존 패스키** — 행위자: 수신자(기기 2대)
F04의 수신자 주소를 새 context(다른 인증기)에서 열면 다른 기기 안내가 나오고 열리지 않는다(−). 같은 수신자의 자격증명을 `addCredential`로 옮긴 "동기화 기기"에서는 열린다. 새 링크 두 번째를 같은 사람이 `기존 패스키로 받기`로 받는다. 두 context가 같은 새 주소를 동시에 등록하면 두 번째가 409다(−).
기능: LINK-14, LINK-15, LINK-16

**F06. 링크 한도, 만료, 비활성화** — 행위자: 주최, 수신자
`최대 열람` 2로 설정하고 수신자가 세 번째로 열면 차단된다(−). 발급 현황에서 수신자를 `비활성화`하면 수신자 화면과 패스키 options가 410이다(−). `다시 사용`하면 다시 열린다. 링크 만료 시각을 과거로 저장하면 만료 화면이 나온다(−). 확인할 것: 폐기·만료된 주소를 GET해도 `INITIAL_OPEN` 기록이 남는다(결함 후보).
기능: LINK-09, LINK-11, LINK-18, LINK-16, LINK-10

**F07. 비밀번호 보호 링크** — 행위자: 수신자
링크에 비밀번호를 정한다. 수신자가 틀린 비밀번호를 내면 403 문구가 나온다(−). 전용 코드로 10회 실패하면 429로 15분 잠긴다(−). 맞는 비밀번호로 연다.
기능: LINK-11, LINK-17, LINK-14

**F08. 외부 URL 링크, 붙여넣기·CSV 일괄 발급** — 행위자: 주최, 수신자 2명
외부 URL을 대상으로 링크를 만들면서 이메일을 붙여넣는다(잘못된 행은 표시되고 같은 줄 중복은 막힌다). 콘솔 BulkImport로 CSV를 올린다(양식 내려받기, 미리보기, 잘못된 행). 같은 이메일을 두 번 발급하면 지금은 허용된다(**기대값 주의**, §4-11). 수신자가 열면 외부 URL로 간다.
기능: LINK-02, LINK-05, LINK-08, LINK-09, LINK-19, LINK-21

**F09. 작품 선택 링크 → 작품 요청 → 인박스 처리** — 행위자: 주최, 수신자 2명
가격이 있는 작품 콘텐츠를 만든다. `작품 선택` 링크를 수신자 2명에게 발급한다. 수신자 A는 `홀딩 요청`, B는 `구매 의사 전달`을 보낸다. 주최가 `/links/requests`에서 필터와 집계를 보고, 담당·메모를 남기고, B를 승인한다(A의 요청은 자동 종료). 판매를 확정하면 A·B 화면 상태가 SSE로 15초 안에 바뀐다. 이력 패널을 본다. owner의 `/admin/artworks`에서 판매 완료가 보인다. 판매된 작품에서 비활성 버튼 모양을 본다(−). 확인할 것: SELECTION 링크의 설정 저장 불가(결함 후보). 홀딩 자동 만료(ART-06)는 기다려야 하므로 장시간 흐름으로 따로 돌린다.
기능: ART-06, CONT-03, CONT-04, LINK-04, CONT-09, ART-01, ART-02, ART-03, ART-04, ART-05, ART-07, LINK-20, CONT-10, ACC-28

**F10. PDF·URL에서 콘텐츠 가져오기** — 행위자: 주최
작은 PDF 픽스처로 가져오기를 하고, 작품과 이미지가 뽑혔는지 확인한 뒤 편집하고 저장한다. 가져온 콘텐츠의 제목은 편집할 수 없다(결함 후보). URL 가져오기는 사설 IP와 잘못된 스킴이 거부되는지만 본다(−). 크기와 형식 제한을 넘는 업로드는 413이다(−).
기능: CONT-02, CONT-07, CONT-08, CONT-05, CONT-01

**F11. 링크 소유권 격리와 권한** — 행위자: org, org2, linkonly
org의 링크, 콘텐츠, 작품 요청 id를 org2가 GET/PUT/DELETE하면 404다(−). org2가 링크에 org의 `contentId`를 넣으면 400이다(−). linkonly로 `/tickets`를 열면 `권한이 없어요`(−). canLinks가 없는 계정으로 `/links/requests`를 열면 화면은 열리고 API가 거부한다(결함 후보). 마지막으로 F04~F10에서 만든 것을 정리한다. 작품 요청이 걸린 콘텐츠를 지우면 409다(−).
기능: LINK-22, ART-07, ACC-06, LINK-12, CONT-01

### 초대장

**F12. 초대장 만들기 → 초대 메일 → 게스트 패스키 → RSVP** — 행위자: 주최, 게스트
초대장을 만든다(일시, 장소, 요금, 안내 사항, 응답 마감 없음). 게스트 한 명을 추가하면 메일이 간다. 게스트가 휴대폰 context에서 `/i/e2e-org/<code>`를 열고 패스키로 본인 확인을 한 뒤 `참석`을 누르고, 나중에 `불참`으로 바꾼다. 같은 세션에서 다시 방문하면 패스키를 묻지 않는다. 새 context에서는 다시 묻는다. slug 없이 `/i/<code>`로 열면 slug가 붙은 주소로 바뀐다. 상세 패널의 게스트 표 상태가 바뀌었는지 확인한다.
기능: INV-02, INV-06, INV-11, INV-12, INV-05, INV-08, INV-01

**F13. 선착순 정원 → 대기열 → 자리가 나면 승격 메일** — 행위자: 주최, 게스트 3명
정원 1명, 선착순 초대장을 만든다. A가 참석하면 확정된다. B가 참석하면 대기열에 들어간다(−, 정원 초과). C가 참석하면 대기 2번이다. A가 불참으로 바꾸면 B가 확정되고 `[…] 참석이 확정됐어요` 메일을 받는다. 목록 pill의 숫자를 확인한다. 확인할 것: 비활성화했던 게스트를 다시 사용하게 하면 원래 순번으로 돌아가서 확정된 사람이 밀릴 수 있다(결함 후보, §4-12).
기능: INV-13, INV-12, INV-09, INV-01, INV-08, INV-17

**F14. 초대장 변경 알림과 응답 마감** — 행위자: 주최, 게스트
F12 초대장의 장소와 일시를 고치면서 `받은 분 {n}명에게 변경 사항을 메일로 알리기`를 체크한다(기본은 꺼져 있다). 게스트는 `[새 제목] 초대장 내용이 바뀌었어요` 메일에서 바뀐 줄(`- 장소: A → B`)을 확인한다. 응답 마감을 2~3분 뒤로 정하고 기다린다. 마감이 지나면 게스트의 RSVP 버튼이 막히고 API도 거부한다(−). 과거 시각으로는 마감을 정할 수 없다(−).
기능: INV-03, INV-14, INV-12, INV-11

**F15. 게스트 비활성화·삭제, 자료(보호 링크) 연동, 명단 일괄 추가** — 행위자: 주최, 게스트
보호 링크를 `함께 보낼 자료`로 붙인다. 게스트는 초대장 화면에서 자료를 연다(같은 holder라 패스키를 다시 묻는지 확인한다). CSV 명단으로 3명을 추가한다(이때 메일은 기본으로 꺼져 있다). 한 명을 비활성화하면 그 주소는 열리지 않는다(−). 그 사람에게 `다시 보내기`를 하면 지금은 메일이 간다(**기대값 주의**). 게스트를 삭제하고 초대장을 삭제하면 게스트·자료 주소가 함께 사라진다.
기능: INV-15, INV-07, INV-08, INV-09, INV-10, INV-04, LINK-20

**F16. 초대장 → 확정 게스트에게 입장권 발급 → 보유자 등록 → 게이트, 그리고 불참하면 무효** — 행위자: 주최(links+tickets), 게스트·보유자, 게이트
F12 초대장에서 `초대장 내용으로 새 입장 이벤트 만들기` + `확정된 N명에게 입장권 발급`을 한다. 게스트는 `[…] 입장권이 발급되었어요` 메일을 받고, 초대장 화면의 `입장권 받기`로도 들어갈 수 있다. 입장권에 등록하고 게이트에서 입장한다. 이벤트에 가격표가 있으면 매출에 정가가 잡힌다(REV-02). 게스트가 불참으로 바꾸면 입장권은 REVOKED가 되어 열리지 않는다(−). 다시 참석해도 자동으로 되살아나지 않는다. 주최가 다시 발급하면 restored가 되고 메일은 가지 않는다. 다른 이벤트로 바꾸려 하면 400이다(−).
기능: INV-16, INV-12, TIX-03, TIX-11, TIX-22, TIX-23, TIX-26, GATE-05, GATE-06, REV-02, TIX-17, TIX-29

**F17. 초대장 격리와 권한** — 행위자: org, org2, linkonly
org2가 org의 초대장·게스트 id로 GET/PUT/DELETE하면 404다(−). linkonly에서는 입장권 패널이 숨겨지고 발급 API는 403이다(−). 확인할 것(**기대값 주의**, §4-1): org의 초대장이 org2가 만든 입장권 이벤트로 발급할 수 있다. 게스트 passkey/rsvp POST에 다른 slug를 넣어도 통과한다(결함 후보).
기능: INV-01, INV-16, INV-11, INV-12, TIX-02

### 입장권, 게이트

**F18. 입장권 기본 흐름: 발급 → 메일 → 휴대폰 등록 → 게이트 설정 → 입장 → 같은 코드 재스캔 → 퇴장 → 재입장 → 통계** — 행위자: 주최, 보유자, 게이트
org가 테스트 이벤트를 만들고 재입장 1회를 허용한다. `taijun+…`에게 단건 발급한다(메일). 보유자 Pixel context에서 메일 링크를 열고, 동의를 체크한 뒤 `이 휴대폰으로 받기`를 누른다. `장외` pill이 보인다. 콘솔 게이트 탭에서 겸용 게이트를 추가해 설정 링크와 6자리 코드를 받고, 태블릿 context에서 연결한다. 보유자가 `입장하기`로 QR을 연다. 게이트가 스캔하면 `입장`이 뜨고, 보유자 폰에는 ScanFlash `입장이 확인됐어요`와 `장내`가 나온다. 같은 코드를 다시 읽으면 `거부 · 이미 사용한 코드예요.`다(−, §4-5). 새 입장 코드를 보여 주면 `이미 장내에 있어요…`다(−). 퇴장 코드를 읽으면 `퇴장`이다. 다시 입장하면 `입장 2회차`다. 콘솔의 `실시간 입·퇴장`, `통계`, `개요`가 WS(`MOVEMENT`, `OCCUPANCY`)로 새로고침 없이 바뀌는지 본다.
기능: TIX-03, TIX-04, TIX-05, TIX-07, TIX-11, TIX-22, TIX-23, TIX-26, GATE-01, GATE-02, GATE-03, GATE-05, GATE-06, GATE-07, TIX-21, STAT-01, STAT-02, LIVE-05, TIX-14

**F19. 다른 기기, 잠금 화면, 복구(재발급) 한도** — 행위자: 보유자(기기 3대), 주최
F18 입장권 링크를 새 context에서 열면 잠금 화면이 나온다(−). `휴대폰을 바꿨거나 패스키가 없어요`에서 틀린 이메일을 넣으면 403 문구다(−). 맞는 이메일을 넣으면 `[…] 입장권 재발급 링크` 메일이 온다. 그 링크를 새 기기에서 등록하고, 옛 링크는 404, 옛 기기는 잠기는지 본다(−). 두 번째 복구까지 성공한다. 세 번째 복구는 429 `재발급 가능 횟수를 모두 사용했어요…`다(−). 콘솔의 `새 링크로 재발급`도 같은 횟수를 쓰는지 따로 입장권 하나로 확인한다. 등록 전 링크를 두 context가 동시에 등록하면 409다(−).
기능: TIX-24, TIX-25, TIX-16, TIX-23, TIX-29, TIX-14

**F20. 비활성화된 입장권과 게이트** — 행위자: 주최, 보유자, 게이트
보유자가 입장 QR을 띄운 상태에서 주최가 그 입장권을 `비활성화`한다. 게이트가 그 화면을 스캔하면 `만료된 코드예요…`로 거부된다(−, §4-6). 보유자 화면은 다음 요청에서 `입장권을 열 수 없어요`(410)가 된다(−). `다시 사용하기` 하면 같은 브라우저에서 다시 열리고 입장할 수 있다. 다른 변형으로, 게이트를 오프라인으로 두고 입장을 큐에 넣은 뒤 그 입장권을 비활성화하고 동기화하면 `오프라인 동기화 충돌: 사용할 수 없는 입장권이에요.`가 플래그된다(−). 같은 이메일로 다른 유효 입장권이 있으면 복구가 409다(−).
기능: TIX-17, TIX-29, GATE-06, GATE-09, TIX-21, TIX-11

**F21. 게이트 방향·정책 음성 매트릭스** — 행위자: 주최, 보유자, 게이트 3대
입장 전용, 퇴장 전용, 겸용 게이트를 만든다. 입장 전용 게이트에 퇴장 코드 → 거부(−). 퇴장 전용 게이트에서 장내가 아닌데 퇴장 → 거부(−). 정책을 `재입장 금지`로 바꾸고 퇴장 후 다시 입장 → `재입장이 허용되지 않는 이벤트예요.`(−). 재입장 횟수와 유효 시간 소진(−). 다른 이벤트 B의 입장권을 A의 게이트에 → `다른 이벤트의 입장권이에요.`(−). 부스 단말에 입장 QR → 거부(−). `gateOpensAt`을 미래로 정한 단일일 이벤트 → `입장 시작 시간 전이에요.`(−).
기능: GATE-01, GATE-05, GATE-06, GATE-07, TIX-07, TIX-05, BOOTH-03

**F22. 여러 날 일정과 입장권 종류(pass)** — 행위자: 주최, 보유자 2명, 게이트
일정을 3일로 정한다(오늘 KST 포함). 오늘은 오픈을 이미 지난 시각, 마감은 늦게 둔다. pass는 "오늘 포함"과 "내일만" 두 종류를 만든다. 각 pass로 발급한다. 보유자 화면의 입장 가능일 스트립과 `오늘` 상태를 본다. 오늘 pass는 입장한다. 내일 pass는 `오늘은 이 입장권으로 입장할 수 없어요. … 다음 입장일은 …`이다(−). 오늘의 오픈 시각을 지금 이후로 고치면 `입장 시작 전이에요. 오늘은 HH:MM부터…`다(−). 오늘을 휴관으로 바꾸면 거부된다(−). 퇴장은 항상 된다. 확인할 것: `종류 추가`가 입장일 없는 pass를 만든다(결함 후보). 일정 변경은 WS가 없으니 보유자 화면을 다시 불러와서 확인한다.
기능: SCHED-01, SCHED-02, SCHED-03, TIX-06, TIX-27, GATE-08, TIX-12

**F23. 게이트 오프라인 큐 → 재동기화 → 충돌** — 행위자: 게이트 2대, 보유자 2명, 주최
게이트 1을 `setOffline`으로 끊는다(보유자는 다른 context). 보유자 A를 스캔하면 `오프라인 기록`과 `오프라인 대기 1건`이 나온다. 다시 연결하면 15초 안에 또는 `online` 이벤트로 동기화되고 입장이 반영된다. 기록 시각은 스캔 시각이어야 한다(#42 회귀). 충돌 변형: 게이트 1이 오프라인일 때 B를 큐에 넣고, B가 온라인 게이트 2로 먼저 입장한 뒤 게이트 1이 복구된다 → `오프라인 기록 1건이 장내 상태와 어긋나…` 알림, 그리고 `anomalies`의 `offlineConflicts`(−). 부스 단말이나 쿠폰 부여 모드에서는 큐에 넣지 않는다(−).
기능: GATE-09, GATE-05, GATE-06, TIX-21

**F24. 게이트 단말 관리: 인증번호, 두 번째 기기, 해제, 토큰 폐기, 유효기간** — 행위자: 주최, 태블릿 2대
설정 화면에서 틀린 인증번호를 5번 넣고 6번째에 429가 나는지 본다(−). `설정 링크 재발급` 후 옛 링크는 404다(−). 새 링크로 태블릿 1을 연결한다. 태블릿 2가 같은 링크로 연결하면 409다(−). `단말 연결 해제` 후 태블릿 1이 다시 자동으로 묶이는지 확인한다(**기대값 주의**, §4-7). `토큰 폐기` 후 태블릿 1은 401 `단말 인증에 실패했어요.`이고 `다시 확인`을 눌러도 같다(−). `유효기간 연장`과 `없애기`, 콘솔 카드 상태(`연결됨`, 최근 시각, 배지 x/y)를 본다. 마지막에 게이트를 삭제한다.
기능: GATE-02, GATE-03, GATE-04, GATE-11, GATE-12, GATE-15

**F25. QR 위조·시간·한도 음성 (API로 만든 코드)** — 행위자: 보유자, 게이트(API 또는 가짜 카메라)
보유자 context에서 `/present` 응답의 grant를 받아 Node에서 코드를 만든다. 서명을 틀리게, 13초 넘게 지난 코드, 20초 넘게 미래인 코드, 카운터 역행, `PLK2S` 형식이 아닌 문자열, 쿠폰 QR을 입장 게이트에 → 각각의 거부 문구가 나와야 한다(−). 그다음 정상 코드 하나로 입장한다(음성 시도는 nonce를 쓰지 않는다). 새 QR을 열면 이전 grant의 코드가 `만료된 코드예요`가 된다(−). 90초가 지난 grant는 `코드 유효 시간이 지났어요`다(−). 전용 입장권으로 `/present`를 61번 부르면 429 `QR은 1시간에 60번까지…`다(−).
기능: GATE-06, TIX-26, COUPON-07, GATE-05

**F26. 위치 바인딩(geo ENFORCE)** — 행위자: 주최(API), 보유자
`PUT /api/admin/sessions/{id}/policy`로 geoMode=ENFORCE와 행사장 좌표, 반경을 정한다(화면 없음). 보유자가 반경 밖 좌표로 `입장하기`를 누르면 403 `공연장 근처에서만 입장 코드를 열 수 있어요.`다(−). 반경 안 좌표에서는 QR이 열린다. 위치 권한을 거부하면 4초 뒤 위치 없이 진행되고 서버가 판정한다(−). 행사장, 채팅, 알림판 탭에서는 `navigator.geolocation`을 부르지 않는다. ADVISE로 바꾸면 반경 밖에서도 통과한다.
기능: TIX-08, TIX-26, VENUE-06, COMM-02, LIVE-01

**F27. 모바일 정책과 인앱 브라우저** — 행위자: 보유자(UA 여러 개)
데스크톱 UA로 입장권 링크를 열면 동작하고 응답에 `X-Mobile-Advice: desktop`이 붙는다(ADVISE). 화면 변화는 없다. KakaoTalk UA로 열면 `X-InApp-Browser`와 "브라우저에서 열기" 경고가 나온다(−). `transport:'usb'` 인증기로 새 등록을 하면 `인증이 취소되었어요…`다(−). Pixel에서는 정상이다.
기능: TIX-28, TIX-22, TIX-23

**F28. 일괄 발급, 다시 보내기, 링크 보기, 삭제, 발급 항목** — 행위자: 주최, 보유자
발급 항목(좌석, 등급, 추가 항목)을 정의한다. CSV로 일괄 발급한다. 잘못된 이메일 행과 카탈로그에 없는 좌석 행은 그 행만 실패한다(−). 같은 이메일은 이벤트당 하나라 거부된다(−). 일괄 발급 후 `메일 보내기`를 하면 메일에 TTL 문장이 없다. `링크 다시 보내기`는 같은 링크로 `…다시 보내 드려요` 메일을 보낸다. `링크 보기`는 아무것도 바꾸지 않는다. `발급 현황`에서 필터, 검색, 상세, 이력을 본다. 입장권을 삭제한다. 다 끝나면 이벤트를 삭제한다(이름 입력).
기능: TIX-10, TIX-12, TIX-13, TIX-14, TIX-15, TIX-18, TIX-20

**F29. 입장료와 매출** — 행위자: 주최, 보유자
입장료 가격표(등급별)를 정한다. 단건과 일괄 발급에서 금액이 기록되는지 본다. `입장료 일괄 기록`으로 할인·현장 판매 금액을 바꾼다. 일행 초대 입장권은 0원이다. 초대장에서 발급한 입장권은 정가다(F16). 비활성화하면 매출에서 빠진다(`비활성화 N장 제외`). 매출 보고서의 합계와 등급별 행을 본다.
기능: REV-01, REV-02, REV-03, REV-04, TIX-11, TIX-12, TIX-17, GROUP-08, INV-16

**F30. 이벤트 소유권 격리 (지금 동작을 기록)** — 행위자: org, org2, linkonly
org가 이벤트를 만든다. org2의 `/tickets` 목록에 그 이벤트가 보이고 고칠 수 있다(**기대값 주의**, §4-1). 이 흐름은 "격리되지 않음"을 기록하고 변경 요청 근거로 쓴다. 고치는 것은 무해한 설명 필드만 한다. org2가 `GET /api/admin/tickets/{id}/link`로 org 입장권의 bearer 링크를 받을 수 있는지 확인만 하고, 그 링크는 열지 않는다. linkonly는 `/tickets` UI와 `/api/admin/**`이 모두 거부된다(−). 데이터 화면에서 canTickets가 없는 owner가 이벤트를 고를 때 오류가 나는지 본다.
기능: TIX-01, TIX-02, TIX-05, TIX-15, LINK-22, INV-16, DATA-07

### 쿠폰, 부스, 일행

**F31. 부스 관리자: 초대 메일 → OTP → 패스키 → 쿠폰 종류·발급 → 보유자 쿠폰 QR → 사용 처리 → 해지** — 행위자: 주최, 부스 관리자(휴대폰), 보유자
주최가 부스를 만들고 관리자를 초대한다(메일). 관리자가 휴대폰 context에서 `/tickets/booth/<token>`을 연다. 메일 OTP를 받는데, 틀린 코드 1회(−)와 60초 안 재요청 429(−)를 본다. 그다음 패스키를 등록하면 부스 콘솔이 열린다. `쿠폰 종류` 탭에서 쿠폰을 만들고 `발급` 탭에서 보유자에게 발급한다. 보유자 `?view=coupons`에서 쿠폰 QR을 연다. 관리자 `스캔` 탭(가짜 카메라)으로 사용 처리하면 보유자 화면에 `쿠폰을 사용했어요`가 WS `COUPON`으로 뜬다. 같은 쿠폰을 다시 스캔하면 거부된다(−). 주최가 관리자를 해지하면 관리자 화면은 `관리자 권한이 해지됐어요`(410)다(−). `링크 다시 보내기`는 항상 메일을 보낸다.
기능: BOOTH-01, BOOTH-05, BOOTH-06, BOOTH-07, BOOTH-08, BOOTH-10, BOOTH-11, BOOTH-12, BOOTH-13, COUPON-07, COUPON-04

**F32. 부스 단말과 입장할 때 자동 지급** — 행위자: 주최, 부스 단말(태블릿), 게이트, 보유자
부스 단말을 추가하고(담당자 초대 포함) 태블릿을 연결한다. 게이트에 `쿠폰 부여 설정`(입장할 때 자동 지급)을 정한다. 보유자가 입장하면 판정에 `쿠폰 지급 · …`가 나오고 지갑에 쿠폰이 생긴다. 부스 단말이 쿠폰 QR을 읽어 사용 처리한다. 부스 단말에 입장 QR → 거부(−). 오프라인일 때 부스 단말은 큐에 넣지 않는다(−). 관리자 폰을 담당 단말로 전환하고, 전환된 옛 토큰이 회수되는지 본다.
기능: BOOTH-02, BOOTH-03, BOOTH-04, BOOTH-09, GATE-13, GATE-05, COUPON-07, GATE-09

**F33. 콘솔 쿠폰 발급 규칙: 목표 장수, 무효 → 보충 → 되살리기, CSV** — 행위자: 주최, 보유자
쿠폰 종류를 만들고 `1인당 장수` 2로 발급한다. 다시 실행해도 4장이 되지 않는다(목표 장수라서). 한 장을 `무효화`한 뒤 다시 발급하면 한 장이 보충된다. 무효화한 원래 쿠폰을 `되살리기`하면 건너뛴다(−, 이미 대체됨, #43 회귀). 사용한 쿠폰을 `미사용으로 되돌리기`하면 건너뛴다(−). 상태 일괄 변경은 전부 되거나 전부 안 된다. 쿠폰 CSV를 내려받아 BOM과 KST 시각을 확인한다. 콘솔 입장권 상세에 쿠폰 기록이 보인다.
기능: COUPON-02, COUPON-03, COUPON-04, COUPON-05, COUPON-06, COUPON-08, COUPON-01

**F34. 보유자 일행 초대: 초대 → 메일 → 받는 사람 등록 → 이름 바꾸기 → 재전송 제한 → 취소** — 행위자: 주최, 보유자 A, 초대받은 B
주최가 등급별 초대 인원 1명과 일행 상태 공개를 켠다. 보유자 A가 `?view=group`에서 B를 초대하면 `[…] 초대 입장권이 도착했어요` 메일이 간다. 두 번째 초대는 인원 초과로 거부된다(−). `다시 보내기`를 바로 하면 429(10분 간격)다(−). 부를 이름을 바꾼다. B가 메일 링크로 등록한다. A의 일행 화면에 B 상태가 나온다. 콘솔 일행 블록과 입장권별 인원 변경을 본다. 다른 초대받은 사람을 취소하면 `[…] 초대가 취소되었어요` 메일이 가고 그 링크는 열리지 않는다(−). 초대 입장권은 0원이다.
기능: GROUP-01, GROUP-02, GROUP-03, GROUP-04, GROUP-05, GROUP-06, GROUP-07, GROUP-08, REV-02

### 장내 기능

**F35. 혼잡도** — 행위자: 주최, 게이트(zone 있음), 보유자 2명
`혼잡도` 설정에서 장소 `메인홀`의 수용 인원을 2로 정한다. zone이 `메인홀`인 게이트로 보유자 2명이 실제 스캔으로 입장한다. 보유자 화면의 혼잡도 카드(60초 폴링 또는 WS `CROWDING`)와 콘솔 상태가 바뀐다. 콘솔 `입장 처리`로 입장시킨 사람은 혼잡도에 잡히지 않는다(zone이 없으므로). 확인할 것: 등록하지 않은 context에서 `GET …/crowding`이 토큰만으로 답한다(결함 후보).
기능: TIX-09, LIVE-04, GATE-14, GATE-05, TIX-19

**F36. 장내 채팅과 운영** — 행위자: 주최, 보유자 3명
테스트 이벤트에서 3명을 콘솔 `입장 처리`로 입장시킨다. 입장 전에는 채팅 탭이 `채팅 · 입장 후 이용`으로 잠겨 있다(−). 채팅 규칙에서 쿨다운 0, 인기 기준 2, 자동 가림 2로 정한다. A가 쓰고 B가 답장한다. 좋아요 2개가 모이면 자동 고정된다. 신고 2건이 모이면 자동으로 가려진다. 주최가 가리기·고정, 공지(고정 + 알림판 동시 게시 + `입장권 화면에 알림`)를 하면 보유자에게 ALERT 배너가 뜬다. C를 제한(mute)하면 C는 쓰지 못한다(−). C를 차단(ban)하면 C의 글이 다른 사람에게 숨겨진다. 쿨다운을 60초로 돌리면 바로 다시 쓸 때 429다(−). 퇴장한 뒤에도 쓸 수 있다(**기대값 주의**, 문구와 서버가 다름). WS 프레임(`CHAT`, `CHAT_LIKE`, `CHAT_HIDE`, `ALERT`)을 기다린다.
기능: TIX-19, COMM-01, COMM-02, COMM-03, COMM-04, COMM-05, COMM-06, COMM-07, COMM-08, COMM-09, COMM-10, TIX-30, LIVE-05

**F37. 알림판, 부스 글 승인, 행사장 탭** — 행위자: 주최, 부스 관리자, 보유자
주최가 운영 글(사진 포함)을 올리면 보유자 알림판에 WS `ADS`로 나타나고 조회수가 올라간다. 부스 관리자가 `알림판` 탭에서 부스 공지를 올리면 콘솔에 `승인 대기 1건`이 나온다. 반려하면 보유자에게 보이지 않는다(−). 승인하면 보인다. 내리기와 삭제도 한다. 행사장 정보에 섹션을 추가한다: 지도(층, 도면 업로드, 핀), 장소 목록(태그), 타임테이블, 안내문, 링크. 순서를 바꾸고 하나를 비공개로 하고 하나를 삭제한다. 보유자 `?view=venue`에서 목록, 지도 보기, `&section=`, `&pin=`을 본다. 타임테이블의 `지금 진행 중`은 `page.clock`으로 확인한다. 위치 요청이 없어야 한다. 비공개 섹션은 보이지 않는다(−).
기능: LIVE-01, LIVE-02, LIVE-03, BOOTH-14, VENUE-01, VENUE-02, VENUE-03, VENUE-04, VENUE-05, VENUE-06, LIVE-05

**F38. 얼굴 입장 (stage: 실패 경로만)** — 행위자: 주최, 보유자, 게이트
주최가 `얼굴 입장`을 켠다(필수 아님). 보유자가 얼굴 정보 수집에 동의하고(성공), 셀피를 촬영해 등록하면 503 `얼굴 인식 서비스를 사용할 수 없어요…`가 화면에 나온다(−). 동의를 철회한다. 장내에 있으면 등록이 거부된다(−). 게이트를 얼굴 레인을 켠 채 10초만 열어 두면 화면에 아무 반응이 없고 자동으로 꺼지지도 않는다(**결함 후보**, §4-2). 시도 기록이 쌓이는지 콘솔이나 로그로 확인한 뒤 바로 끈다. 얼굴 전용 이벤트에 QR → `이 이벤트는 얼굴 인식으로만 입장할 수 있어요.`(−). 성공 경로는 로컬에서 따로 한다.
기능: FACE-01, FACE-02, FACE-03, FACE-04, FACE-05, FACE-06, GATE-10, GATE-06

### 관리자 데이터

**F39. 관리자 데이터: 개요 → 로그 → 저장한 보기 → 내보내기 → 받는 사람 `/x/` → 닫기** — 행위자: owner, 내보내기 받는 사람
owner가 `/admin/data` 개요(KPI, 퍼널)를 보고, 로그에서 F18 이벤트의 `admission`을 필터한다. 열 선택, 원본 펼치기, 페이지 이동을 한다. `[E2E]` 저장한 보기를 만들고 지운다. 로그에서 내보내기로 넘어간다. F18 이벤트 집계(SUMMARY/MASKED) 내보내기를 만들고, 받는 사람을 로컬 메일함으로 해서 보낸다. 받는 사람 context에서 `/x/<token>`을 열고 메일 6자리 코드를 받는다. 틀린 코드 1회(−), 맞는 코드로 CSV 하나와 zip을 내려받는다(BOM, UTF-8 파일명). 다운로드 횟수를 다 쓰거나 owner가 `닫기`를 하면 410 공통 문구다(−). `/admin/data`는 canAccounts가 없으면 막힌다(−). 메일 설정 확인과 테스트 메일도 보낸다.
기능: DATA-01, DATA-02, DATA-03, DATA-04, DATA-05, DATA-06, DATA-07, DATA-08, DATA-09, DATA-10, ACC-27

**F40. 비밀번호 변경·리셋 (API만 있음)** — 행위자: 1회용 계정, owner
1회용 계정이 `POST /api/auth/password`로 비밀번호를 바꾼다(CSRF 포함). 현재 비밀번호가 틀리면 403, 새 비밀번호가 10자 미만이면 400이다(−). 새 비밀번호로 로그인한다. 같은 계정의 다른 세션은 끊기고 바꾼 세션만 남는다. owner가 `POST /api/accounts/{id}/password`로 리셋하면 그 계정의 세션이 끊긴다. 확인할 것: owner가 자기 자신을 리셋할 때 현재 비밀번호를 묻지 않는다(결함 후보). 마지막에 계정을 삭제한다.
기능: ACC-08, ACC-26, ACC-07, ACC-25
