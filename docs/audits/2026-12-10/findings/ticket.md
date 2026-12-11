# ticket 영역 리뷰

진행: 완료 (7건: important 1, minor 6)

### ticket-1. 재발급(복구·콘솔 재발급)이 바인딩을 끊어도 이전 등록자의 얼굴 템플릿이 남아 그 얼굴로 계속 입장 가능
- 심각도: important
- 위치: src/main/java/com/plink/ticket/service/TicketService.java:348 (`rotate`), src/main/java/com/plink/ticket/repository/FaceRepository.java:120 (`forget`, 호출처 없음)
- 시나리오: 얼굴 입장이 켜진 이벤트. 전달·유출된 링크를 제3자 A가 먼저 등록(첫 패스키가 소유)하고 얼굴을 등록 → 원래 수신자 B가 `/recover`(받은 이메일 입력) 또는 데스크의 콘솔 재발급으로 링크를 회전 → B가 새 링크로 다시 등록해 티켓이 BOUND가 되는 순간, A의 얼굴 템플릿이 그대로 남아 있어 A가 게이트 카메라(`/api/gates/{id}/face` → `admitFace`)로 입장할 수 있음. B에게 보내는 메일은 "이전 기기의 패스키는 지금부터 사용할 수 없습니다"라고 하지만 얼굴 경로는 살아 있음.
- 근거: `rotate()`는 `tickets.unbind`, `presentations.revokeFor`, `rotateToken`, `live.dropTicket`만 하고 얼굴 동의·템플릿은 건드리지 않음. `FaceRepository.forget()`의 주석("a ticket that is no longer that person's: a face left behind would still walk the previous holder in")이 바로 이 경우를 위한 것이지만, 호출처는 양도 기능 삭제 커밋(3397339)과 함께 사라져 현재 0곳. `AdmissionService.move()`는 `ticket.bound()`/`revoked()`/세션만 보고 얼굴이 누가 등록했는지는 보지 않으며, `FaceService.identify`는 세션의 모든 템플릿과 1:N 매칭. 같은 사람이 기기만 바꾸는 경우라면 템플릿을 남기는 편이 편하겠지만, 회전은 "다른 사람이 등록해 버린 링크"를 되찾는 유일한 수단이기도 해서 지금은 그 경우를 막지 못함(최소한 콘솔 재발급, 또는 등록자가 바뀌는 재등록 시점에 `forget` 필요).
- 상태: 수정됨 (#42)

### ticket-2. 오프라인 재생이 캡처 시각이 아니라 동기화 시각으로 재입장 유예·입장 마감·일정을 판정해 정상 입장을 충돌로 버림
- 심각도: minor
- 위치: src/main/java/com/plink/ticket/service/OfflineSyncService.java:86, src/main/java/com/plink/ticket/service/AdmissionService.java:138 (`Instant now = Instant.now()`), :142, :215, :232
- 시나리오: 재입장 유예 30분. 10:00 온라인 게이트에서 퇴장 → 10:20 네트워크가 끊긴 게이트에서 재입장(큐에 `capturedAt` 10:20 저장, 단말은 통과시킴) → 10:40 연결 복구 후 sync → `move()`가 now=10:40 기준으로 `lastExitAt + 30분`을 넘었다고 "재입장 유효 시간이 지났어요"로 거부 → flagged 충돌로 기록되고 presence는 OUTSIDE로 남음(실제로는 장내). 같은 식으로 21:55 캡처·22:05 동기화면 `ScheduleService.refusal`의 "오늘 입장이 마감됐어요", 마지막 날 자정 넘어 동기화면 "종료된 이벤트예요"/다음 입장일 거부가 남. 이후 그 사람이 퇴장 게이트를 지나면 "장내 입장 기록이 없어요"로 또 거부됨.
- 근거: `PresentationService.verify(code, true)`는 코드 시각이 `offline-max-minutes`(기본 120분) 안이면 받아들이도록 일부러 열어 두었지만, 실제 판정인 `AdmissionService.move()`는 `capturedAt`이나 코드의 서명 시각을 전혀 받지 않고 `Instant.now()`와 DB `CURRENT_TIMESTAMP`로 일정·`gateOpensAt`·재입장 유예·`startsNewDay`·쿨다운을 계산함. `OfflineSyncService`는 `capturedAt`을 정렬에만 씀. 결과적으로 120분 창의 대부분이 시간 규칙에 걸리면 무조건 충돌이 되어 창을 둔 의미가 줄고, 적용된 경우에도 ledger `occurred_at`·`inside_since`가 동기화 시각으로 찍혀 AUTO_EXIT/날짜 마감 계산도 밀림. (서명된 코드 시각을 상한으로 쓰는 식의 판정 시각 전달이 필요)
- 상태: 수정됨 (#42)

### ticket-3. 구역별 혼잡도(byZone)가 게이트 ID만으로 ledger를 묶어, 삭제 후 같은 ID로 다시 만든 게이트에 다른 이벤트 기록이 섞임
- 심각도: minor
- 위치: src/main/java/com/plink/ticket/repository/AdmissionRepository.java:271-276 (`byZone` 첫 번째 SELECT)
- 시나리오: 이벤트 A에서 쓰던 게이트 `main-in`을 콘솔에서 삭제(`DELETE /api/admin/gates/main-in`) → 이벤트 B에서 같은 ID `main-in`으로 게이트 등록(`createGate`는 현재 존재 여부만 확인하므로 허용) → B의 `/occupancy`의 byZone, 그리고 관람객에게 푸시되는 `LiveSnapshots.crowding`에 A의 `main-in` ADMITTED·DENIED 행이 B 구역의 입장 수로 더해져 혼잡도가 부풀려짐. 이벤트 A를 통째로 지운 경우에도 ticket_id가 NULL인 DENIED 행은 cascade되지 않고 남아 똑같이 섞임.
- 근거: `FROM gate g LEFT JOIN admission_event e ON e.gate_id = g.id WHERE g.session_id = ?` — `e.session_id` 조건이 없음. `admission_event.gate_id`에는 FK가 없어 게이트 삭제 후에도 행이 남고, gate ID는 전역 PK라 삭제 뒤 재사용 가능. 같은 파일의 `byGate`는 `e.session_id = ?`로 거르므로 둘이 서로 다른 숫자를 보여 줌. (#35/#36에서 이 쿼리를 다시 썼지만 이 조건은 이전부터 빠져 있었음)
- 상태: 수정됨 (#42)

### ticket-4. 날짜 기준 시각(dayCloseHour)을 바꿀 때 기존 일정의 입장 시작·마감을 다시 검사하지 않아, 그날 입장이 통째로 막힐 수 있음
- 심각도: minor
- 위치: src/main/java/com/plink/ticket/service/SessionPolicyService.java:71-75, src/main/java/com/plink/ticket/schedule/ScheduleService.java:93 (검사는 saveDays에만 있음), :180-186
- 시나리오: dayCloseHour=4에서 어떤 날을 `opensAt 18:00, closesAt 02:00`으로 저장(검사 통과: 840 < 1320분) → 나중에 정책 화면에서 dayCloseHour를 0으로 변경 → `shifted(02:00,0)=120`, `shifted(18:00,0)=1080`이 되어 `refusal()`이 어떤 시각이든 "입장 시작 전" 또는 "오늘 입장이 마감됐어요"를 반환 → 그날 전원 입장 불가. 콘솔은 저장 성공으로 보이고 아무 경고가 없음. (반대로 05:00–23:00인 날을 0시→6시로 바꿔도 같은 현상)
- 근거: `ScheduleService.saveDays`는 `shifted(closes, dayCloseHour) <= shifted(opens, dayCloseHour)`를 거부하지만, `SessionPolicyService.update`는 `sessions.updateDayClose` 후 `schedule.syncStart`만 호출하고 기존 `event_day`의 시각 쌍을 새 기준 시각으로 다시 검사하지 않음. `refusal()`은 저장된 시각을 새 기준으로 `shifted`해 비교하므로 역전된 쌍이 그대로 전면 거부가 됨.
- 상태: 수정됨 (#42)

### ticket-5. 자동 퇴장·날짜 마감 작업이 presence → ticket 순으로 잠가, 같은 입장권의 게이트 스캔(ticket → presence)과 교착할 수 있음
- 심각도: minor
- 위치: src/main/java/com/plink/ticket/service/TicketMaintenance.java:129-135 (`closeEntry`), src/main/java/com/plink/ticket/service/AdmissionService.java:115/101 → :288 (`presence()`의 `admissions.lock`)
- 시나리오: dayCloseHour=0, dayCloseExit=true인 이벤트가 자정 무렵 끝나 사람들이 퇴장 게이트를 지나는 중에 `closeYesterday`(5분 주기)가 돈다. 작업 트랜잭션 T1이 `markOutsideIfSince`로 ticket_presence 행을 잠근 직후, 같은 입장권의 스캔 트랜잭션 T2가 `tickets.lockById`(ticket FOR UPDATE)를 잡고 `admissions.lock`(presence FOR UPDATE)에서 T1을 기다림. T1은 이어서 `admission_event` INSERT를 하는데, `admission_event.ticket_id REFERENCES ticket(id)`의 FK 검사가 ticket 행에 FOR KEY SHARE를 요구하고 이는 T2의 FOR UPDATE와 충돌 → PostgreSQL이 교착을 감지해 한쪽을 중단. 스캔 쪽이 지면 ResponseStatusException이 아닌 예외라 게이트에 500이 가고 거부 ledger도 안 남음. 작업 쪽이 지면 `transactions.execute`의 예외가 for 루프 밖으로 나가 그 회차의 나머지 마감 대상이 모두 다음 주기(5분 뒤)로 밀림. `closeStalePresence`(AUTO_EXIT)도 같은 `closeEntry`를 씀.
- 근거: #37에서 "Ticket before grant, the order every path takes"로 잠금 순서를 맞췄지만 유지보수 작업은 ticket 잠금 없이 presence를 먼저 갱신하고, ledger INSERT의 FK가 암묵적으로 ticket을 잠금. H2 테스트에서는 드러나지 않음. (작업에서도 `tickets.lockById`를 먼저 잡거나, 루프에서 행별 예외를 삼키는 처리가 필요) — PostgreSQL FK 잠금 동작에 근거한 추론으로, 실제 재현은 확인 필요.
- 상태: 수정됨 (#42)

### ticket-6. QR 경로의 쿨다운 'DUPLICATE'는 실제로 새로 연 코드로만 도달해, 이미 장내인 입장권의 두 번째 입장 시도가 '거부' 대신 '중복 스캔'으로 처리됨
- 심각도: minor
- 위치: src/main/java/com/plink/ticket/service/AdmissionService.java:153-161
- 시나리오: 입장 전용(IN) 게이트 G. 보유자가 G로 입장(ADMITTED) → 60초(기본 `reentry_cooldown_seconds`) 안에 같은 입장권으로 새 IN 코드를 열어(`/present` direction=IN은 장내여도 막지 않음, 입장 전에 열어 둔 다른 탭 등) 뒷사람이 G에서 스캔 → `repeatsState`=true, 같은 게이트·쿨다운 안이라 `DUPLICATE` 반환. 단말은 "중복 스캔"(repeat 톤)으로 보여 주고, ledger에는 DENIED가 아닌 DUPLICATE로 남아 `repeatedRefusals` 이상 징후에도 잡히지 않으며, 새 grant도 consume됨. 같은 상황에서 다른 게이트였다면 "이미 장내에 있는 입장권이에요"로 거부됐을 것.
- 근거: 주석은 이 분기를 "accidental second read"용이라고 하지만 QR은 grant가 첫 성공 스캔에서 `consume`되므로 같은 화면을 다시 읽으면 `verify`의 `grant.consumed()`에서 먼저 "이미 사용한 코드예요"로 거부됨. 즉 QR에서 이 분기에 들어오는 것은 항상 별도의 패스키/뷰어 인증으로 새로 연 grant이며, 이는 우연한 재판독이 아니라 공유가 의심되는 두 번째 제시임. 얼굴 경로(`requestedDirection == null`)에만 의미가 있는 완화가 QR의 `repeatsState` 경우에도 적용되고 있음.
- 상태: 수정됨 (#42)

### ticket-7. 양방향(BIDIRECTIONAL) 게이트의 얼굴 인식은 카메라 앞에 쿨다운 이상 머무르거나 다시 지나가기만 해도 입장↔퇴장을 뒤집음
- 심각도: minor
- 위치: src/main/java/com/plink/ticket/service/AdmissionService.java:114-118, :153-157, :270-285; frontend/apps/ticket/src/components/GateScanner.tsx:423-470 (2초마다 자동 판독)
- 시나리오: 얼굴 입장이 켜진 이벤트에서 출입구 태블릿을 BIDIRECTIONAL로 등록하고 얼굴 인식을 켬. 등록된 관람객이 입장(ADMITTED) 후 입구 근처에 60초(기본 쿨다운) 넘게 서 있거나, 장내에서 그 단말 앞을 다시 지나가면 단말이 2초 주기로 `/face`를 호출 → `admitFace`가 `requestedDirection=null`로 `move` → `resolveDirection`이 presence(INSIDE)로부터 OUT을 추론 → 실제로 나가지 않았는데 EXITED 기록. 다시 60초 뒤엔 IN으로 재입장 처리되어 재입장 횟수를 소모하고, 재입장 DISABLED/LIMITED이면 "재입장이 허용되지 않는…"으로 거부(이때 presence는 OUTSIDE로 남음) → 이후 진짜 퇴장 스캔이 "장내 입장 기록이 없어요"로 거부되고 혼잡도·재입장 집계가 틀어짐.
- 근거: QR은 보유자가 방향을 골라 코드를 여는 능동 제시라 "방향은 단말이 정한다"가 맞지만, 얼굴은 수동 판독이라 같은 규칙을 쓰면 '지나감=방향 전환'이 됨. 서버(`GateController.face`, `admitFace`)도 프론트도 BIDIRECTIONAL 게이트에서 얼굴 모드를 막지 않음. 쿨다운(같은 게이트·`reentryCooldownSeconds`)만이 방어선이며 0~3600초 설정값임. (얼굴은 단방향 게이트에서만 허용하거나, 얼굴 경로에서는 상태를 뒤집는 방향을 받지 않는 처리가 필요) — 운영에서 양방향+얼굴 조합을 실제로 쓰는지는 확인 필요.
- 상태: 수정됨 (#42)

