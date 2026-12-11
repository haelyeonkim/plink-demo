# frontend 영역 리뷰

진행: 완료

### frontend-1. 게이트 단말이 서버 다운(5xx)을 '거부'로 띄우고 오프라인 큐에 넣지 않음
- 심각도: important
- 위치: frontend/apps/ticket/src/components/GateScanner.tsx:318-343, frontend/apps/ticket/src/ticket/api.ts:62-68
- 시나리오: 행사 중 stage 배포(run-stage.sh deploy)나 백엔드 재시작으로 백엔드가 수십 초 응답하지 못한다. 태블릿의 네트워크는 살아 있으므로 프런트 서버(vite preview 프록시, 외부 프록시)가 500/502/503을 돌려준다. 관람객이 정상 입장 QR을 비추면 화면에 빨간 '거부 · 요청을 처리하지 못했어요. 다시 시도해 주세요.'가 뜨고, 그 스캔은 큐에 남지 않아 나중에 서버와 맞춰지지도 않는다. 스태프는 정상 입장권 소지자를 돌려보내거나, 들여보내도 입장 기록이 영영 빠진다.
- 근거: `submit`의 catch는 `err instanceof TypeError`일 때만 큐에 넣는다(329-336행). 응답이 돌아온 5xx는 `read()`가 본문 JSON 파싱 실패 → `{}` → `new ApiError('요청을 처리하지 못했어요…', 500)`으로 바꾸므로 TypeError가 아니라 마지막 else 분기(337-342행, tone 'deny', headline '거부')로 간다. Vite 프록시는 백엔드 ECONNREFUSED 시 500을 쓴다(`proxy.on('error')` → `res.writeHead(500)`). `gateSync`는 같은 5xx에서 catch로 큐를 유지하므로(572행) 재전송 쪽은 문제없고, 문제는 새 스캔을 큐에 넣는 판단뿐이다. 5xx(특히 502/503/504, 본문에 `error`가 없는 응답)는 TypeError와 같이 "전송 실패"로 다뤄 큐에 넣어야 한다. BOOTH/giving 분기(322행)도 같은 이유로 '연결 안 됨' 대신 일반 거부 문구가 나온다.
- 상태: 수정됨 (#39)

### frontend-2. 콘솔에서 이벤트를 바꿔도 '발급 완료' 카드가 이전 이벤트의 입장권을 그대로 보여 줌
- 심각도: minor
- 위치: frontend/apps/ticket/src/components/TicketAdmin.tsx:312, 417-427, 1289-1293
- 시나리오: 이벤트 A의 '입장권 발급' 탭에서 한 장 발급 → 발급 완료 카드(IssueDone: 받는 사람, 입장권 번호, 링크, 링크 QR)가 뜬다. 상단 EventBar 메뉴로 이벤트 B를 고르면 `/tickets/admin/B?tab=issue`로 이동하는데, B의 헤더 아래에 A 입장권의 링크·QR이 '보냈어요' 카드로 그대로 남는다. 운영자가 이것을 B의 입장권 링크로 알고 복사·전달할 수 있고, '발급 현황에서 보기'를 누르면 B에서 그 ticketRef를 찾다 "그 입장권을 찾지 못했어요" 오류가 난다.
- 근거: TicketAdmin은 라우트 키 없이 `selected`만 바뀌어 같은 인스턴스가 재사용된다. 이벤트 전환 시 초기화 effect(417-427행)는 openTicket/summary/occupancy/gates/booths/adsPending/ticketPage만 비우고 `issued`(312행)는 비우지 않는다. EventBar의 이벤트 링크는 `?tab=${tab}`을 유지하므로(EventBar.tsx:51) issue 탭이 그대로 열리고, `issued?.from === 'issue'`(1292행)라 카드가 렌더된다. 같은 이유로 `gateSetup`, `couponSheet`, `grantGate`, `chosen` 등도 초기화되지 않지만 대부분 모달이라 노출 경로는 확인 못 함 — 최소한 `issued`는 `[selected]` 초기화에 넣어야 한다.
- 상태: 수정됨 (#39)

### frontend-3. QR을 띄운 상태에서 폴링 한 번만 실패해도 QR이 사라지고 '입장권을 열 수 없어요' 화면으로 바뀜
- 심각도: important
- 위치: frontend/apps/ticket/src/components/TicketPage.tsx:207-217, 531-541, 598-607, 969
- 시나리오: 관람객이 '입장하기'로 회전 QR을 연 채 줄을 선다. 행사장 혼잡으로 휴대폰 데이터가 잠깐 끊기거나(또는 서버가 잠깐 5xx), RotatingCode의 3초 폴링 `reload({ ifIdle: true })` 한 번이 실패한다. 그 즉시 페이지 전체가 "입장권을 열 수 없어요 · Failed to fetch(Load failed) · 메일로 받은 링크를 휴대폰에서 직접 열어 주세요"로 바뀌고 QR이 사라진다. RotatingCode가 언마운트되어 3초 폴링도 멈추므로, 네트워크가 돌아와도 사용자가 앱을 전환하거나 화면을 껐다 켜기(visibilitychange/focus) 전까지 오류 화면이 남는다. 게이트 앞에서 QR을 못 보여 주게 된다.
- 근거: `reload`의 catch는 초기 로드든 배경 폴링이든 구분 없이 `setLoadError(...)`(216행)를 한다. 렌더 순서는 `recovered` → `loadError`(531행) → `!ticket` → `locked` → `grant`(598행)라서 `loadError`가 있으면 `grant`가 살아 있어도 QR 화면 대신 오류 카드가 나온다. RotatingCode 주석(880행 부근 "The code is minted locally from the grant secret, so it keeps rotating even if the phone loses signal in the queue")과 게이트의 오프라인 큐 설계가 전제하는 "오프라인에서도 QR 표시"가 이 경로로 깨진다. 이미 `ticket`이 있는 상태의 배경 재조회 실패는 화면을 바꾸지 말고(기존 ticket/grant 유지), `loadError`는 첫 로드 실패(또는 404/410 같은 확정 실패)에만 써야 한다.
- 상태: 수정됨 (#39)

### frontend-4. 이벤트 전환 뒤 끝난 작업의 `loadSession(이전 이벤트)`가 새 이벤트 화면에 이전 이벤트의 요약·게이트·부스를 덮어씀
- 심각도: minor
- 위치: frontend/apps/ticket/src/components/TicketAdmin.tsx:386-407 (loadSession), 553·561·571·606 등 `await loadSession(selected!)` 26곳
- 시나리오: 이벤트 A에서 일괄 발급(수백 행, 수 초 소요)이나 '링크 다시 보내기'를 누르고, 응답 전에 EventBar로 이벤트 B로 이동한다. A의 요청이 끝나면 클로저에 잡힌 `selected`(=A)로 `loadSession(A)`가 호출되어 B의 진행 중 로드를 abort하고, A의 `tickets/summary`·`occupancy`·`gates`·`booths`·`ads/summary`를 B 화면 상태에 넣는다. B 콘솔의 개요 숫자·게이트 탭·부스 탭이 다음 30초 재조회나 MOVEMENT 전까지 A의 것으로 보인다. 게이트 액션은 `/api/admin/gates/{gateId}/token|release|DELETE`처럼 전역 gateId로 나가므로, 그 사이 B 화면에서 게이트를 '토큰 재발급/해제/삭제'하면 A 행사의 실제 단말이 끊긴다.
- 근거: PR #33은 schedule(`openEvent.current === id`)과 ADS 배지(`current` 플래그)에만 "열린 이벤트" 확인을 넣었고, `loadSession`은 "가장 최근 호출만 반영"(abort)일 뿐 그 호출이 지금 열린 이벤트 것인지는 보지 않는다. 이벤트 전환 effect(417-427행)가 abort한 뒤에 시작된 `loadSession(A)`는 막을 수 없다. `loadSession` 안에서 `openEvent.current !== id`이면 반영하지 않도록 해야 한다(또는 각 액션 끝의 재조회를 현재 selected로).
- 상태: 수정됨 (#39)

### frontend-5. qr.ts에 들어간 "거절한 코드는 본 것으로 치지 않음" 수정이 게이트 단말 자체 QR 루프에는 빠져 있음
- 심각도: minor
- 위치: frontend/apps/ticket/src/components/GateScanner.tsx:520-527 (vs frontend/apps/ticket/src/ticket/qr.ts:75-83)
- 시나리오: 입장 판정 직후 게이트는 3.5초(거부는 4.2초) 쉰다. 다음 관람객이 T+0.4초에 QR을 비추면 `lastCode`가 그 코드로 기록되지만 `submit`은 휴식 중이라 그냥 돌아간다. 3초 반복 창이 끝나는 T+3.4초에 다시 넘겨도 아직 휴식 중이라 또 버려지고 `lastCode`가 다시 찍혀, 실제 판독은 T+6.4초 무렵에야 된다. 휴식이 끝난 뒤 최대 약 3초씩 사람마다 대기가 늘어 붐비는 입구의 처리량이 떨어진다(부스 판독기에서 PR #33이 고친 것과 같은 현상).
- 근거: GateScanner는 `useQrReader`를 쓰지 않고 자체 루프를 가진다. 거기서는 `if (!repeat) { lastCode.current = {code, at: now}; void submitRef.current(code); }`로 submit이 코드를 받았는지와 무관하게 먼저 "본 것"으로 기록하고, `submit`(266-267행)은 `inFlight`/`restUntil`이면 아무 표시 없이 반환한다. qr.ts는 `onCode`가 true를 돌려준 경우에만 `last`를 갱신하도록 바뀌었으나 이 경로에는 적용되지 않았다.
- 상태: 수정됨 (#39)
