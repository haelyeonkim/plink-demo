# 기능 점검 (P2) — 실제 앱을 띄워 브라우저로 사용자 흐름 실행

진행: 시나리오 1–5 완료, 6 진행 중

## 체크리스트

- [x] 1. 관리자 로그인/로그아웃, 잘못된 비밀번호 — ✅ 통과 (틀린 비밀번호와 없는 계정이 같은 401 문구, 로그인 후 /links·/tickets·/admin·/admin/data/*·/links/contents·/links/requests·/admin/artworks 정상, 계정 메뉴 로그아웃 후 세션 null·콘솔 접근 시 로그인으로 이동, 같은 클라이언트 실패 누적 시 429 잠금)
- [x] 2. 보호 링크 (생성·방문·패스키·만료/제한·목록·데이터 콘솔·CSV) — ✅ 통과 (UI로 링크+수신자 2명 발급·메일 로그 확인, 모바일 방문자 가상 패스키로 수신 확정·재열람, 최대 열람 3회 도달 시 차단, 비밀번호 틀림 403 문구, 다른 기기 패스키 없음 안내, 수신자 비활성화·만료 후 열람/패스키 옵션 410 차단, 목록 상태 표시. 데이터 내보내기는 이벤트 데이터가 필요해 시나리오 7 뒤에 확인)
- [x] 3. 작품 요청 (제출·인박스·상태 변경) — ✅ 통과, 사소한 표시 문제 1건 (functional-1). 콘텐츠 작성→작품 선택 링크→수신자 2명 패스키 수신→홀딩·구매 의사→/links/requests에서 승인(다른 수신자 요청 자동 종료)·판매 확정·담당/메모·이력, 수신자 화면 15초 내 갱신, /admin/artworks 판매 완료 반영
- [x] 4. 행사 입장권 (세션·발급·코드/QR·패스키·재바인딩 제한) — ✅ 통과. UI로 이벤트 생성·단건 발급(SMTP 없으면 '직접 전달'로 기록, 메일 본문은 로그), 일괄 발급 API(잘못된 이메일 행만 실패)·CSV 미리보기, 휴대폰 가상 패스키로 등록→입장하기→QR(jsQR로 판독) 10초마다 교체, 새로고침 후 패스키 재확인, 다른 휴대폰은 잠김, 연락처 불일치 403, 연락처로 새 링크 2회 재발급(옛 링크 즉시 무효)·3회째 429 '재발급 가능 횟수를 모두 사용'. 참고: 입장권 수령은 이메일 OTP가 아니라 링크+패스키 방식이며 OTP는 부스 매니저에만 있다
- [x] 5. 게이트 (설정 링크/코드·입장·재입장·오프라인 동기화) — ✅ 통과, 문제 1건 (functional-2). 콘솔 게이트 탭에서 추가→설정 링크+6자리 코드로 태블릿 등록, Chromium 가짜 카메라(홀더 화면 QR을 y4m로 만든 영상)로 실제 스캔: 입장→홀더 화면 실시간 '장내'로 전환→퇴장→재입장(재입장 1회), 같은 코드 재스캔은 '이미 사용한 코드' 거부. /scan 요청을 끊으면 '오프라인 기록' 대기 1건→동기화로 입장 반영·큐 비움
- [ ] 6. 부스·쿠폰 (부스·매니저 초대/회수·단말 스캔·쿠폰 발급/사용/무효/복구) — 진행 전
- [ ] 7. 행사 콘솔 통계 탭 + /ws 실시간 갱신 — 진행 전
- [ ] 8. 공개 페이지 (linkmain, ticketmain, 가이드) 데스크톱/폰 — 진행 전

## 환경

- 기준 커밋: origin/main `bbe2886` (분리 worktree: `scratchpad/func-wt`)
- 빌드: `./mvnw -q -DskipTests package`, `cd frontend && PLINK_DIST=<scratchpad>/func/dist BACKEND_URL=http://localhost:18080 npm run build`
- 백엔드 (H2 메모리, 로그에서 `jdbc:h2:mem:plink` 확인):
  `cd <scratchpad>/func/run && java -jar app.jar --server.port=18080`
  (`run/.env`: `APP_BASE_URL=http://localhost:18091`, `PLINK_ADMIN_EMAIL=audit@example.com`, `PLINK_ADMIN_PASSWORD=<임시값>`, `TICKET_TOKEN_SECRET=<openssl rand -hex 32>`, DB_URL 없음)
- 프런트 (스테이지와 같은 방식, 링크 앱 preview가 /tickets도 서빙):
  `cd func-wt/frontend && BACKEND_URL=http://localhost:18080 PLINK_DIST=<scratchpad>/func/dist vite preview -c apps/link/vite.config.ts --host 127.0.0.1 --port 18091 --strictPort`
- 브라우저: Playwright Chromium (헤드리스), 패스키는 CDP 가상 인증기(ctap2/internal/resident/UV). 스크립트: `scratchpad/func/*.mjs`
- 메일: SMTP 미설정 → OTP·링크는 백엔드 로그에서 읽음

## 발견 사항

### functional-1. 수신자 작품 카드에서 비활성 '홀딩 요청' 버튼이 활성처럼 보임
- 심각도: minor
- 재현: 판매 완료된 작품을 담은 작품 링크를 새 수신자가 패스키로 연다 → 작품 카드의 버튼을 본다.
- 기대 / 실제: 누를 수 없는 버튼은 흐리게 보여야 한다. / `구매 의사 전달`(btn-primary)은 opacity 0.5로 흐려지지만 `홀딩 요청`(btn-secondary)은 `disabled`인데도 opacity 1로 활성 버튼과 똑같이 보여 눌러도 아무 반응이 없다. `.btn-secondary:disabled` 스타일이 없다. 같은 줄에서 `관심 있음`·`홀딩 요청`이 `구매 의사 전달`보다 12px 안쪽에서 시작해 정렬도 어긋난다 (스크린샷 `func/shots/s3c-sold-artwork-buttons.png`, `s3-buyer2-after-sale.png`).
- 관련 코드(추정): frontend/apps/link/src/components/ArtworkRequests.tsx:128-132, frontend/shared/src/base.css:111 (btn-primary만 :disabled 스타일)
- 상태: 신규

### functional-2. 오프라인으로 쌓인 입장 기록이 스캔 시각이 아니라 동기화 시각으로 저장됨
- 심각도: minor
- 재현: 게이트 태블릿에서 `/api/gates/*/scan`이 실패하도록 끊고 홀더 QR을 읽힌다 (큐에 `capturedAt: 15:43:22.872Z`) → 연결을 돌려 동기화 → `GET /api/admin/tickets/{id}/history`.
- 기대 / 실제: 입장 기록 시각(occurredAt, insideSince)이 태블릿이 읽은 시각이어야 한다. / `15:43:37.685Z`(동기화 시각)로 저장된다. 큐의 `capturedAt`은 정렬에만 쓰이고 `AdmissionService.move`는 `Instant.now()`를 쓴다. 정전이 길수록(최대 `offline-max-minutes` 120분) 입장 시각·시간대별 통계·재입장 유예(45분) 계산이 실제와 어긋난다.
- 관련 코드(추정): src/main/java/com/plink/ticket/service/OfflineSyncService.java:59-87, src/main/java/com/plink/ticket/service/AdmissionService.java:138
- 상태: 신규
