# onsite 영역 리뷰

진행: 완료 (important 2, minor 1)

### onsite-1. OCCUPANCY 방송이 관람객 소켓에도 가서 최근 입장 30건(티켓번호·좌석·게이트·결과)이 모든 관람객 폰에 노출
- 심각도: important
- 위치: src/main/java/com/plink/ticket/service/AdmissionService.java:90, src/main/java/com/plink/ticket/live/LiveSnapshots.java:96-101, src/main/java/com/plink/ticket/live/LiveEvents.java:140-146
- 시나리오: 관람객 A가 자기 티켓 화면(`/ws/tickets/{sessionId}/{token}`, TicketPage/Crowding)을 열어 둔 상태에서 게이트가 아무나 한 명을 스캔 → `AdmissionService`가 `live.publish(session.id, "OCCUPANCY", snapshots.occupancy(...))` 호출 → A의 소켓으로 `recent`(최근 30건의 `ticket_id, ticket_ref, seat, direction, gate_id, gate_label, method, result, reason, occurred_at`)가 그대로 전달됨. 같은 이벤트의 다른 관람객이 언제 어느 문으로 들어가고 나갔는지, 거부 사유까지 실시간으로 받는다. 자동 퇴장(`TicketMaintenance.java:123,141`)도 같은 경로.
- 근거: `publish()`는 `fanOut(sessionId, text, everyone())` — 세션에 join한 모든 소켓(콘솔 + `TicketSocketHandler`가 join한 관람객 소켓)에 보낸다. `publishForTicket`의 주석("the phone in the next queue ... never learns that seat B-12 just walked in")과 정면으로 어긋나며, MOVEMENT는 막아 놓고 OCCUPANCY의 `recent`로 같은 정보를 30건씩 흘린다. 관람객 프런트는 OCCUPANCY를 쓰지 않음(`TicketAdmin.tsx:505`에서만 사용) — 콘솔 전용 메시지이므로 콘솔 소켓(=`TICKET_KEY` 없는 소켓)에만 보내는 전용 fan-out이 필요.
- 상태: 확인됨 (LiveEvents.publish가 everyone()로 OCCUPANCY 전송, recent 30건 포함)

### onsite-2. 복원(restore)의 "대체됨" 판정이 issued_at만 봐서, 대체 쿠폰도 무효화된 뒤 둘 다 복원하면 1장짜리가 2장이 됨 (#36 수정 불완전)
- 심각도: important
- 위치: src/main/java/com/plink/ticket/repository/CouponRepository.java:254-260, src/main/java/com/plink/ticket/service/CouponService.java:777-782
- 시나리오 (a): 오퍼 X를 1장씩 일괄 발급 → 티켓 T에 쿠폰 A. 콘솔에서 A 무효화 → 재발급(일괄 top-up, quantity 1)이 VOID를 빼고 세므로 B 발급 → B도 무효화 → 콘솔 "무효" 필터에서 [A, B]를 골라 "미사용으로 되돌리기"(또는 A 먼저, 나중에 B). A 판정: 같은 오퍼의 r은 B뿐인데 B가 VOID라 조인에서 빠짐 → 대체 없음 → 복원. B 판정: r=A(방금 ISSUED), 그러나 `r.issued_at > c.voided_at` 에서 A.issued_at은 B.voided_at보다 이르므로 거짓 → 대체 없음 → 복원. 결과: T가 X를 2장 보유(오퍼 의도는 1장). 순서를 B→A로 하면 A가 걸러지므로 결과가 선택 순서(ids 순서)에 따라 달라진다. 부스 관리자/부스 단말의 `coupons/status`(ISSUED 허용)도 같은 경로.
- 시나리오 (b, 확인 필요 — Postgres 시간 의미): `voided_at = CURRENT_TIMESTAMP`, `issued_at DEFAULT CURRENT_TIMESTAMP` 모두 PG에서는 "트랜잭션 시작 시각". 일괄 발급 트랜잭션이 먼저 시작(requireOffer)하고 `lockAll`에서 대기하는 사이에 A 무효화가 시작·커밋되면, 발급은 `heldOf`에서 A가 VOID인 것을 보고 대체 B를 넣지만 B.issued_at < A.voided_at → 이후 A 복원이 통과해 2장. VOID 경로는 티켓 행을 잠그지 않으므로(CouponService.java:754) 두 트랜잭션은 서로 기다리지 않는다.
- 근거: `replacedSinceVoid`는 "무효화 이후에 발급된 살아 있는 쿠폰"만 대체로 본다. 대체본이 무효화된 뒤 원본이 먼저 살아나면, 대체본 입장에서는 원본이 '이전에 발급된' 쿠폰이라 대체로 인정되지 않는다. 의도("restoring the old one on top of that handed the holder two")를 지키려면 시간 비교가 아니라 "복원 후 보유 수가 같은 오퍼의 발급 시점 기준 수량을 넘는지"나, 대체 관계를 행에 기록(replaced_by)하는 방식이 필요. 또한 `restorable`의 상한 검사는 MAX_PER_TICKET(20)뿐이라 이 경우를 막지 못한다.
- 상태: 확인됨 (replacedSinceVoid가 r.status<>VOID만 셈)

### onsite-3. 등록 전 링크로 열어 둔 관람객 소켓이 등록(패스키 바인딩) 후에도 닫히지 않아, 등록자의 입·퇴장/쿠폰 이벤트를 계속 받음
- 심각도: minor
- 위치: src/main/java/com/plink/ticket/live/TicketSocketHandler.java:98-104, src/main/java/com/plink/ticket/service/TicketPasskeyService.java:315 (`attach` → `tickets.bind`)
- 시나리오: 초대자(또는 링크가 전달된 단톡방의 누군가)가 아직 등록되지 않은 입장권 링크를 열어 `/ws/tickets/{sessionId}/{token}` 소켓을 연다 → 미등록이므로 `VIEW_UNTIL_KEY` 없이 통과. 이후 실제 수령인이 패스키로 등록. 서버는 바인딩 때 기존 소켓을 닫지 않으므로, 먼저 열린 소켓이 등록자의 MOVEMENT(언제 어느 게이트로 입·퇴장)·PRESENCE·COUPON(어느 부스에서 무엇을 받았는지)을 연결이 살아 있는 동안 계속 수신한다. CROWDING 등이 주기적으로 흐르므로 프록시 idle 끊김에도 잘 걸리지 않는다.
- 근거: "A registered ticket's movements and coupons go only to the browser that answered its passkey" 규칙은 `afterConnectionEstablished`에서 한 번만 평가된다. `fanOut`은 `VIEW_UNTIL_KEY`가 있을 때만 만료를 보고, 없는 소켓은 무조건 보낸다. 소켓을 끊는 `dropTicket`은 복구/재발급의 `rotate()`(TicketService.java:357)에서만 호출되고, 최초 등록(`attach`)에는 없다. 등록 시 `live.dropTicket(ticket.id)`(커밋 후)를 호출하거나, fan-out 시 미등록 상태로 열린 소켓이 지금은 등록된 티켓을 보고 있으면 닫는 검사가 필요.
- 상태: 확인됨 (bind 경로에 live.dropTicket 없음)

