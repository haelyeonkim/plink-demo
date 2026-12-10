# 기능 점검 (P2) — 실제 앱을 띄워 브라우저로 사용자 흐름 실행

진행: 시나리오 1 완료, 2 진행 중

## 체크리스트

- [x] 1. 관리자 로그인/로그아웃, 잘못된 비밀번호 — ✅ 통과 (틀린 비밀번호와 없는 계정이 같은 401 문구, 로그인 후 /links·/tickets·/admin·/admin/data/*·/links/contents·/links/requests·/admin/artworks 정상, 계정 메뉴 로그아웃 후 세션 null·콘솔 접근 시 로그인으로 이동, 같은 클라이언트 실패 누적 시 429 잠금)
- [ ] 2. 보호 링크 (생성·방문·패스키·만료/제한·목록·데이터 콘솔·CSV) — 진행 전
- [ ] 3. 작품 요청 (제출·인박스·상태 변경) — 진행 전
- [ ] 4. 행사 입장권 (세션·발급·OTP 수령·코드/QR·패스키·재바인딩 제한) — 진행 전
- [ ] 5. 게이트 (설정 링크/코드·입장·재입장·오프라인 동기화) — 진행 전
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

(아직 없음)
