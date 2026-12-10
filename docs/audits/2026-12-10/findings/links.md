# links·data 영역 리뷰

진행: 완료 (important 2, minor 5)

### links-1. 수신자 새 요청이 처리 상태를 UNREAD로 되돌려도 work_version이 오르지 않아, 열려 있던 관리자 메모 저장이 UNREAD를 덮어쓴다 (#34 V65 회귀)
- 심각도: minor
- 위치: src/main/java/com/plink/service/ArtworkRequestService.java:346-349, src/main/java/com/plink/service/ArtworkRequestInbox.java:156-163
- 시나리오: 관리자가 요청 행(processing_state=DONE, work_version=3)의 처리 기록 대화상자를 연다 → 그 사이 수신자가 같은 요청에서 구매 의사(PURCHASE)를 보낸다 → `record()`가 `processing_state='UNREAD'`로 바꾸고 `version`만 올린다(work_version은 3 그대로) → 관리자가 저장하면 `workVersion=3`이 일치해 통과하고, 대화상자를 열 때 채워진 옛 값 `DONE`이 그대로 써진다 → 새 구매 의사가 '처리 완료'로 표시되어 '미확인' 필터에서 빠진다.
- 근거: #34 이전에는 updateWork가 `version`(수신자 동작마다 +1)과 비교했으므로 이 경우 409가 났다. V65 이후에는 `work_version`만 비교하는데, 수신자 동작이 staff 필드(processing_state)를 바꾸는 유일한 다른 경로인 `record()`의 `UPDATE artwork_request SET first_requested_at=..., requested_at=..., processing_state='UNREAD'`는 work_version을 올리지 않는다. 프런트는 `start()`에서 `setProcessingState(row.processingState)`로 열 때 값을 채우고 `{ workVersion: operation.row.workVersion, processingState, ... }`를 그대로 보낸다(frontend/apps/link/src/components/ArtworkRequests.tsx:261, 270). `record()`의 UPDATE에 `work_version=work_version+1`을 함께 넣으면 해결된다.
- 상태: 신규

### links-2. 링크 비밀번호 시도 제한이 아직 "확인 후 실패 기록" 방식이라 동시 요청으로 한도를 넘겨 추측할 수 있다
- 심각도: minor
- 위치: src/main/java/com/plink/service/PasskeyService.java:111-123, 135-147
- 시나리오: 비밀번호가 걸린 수신자 주소(코드)를 가진 사람이 `/api/links/s/{code}/passkey/options`에 서로 다른 비밀번호로 수백 건을 동시에 보낸다 → 모든 요청이 `limiter.blocked(...)`에서 실패 0회를 읽고 통과한 뒤 BCrypt 비교(수십 ms)를 거쳐서야 `countFailure`가 기록된다 → 코드당 10회/15분, 클라이언트당 50회 한도가 동시성만큼 무력화된다.
- 근거: `AttemptLimiter.take()`의 주석이 바로 이 문제("Checking blocked first and counting the failure after the comparison let parallel guesses all read the same count")를 설명하고 관리자 로그인(AdminAccountService:90)은 `take/refund`로 고쳤지만(cd8d7fe), 링크 경로는 여전히 `checkAttempts()`=`blocked()` → `passwordMatches()` → `countFailure()`=`fail()` 순서다. 코드도 24자 비밀값이라 실제 위험은 주소를 이미 받은 사람(전달받은 제3자 등)으로 한정된다.
- 상태: 중복 → auth-4, 수정됨 (#40)

### links-3. '가린 정보'(MASKED) 내보내기의 활동 로그·오류 CSV에 휴대폰 번호가 원본 그대로 나간다
- 심각도: important
- 위치: src/main/java/com/plink/activity/ExportDatasets.java:333-345, 360-368 (원인 데이터: src/main/java/com/plink/ticket/service/TicketService.java:180-182, src/main/java/com/plink/ticket/service/HttpMessageSender.java:73-76)
- 시나리오: 휴대폰 번호를 넣어 입장권을 발급한 이벤트에서, 콘솔이 외부 주최 측에 개인정보 수준 "가린 정보"로 `ACTIVITY`(전체 활동 로그) 데이터셋을 담아 내보낸다 → `ticket.issued`/`invite.issued` 행의 `detail` JSON에 `"phone":"01012345678"`이, (세션이 붙은) `sms.send` 행의 `summary`와 `detail.to`에 번호가 그대로 들어간 CSV가 만들어져 다운로드된다.
- 근거: `Csv.add()`는 MASKED일 때 pii 열과 `detail`/`summary`/`body`에 `mask(key, value)`를 적용하지만, `mask()`는 key가 `ip`/`phone`인 경우 외에는 `EMAIL` 정규식으로 이메일만 바꾼다. `detail`·`summary`는 key가 phone이 아니므로 그 안의 전화번호는 손대지 않는다. 같은 화면(DataExportNew.tsx:21)은 MASKED를 "입장권 번호만, 이메일은 … 가려요"라고 설명하고, TICKETS 데이터셋의 `phone` 열은 pii로 가려지므로 활동 로그 쪽만 새는 셈이다. 자유 텍스트에서도 전화번호 패턴(예: `01[016-9]-?\d{3,4}-?\d{4}`)을 가리거나, 활동 로그에 처음부터 가린 번호만 남겨야 한다(HttpMessageSender 주석 "logs carry only enough to trace a delivery"와도 어긋남).
- 상태: 신규

### links-4. 웹페이지 가져오기에서 JSON-LD·Artlogic 이미지 주소가 상대/프로토콜 상대 경로면 가져오기 전체가 400으로 실패한다
- 심각도: minor
- 위치: src/main/java/com/plink/service/ContentImportService.java:361, 394, 498-502 → src/main/java/com/plink/service/ContentImageService.java:104-116
- 시나리오: 작품 페이지의 JSON-LD가 `"image": "//cdn.gallery.com/w1.jpg"` 또는 `"image": "/media/w1.jpg"`처럼 적혀 있다(둘 다 흔하고 schema.org상 유효) → `fromHtml()`은 작품을 정상 추출하지만 이미지 문자열을 그대로 둔다 → `saveImport()` → `create()` → `images.sync()` → `imageIds()`가 `^https?://`도 업로드 접두사도 아닌 값이라 "이미지 주소는 HTTP(S) URL 또는 업로드한 이미지여야 합니다." 400을 던져 작품 수십 점짜리 가져오기 전체가 실패한다.
- 근거: DOM 카드 경로(`readCards`)는 `image.absUrl(...)`로 절대 주소를 만들지만, `readJsonLd`의 `image(map.get("image"))`와 `readArtlogic`의 `text(row.get("img_url_medium"))`는 문자열을 그대로 넣는다. `ArtworkFields.fitted()`도 image는 건드리지 않는다. 가져온 이미지 주소를 `URI.create(baseUrl).resolve(...)`로 절대화하고, 그래도 http(s)가 아니면 그 작품의 이미지만 비우는 편이 맞다.
- 상태: 신규

### links-5. 익명 브라우저 로그에 NUL 문자 하나를 넣으면 PostgreSQL에서 활동 로그 배치(최대 500행)가 통째로 버려진다
- 심각도: important
- 위치: src/main/java/com/plink/activity/ClientLogController.java:29-50, src/main/java/com/plink/activity/ActivityLog.java:160-190
- 시나리오: 로그인 없이(CSRF 예외, permitAll) `POST /api/log/client`에 `{"kind":"error","message":"x\u0000y"}`를 보낸다 → `summary`(와 `row.path`)에 U+0000이 그대로 담겨 큐에 들어간다 → 1초마다 도는 `flush()`가 그 순간 쌓인 다른 행(관리자 로그인, 입장, 메일·문자 발송, `ticket.page` 등)과 함께 한 번의 `batchUpdate`로 INSERT한다 → PostgreSQL은 text/varchar에 0x00을 받지 않으므로(`invalid byte sequence for encoding "UTF8": 0x00`) 그 배치가 실패하고, `catch`는 "Could not write N activity rows"만 남기고 행을 버린다. IP당 분당 120건 제한 안에서 초당 2건만 보내도 거의 모든 활동 로그가 지속적으로 사라진다.
- 근거: `ClientLogController.text()`는 길이만 자르고 제어 문자를 거르지 않으며, `ActivityLog.write()`도 `cut()`만 한다. 확장 쿼리 프로토콜에서 Sync까지가 하나의 암묵 트랜잭션이라 autocommit 배치의 한 행 실패가 배치 전체를 되돌린다(정확한 롤백 범위는 PgJDBC 설정에 따라 확인 필요, 최소한 해당 행과 그 뒤 행은 유실). 데이터 콘솔의 `opened`, `mailSent/Failed`, `smsSent/Failed`와 감사 기록이 모두 activity_log에서 나오므로 통계·감사 무결성이 깨진다. H2 테스트에서는 재현되지 않는다. `cut()`(또는 `fill()`)에서 `\u0000`을 제거하고, 배치 실패 시 행 단위로 재시도하는 것이 안전하다.
- 상태: 확인됨 (ActivityLog.write 단일 batchUpdate, NUL 제거 없음)

### links-6. 수신자 안내 메일의 만료 시각이 서버 JVM 시간대(UTC)의 `Timestamp.toString()`으로 찍힌다
- 심각도: minor
- 위치: src/main/java/com/plink/service/LinkService.java:185-187
- 시나리오: 운영자가 만료를 "2026-05-01 18:00"(한국 시간)으로 정한 링크의 수신자를 발급하며 메일 발송 → 본문에 `만료: 2026-05-01 09:00:00.0`처럼 9시간 이른 시각이 시간대 표기 없이 찍힌다(서버가 UTC로 도는 경우). 수신자는 실제보다 9시간 먼저 만료된다고 읽는다.
- 근거: `body.append("\n만료: ").append(link.getExpiresAt())` — `java.sql.Timestamp.toString()`은 JVM 기본 시간대로 포맷한다. 같은 파일 묶음의 LinkController.deadline() 주석이 "the server's, which runs on UTC"라고 명시하고, 앱 어디에서도 `TimeZone.setDefault`/`-Duser.timezone`을 설정하지 않는다(application.yml, scripts/run-stage.sh 확인). 데이터 내보내기 메일(ExportService.send)은 이미 `DateTimeFormatter...withZone(DataQueryService.ZONE)`로 한국 시간을 쓰므로 같은 방식으로 맞추면 된다. (스테이지 JVM 시간대 자체는 확인 필요)
- 상태: 신규

### links-7. 데이터 개요에 기간을 걸면 깔때기의 '발급·등록'은 발급 시각 기준, '열어 봄·입장'은 발생 시각 기준이라 '행사 당일'에 발급 0 → 입장 수백 같은 숫자가 나온다
- 심각도: minor
- 위치: src/main/java/com/plink/activity/DataQueryService.java:84-94 (프런트: frontend/apps/link/src/components/data/DataOverview.tsx:80-83, 115-122)
- 시나리오: 입장권을 행사 일주일 전에 모두 발급·등록한 이벤트에서 데이터 개요의 기간을 '행사 당일'(eventDay)로 고른다 → `issued`/`invited`/`bound`는 `ticket.created_at`이 당일인 것만 세어 0, `opened`는 당일 `ticket.page` 로그, `admittedPeople`은 당일 입장 기록이라 수백 → 깔때기가 "발급 0 · 등록 0 · 입장 500"으로 보이고 미등록 `issued - bound`도 0이 된다. 반대로 '최근 7일'에서는 기간 안에 발급됐지만 기간 뒤에 등록한 표도 `bound_at IS NOT NULL`로 등록에 잡힌다. 같은 숫자가 요약 CSV(`요약_핵심숫자.csv`)로도 나간다.
- 근거: `String tickets = range.where("session_id", "created_at", args)` 하나로 issued/invited/bound를 모두 거르고, bound는 `bound_at`을 기간으로 거르지 않는다. 반면 `opened`는 `occurred_at`, 입장은 `admission_event.occurred_at` 기준이다. 기간이 있으면 등록은 `bound_at`(또는 `first_bound_at`) 기준으로 세거나, 깔때기에 쓰는 발급·등록은 기간과 무관한 이벤트 전체 값으로 두는 등 기준을 맞춰야 한다.
- 상태: 신규

---
검토 메모 (지적 아님)
- V64–V67을 실데이터 PostgreSQL 기준으로 확인했다. V64(VARCHAR→TEXT, 재작성 없음), V65(상수 DEFAULT를 둔 NOT NULL 추가, PG11+에서 메타데이터만 바뀜), V66(NULL 허용 열 2개 추가 + `idx_admission_ticket`을 타는 상관 서브쿼리 백필), V67(NULL 허용 열 + 새 테이블)에는 기존 행 때문에 실패할 NOT NULL·UNIQUE 조건이 없다. H2/PG 문법 차이도 없다. 335477f..bbe2886 범위에서 이미 적용된 V1–V63 파일(Java 마이그레이션 포함)은 바뀌지 않아 체크섬 불일치 위험도 없다.
- #34의 콘텐츠 권한(수신자 기준 grant), 링크 수정 전체 검증 + 단일 트랜잭션, 회수된 주소 bind 차단, viewer_name 자르기, URL 지문, mm→cm, #35의 메일/문자 분리 집계, 범위 시작 시점 체류 인원 시드, max_downloads 읽기 수정은 의도대로 동작한다. 남은 회귀는 links-1 하나다.
