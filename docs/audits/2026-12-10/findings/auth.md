# auth 영역 리뷰

진행: SecurityConfig, AdminAccountService/AttemptLimiter, AdminSessionCheck, 링크·입장권·부스 패스키, 웹소켓 핸들러 검토. 다음: 게이트·단말 토큰 컨트롤러, 부스 매니저 컨트롤러, 오프라인 동기화, OTP

### auth-1. 입장권(보유자) 소켓에 행사 전체의 최근 입장 기록(OCCUPANCY.recent)이 그대로 방송된다
- 심각도: important
- 위치: src/main/java/com/plink/ticket/service/AdmissionService.java:90, src/main/java/com/plink/ticket/live/LiveSnapshots.java:98, src/main/java/com/plink/ticket/live/LiveEvents.java:140
- 시나리오: 입장권 링크(미등록 입장권이면 패스키 없이, 등록 입장권이면 본인 패스키 확인 후)로 `/ws/tickets/{sessionId}/{token}` 소켓을 연다 → 같은 행사에서 누가 게이트를 통과할 때마다 `OCCUPANCY` 메시지가 이 소켓에도 오고, 그 안의 `recent`에 최근 30건의 `ticket_id, ticket_ref, seat, direction, gate_id, gate_label, method, result, reason, occurred_at`가 들어 있다. 관람객 한 명이 다른 관람객들의 좌석·입퇴장 시각·거절 사유를 실시간으로 받는다.
- 근거: `AdmissionService.announce()`가 `live.publish(session.id, "OCCUPANCY", snapshots.occupancy(session.id))`를 부르고, `LiveSnapshots.occupancy()`는 `result.put("recent", admissions.recentEvents(sessionId, 30))`를 넣는다(`AdmissionRepository.recentEvents`는 위 컬럼을 SELECT). `LiveEvents.publish()`는 `fanOut(sessionId, text, everyone())`로 보내는데, 보유자 소켓(`TicketSocketHandler`)과 콘솔 소켓(`ConsoleSocketHandler`)이 같은 `listeners.get(sessionId)` 집합에 `events.join(sessionId, socket)`으로 들어가 있어 필터가 없다. `TicketMaintenance`(123, 141행)의 자동 퇴장도 같은 방송을 한다. `publishForTicket`의 주석("the phone in the next queue ... never learns that seat B-12 just walked in")이 의도한 격리가 OCCUPANCY 경로에서 깨진다. 프런트(`TicketPage.tsx`)가 OCCUPANCY를 무시해도 데이터는 이미 전송된다. 콘솔 전용 이벤트(OCCUPANCY)는 TICKET_KEY가 없는 소켓에만 보내야 한다.
- 상태: 신규

### auth-2. 미등록 상태에서 열어 둔 입장권 소켓이, 다른 사람이 등록한 뒤에도 그 입장권의 이동·쿠폰 이벤트를 계속 받는다
- 심각도: minor
- 위치: src/main/java/com/plink/ticket/live/TicketSocketHandler.java:56-66, src/main/java/com/plink/ticket/service/TicketPasskeyService.java:281-301
- 시나리오: 전달된 입장권 링크를 가진 A가 입장권이 미등록일 때 소켓을 연다(`ticket.claimed()`가 false라 VIEW_UNTIL 없이 TICKET_KEY만 붙음). 이후 원래 받을 사람 B가 같은 링크로 패스키를 등록한다. A의 소켓은 닫히지 않고, B의 입장권에 대한 `MOVEMENT`(좌석·게이트·시각), `PRESENCE`, `COUPON`을 무기한 계속 받는다. 등록된 입장권은 "패스키를 확인한 브라우저에만 보인다"는 규칙을 소켓이 우회한다.
- 근거: 핸드셰이크 때만 `ticket.claimed()`를 보고 VIEW_UNTIL_KEY를 붙인다. `LiveEvents.fanOut`은 VIEW_UNTIL_KEY가 있을 때만 만료를 검사하므로 키가 없는 소켓은 영원히 통과한다. 등록(`TicketPasskeyService.attach` → `tickets.bind`)은 `live.dropTicket`을 부르지 않는다(`dropTicket` 호출은 `TicketService.rotate` 한 곳뿐). Origin 검사는 브라우저 밖의 클라이언트에는 의미가 없어 링크만 있으면 수동으로 열 수 있다. 등록 시 해당 입장권의 기존 소켓을 `dropTicket`으로 닫거나, 미등록 소켓에는 per-ticket 이벤트를 보내지 않아야 한다.
- 상태: 신규

### auth-3. 콘솔 실시간 소켓은 로그아웃·권한 회수·계정 삭제 뒤에도 열린 채로 계속 이벤트를 받는다
- 심각도: minor
- 위치: src/main/java/com/plink/ticket/live/ConsoleSocketHandler.java:33-56
- 시나리오: TICKETS 권한이 있는 관리자가 콘솔을 열어 둔 상태에서 소유자가 그 계정의 TICKETS 권한을 빼거나 계정을 삭제(또는 비밀번호 재설정)한다. 다음 HTTP 요청은 `AdminSessionCheck`로 막히지만, 이미 열린 `/ws/admin/sessions/{id}` 소켓은 닫히지 않아 모든 입장권의 MOVEMENT(좌석·게이트·시각)와 OCCUPANCY를 계속 받는다. 로그아웃해도 마찬가지다.
- 근거: 권한 검사는 `afterConnectionEstablished`의 `allowed(socket)` 한 번뿐이고, `LiveEvents.fanOut`은 콘솔 소켓(TICKET_KEY 없음)을 재검증하지 않는다. 로그아웃 핸들러나 `AdminSessionCheck`, `AdminAccountService.updatePermissions/delete/resetPassword` 어디에도 콘솔 소켓을 닫는 코드가 없다. auth-1의 TICKET_KEY 문제와 달리 이것은 연결 후 권한 변경의 문제다.
- 상태: 신규

### auth-4. 링크 비밀번호 시도 제한은 여전히 "검사 후 계수" 방식이라 병렬 요청으로 한도를 넘는다
- 심각도: minor
- 위치: src/main/java/com/plink/service/PasskeyService.java:111-123, 137-150
- 시나리오: 비밀번호가 걸린 링크 코드를 가진 사람이 서로 다른 비밀번호로 수백 개의 `/api/links/s/{code}/passkey/options` 요청을 동시에 보낸다. 모두 `limiter.blocked(...)`에서 0건을 읽고 통과해 BCrypt 비교까지 가므로, 15분 창마다 허용치(코드당 10회)가 아니라 동시에 처리되는 요청 수(톰캣 스레드 수 수준)만큼 추측할 수 있다.
- 근거: `start()`는 `checkAttempts()`(= `limiter.blocked`) → `linkService.passwordMatches()`(BCrypt, 수십 ms) → 실패 시 `countFailure()`(= `limiter.fail`) 순서다. PR #37이 관리자 로그인에서 고친 것(`AttemptLimiter.take`로 비교 전에 시도를 소비)과 같은 경합이 링크 비밀번호에는 남아 있다. `limiter.blocked/fail`을 쓰는 곳은 이제 이 서비스뿐이다.
- 상태: 신규

### auth-5. 이메일 인증번호는 코드당 5회 제한뿐이라, 60초마다 새로 받으면 시도 총량에 상한이 없다
- 심각도: minor
- 위치: src/main/java/com/plink/ticket/service/EmailOtpService.java:51-63, 82-104
- 시나리오: 유출·전달된 데이터 내보내기 링크(`/api/x/{token}`, 행사 참가자 데이터)나 부스 매니저 초대 링크를 가진 사람이 "코드 보내기 → 5회 추측 → 60초 뒤 다시 보내기"를 반복한다. 6자리 코드이므로 분당 5회, 하루 7,200회를 시도할 수 있고, 하루 약 0.7%, 일주일이면 약 5% 확률로 메일함 소유 증명을 통과한다(데이터 링크는 그 뒤 CSV 전체를 내려받는다). 받는 사람에게 분당 1통씩 메일이 가는 것 외에는 막는 장치가 없다.
- 근거: `issue()`는 직전 코드가 60초 이내인지(`RESEND_INTERVAL`)만 보고 `consumeAll` 후 새 코드를 넣는다. 시도 횟수는 코드 행(`email_otp.attempts`)에 붙어 있어(`takeAttempt(otp.id, MAX_ATTEMPTS)`) 새 코드마다 0부터 다시 센다. (email, purpose)나 링크·클라이언트 단위의 누적 실패 상한이나 잠금이 없다. 호출처: `ExportService.sendCode/verify`(269, 279행), `BoothManagerPasskeyService.requestCode/verifyCode`.
- 상태: 신규

### auth-6. 비밀번호 변경의 "현재 비밀번호" 확인에 시도 제한이 없고, 값이 비면 500이 난다
- 심각도: minor
- 위치: src/main/java/com/plink/account/AdminAccountService.java:276-284, src/main/java/com/plink/controller/AuthController.java:70-83
- 시나리오: (1) 탈취된 관리자 세션 쿠키를 가진 사람이 `POST /api/auth/password`로 `currentPassword`를 무제한 추측한다. 맞히면 새 비밀번호를 정하고, 비밀번호 지문이 바뀌어 원래 주인의 다른 세션은 모두 `AdminSessionCheck`에서 끊기며 공격자 세션만 `refresh`로 유지된다(계정 영구 탈취). 로그인에는 `AttemptLimiter.take`가 걸려 있지만 이 경로에는 없다. (2) `currentPassword`를 빼고 보내면 `BCryptPasswordEncoder.matches(null, ...)`가 `IllegalArgumentException`을 던져 403 대신 500이 된다.
- 근거: `changePassword()`는 `encoder.matches(currentPassword, account.passwordHash)` 실패 시 403만 던지고 어떤 계수도 하지 않는다. null 검사도 없다.
- 상태: 신규

