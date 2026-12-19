# 스테이지 브라우저 점검 결과

`node e2e/report.mjs`로 `e2e/results/*.json`에서 생성한 표예요. 직접 고치지 마세요.

## 흐름별 요약

| 흐름 | 내용 | 결과 | 단계 | 문제 | 마지막 실행 |
|---|---|---|---|---|---|
| F00 | 테스트 계정 로그인과 권한 | ✅ 통과 | 6/6 | 0 | 2026-12-19 06:09 UTC |
| F01 | 계정 만들기와 권한 매트릭스 | ✅ 통과 | 28/28 | 0 | 2026-12-19 06:09 UTC |
| F02 | 로그인 실패, 잠금, 로그아웃 | ❌ 실패 | 0/1 | 0 | 2026-12-19 06:13 UTC |
| F03 | 공개 페이지 둘러보기(데스크톱과 휴대폰) | ✅ 통과 | 40/40 | 0 | 2026-12-19 06:09 UTC |
| F04 | 콘텐츠 링크: 발급→메일→패스키→열람→기록 | ❌ 실패 | 4/5 | 0 | 2026-12-19 06:13 UTC |
| F05 | 링크: 다른 기기 차단과 기존 패스키 | ✅ 통과 | 8/8 | 0 | 2026-12-19 06:09 UTC |
| F06 | 링크 한도·만료·비활성화 | ❌ 실패 | 10/11 | 0 | 2026-12-19 06:13 UTC |
| F07 | 비밀번호 보호 링크 | ✅ 통과 | 11/11 | 0 | 2026-12-19 06:09 UTC |
| F08 | 외부 URL 링크, 붙여넣기·CSV 일괄 발급 | ❌ 실패 | 0/1 | 0 | 2026-12-19 06:13 UTC |
| F09 | 작품 선택 링크→작품 요청→인박스 | ❌ 실패 | 0/1 | 0 | 2026-12-19 06:13 UTC |
| F10 | PDF·URL 콘텐츠 가져오기 | ✅ 통과 | 21/21 | 0 | 2026-12-19 06:09 UTC |
| F11 | 링크 소유권 격리와 권한 | ✅ 통과 | 17/17 | 0 | 2026-12-19 06:09 UTC |
| F12 | 초대장 만들기 → 초대 메일 → 게스트 패스키 → RSVP | ❌ 실패 | 31/32 | 0 | 2026-12-19 06:13 UTC |
| F13 | 선착순 정원 → 대기열 → 자리가 나면 승격 메일 | ✅ 통과 | 27/27 | 0 | 2026-12-19 06:14 UTC |
| F14 | 초대장 변경 알림과 응답 마감 | ❌ 실패 | 4/5 | 0 | 2026-12-19 06:14 UTC |
| F15 | 게스트 비활성화·삭제, 자료(보호 링크) 연동, 명단 일괄 추가 | ✅ 통과 | 24/24 | 0 | 2026-12-19 06:14 UTC |
| F16 | 초대장 → 확정 게스트 입장권 → 등록 → 게이트, 불참하면 무효 | ✅ 통과 | 28/28 | 0 | 2026-12-19 06:14 UTC |
| F17 | 초대장 격리와 권한 | ✅ 통과 | 25/25 | 0 | 2026-12-19 06:14 UTC |
| F18 | 입장권 기본: 발급→메일→등록→게이트→입장·재스캔·퇴장·재입장→통계 | ✅ 통과 | 32/32 | 0 | 2026-12-19 06:13 UTC |
| F19 | 다른 기기·잠금 화면·복구 한도·동시 등록 | ✅ 통과 | 17/17 | 0 | 2026-12-19 06:14 UTC |
| F20 | 비활성화된 입장권과 게이트 | ✅ 통과 | 13/13 | 0 | 2026-12-19 06:15 UTC |
| F21 | 게이트 방향·정책 음성 매트릭스 | ✅ 통과 | 23/23 | 0 | 2026-12-19 06:12 UTC |
| F22 | 여러 날 일정과 입장권 종류 | ❌ 실패 | 2/3 | 0 | 2026-12-19 06:12 UTC |
| F23 | 게이트 오프라인 큐→재동기화→충돌 | ✅ 통과 | 9/9 | 0 | 2026-12-19 06:14 UTC |
| F24 | 게이트 단말 관리 | ❌ 실패 | 12/13 | 0 | 2026-12-19 06:14 UTC |
| F25 | QR 위조·시간·한도 음성 | ✅ 통과 | 17/17 | 0 | 2026-12-19 06:16 UTC |
| F26 | 위치 바인딩(geo ENFORCE) | ✅ 통과 | 11/11 | 0 | 2026-12-19 06:16 UTC |
| F27 | 모바일 정책과 인앱 브라우저 | ✅ 통과 | 7/7 | 0 | 2026-12-19 06:17 UTC |
| F28 | 일괄 발급·다시 보내기·링크 보기·삭제·발급 항목 | ✅ 통과 | 14/14 | 0 | 2026-12-19 06:17 UTC |
| F29 | 입장료와 매출 | ✅ 통과 | 12/12 | 0 | 2026-12-19 06:17 UTC |
| F30 | 이벤트 소유권 격리(현재 동작 기록) | ✅ 통과 | 10/10 | 0 | 2026-12-19 06:17 UTC |
| F31 | 부스 관리자: 초대→OTP→패스키→쿠폰→사용→해지 | ❌ 실패 | 24/26 | 0 | 2026-12-19 06:15 UTC |
| F32 | 부스 단말과 입장 시 자동 지급 | ⚠️ 경고 | 15/15 | 1 | 2026-12-19 06:16 UTC |
| F33 | 콘솔 쿠폰 발급 규칙 | ✅ 통과 | 16/16 | 0 | 2026-12-19 06:16 UTC |
| F34 | 보유자 일행 초대 | ✅ 통과 | 14/14 | 0 | 2026-12-19 06:16 UTC |
| F35 | 혼잡도 | ✅ 통과 | 9/9 | 0 | 2026-12-19 06:17 UTC |
| F36 | 장내 채팅과 운영 | ✅ 통과 | 18/18 | 0 | 2026-12-19 06:18 UTC |
| F37 | 알림판·부스 글 승인·행사장 탭 | ❌ 실패 | 9/10 | 0 | 2026-12-19 06:18 UTC |
| F38 | 얼굴 입장(실패 경로만) | ⚠️ 경고 | 11/11 | 4 | 2026-12-19 06:19 UTC |
| F39 | 관리자 데이터: 개요 → 로그 → 저장한 보기 → 내보내기 → /x/ → 닫기 | ❌ 실패 | 2/3 | 0 | 2026-12-19 06:13 UTC |
| F40 | 비밀번호 변경·리셋 (API만 있음) | ✅ 통과 | 16/16 | 0 | 2026-12-19 06:13 UTC |

## 단계별 결과

### F00 테스트 계정 로그인과 권한 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| org-login | org 계정 로그인 | ✅ |  |
| org-perm | org 권한 (links=true, tickets=true, owner=false) | ✅ |  |
| linkonly-login | linkonly 계정 로그인 | ✅ |  |
| linkonly-perm | linkonly 권한 (links=true, tickets=false, owner=false) | ✅ |  |
| owner-login | owner 계정 로그인 | ✅ |  |
| owner-perm | owner 권한 (links=true, tickets=true, owner=true) | ✅ |  |

### F01 계정 만들기와 권한 매트릭스 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| owner-login | owner 로그인 후 /admin 진입 (ACC-20) | ✅ |  |
| list | 계정 목록에 본인 행 "· 나"와 소유자 표시 (ACC-21) | ✅ |  |
| self-disabled | 본인 행의 권한 체크박스와 삭제 버튼은 disabled (ACC-23, ACC-25) | ✅ |  |
| self-api-409 | (−) owner 자신의 권한 변경·삭제 API는 409 | ✅ |  |
| create | 계정 만들기 폼으로 새 계정 생성, 안내 문구와 목록 행 (ACC-22) | ✅ | {"id":14,"slug":"taijun-f01-12190609098o-new"} |
| create-dup | (−) 같은 이메일(대문자)로 다시 만들면 409 "이미 등록된 이메일이에요." | ✅ |  |
| create-short | (−) 10자 미만 비밀번호는 400 | ✅ |  |
| create-longname | (−) 이름 101자는 5xx 없이 400으로 거절 | ✅ |  |
| new-login | 새 계정이 임시 비밀번호로 로그인 → /links (ACC-01) | ✅ |  |
| last-login | 목록에 "최근 로그인" 날짜가 생긴다 (ACC-21) | ✅ |  |
| toggle-off | 입장권 체크 해제 → 바로 저장되고 안내 문구 (ACC-23) | ✅ |  |
| follow-off | 새 계정의 열린 세션이 다시 로그인 없이 canTickets=false로 바뀐다 (ACC-07) | ✅ |  |
| links-open | /links는 열린다 (링크 관리) | ✅ |  |
| menu-no-tickets | 계정 메뉴에 "입장권으로 이동"과 "계정 관리"가 없다 (ACC-10) | ✅ |  |
| tickets-denied | (−) /tickets는 "권한이 없어요"와 로그인 계정 표시 (ACC-06) | ✅ |  |
| admin-denied | (−) /admin, /admin/data는 "권한이 없어요" | ✅ |  |
| api-403 | (−) API: /api/admin/sessions, /api/accounts, /api/admin/data/overview → 403 | ✅ |  |
| toggle-on | owner가 입장권을 다시 켠다 | ✅ |  |
| follow-on | 새 계정은 다시 로그인하지 않고 /tickets 이벤트 목록이 열린다 (ACC-07, TIX-01) | ✅ |  |
| menu-cross | 링크 화면 계정 메뉴에 "입장권으로 이동"이 생긴다 (ACC-10) | ✅ |  |
| slug-bad | (−) slug 규칙: 예약어·형식·중복은 거절 (ACC-24) | ✅ |  |
| slug-ui | slug 칩 → 입력 → Enter로 저장, 안내 문구와 새 주소 (ACC-24) | ✅ |  |
| slug-esc | slug 편집은 Esc로 취소된다 | ✅ |  |
| delete-cancel | 삭제 확인창을 Esc로 닫으면 계정이 남는다 (ACC-25) | ✅ |  |
| delete | 영구 삭제 → 안내 문구, 목록에서 사라짐 (ACC-25) | ✅ |  |
| deleted-session | (−) 삭제된 계정의 세션은 다음 요청에서 끊기고 콘솔은 로그인 화면으로 간다 (ACC-07) | ✅ |  |
| deleted-login | (−) 삭제된 계정으로는 로그인되지 않는다 (401 같은 문구) | ✅ |  |
| owner-intact | owner 자신의 권한은 그대로 (자기 보호 확인) | ✅ |  |

### F02 로그인 실패, 잠금, 로그아웃 — ❌ 실패

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | owner가 1회용 계정을 만든다 (링크 권한만) | ❌ | unexpected throwaway address taijun+f02-1219061317dg-lock@localhost.localdomain |

### F03 공개 페이지 둘러보기(데스크톱과 휴대폰) — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| root-302 | `/`는 302로 /ticketmain, 쿼리는 그대로 (FRONT-01) | ✅ |  |
| og-head | /ticketmain, /linkmain HTML에 title·description·og 태그 (FRONT-02) | ✅ |  |
| noindex | X-Robots-Tag: 공개 4쪽에는 없고 콘솔·로그인·API·/x/에는 noindex (FRONT-02) | ✅ |  |
| d-page-ticketmain | [desktop] /ticketmain: 탭 제목, 브랜드, 로고, Footer, 가로 넘침 0, 오류 0 (ACC-10~12) | ✅ |  |
| d-page-linkmain | [desktop] /linkmain: 탭 제목, 브랜드, 로고, Footer, 가로 넘침 0, 오류 0 (ACC-10~12) | ✅ |  |
| d-page-linkguide | [desktop] /linkguide: 탭 제목, 브랜드, 로고, Footer, 가로 넘침 0, 오류 0 (ACC-10~12) | ✅ |  |
| d-page-ticketguide | [desktop] /ticketguide: 탭 제목, 브랜드, 로고, Footer, 가로 넘침 0, 오류 0 (ACC-10~12) | ✅ |  |
| d-page-login | [desktop] /login: 탭 제목, 브랜드, 로고, Footer, 가로 넘침 0, 오류 0 (ACC-10~12) | ✅ |  |
| d-page-links-login | [desktop] /links/login: 탭 제목, 브랜드, 로고, Footer, 가로 넘침 0, 오류 0 (ACC-10~12) | ✅ |  |
| d-page-tickets-login | [desktop] /tickets/login: 탭 제목, 브랜드, 로고, Footer, 가로 넘침 0, 오류 0 (ACC-10~12) | ✅ |  |
| d-guest-menu | [desktop] 로그인 전 메뉴는 가이드만, "로그인" 링크는 브랜드 로그인으로 (ACC-10) | ✅ |  |
| d-ticketmain | [desktop] /ticketmain: 제목, 기능 둘러보기 스크롤, 기능 탭, FAQ (FRONT-03) | ✅ |  |
| d-ticketmain-start | [desktop] /ticketmain "시작하기" → /tickets/login?next=%2Ftickets (FRONT-07) | ✅ |  |
| d-linkmain | [desktop] /linkmain: 제목, 기능 둘러보기 없음, FAQ 3개, 시작하기 → /links/login (FRONT-04, FRONT-07) | ✅ |  |
| d-home-link | [desktop] 로그인 화면 "홈으로 돌아가기": /links/login → /linkmain, /login → /ticketmain (FRONT-07) | ✅ |  |
| d-walk-link | [desktop] /linkguide Walkthrough 4단계 → 잠김 → 처음부터 다시 (FRONT-05, FRONT-06) | ✅ |  |
| d-walk-ticket | [desktop] /ticketguide Walkthrough 4단계 → 잠김 → 처음부터 다시 (FRONT-05, FRONT-06) | ✅ |  |
| d-hash | [desktop] /ticketmain#guide → /ticketguide, #trust → 해시 없는 주소로 바꾸고 그 섹션으로 스크롤 (FRONT-03) | ✅ |  |
| d-standalone | [desktop] /x/<임의>, /s/<임의>는 로고만 있는 헤더, 메뉴·Footer 없음 (FRONT-08, DATA-09) | ✅ |  |
| d-unknown | [desktop] (−) 모르는 경로 /no-such-page 는 404 안내를 보여 줘야 한다 (FRONT-09) | ✅ |  |
| d-privacy | [desktop] (−) /privacy 에 개인정보처리방침이 열려야 한다 (FRONT-09) | ✅ |  |
| m-page-ticketmain | [mobile] /ticketmain: 탭 제목, 브랜드, 로고, Footer, 가로 넘침 0, 오류 0 (ACC-10~12) | ✅ |  |
| m-page-linkmain | [mobile] /linkmain: 탭 제목, 브랜드, 로고, Footer, 가로 넘침 0, 오류 0 (ACC-10~12) | ✅ |  |
| m-page-linkguide | [mobile] /linkguide: 탭 제목, 브랜드, 로고, Footer, 가로 넘침 0, 오류 0 (ACC-10~12) | ✅ |  |
| m-page-ticketguide | [mobile] /ticketguide: 탭 제목, 브랜드, 로고, Footer, 가로 넘침 0, 오류 0 (ACC-10~12) | ✅ |  |
| m-page-login | [mobile] /login: 탭 제목, 브랜드, 로고, Footer, 가로 넘침 0, 오류 0 (ACC-10~12) | ✅ |  |
| m-page-links-login | [mobile] /links/login: 탭 제목, 브랜드, 로고, Footer, 가로 넘침 0, 오류 0 (ACC-10~12) | ✅ |  |
| m-page-tickets-login | [mobile] /tickets/login: 탭 제목, 브랜드, 로고, Footer, 가로 넘침 0, 오류 0 (ACC-10~12) | ✅ |  |
| m-guest-menu | [mobile] 로그인 전 메뉴는 가이드만, "로그인" 링크는 브랜드 로그인으로 (ACC-10) | ✅ |  |
| m-ticketmain | [mobile] /ticketmain: 제목, 기능 둘러보기 스크롤, 기능 탭, FAQ (FRONT-03) | ✅ |  |
| m-ticketmain-start | [mobile] /ticketmain "시작하기" → /tickets/login?next=%2Ftickets (FRONT-07) | ✅ |  |
| m-linkmain | [mobile] /linkmain: 제목, 기능 둘러보기 없음, FAQ 3개, 시작하기 → /links/login (FRONT-04, FRONT-07) | ✅ |  |
| m-home-link | [mobile] 로그인 화면 "홈으로 돌아가기": /links/login → /linkmain, /login → /ticketmain (FRONT-07) | ✅ |  |
| m-walk-link | [mobile] /linkguide Walkthrough 4단계 → 잠김 → 처음부터 다시 (FRONT-05, FRONT-06) | ✅ |  |
| m-walk-ticket | [mobile] /ticketguide Walkthrough 4단계 → 잠김 → 처음부터 다시 (FRONT-05, FRONT-06) | ✅ |  |
| m-hash | [mobile] /ticketmain#guide → /ticketguide, #trust → 해시 없는 주소로 바꾸고 그 섹션으로 스크롤 (FRONT-03) | ✅ |  |
| m-standalone | [mobile] /x/<임의>, /s/<임의>는 로고만 있는 헤더, 메뉴·Footer 없음 (FRONT-08, DATA-09) | ✅ |  |
| m-unknown | [mobile] (−) 모르는 경로 /no-such-page 는 404 안내를 보여 줘야 한다 (FRONT-09) | ✅ |  |
| m-privacy | [mobile] (−) /privacy 에 개인정보처리방침이 열려야 한다 (FRONT-09) | ✅ |  |
| legacy | 옛 주소들이 새 주소로 바뀐다 (로그아웃 상태라 next로 확인) (FRONT-10) | ✅ |  |

### F04 콘텐츠 링크: 발급→메일→패스키→열람→기록 — ❌ 실패

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| cont02-sources | 새 콘텐츠: 시작 방법 3가지(직접 작성·웹페이지·PDF) | ✅ |  |
| cont05-upload | 작품 이미지 업로드(PNG) → 비공개 이미지 주소 | ✅ |  |
| cont03-save | 직접 작성 콘텐츠 저장 → 편집 주소로 이동 | ✅ | {"contentId":13} |
| cont01-list | 콘텐츠 목록에 직접 작성·연결된 링크 0개로 보임 | ✅ |  |
| link03-create | 링크 추가: 여기서 만든 콘텐츠 대상 → 발급 탭으로 이동 | ❌ | page.inputValue: Error: Node is not an <input>, <textarea> or <select> element \| Call log: \| [2m  - waiting for locator('#expiresAt')[22m \|  |

### F05 링크: 다른 기기 차단과 기존 패스키 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | 링크 4개와 수신자를 API로 준비(메일 없음) | ✅ | {"links":[26,27,28,29]} |
| link19-claim | 휴대폰 A가 새 패스키로 받기 → 원본 링크 열기(새 탭, noopener) | ✅ |  |
| link16-otherdevice | (−) 다른 휴대폰 B(패스키 없음)에서 열면 다른 기기 안내, 열리지 않음 | ✅ |  |
| link15-existing | 같은 사람이 두 번째 링크를 "내 패스키로 받기"로 받는다 | ✅ |  |
| link16-synced | 같은 패스키를 옮긴 "동기화 기기" C에서는 열린다 | ✅ |  |
| link15-console | 콘솔: 두 링크 모두 등록 완료 | ✅ |  |
| link14-race | (−) 두 휴대폰이 같은 새 주소를 동시에 등록 → 두 번째는 409 | ✅ |  |
| link14-cancel | (−) 기기에서 패스키 만들기를 거부하면 안내 문구, 등록되지 않음 | ✅ |  |

### F06 링크 한도·만료·비활성화 — ❌ 실패

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | 외부 URL 링크와 수신자 2명 준비(API, 메일 없음) | ✅ | {"linkId":36} |
| link11-max | 링크 설정: 최대 열람 2로 저장 → 현재값 2회 | ✅ |  |
| views-1-2 | 수신자가 두 번 연다(등록 1회 + 재열람 1회) | ✅ |  |
| link18-exhausted | (−) 세 번째: 열람 가능한 횟수를 모두 사용했어요, options 410 | ✅ |  |
| link06-exhausted | 콘솔: 개요 "열람 한도에 도달했어요", 목록 "열람 한도 도달" | ✅ |  |
| link11-unlimit | 최대 열람 0(제한 없음)으로 바꾸면 다시 열린다 | ✅ |  |
| link09-revoke | 발급 현황: 수신자 비활성화 → 비활성 표시 | ✅ |  |
| link18-revoked | (−) 비활성화된 주소: 수신자에게 만료로 보이고 options 410 | ✅ |  |
| link09-restore | 다시 사용 → 같은 패스키로 다시 열린다 | ✅ |  |
| link10-revoked-open | 폐기된 주소를 GET해도 링크 열림(INITIAL_OPEN) 기록이 남는다(현재 동작 기록) | ✅ | {"initialOpensBefore":1,"after":2,"recorded":true} |
| link11-past | 만료 일시를 과거로 저장 → 개요 "만료된 링크예요", 목록 만료 필터 | ❌ | page.fill: Error: Element is not an <input>, <textarea>, <select> or [contenteditable] and does not have a role allowing [aria-readonly] \| Call log: \| [2m  - waiting for locator('#settings-expires')[22m \| [2m    - locator resolved to <button type="button" id="settings-expires" aria-expanded="f |

### F07 비밀번호 보호 링크 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | 외부 URL 링크와 수신자 2명(하나는 잠금 전용) 준비 | ✅ | {"linkId":31} |
| link11-password | 설정 탭에서 비밀번호 지정 → 있음·비밀번호 보호·목록 배지 | ✅ |  |
| link17-field | 수신자 화면: 비밀번호 칸, 입력 전에는 받기 버튼 비활성 | ✅ |  |
| link14-enter | (−) 동의 없이 비밀번호 칸에서 Enter → 먼저 받은 링크가 맞는지 확인해 주세요 | ✅ |  |
| link17-wrong | (−) 틀린 비밀번호 → 비밀번호를 확인해 주세요(403) | ✅ |  |
| link17-right | 맞는 비밀번호로 받기 → 열림 | ✅ |  |
| link17-limit | (−) 전용 주소에 틀린 비밀번호 10회 → 11번째 429, 맞는 비밀번호도 429 | ✅ | {"statuses":"403,403,403,403,403,403,403,403,403,403,429"} |
| link17-limit-ui | (−) 잠긴 주소의 화면: 맞는 비밀번호로 받기 → 시도가 너무 많아요 | ✅ |  |
| link17-reopen | 등록한 수신자도 다시 열 때 비밀번호가 필요(틀리면 403, 맞으면 열림) | ✅ |  |
| link11-change | 비밀번호를 바꾸면 이미 등록한 수신자도 새 비밀번호가 필요 | ✅ |  |
| link11-clear | 비밀번호 없애기 → 수신자 화면에 비밀번호 칸이 없고 바로 열림 | ✅ |  |

### F08 외부 URL 링크, 붙여넣기·CSV 일괄 발급 — ❌ 실패

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| link02-form | 링크 추가 폼: 외부 주소 기본, 원본 주소 공개 경고, 만료 기본 72시간 | ❌ | page.inputValue: Error: Node is not an <input>, <textarea> or <select> element \| Call log: \| [2m  - waiting for locator('#expiresAt')[22m \|  |

### F09 작품 선택 링크→작품 요청→인박스 — ❌ 실패

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| cont04-price | 직접 작성: 금액 표시(USD+환율) 미리보기, 가격 문의 작품 추가 | ❌ | page.fill: Error: Element is not an <input>, <textarea>, <select> or [contenteditable] and does not have a role allowing [aria-readonly] \| Call log: \| [2m  - waiting for locator('#art-price-0-date')[22m \| [2m    - locator resolved to <button type="button" aria-required="true" id="art-price-0-d |

### F10 PDF·URL 콘텐츠 가져오기 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| cont08-import | PDF 가져오기(라벨 양식 2점) → 저장되고 편집 화면, 결과 확인 경고 | ✅ | {"contentId":10} |
| cont08-parsed | 가져온 작품: 2점, 작가·제목·연도·재료, 규격 세로×가로×깊이(mm→cm) | ✅ |  |
| cont03-imported-title | (−) 가져온 콘텐츠도 제목을 고칠 수 있어야 함(지금은 전시 정보 칸이 숨겨짐) | ✅ |  |
| cont05-jpeg | 가져온 작품에 JPEG 업로드·연도 수정 → 저장 → 다시 열어도 유지 | ✅ |  |
| cont05-notimage | (−) PNG로 이름만 바꾼 텍스트 → 서버 거절(이미지를 읽을 수 없어요) | ✅ |  |
| cont05-gif | (−) GIF → 화면에서 거절(JPEG 또는 PNG) | ✅ |  |
| cont05-pixels | (−) 5000×5000 PNG(2,500만 화소) → 해상도 거절 | ✅ |  |
| cont01-pdfmeta | 콘텐츠 목록: PDF 표시와 원본 파일명 | ✅ |  |
| cont08-broken | (−) 텍스트 파일을 .pdf로 → PDF를 읽지 못했어요 | ✅ |  |
| cont08-name | (−) 진짜 PDF라도 파일명이 .txt → PDF 파일만 가져올 수 있어요 | ✅ |  |
| cont08-scan | (−) 텍스트 없는 PDF(스캔본 흉내) → 텍스트를 읽을 수 없습니다 | ✅ |  |
| cont08-noworks | (−) 작품 캡션 없는 PDF → 작품 단위를 구분하지 못했어요 | ✅ |  |
| cont08-100mb | (−) 100MB 넘는 PDF → 올리기 전에 화면에서 거절 | ✅ |  |
| cont07-loopback | (−) URL 가져오기 거절: http://127.0.0.1/ | ✅ |  |
| cont07-localhost | (−) URL 가져오기 거절: http://localhost:11080/api/auth/session | ✅ |  |
| cont07-private | (−) URL 가져오기 거절: http://10.0.0.1/ | ✅ |  |
| cont07-metadata | (−) URL 가져오기 거절: http://169.254.169.254/latest/meta-data/ | ✅ |  |
| cont07-ipv6 | (−) URL 가져오기 거절: http://[::1]/ | ✅ |  |
| cont07-ftp | (−) URL 가져오기 거절: ftp://example.com/list | ✅ |  |
| cont07-userinfo | (−) URL 가져오기 거절: https://user@example.com/ | ✅ |  |
| cont01-delete | 콘텐츠 삭제: 확인 취소하면 남고, 확인하면 목록에서 사라짐 | ✅ |  |

### F11 링크 소유권 격리와 권한 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | org: F04·F09가 남긴 내 데이터의 id를 확인하고, 이 흐름 전용 링크·콘텐츠를 만든다 | ✅ | {"requestId":1} |
| link22-api404 | (−) org2 → org 링크 GET/PUT/DELETE·발급·상태·수신자 삭제 = 모두 404 | ✅ |  |
| link22-ui | (−) org2가 org 링크 콘솔 주소를 열면 링크 정보를 불러오지 못했어요 | ✅ |  |
| cont-api404 | (−) org2 → org 콘텐츠 GET/PUT/DELETE = 404, 편집 화면은 불러오지 못했어요 | ✅ |  |
| link22-content400 | (−) org2가 org의 contentId로 링크 만들기·바꾸기 → 400 콘텐츠를 찾을 수 없어요 | ✅ |  |
| link22-artwork400 | (−) org2가 org의 작품 id로 작품 선택 링크 → 400 선택한 작품을 다시 확인해 주세요 | ✅ |  |
| cont06-org2 | (−) org2 관리자 세션으로 org의 비공개 이미지 → 404 | ✅ |  |
| art07-org2 | (−) org2 → org 작품 요청 처리·이력 = 404, 인박스에 org 요청 없음 | ✅ |  |
| art07-owner | owner 인박스: 모든 계정의 요청과 발신 계정 표시(읽기만) | ✅ |  |
| link13-slug-passkey | (−) 다른 계정 slug 주소로 패스키 시작(/s/e2e-org2/<org 코드>/passkey/options) → 404여야 함 | ✅ |  |
| acc06-linkonly | (−) linkonly: /tickets 권한이 없어요, 입장권 API 403; 링크 화면은 열림 | ✅ |  |
| acc06-anon | (−) 익명: /links → 로그인으로(next 유지), /api/links 401 문구 | ✅ |  |
| cont01-inuse | (−) 링크가 쓰는 콘텐츠 삭제 → 409 사유가 화면에 보이고 남는다 | ✅ |  |
| cont01-requests | (−) 작품 요청 이력이 있는 원본 콘텐츠(F09) 삭제 → 409로 거부 | ✅ | {"reason":"이 콘텐츠를 쓰고 있는 링크가 1개 있어요. 링크의 대상을 먼저 바꿔 주세요."} |
| link12-delete | 링크 삭제: 제목을 입력해야 영구 삭제가 켜지고, 지우면 목록으로·주소 404 | ✅ |  |
| cont01-free | 링크를 지운 뒤에는 그 콘텐츠를 지울 수 있다 | ✅ |  |
| link12-untitled | 제목 없는 링크는 입력 없이 바로 지워진다(현재 동작 기록) | ✅ | {"confirmInput":false} |

### F12 초대장 만들기 → 초대 메일 → 게스트 패스키 → RSVP — ❌ 실패

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| login | org 로그인 | ✅ |  |
| INV-01-list | 초대 관리 목록 화면(제목, 개수, 만들기 버튼) | ✅ |  |
| INV-02-empty-title | (−) 행사 이름 없이 저장하면 막힌다 | ✅ |  |
| INV-02-capacity-0 | (−) 정원 0은 안내 문구가 오류로 바뀐다 | ✅ |  |
| INV-02-contact-default | 문의 칸에 계정 이메일이 미리 들어 있다 | ✅ |  |
| INV-02-past-start | (−) 지난 일시는 화면에서 막힌다 | ❌ | page.fill: Error: Element is not an <input>, <textarea>, <select> or [contenteditable] and does not have a role allowing [aria-readonly] \| Call log: \| [2m  - waiting for locator('#invite-starts')[22m \| [2m    - locator resolved to <button type="button" id="invite-starts" aria-expanded="false"  |
| INV-02-create | 초대장을 만들면 목록으로 돌아가 그 행이 열리고 안내가 뜬다 | ✅ | {"id":20} |
| INV-05-detail | 상세 패널: 안내 문구, 진행 시간·요금·안내 사항 2개·문의, 자료 없음, 빈 표 안내 | ✅ |  |
| INV-01-row | 목록 행: 일시·장소·받는 분 0명, 참석 0 · 불참 0 · 미응답 0 | ✅ |  |
| INV-06-add | 받는 분 1명 추가(메일 보내기 기본 체크) → 안내와 개인 주소 | ✅ |  |
| INV-06-mail | 초대 메일: 제목, 일시·장소·지도·요금, 안내 사항, 개인 주소, 전달 금지 문구 | ✅ |  |
| INV-08-table-new | 게스트 표: 미응답 · 응답 시각 - · 열람 아직 · 입장권 - | ✅ |  |
| INV-11-locked | 게스트 첫 화면: INVITATION, 행사 이름, 마스킹된 이메일, 동의 전 버튼 비활성 | ✅ |  |
| INV-08-opened | 관리자 표: 패스키 전에 열어 보기만 해도 열람 "열어 봄" | ✅ |  |
| INV-11-claim | 동의 후 "이 휴대폰으로 받기" → 패스키 등록 → 초대장 내용 | ✅ |  |
| INV-12-attend | 참석할게요 → "참석으로 알려 드렸어요. 마감 전까지는 바꿀 수 있어요." | ✅ |  |
| INV-08-attending | 관리자 표: 참석 · 응답 시각 · 본인 확인, 목록 "참석 1" | ✅ |  |
| INV-12-decline | 이번엔 어려워요로 바꾸면 "불참으로 알려 드렸어요." | ✅ |  |
| INV-08-declined | 관리자 표 "불참", 목록 "참석 0 · 불참 1 · 미응답 0" | ✅ |  |
| INV-11-same-session | 같은 세션에서 다시 열면 패스키 없이 초대장(불참 상태 유지) | ✅ |  |
| INV-11-slugless | /i/<code>로 열면 /i/e2e-org/<code>로 바뀐다 | ✅ |  |
| INV-12-bad-answer | (−) RSVP 값이 잘못되면 400 "참석 또는 불참을 골라 주세요." | ✅ |  |
| INV-11-new-device | (−) 새 기기: "본인 확인이 끝난 초대장이에요", 다른 패스키로는 열리지 않는다 | ✅ |  |
| INV-12-no-grant | (−) 패스키로 열지 않은 세션의 RSVP는 403 | ✅ |  |
| INV-11-unknown | (−) 없는 코드는 "초대장을 열 수 없어요" | ✅ |  |
| INV-02-api-title | (−) API: 제목 없음 400 | ✅ |  |
| INV-02-api-past | (−) API: 지난 일시 400 | ✅ |  |
| INV-02-api-reply-after | (−) API: 마감이 일시 뒤면 400 | ✅ |  |
| INV-02-api-capacity | (−) API: 정원 0 400 | ✅ |  |
| INV-02-api-admission | (−) API: 참가 방식이 이상하면 400 | ✅ |  |
| INV-02-api-title-long | (−) API: 제목 81자 400 | ✅ |  |
| INV-06-duplicate | 같은 이메일을 한 번 더 추가하면? (현재 동작 기록) | ✅ | {"status":201,"guestsWithSameEmail":2} |

### F13 선착순 정원 → 대기열 → 자리가 나면 승격 메일 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| login | org 로그인 | ✅ |  |
| INV-02-note | 선착순 + 정원 1을 고르면 정원 안내 문구가 바뀐다 | ✅ |  |
| create | 선착순 정원 1명 초대장 만들기 | ✅ | {"id":21} |
| add-guests | 받는 분 A·B·C 추가(A만 메일) | ✅ |  |
| claim-A | 게스트 A 패스키로 초대장 열기 | ✅ |  |
| claim-B | 게스트 B 패스키로 초대장 열기 | ✅ |  |
| claim-C | 게스트 C 패스키로 초대장 열기 | ✅ |  |
| INV-13-seats | 게스트 화면: "정원 1명 · 남은 자리 1", 참가 방식 선착순 | ✅ |  |
| INV-13-A-confirmed | A 참석 → "참석이 확정됐어요." | ✅ |  |
| INV-13-B-full | (−) B 화면: 정원이 찼다는 안내와 "마감, 대기 접수 중" | ✅ |  |
| INV-13-B-wait | (−) B 참석 → 정원 초과라 대기 1번째 | ✅ |  |
| INV-13-C-wait | (−) C 참석 → 대기 2번째 | ✅ |  |
| INV-13-no-self-mail | 본인 응답으로 바로 확정된 A에게는 확정 메일이 가지 않는다 | ✅ |  |
| INV-08-standings | 관리자 표: A 확정 1번, B 대기 1번, C 대기 2번 | ✅ |  |
| INV-01-pills | 목록: "확정 1/1", "대기 2", "불참 0", "미응답 0" | ✅ |  |
| INV-16-waiting-count | 입장권 버튼은 확정된 1명만 센다(대기자 제외) | ✅ |  |
| INV-13-A-declines | A가 불참으로 바꾸면 B가 확정되고 "참석이 확정됐어요" 메일을 받는다 | ✅ |  |
| INV-13-C-no-mail | 아직 대기인 C에게는 메일이 가지 않는다 | ✅ |  |
| INV-13-B-page | B 화면 새로고침 → "참석이 확정됐어요.", C는 대기 1번째 | ✅ |  |
| INV-13-A-back-of-line | 불참→참석으로 다시 바꾼 A는 줄 맨 뒤(대기 2번째) | ✅ |  |
| INV-01-pills-2 | 목록: "확정 1/1", "대기 2", "불참 0" | ✅ |  |
| INV-09-revoke-B | 확정된 B를 비활성화하면 C가 확정되고 메일을 받는다 | ✅ |  |
| INV-09-B-page | (−) 비활성화된 B의 화면: "사용할 수 없는 초대장이에요." | ✅ |  |
| INV-09-restore-B | B를 "다시 사용"하면 확정된 C가 그대로 확정이어야 한다(B는 줄 뒤로) | ✅ |  |
| INV-09-restore-mail | B가 다시 사용되며 C가 밀려났다면 C에게 알림이 가야 한다 | ✅ | "C는 밀려나지 않음" |
| INV-03-capacity-up | 정원을 3명으로 늘려 저장하면 대기자가 모두 확정되고 확정 메일을 받는다 | ✅ | {"promoted":2} |
| INV-17-no-export | 초대장 게스트 명단 내보내기(CSV)는 없다 — 표와 목록 집계뿐 | ✅ | "내보내기 기능 없음(기능 목록과 일치)" |

### F14 초대장 변경 알림과 응답 마감 — ❌ 실패

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| login | org 로그인 | ✅ |  |
| setup | 초대장(장소 A, 요금 무료) + 게스트 1명 추가 | ✅ | {"id":22} |
| guest-attend | 게스트가 패스키로 열고 참석 | ✅ |  |
| INV-03-form | 수정 화면: 제목 "초대장 수정", 안내 문구, 알림 체크박스(기본 해제) | ✅ |  |
| INV-03-notify | 제목·장소·일시를 고치고 알림을 체크해 저장 → "받은 분 1명에게 변경 알림 메일을 보냈어요." | ❌ | page.fill: Error: Element is not an <input>, <textarea>, <select> or [contenteditable] and does not have a role allowing [aria-readonly] \| Call log: \| [2m  - waiting for locator('#invite-starts')[22m \| [2m    - locator resolved to <button type="button" id="invite-starts" aria-expanded="false"  |

### F15 게스트 비활성화·삭제, 자료(보호 링크) 연동, 명단 일괄 추가 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| login | org 로그인 | ✅ |  |
| setup-link | 자료로 붙일 [E2E] 보호 링크 만들기(외부 주소 = 스테이지 소개 페이지) | ✅ | {"linkId":37} |
| INV-15-pick | 초대장 만들기에서 "함께 보낼 자료"로 그 링크를 고르면 미리보기에 자료가 보인다 | ✅ |  |
| create | 자료를 붙인 초대장 저장 | ✅ |  |
| INV-15-add | 게스트 A 추가 → 자료 주소도 생기고 메일에 자료 안내가 들어간다 | ✅ |  |
| INV-15-card | A가 초대장을 열면 "함께 보낸 자료" + "자료 보기" | ✅ |  |
| INV-15-open | 자료 보기 → 패스키를 다시 묻지 않고 열린다(같은 세션 grant) | ✅ |  |
| INV-07-preview | 명단 붙여넣기: 미리보기 표와 "발급 N", 메일은 기본 꺼짐 (초대장 명단은 화면에서 주소를 미리 거르지 않는다) | ✅ | {"tally":"발급 3","note":"중복·형식 오류도 \"발급\"으로 표시됨(checkTaken 없는 업로드는 서버 판정에 맡김)"} |
| INV-07-api-rows | (−) 서버: 잘못된 주소 행은 그 행만 실패, 빈 명단은 400 | ✅ |  |
| INV-07-submit | 3명 일괄 추가 → "성공 3건 · 실패 0건", "3명을 추가했어요." | ✅ |  |
| INV-07-no-mail | 메일 체크를 하지 않은 일괄 추가는 메일을 보내지 않는다 | ✅ |  |
| INV-07-material | 일괄 추가된 사람에게도 자료 주소가 생긴다 | ✅ |  |
| INV-09-revoke | A 비활성화 → 행이 흐려지고 "다시 보내기"가 사라진다 | ✅ |  |
| INV-09-guest | (−) 비활성화된 A의 주소: "사용할 수 없는 초대장이에요.", RSVP 410 | ✅ |  |
| INV-09-material | (−) 비활성화된 A의 자료 주소도 닫힌다(만료로 보이고 grant 없음) | ✅ |  |
| INV-08-resend-revoked | (−) 비활성화된 게스트에게 "다시 보내기" API는 거절되어야 한다(메일이 가면 안 됨) | ✅ |  |
| INV-09-restore | A "다시 사용" → 같은 세션에서 다시 초대장이 보인다 | ✅ |  |
| INV-08-resend | 활성 게스트에게 "다시 보내기" → 같은 주소로 메일 | ✅ |  |
| INV-08-copy | "주소 복사" → "복사됨", 클립보드에 개인 주소 | ✅ |  |
| INV-10-delete | 게스트 D 삭제(확인 대화상자) → "받는 분을 지웠어요.", 주소 404 | ✅ |  |
| INV-04-delete | 초대장 삭제(확인) → "초대장을 삭제했어요.", 목록에서 사라짐 | ✅ |  |
| INV-04-guest | (−) 삭제 후 A의 초대장 주소: "초대장을 열 수 없어요" | ✅ |  |
| INV-04-material | (−) 삭제 후 A의 자료 주소도 사라진다(404) | ✅ |  |
| INV-04-link-kept | 자료로 쓴 보호 링크 자체는 남는다 | ✅ |  |

### F16 초대장 → 확정 게스트 입장권 → 등록 → 게이트, 불참하면 무효 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| login | org 로그인(링크+입장권 권한) | ✅ |  |
| TIX-03-event | 입장권 콘솔에서 [E2E] 이벤트를 만들고 테스트 이벤트로 표시 | ✅ | {"sessionId":90,"testEvent":true} |
| REV-01-price | 이 이벤트의 기본 입장료를 15,000원으로 정한다 | ✅ |  |
| setup | 초대장 + 게스트 1명(메일) 추가 | ✅ |  |
| INV-16-none | 아직 아무도 참석하지 않으면 버튼은 "발급할 분이 없어요"(비활성) | ✅ |  |
| INV-12-attend | 게스트가 패스키로 열고 참석 | ✅ |  |
| INV-16-panel | 입장권 패널: 이벤트 선택(새로 만들기 + 내 테스트 이벤트), 메일 체크 기본, "확정된 1명에게 입장권 발급" | ✅ |  |
| INV-16-issue | 내 테스트 이벤트를 골라 발급 → 안내, 표 "발급함", 패널에 연결된 이벤트 | ✅ |  |
| INV-16-mail | 입장권 메일: "[이벤트] 입장권이 발급되었어요", /tickets/{이벤트}/{토큰} 링크 | ✅ | {"claimHours":"87600"} |
| INV-16-guest-card | 게스트 초대장 화면에 "입장권이 발급됐어요" + "입장권 받기"(메일과 같은 링크) | ✅ |  |
| TIX-23-claim | "입장권 받기" → 동의 → 같은 휴대폰 패스키로 등록 → "입장하기" | ✅ |  |
| INV-16-bound | 관리자 표: 입장권 "등록함", 초대장 화면은 "입장권 열기" | ✅ |  |
| GATE-01-register | 이 테스트 이벤트에 게이트 등록 → 태블릿이 설정 링크와 인증번호로 연결 | ✅ |  |
| GATE-05-admit | 보유자가 "입장하기" QR을 게이트에 비추면 "입장" | ✅ |  |
| TIX-26-read | 보유자 화면: "읽혔어요" 뒤 장내 상태 | ✅ |  |
| REV-02-revenue | 매출: 초대 경로 입장권에도 정가 15,000원이 기록되고 입장 1 | ✅ |  |
| INV-16-decline | 게스트가 불참으로 바꾸면 입장권이 무효가 된다(표 "무효", 초대장에서 입장권 사라짐) | ✅ |  |
| TIX-29-revoked | (−) 무효가 된 입장권 링크: "입장권을 열 수 없어요" + "사용할 수 없는 입장권이에요." | ✅ |  |
| REV-04-revoked | 무효가 된 입장권은 매출에서 빠진다 | ✅ |  |
| INV-16-reattend | 다시 참석해도 입장권은 저절로 살아나지 않는다(표 "무효", 버튼 "확정된 1명에게…") | ✅ |  |
| INV-16-restore | 주최가 다시 발급하면 restored 1장, 표 "등록함" | ✅ |  |
| INV-16-restore-mail | 되살린 입장권에는 메일이 가지 않는다(현재 동작) | ✅ |  |
| INV-16-ticket-back | 되살린 입장권은 같은 휴대폰에서 다시 열린다 | ✅ |  |
| INV-16-switch-event | (−) 이미 발급한 뒤 다른 이벤트(새로 만들기)로 바꾸려 하면 400 | ✅ |  |
| GATE-12-cleanup | 정리: 만든 게이트 삭제 → 태블릿은 연결 안내 화면으로 | ✅ |  |
| INV-16-new-needs-date | (−) 행사 일시가 없는 초대장: "새 입장 이벤트를 만들려면 … 일시를 먼저 정해 주세요."(화면·API) | ✅ |  |
| INV-16-no-event | (−) 이벤트를 고르지 않고 발급하면 400 "입장권을 발급할 이벤트를 골라 주세요." | ✅ |  |
| INV-16-create-event | 새 입장 이벤트 만들기: 초대장의 이름·장소·일시로 이벤트가 생긴다(발급 대상 0명) → 테스트 이벤트로 표시 | ✅ | {"createdSessionId":91,"testEventAtCreation":false} |

### F17 초대장 격리와 권한 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| login-org | org 로그인 | ✅ |  |
| setup | org: 초대장과 게스트 1명(메일 없이) 만들기 | ✅ | {"inviteId":27,"guestId":39} |
| login-org2 | org2 로그인 | ✅ |  |
| INV-01-list | (−) org2의 초대 목록에는 org의 초대장이 없다 | ✅ |  |
| org2-GET-{org초대장} | (−) org2가 GET {org초대장} → 404 | ✅ |  |
| org2-PUT-{org초대장} | (−) org2가 PUT {org초대장} → 404 | ✅ |  |
| org2-POST-{org초대장}/guests | (−) org2가 POST {org초대장}/guests → 404 | ✅ |  |
| org2-POST-{org초대장}/guests/bulk | (−) org2가 POST {org초대장}/guests/bulk → 404 | ✅ |  |
| org2-POST-{org초대장}/guests/{게스트}/status | (−) org2가 POST {org초대장}/guests/{게스트}/status → 404 | ✅ |  |
| org2-POST-{org초대장}/guests/{게스트}/resend | (−) org2가 POST {org초대장}/guests/{게스트}/resend → 404 | ✅ |  |
| org2-POST-{org초대장}/tickets | (−) org2가 POST {org초대장}/tickets → 404 | ✅ |  |
| org2-DELETE-{org초대장}/guests/{게스트} | (−) org2가 DELETE {org초대장}/guests/{게스트} → 404 | ✅ |  |
| org2-DELETE-{org초대장} | (−) org2가 DELETE {org초대장} → 404 | ✅ |  |
| org2-guest-cross | (−) org2 자기 초대장 경로에 org의 게스트 id를 넣으면 404 "받는 분을 찾을 수 없어요." | ✅ |  |
| org-intact | org의 초대장과 게스트는 그대로다 | ✅ |  |
| login-linkonly | linkonly 로그인 | ✅ |  |
| INV-16-hidden | (−) linkonly: 입장권 패널 대신 "입장권 발급은 입장권 관리 권한이 있는 계정에서 할 수 있어요." | ✅ |  |
| INV-16-403 | (−) linkonly가 발급 API를 부르면 403 "입장권을 발급하려면 입장권 관리 권한이 필요해요." | ✅ |  |
| TIX-02-403 | (−) linkonly는 입장 이벤트 목록 API도 403 | ✅ |  |
| TIX-02-cross-event | [기대값 주의 §4-1] org2가 만든 [E2E] 테스트 이벤트가 org의 초대장 이벤트 목록에 보인다 | ✅ | {"org2SessionId":92,"visibleToOrg":false} |
| INV-16-cross-attach | [기대값 주의 §4-1] org 초대장을 org2의 이벤트에 연결할 수 있다(발급 대상 0명이라 입장권은 만들지 않음) | ✅ | {"status":404,"attachedTo":null,"attachedName":null} |
| guest-open | 게스트가 패스키로 열고 참석 | ✅ |  |
| INV-11-slug-get | (−) 다른 계정의 slug로 GET하면 404 | ✅ |  |
| INV-12-slug-rsvp | (−) 다른 계정의 slug로 RSVP POST하면 404여야 한다 | ✅ |  |
| INV-11-slug-passkey | (−) 없는 slug로 패스키 options POST하면 404여야 한다 | ✅ |  |

### F18 입장권 기본: 발급→메일→등록→게이트→입장·재스캔·퇴장·재입장→통계 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| login | org 계정으로 입장권 콘솔 로그인 (TIX-01) | ✅ |  |
| create | 이벤트 추가 폼으로 이벤트 생성, 목록으로 이동 (TIX-03) | ✅ | {"sessionId":83} |
| list | 이벤트 목록에서 검색하면 새 이벤트가 보임 (TIX-02) | ✅ |  |
| test-event | 설정에서 테스트 이벤트 켜기(확인 대화상자) + 재입장 횟수 제한 1회 저장 (TIX-05, TIX-07) | ✅ |  |
| issue | 한 명 발급(메일 보내기 기본 체크) → 결과 카드 `에게 보냈어요` (TIX-11) | ✅ | {"ticketRef":"ZDQIZI3DKZNR"} |
| dup | 같은 주소로 다시 발급하면 409 `이미 있어요` (−, TIX-11) | ✅ |  |
| mail | 발급 메일: 제목 `[이벤트명] 입장권이 발급되었어요`, 입장권 링크 포함 (TIX-11) | ✅ |  |
| mail-ttl | 발급 메일의 등록 기한 문장 (stage는 87600시간으로 찍히는지 기록) | ✅ | {"hours":87600} |
| holder-open | 휴대폰에서 링크 열기: 미등록 화면, 동의 전에는 받기 버튼 비활성 (TIX-22) | ✅ |  |
| claim | 동의 체크 → `이 휴대폰으로 받기` → 등록 완료, `장외` 표시 (TIX-23) | ✅ |  |
| reload | 같은 휴대폰에서 새로고침하면 잠금 없이 다시 열림 (TIX-24) | ✅ |  |
| remain-1 | 보유자 화면에 `남은 재입장 1회` (TIX-07) | ✅ |  |
| gate-add | 게이트 탭에서 겸용 게이트 추가 → 설정 링크와 6자리 인증번호 (GATE-01) | ✅ | {"gateId":"g-dbbrrwca"} |
| gate-add-panel | 추가 직후 폼 아래에 설정 링크·인증번호 안내(`.issued-link`)가 보임 (GATE-01) | ✅ |  |
| gate-card-code | 게이트 카드의 인증번호는 `••• •••`로 가려져 있고 `보기`로 보임 (GATE-02) | ✅ |  |
| gate-connect | 태블릿에서 설정 링크 열고 인증번호 입력 → 게이트 화면 `읽는 중` (GATE-03, GATE-05) | ✅ |  |
| gate-card | 콘솔 게이트 카드가 `연결됨`, 배지 1/1 (GATE-15) | ✅ |  |
| present-in | 보유자 `입장하기` → 회전 QR 화면(입장, 타이머) (TIX-26) | ✅ |  |
| scan-in | 게이트가 보유자 화면의 QR을 읽음 → `입장` (GATE-05, GATE-06) | ✅ | {"detail":"ZDQIZI3DKZNR"} |
| flash-in | 보유자 폰에 ScanFlash `입장이 확인됐어요`, 이어서 `장내` (GATE-06, LIVE-05) | ✅ |  |
| live-console | 콘솔 실시간 입·퇴장: 새로고침 없이 `지금 장내` 1 (WS OCCUPANCY) (TIX-21, LIVE-05) | ✅ | {"ms":3} |
| rescan | 같은 코드를 다시 읽으면 `거부 · 이미 사용한 코드예요.` (−, §4-5) | ✅ |  |
| in-while-inside | 장내에서 새 입장 코드를 보여 주면 `이미 장내에 있어요. 퇴장하기로…` (−, GATE-06) | ✅ |  |
| scan-out | 보유자 `퇴장하기` → 게이트 `퇴장`, 보유자 `장외` (GATE-07) | ✅ |  |
| overview-live | 콘솔 개요의 `지금 장내`가 새로고침 없이 0으로 바뀜 (STAT-02) | ✅ |  |
| reentry | 다시 `입장하기` → 게이트 `입장`, 원장 `입장 2회차`, 남은 재입장 0회 (GATE-07, TIX-07) | ✅ |  |
| stats-live | 통계 탭이 새로고침 없이 `입장한 사람 1`, `재입장 1회`, 깔때기 발급→입장 (STAT-01) | ✅ |  |
| reentry-limit | 한 번 더 나갔다 들어오면 `재입장 횟수를 모두 사용했어요.` (−, GATE-07) | ✅ |  |
| movements | 실시간 입·퇴장 탭: 게이트별 표에 입장·퇴장·거부, 최근 기록 (TIX-21) | ✅ |  |
| detail | 발급 현황 상세: `입장 2회 (재입장 1)`과 입·퇴장 기록 (TIX-14) | ✅ |  |
| gate-revoke | 게이트 카드 메뉴 `토큰 폐기` → 태블릿 `단말 인증에 실패했어요.` (GATE-12) | ✅ |  |
| gate-delete | 게이트 카드 메뉴 `게이트 삭제` → 목록에서 사라짐 (GATE-12) | ✅ |  |

### F19 다른 기기·잠금 화면·복구 한도·동시 등록 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | org 로그인, 흐름 전용 테스트 이벤트 준비, 입장권 발급(메일) (TIX-11) | ✅ | {"sessionId":87,"ref":"QXDCWXMBQDME"} |
| claim-a | 휴대폰 A에서 등록 (TIX-23) | ✅ |  |
| lock-b | 다른 휴대폰 B(패스키 없음)로 같은 링크를 열면 `본인 확인이 필요해요` 잠금 화면 (−, TIX-24) | ✅ |  |
| lock-b-auto | 잠금 화면이 자동으로 패스키 확인을 시도하고, 실패하면 문구를 보이고 잠금 유지 (TIX-24) | ✅ | {"error":"인증이 취소되었어요. 다시 시도해 주세요."} |
| lock-b-api | 잠금 상태에서 QR 요청은 403 `패스키로 본인 확인을 먼저 해 주세요.` (−, TIX-24) | ✅ |  |
| recover-wrong | `휴대폰을 바꿨거나 패스키가 없어요`에 틀린 이메일 → 403 `일치하지 않아요` (−, TIX-25) | ✅ | {"error":"입장권을 받은 이메일과 일치하지 않아요. 받으신 주소를 다시 확인해 주세요."} |
| recover-1 | 맞는 이메일 → `새 링크를 보냈어요`, `[…] 입장권 재발급 링크` 메일, 남은 횟수 1 (TIX-25) | ✅ |  |
| old-link-404 | 옛 링크는 `입장권을 열 수 없어요` + `입장권을 찾을 수 없어요.`(404) (−, TIX-29) | ✅ |  |
| claim-b | 새 링크를 휴대폰 B에서 등록 → `장외` (TIX-23, TIX-25) | ✅ |  |
| old-device-locked | 옛 휴대폰 A가 새 링크를 열면 잠금 화면(A의 패스키로는 안 열림) (−, TIX-24) | ✅ |  |
| recover-2 | 두 번째 복구(휴대폰 C, 잠금 화면 경로) 성공, 남은 횟수 0 (TIX-25) | ✅ |  |
| recover-3 | 세 번째 복구(등록 기기의 `입장권 관리 › 기기를 바꿨어요`)는 429 `재발급 가능 횟수를 모두 사용했어요…` (−, TIX-25) | ✅ |  |
| b-retired | 두 번째 복구 뒤 휴대폰 B의 링크(두 번째 링크)는 404 (−, TIX-25) | ✅ |  |
| detail-count | 콘솔 상세의 `전달`에 `재발급 2회` 표시 (TIX-14) | ✅ |  |
| console-reissue | 콘솔 `새 링크로 재발급` 두 번 → 매번 `[…] 입장권 링크` 메일, 이전 링크 404 (TIX-16) | ✅ |  |
| console-then-recover | 콘솔 재발급 2회 뒤 보유자 복구는 429 (횟수 공유) (−, TIX-16, TIX-25) | ✅ |  |
| race-409 | 등록 전 링크를 두 휴대폰이 동시에 등록하면 늦게 끝낸 쪽은 409 `이미 등록이 끝난 입장권이에요.` (−, TIX-23) | ✅ |  |

### F20 비활성화된 입장권과 게이트 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | 테스트 이벤트·겸용 게이트·입장권 준비, 휴대폰에서 등록 (TIX-11, TIX-23, GATE-01, GATE-03) | ✅ | {"sessionId":93,"ref":"CEAJGOGB5WKI","gateId":"g-7xprbkzj"} |
| revoke-open-qr | 보유자가 입장 QR을 띄운 상태에서 콘솔 상세 `비활성화`(확인 없음) → 알림 (TIX-17) | ✅ |  |
| gate-expired | 게이트가 그 화면을 읽으면 `거부 · 만료된 코드예요. 다시 인증해 주세요.` (−, §4-6) | ✅ |  |
| holder-410 | 보유자 화면은 다시 불러오면 `입장권을 열 수 없어요` + `사용할 수 없는 입장권이에요.`(410) (−, TIX-17, TIX-29) | ✅ |  |
| console-revoked | 발급 현황에서 그 행이 `비활성` (TIX-14) | ✅ |  |
| restore | `다시 사용하기` → 같은 브라우저에서 패스키 없이 다시 열리고 입장 (TIX-17) | ✅ |  |
| offline-queue | 게이트가 서버에 닿지 않을 때(502) 퇴장을 읽으면 `오프라인 기록`, `오프라인 대기 1건` (GATE-09) | ✅ |  |
| offline-revoke-sync | 대기 중에 입장권을 비활성화하고 연결이 돌아오면 `오프라인 기록 1건이 장내 상태와 어긋나…` (−, GATE-09) | ✅ | {"reason":"사용할 수 없는 입장권이에요."} |
| offline-reason | 충돌 사유가 `사용할 수 없는 입장권이에요.`(비활성) — `미등록`이 아님 (−, GATE-06, GATE-09) | ✅ |  |
| anomalies | `GET …/anomalies`의 offlineConflicts에 그 기록이 있음 (TIX-21) | ✅ |  |
| still-inside | 비활성화는 장내에 있는 사람을 내보내지 않음 — 콘솔 상세 `장내` 유지 (TIX-17) | ✅ |  |
| restore-409 | 같은 주소로 새 입장권을 발급한 뒤 옛 입장권 `다시 사용하기` → 409 `사용 중인 입장권이 이미 있어요` (−, TIX-17) | ✅ |  |
| revoked-api-scan | 비활성 입장권은 새 QR도 열 수 없음: 보유자 `/present` 410 (−, TIX-17) | ✅ |  |

### F21 게이트 방향·정책 음성 매트릭스 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup-events | 테스트 이벤트 A·B·C 만들기 (C는 개찰 시각이 미래) | ✅ | {"A":80,"B":81,"C":82} |
| setup-gates | A에 입장 전용·퇴장 전용·겸용 게이트와 부스, C에 입장 게이트 등록 | ✅ |  |
| setup-holders | 보유자 3명: 메일 링크를 휴대폰에서 패스키로 등록 | ✅ |  |
| setup-tablets | 태블릿 3대를 설정 링크와 인증번호로 연결 | ✅ |  |
| out-on-in | (−) 입장 전용 게이트에 퇴장 코드 → 입장 게이트예요 | ✅ |  |
| out-outside-out | (−) 퇴장 전용 게이트에서 장외인데 퇴장 → 장내 입장 기록이 없어요 | ✅ |  |
| out-outside-bi | (−) 겸용 게이트에서 장외인데 퇴장 코드 → 장내 기록이 없어요 | ✅ |  |
| in-on-out | (−) 퇴장 전용 게이트에 입장 코드 → 퇴장 게이트예요 | ✅ |  |
| enter | 입장 전용 게이트에서 보유자 화면 QR → 입장, 휴대폰은 장내 | ✅ | "기록됨 15:11:02 · [E2E] in · 입장 1회차" |
| in-inside-in | (−) 장내인데 입장 전용 게이트에 새 입장 코드 → 이미 장내에 있는 입장권이에요 | ✅ |  |
| in-inside-bi | (−) 장내인데 겸용 게이트에 입장 코드 → 이미 장내에 있어요 | ✅ |  |
| exit | 퇴장 전용 게이트에서 퇴장 | ✅ |  |
| reenter-1 | 재입장 1회 허용: 겸용 게이트로 다시 입장 → 입장 2회차 | ✅ | "기록됨 15:11:38 · [E2E] bi · 입장 2회차" |
| exit-bi | 겸용 게이트로 퇴장 | ✅ |  |
| reentry-count | (−) 재입장 횟수 소진 → 재입장 횟수를 모두 사용했어요 | ✅ | {"reentryRemaining":0} |
| policy-disabled-ui | 콘솔 설정에서 재입장 "불가"로 저장 | ✅ |  |
| reentry-disabled | (−) 재입장 금지 → 재입장이 허용되지 않는 이벤트예요 | ✅ |  |
| reentry-grace | (−) 무제한·퇴장 후 유효 0분 → 재입장 유효 시간이 지났어요 | ✅ |  |
| other-event | (−) 이벤트 B의 입장권을 A의 게이트에 → 다른 이벤트의 입장권이에요 | ✅ |  |
| booth-entry-qr | (−) 부스 단말에 입장 QR → 입장 QR이에요(쿠폰 QR을 열어 달라는 안내) | ✅ |  |
| gate-not-open | (−) 개찰 시각 전 이벤트 C → 입장 시작 시간 전이에요 | ✅ |  |
| ledger | 거부가 원장에 DENIED로 남고 장내 인원은 0 | ✅ | {"denials":10,"reasons":10} |
| cleanup | 이 흐름의 게이트와 부스 삭제 | ✅ | {"gates":4} |

### F22 여러 날 일정과 입장권 종류 — ❌ 실패

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | 테스트 이벤트와 겸용 게이트 | ✅ | {"today":"2026-12-19","nowKst":"15:12"} |
| days-ui | 콘솔 일정: 여러 날 진행하기 → 오늘부터 3일, 오늘은 이미 열림(마감 23:59) → 일정 저장 | ❌ | locator.fill: Timeout 30000ms exceeded. \| Call log: \| [2m  - waiting for locator('#settings-schedule').locator('.schedule-range input[type=date]').first()[22m \|  |
| cleanup | 이 흐름의 게이트 삭제 | ✅ | {"gates":1} |

### F23 게이트 오프라인 큐→재동기화→충돌 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | 테스트 이벤트, 겸용 게이트 2대, 보유자 A·B 등록, 태블릿 연결 | ✅ |  |
| queue | 오프라인 게이트에서 A 스캔 → 오프라인 기록 · 오프라인 대기 1건 | ✅ |  |
| resync | 25초 뒤 다시 연결 → 동기화되어 대기 0건, A는 장내 | ✅ | {"waitedMs":85} |
| captured-time | 동기화된 입장은 스캔 시각으로 기록된다 (#42 회귀) | ✅ | {"offsetFromCaptureSec":0,"beforeSyncSec":25} |
| conflict | (−) B를 오프라인 큐에 넣고 온라인 게이트 2로 먼저 입장 → 복구 시 충돌 알림 | ✅ |  |
| anomalies | 콘솔 anomalies의 offlineConflicts에 B의 충돌이 남는다 | ✅ | {"conflicts":1} |
| http-502 | 서버 5xx도 오프라인으로 큐에 넣고, 복구되면 15초 주기로 동기화 | ✅ |  |
| booth-no-queue | (−) 부스 단말은 오프라인이어도 큐에 넣지 않는다 → 연결 안 됨 · 보류 안 함 | ✅ |  |
| cleanup | 이 흐름의 게이트와 부스 삭제 | ✅ | {"gates":2} |

### F24 게이트 단말 관리 — ❌ 실패

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | 테스트 이벤트 만들기 | ✅ | 86 |
| add-ui | 게이트 탭에서 게이트 추가 → 설정 링크와 6자리 인증번호 | ✅ |  |
| issued-panel | 첫 게이트를 추가하면 폼 아래에 설정 링크와 인증번호가 보인다 | ✅ |  |
| code-hidden | 카드의 인증번호는 가려져 있다가 보기로 보인다 | ✅ |  |
| qr-modal | QR로 연결 모달: 제목, QR 이미지, 인증번호, Esc로 닫힘 | ✅ |  |
| code-lock | (−) 틀린 인증번호 5번은 403, 6번째는 맞는 번호여도 429 잠김 | ✅ | {"statuses":[403,403,403,403,403],"sixth":429} |
| reissue | 설정 링크 재발급 → 새 링크와 번호, 옛 링크는 열 수 없음 | ✅ |  |
| connect | 새 링크로 태블릿 1 연결 → 콘솔 카드 연결됨·최근 시각, 요약과 메뉴 배지 1/1 | ✅ | "연결됨단말 ec1302f1… · 최근 15:14" |
| second-tablet | (−) 태블릿 2가 같은 링크로 연결 → 경고와 409 다른 단말에서 사용 중 | ✅ |  |
| release-ui | 메뉴 › 단말 연결 해제 → 확인 문구 · 토스트 · 카드 연결 안 됨 | ✅ | "연결된 태블릿이 이 게이트에서 풀려 더 이상 스캔하지 못합니다. 같은 태블릿이나 다른 단말을 설정 링크로 다시 연결할 수 있어요." |
| release-old-tablet | (−) 해제한 태블릿은 "더 이상 스캔하지 못합니다"(확인 문구) — 다시 열어도 연결되지 않아야 함 | ✅ |  |
| handover | 해제 후 태블릿 2가 연결하고, 태블릿 1은 다른 단말에서 사용 중 안내 | ❌ | 단말 인증에 실패했어요. |
| cleanup | 남은 게이트 삭제 | ✅ | {"gates":1} |

### F25 QR 위조·시간·한도 음성 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | 테스트 이벤트, 겸용 게이트, 부스·쿠폰, 보유자 2명(하나는 한도 전용) 준비 | ✅ |  |
| coupon-on-gate | (−) 쿠폰 QR을 입장 게이트에 → 쿠폰 QR이에요 | ✅ |  |
| open | 보유자가 입장 QR을 연다 (grant 90초, 10초 회전) | ✅ | {"life":90} |
| screenshot-late | (−) 화면을 캡처해 15초 뒤 보여 주기 → 지난 코드예요 | ✅ |  |
| bad-mac | (−) 서명을 바꾼 코드 → 코드 서명이 올바르지 않아요 | ✅ |  |
| stale | (−) 20초 전 시각의 코드(스크린샷) → 지난 코드예요 | ✅ |  |
| future | (−) 30초 뒤 시각의 코드 → 코드 시각이 올바르지 않아요 | ✅ |  |
| counter-back | (−) 카운터 -1(시작값 이하) 코드 → 이미 지난 코드예요 | ✅ |  |
| not-plk | (−) 형식이 아닌 QR(URL) → 입장권 코드가 아니에요 | ✅ |  |
| unknown-grant | (−) 없는 grant id → 만료된 코드예요 | ✅ |  |
| valid | 음성 시도 뒤에도 정상 코드 하나로 입장 (음성 시도는 grant를 쓰지 않음) | ✅ |  |
| replay | (−) 같은 코드를 다시 → 이미 사용한 코드예요 | ✅ |  |
| superseded | (−) 새 QR을 열면 이전 grant의 코드는 만료된 코드예요 | ✅ |  |
| expired-grant | (−) 90초가 지난 grant의 새 코드 → 코드 유효 시간이 지났어요 | ✅ |  |
| rate-limit | (−) QR 61번째 열기 429 — 이미 한 번 확인함(재실행 생략) | ✅ | {"skipped":true,"done":"run 12190033: 60 opened, 61st 429"} |
| ledger | 위조·지난 코드 거부가 원장에 DENIED로 남음 | ✅ | {"denied":11} |
| cleanup | 이 흐름의 게이트와 부스 삭제 | ✅ | {"gates":1} |

### F26 위치 바인딩(geo ENFORCE) — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | 테스트 이벤트에 API로 geoMode=ENFORCE·좌표·반경 300m 설정 | ✅ |  |
| bad-policy | (−) 잘못된 위치 정책 값은 400 | ✅ |  |
| claim | 등록할 때는 위치를 묻지 않는다 | ✅ |  |
| far | (−) 반경 밖에서 입장하기 → 403 공연장 근처에서만 입장 코드를 열 수 있어요 | ✅ |  |
| near-retry | 반경 밖에서 거부된 뒤 가까이 와서 바로 다시 누르면 열린다 (새 위치를 읽어야 함) | ✅ |  |
| near | 반경 안에서는 QR이 열린다 (새로 불러온 화면) | ✅ |  |
| inaccurate | 정확도 2km인 먼 위치는 판정하지 않고 열린다 (위치 정확도 부족으로 기록) | ✅ | {"locationNote":"위치 정확도 부족"} |
| denied | 위치 권한을 거부하면 위치 없이 진행되고 서버가 통과시킨다 (현재 동작 기록) | ✅ | {"ms":3563,"locationNote":"위치 정보 없음"} |
| tabs-no-geo | 채팅·알림판 탭은 위치를 묻지 않는다 (콘솔 입장 처리로 장내) | ✅ | {"venueTab":false} |
| advise | ADVISE로 바꾸면 반경 밖에서도 퇴장 QR이 열리고 반경 밖으로 기록 | ✅ |  |
| off | OFF로 바꾸면 위치를 묻지 않는다 | ✅ |  |

### F27 모바일 정책과 인앱 브라우저 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | 테스트 이벤트와 입장권 4장(메일 없이) 준비 (TIX-11) | ✅ | {"sessionId":94} |
| desktop | 데스크톱 브라우저로 열어도 동작(ADVISE), 응답에 `X-Mobile-Advice: desktop` (TIX-28) | ✅ |  |
| desktop-no-ui | ADVISE에서는 데스크톱 화면에 별도 안내가 없음(현재 동작 기록) (TIX-28) | ✅ |  |
| pixel-header | 휴대폰(Pixel 7, `Sec-CH-UA-Mobile: ?1`)으로 열면 `X-Mobile-Advice` 없음 (TIX-28) | ✅ |  |
| pixel-plain | Pixel 7 에뮬레이션만(추가 헤더 없음)으로도 휴대폰으로 판정되는지 기록 (TIX-28) | ✅ | {"secChUaMobile":"?1"} |
| kakao | KakaoTalk 인앱 UA로 열면 `X-InApp-Browser` 헤더와 `카카오톡 등 앱 안의 브라우저…` 경고 (−, TIX-28) | ✅ |  |
| usb | 휴대폰이 아닌 인증기(transport usb)로 새 등록 → `인증이 취소되었어요…`, 등록되지 않음 (−, TIX-23, TIX-28) | ✅ |  |

### F28 일괄 발급·다시 보내기·링크 보기·삭제·발급 항목 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | 흐름 전용 이벤트 생성 + 테스트 이벤트 (TIX-03, TIX-05) | ✅ | {"sessionId":100} |
| fields | 발급 항목: 등급(VIP, 일반)·좌석(A-1, A-2) 값 목록과 추가 항목 `구역` (TIX-10) | ✅ |  |
| field-dup | 같은 이름의 항목을 또 추가하면 409 `같은 이름의 항목이 이미 있어요.` (−, TIX-10) | ✅ |  |
| pre-issue | 미리 한 장 발급(d) — 일괄 명단의 같은 주소를 걸러내는지 보기 위해 (TIX-11) | ✅ |  |
| bulk-check | 붙여넣기 명단 확인: 형식 오류·이미 있는 주소·파일 안 중복은 `건너뜀` (−, TIX-12) | ✅ | {"tally":"발급 4이메일 형식 확인 1 · 건너뜀이미 있는 주소 1 · 건너뜀파일 안에서 중복 1 · 건너뜀"} |
| bulk-issue | `4장 발급하기` → 3장 발급, 목록 밖 좌석 행만 실패(`좌석 목록에 없는 값이에요: Z-99`) (−, TIX-12) | ✅ |  |
| bulk-mail | `발급한 3명에게 메일 보내기` → 확인 → `3명에게 메일을 보냈어요`; 메일에 등록 기한 문장 없음 (TIX-12) | ✅ |  |
| list-filter | 발급 현황: 4장, 검색(이메일)·`미등록` 칩·표의 등급·좌석·구역 열 (TIX-14) | ✅ |  |
| resend | 상세 `링크 다시 보내기` → `[…] 입장권 링크를 다시 보내 드려요`, 처음과 같은 링크 (TIX-13) | ✅ |  |
| show-link | `링크 보기`는 같은 링크를 보여 주고 아무것도 바꾸지 않음 (TIX-15) | ✅ |  |
| history | 상세의 `입·퇴장 기록`과 `받는 사람`·`등록 아직 안 함` (TIX-14) | ✅ |  |
| delete-ticket | 상세 `삭제` → 확인 `입장권 삭제` → 알림, 링크 404, 같은 주소로 다시 발급 가능 (TIX-18) | ✅ |  |
| seat-taken | 이미 발급된 좌석으로 발급하면 409 `A-2 좌석은 이미 발급되었어요.` (−, TIX-10) | ✅ |  |
| delete-event | 이벤트 설정 `이 이벤트 삭제` → 이름 입력 → `영구 삭제` → 목록으로, 입장권 링크 404 (TIX-20) | ✅ |  |

### F29 입장료와 매출 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | 흐름 전용 이벤트(테스트) + 등급 VIP·일반 (TIX-03, TIX-10) | ✅ | {"sessionId":102} |
| prices | 입장료 설정: 기본 10,000 / VIP 30,000 → `입장료 저장` (REV-01) | ✅ |  |
| price-bad | 잘못된 금액은 400 `입장료는 0원 이상의 숫자로 입력해 주세요.` (−, REV-01) | ✅ |  |
| issue-list | 단건 발급: 일반은 가격표 10,000, VIP는 30,000, 직접 5,000 입력은 5,000으로 기록 (REV-02) | ✅ | {"hint":"입장료 비워 두면 10,000원원"} |
| issue-bulk | 일괄 발급: 입장료 칸 비움 → 가격표 10,000, `0` → 무료 0 (REV-02, TIX-12) | ✅ |  |
| bulk-record | 발급 현황에서 2장 선택 → `입장료 기록` 8,000원 → `2장의 입장료를 8,000원으로 기록했어요.` (REV-03) | ✅ |  |
| invite-zero | VIP 보유자가 일행 1명을 초대하면 초대 입장권은 0원 (REV-02, GROUP-08) | ✅ |  |
| admit-vip | 테스트 이벤트 콘솔 `입장 처리`로 VIP 입장 (TIX-19) | ✅ |  |
| revoke-one | 직접 5,000원 입장권을 비활성화 (TIX-17) | ✅ |  |
| report-api | 매출 보고서 API: 총 46,000, 입장 기준 30,000, 노쇼 16,000, 비활성 1장 5,000 제외, 유료 3·무료 2·미기록 0, 초대 1 (REV-04) | ✅ |  |
| report-ui | 매출 탭: `총 매출 46,000원`, `유효한 입장권 5장 · 비활성화 1장 제외`, 등급별 표 (REV-04) | ✅ |  |
| tickets-column | 발급 현황 `입장료` 열에 금액 표시(초대 0원 포함) (REV-02) | ✅ |  |

### F30 이벤트 소유권 격리(현재 동작 기록) — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | org가 테스트 이벤트를 만들고 입장권 1장(메일 없이) 발급 (TIX-03, TIX-11) | ✅ | {"sessionId":103,"ticketId":205} |
| org2-login | org2 로그인(canTickets) | ✅ |  |
| list | 격리 기대: org2의 `/tickets` 목록에 org의 이벤트가 보이지 않음 (TIX-02, §4-1) | ✅ |  |
| console | 격리 기대: org2가 `/tickets/admin/{id}`를 열면 `이 이벤트를 찾을 수 없어요` (TIX-01, §4-1) | ✅ |  |
| read-api | 격리 기대: org2의 `GET …/tickets`(발급 현황, 테스트 이벤트라 이메일 전체 노출)는 403/404 (TIX-14, §4-1) | ✅ |  |
| edit | 격리 기대: org2가 이벤트 장소(무해한 필드)를 고치면 403/404 (TIX-05, §4-1) | ✅ |  |
| bearer-link | 격리 기대: org2가 org 입장권의 `GET /api/admin/tickets/{id}/link`(등록 전 bearer 링크)를 받을 수 없음 — 링크는 열지 않음 (TIX-15, §4-1) | ✅ |  |
| own-still-works | org 자신은 자기 이벤트와 링크를 그대로 봄 (TIX-15) | ✅ |  |
| linkonly-ui | linkonly(입장권 권한 없음)는 `/tickets`에서 `권한이 없어요` (−, TIX-01) | ✅ |  |
| anon-api | 로그인하지 않으면 `/api/admin/sessions`는 401 `로그인이 만료됐어요…`, 화면은 로그인으로 (−, TIX-01) | ✅ |  |

### F31 부스 관리자: 초대→OTP→패스키→쿠폰→사용→해지 — ❌ 실패

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| event | 테스트 이벤트 만들기 | ✅ | {"sid":89} |
| holder | 보유자 입장권 발급·메일·휴대폰 패스키 등록 | ✅ | {"ticket":"LC3LZ4BFOV5O"} |
| booth | 콘솔 부스 탭에서 부스 만들기 (BOOTH-01) | ✅ | {"boothId":34,"terminal":"g-l3v3d2x2"} |
| invite | 단말 관리자 초대 → 링크 1회 표시 + 초대 메일 (BOOTH-05) | ✅ |  |
| otp-wrong-email | (−) 초대받지 않은 이메일로 인증번호 요청 → 거부 | ✅ |  |
| otp-send | 초대받은 이메일로 인증번호 받기 → 메일 도착 | ✅ |  |
| otp-429 | (−) 60초 안에 다시 요청 → 429 잠시 후에 | ✅ | {"afterMs":192} |
| otp-wrong | (−) 틀린 인증번호 → 인증번호가 일치하지 않아요 | ✅ |  |
| otp-ok | 맞는 인증번호 → 패스키 단계 | ✅ |  |
| passkey | 패스키 등록 → 부스 콘솔(현황) 열림 (BOOTH-06, BOOTH-08) | ✅ | {"kpi":"입장권1지금 장내0지급한 쿠폰0사용된 쿠폰0"} |
| offer | 쿠폰 종류 탭에서 쿠폰 만들기 (BOOTH-10) | ✅ |  |
| issue | 발급 탭에서 전체 입장권에 1장 발급 (BOOTH-11) | ✅ |  |
| wallet | 보유자 ?view=coupons 지갑에 쿠폰이 보이고 QR이 열림 (COUPON-07) | ✅ |  |
| scan-redeem | 관리자 스캔 탭(가짜 카메라)으로 사용 처리 → 판정에 쿠폰 이름 (BOOTH-12) | ✅ | {"verdict":"[E2E] 웰컴 커피이 부스 쿠폰은 이게 마지막LC3LZ4BFOV5O · [E2E] 웰컴 커피 사용 처리했어요."} |
| holder-used | 보유자 화면에 `쿠폰을 사용했어요` (WS COUPON) | ✅ |  |
| rescan | (−) 같은 쿠폰 QR을 다시 스캔 → 거부 | ✅ | {"verdict":"사용 못 함이미 사용한 코드예요."} |
| mgr-list | 관리자 쿠폰 목록 탭에 사용함 1 (BOOTH-13) | ✅ | {"tabs":"전체 1미사용 0사용함 1무효 0"} |
| console-list | 콘솔 쿠폰 발급 내역에 사용함 (COUPON-04) | ✅ | {"row":"[E2E] 웰컴 커피[E2E] F31 12190614179x 커피LC3LZ4BFOV5Otaijun+f31-12190614179x-holder@localhost.localdomain12. 19. 오후 03:14사용함1"} |
| reissue | 콘솔 `링크 다시 보내기` → 새 링크 메일 (항상 메일) | ✅ |  |
| old-link | (−) 예전 링크 → 링크를 열 수 없어요 (404) | ✅ |  |
| signin-promise | 새 링크는 콘솔 안내대로 패스키로 바로 로그인 (`패스키는 그대로라 새 링크에서 바로 로그인`) | ❌ | 새 링크가 다시 메일 인증번호부터 요구함 (콘솔 확인창 문구와 다름) |
| signin | 새 링크에서 다시 로그인 → 콘솔 (BOOTH-07, 기존 패스키 사용) | ✅ |  |
| revoke | 콘솔에서 관리자 해지 (BOOTH-05) | ✅ |  |
| revoke-open | 해지 확인창 문구대로 열려 있던 관리자 화면이 바로 닫힘 (조작 없이 8초 대기) | ❌ | 열린 현황 화면이 그대로 남음 — 다음 서버 요청 때에야 닫힘 |
| revoke-next | (−) 해지 뒤 다음 조작(쿠폰 목록) → `관리자 권한이 해지됐어요`, 링크 410 | ✅ |  |
| cleanup | 정리: 단말 토큰 폐기, 부스 삭제 | ✅ | "terminal token 200, booth delete 200" |

### F32 부스 단말과 입장 시 자동 지급 — ⚠️ 경고

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| event | 테스트 이벤트, 부스(+단말 1), 쿠폰 종류, 보유자 준비 | ✅ | {"sid":95,"boothId":35,"terminal1":"g-aaql2wko"} |
| add-terminal | 부스 카드 `단말 추가` + 담당자 이메일 → 연결 QR 모달, 담당자 초대 메일 (BOOTH-02) | ✅ | {"terminal2":"g-lvviklnr"} |
| gate | 입장 게이트(장소 메인홀) 만들고 `쿠폰 부여 설정`에서 입장 시 자동 지급 켜기 (GATE-13) | ✅ |  |
| connect | 게이트 태블릿과 부스 태블릿(단말 1)을 설정 링크+인증번호로 연결 (BOOTH-03) | ✅ | {"shelf":"[E2E] 입장 기념 스티커아직 지급 전"} |
| shelf-empty | 아직 한 장도 주지 않은 쿠폰은 부스 선반에 `모두 사용`으로 보이지 않음 | ✅ |  |
| admit-grant | 보유자 입장 QR을 게이트에 → `입장` + `쿠폰 지급 · …` (GATE-05, GATE-13) | ✅ | {"verdict":"입장쿠폰 지급 · [E2E] 입장 기념 스티커XX6ABZVLO2CZ기록"} |
| wallet | 보유자 지갑에 자동 지급 쿠폰 1장 (COUPON-07) | ✅ |  |
| booth-entry-qr | (−) 부스 단말에 입장권(퇴장) QR → `입장 QR이에요…` 거부 | ✅ | {"verdict":"거부입장 QR이에요. 관람객 화면의 쿠폰에서 쓸 쿠폰의 QR을 열어 달라고 해 주세요.거부됨"} |
| booth-redeem | 부스 단말이 쿠폰 QR을 읽어 사용 처리 → 헤드라인 쿠폰 이름, 보유자 `쿠폰을 사용했어요` | ✅ | {"verdict":"[E2E] 입장 기념 스티커이 부스 쿠폰은 이게 마지막XX6ABZVLO2CZ사용됨"} |
| booth-offline | (−) 부스 단말이 오프라인이면 큐에 넣지 않고 `연결 안 됨` (GATE-09) | ✅ | {"verdict":"연결 안 됨서버에 연결되지 않아 쿠폰을 처리하지 못했어요. 연결을 확인하고 다시 비춰 주세요.보류"} |
| booth-tabs | 부스 단말 하단 탭: 스캔·현황·쿠폰 종류·발급·쿠폰 목록·알림판 (BOOTH-04) | ✅ | {"kpi":"입장권1지금 장내1지급한 쿠폰1사용된 쿠폰1"} |
| staff-signin | 담당자(단말 2) 휴대폰 OTP + 패스키 등록 | ✅ |  |
| use-as-terminal | 관리자 폰을 담당 단말로 전환 → /tickets/gate 부스 스캐너 (BOOTH-09) | ✅ |  |
| take-back | 담당자 해지 → 폰에 넘긴 단말 토큰 회수 (다시 열면 미연결 화면) | ✅ |  |
| cleanup | 정리: 게이트 삭제, 단말 토큰 폐기, 부스 삭제 | ✅ | "terminal token 200, terminal token 200, gate token 200, gate delete 200, booth delete 200" |

문제 기록:
- `[F32-booth] HTTP 502 POST /api/gates/g-aaql2wko/scan`

### F33 콘솔 쿠폰 발급 규칙 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| event | 테스트 이벤트 만들기 | ✅ | {"sid":96} |
| booth | 부스 만들기 (COUPON-01, API) | ✅ |  |
| tickets | 입장권 2장: A는 휴대폰 등록(좌석 `=1+2`), B는 미등록 | ✅ | {"a":"32IT3ZPQOUBD","b":"KAMXLQAJY45P"} |
| offer | 쿠폰 탭에서 쿠폰 종류 추가 (COUPON-02) | ✅ | {"offerId":23} |
| give2 | 1인당 2장 발급 → 전체(미등록 포함) 2장에 4장 (COUPON-03) | ✅ |  |
| give2-again | (−) 다시 실행해도 목표 장수라 4장 그대로 | ✅ |  |
| wallet | 보유자 A 지갑에 쓸 수 있는 쿠폰 2장 (COUPON-07) | ✅ |  |
| void | 발급 내역에서 A의 쿠폰 1장 무효화 (COUPON-05) | ✅ |  |
| topup | 다시 발급 → A에게만 1장 보충 | ✅ |  |
| restore-replaced | (−) 보충으로 대체된 무효 쿠폰 되살리기 → 건너뜀 (#43 회귀) | ✅ |  |
| redeem | 상세에서 B의 쿠폰 1장 운영자 사용 처리 | ✅ |  |
| unredeem | (−) 사용한 쿠폰을 미사용으로 되돌리기 → 건너뜀 | ✅ |  |
| bulk-mixed | 여러 장 무효화: 미사용·사용함 섞어도 한 번에 바뀜, 범위 밖 0장은 400 | ✅ | {"changed":2} |
| csv | 쿠폰 CSV: BOM, 머리글, KST 시각, 상태 문구, 테스트 이벤트 이메일 원문, 수식 방지 (COUPON-06) | ✅ | {"rows":5} |
| detail | 콘솔 입장권 상세의 쿠폰 기록 (COUPON-08) | ✅ | {"part":"쿠폰[E2E] 굿즈 교환권미사용[E2E] F33 12190616295w 굿즈[E2E] 굿즈 교환권무효[E2E] F33 12190616295w 굿즈[E2E] 굿즈 교환권미사용[E2E] F33 12190616295w 굿"} |
| cleanup | 정리: 단말 토큰 폐기, 부스 삭제 | ✅ | "terminal token 200, booth delete 200" |

### F34 보유자 일행 초대 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| event | 테스트 이벤트와 보유자 A | ✅ | {"sid":98,"a":"UG4A5YM3HQH3"} |
| settings | 콘솔 초대 설정: 모든 입장권 1명, 일행 모두에게 상태 공개 (GROUP-01) | ✅ |  |
| invite-b | A가 ?view=group에서 B 초대 → `[…] 초대 입장권이 도착했어요` 메일 (GROUP-04) | ✅ | {"pill":"등록 대기"} |
| invite-full | (−) 두 번째 초대는 인원 초과: 버튼 대신 `1명 모두 초대했어요`, API 409 | ✅ |  |
| resend | 초대 메일 다시 보내기 1회 → 같은 링크 메일 (GROUP-06) | ✅ |  |
| resend-429 | (−) 바로 또 다시 보내기 → 429 `조금 전에 다시 보냈어요. 10분 뒤에` | ✅ |  |
| rename | 부를 이름 바꾸기 민지 → 지수 (GROUP-05) | ✅ |  |
| b-claim | B가 메일 링크로 열면 초대 환영 화면 → 등록 (GROUP-08) | ✅ | {"hero":"t***@localhost.localdomain 님이 초대했어요[E2E] F34 1219061643qd에함께 가요일시12. 19. (토) 오후 4:00장소E2E 홀일행2명이 함께해요"} |
| b-free | 초대 입장권은 0원 (REV-02) | ✅ | {"revenue":10000,"free":1,"invited":1} |
| a-sees-b | A의 일행 화면에 B가 등록됨 → 콘솔 입장 처리 뒤 `입장` 상태 (GROUP-03) | ✅ | {"before":"미입장","after":"15:16 입장"} |
| console-group | 콘솔 A 상세의 일행 블록과 입장권별 초대 인원 2명으로 변경 (GROUP-02) | ✅ |  |
| cancel-c | A가 C를 초대한 뒤 취소 → `[…] 초대가 취소되었어요` 메일 (GROUP-07) | ✅ |  |
| c-link | (−) 취소된 초대 링크는 열리지 않음 (404) | ✅ |  |
| cancel-b | (−) 등록을 마친 B의 초대는 취소할 수 없음 (409) | ✅ |  |

### F35 혼잡도 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | 테스트 이벤트, 장소 메인홀 게이트, 보유자 3명(A·B 등록, C 등록) | ✅ | {"sid":99,"gate":"g-d577gvmf"} |
| policy-invalid | (−) 보통 기준 ≥ 혼잡 기준이면 저장 거부 | ✅ |  |
| capacity | 혼잡도 설정에서 메인홀 정원 2명 저장 → 보유자에게 WS CROWDING (TIX-09) | ✅ |  |
| card-empty | 입장 전 보유자 화면 혼잡도 카드: 메인홀 0명 (LIVE-04) | ✅ | {"zones":"[{\"zone\":\"메인홀\",\"inside\":0,\"capacity\":2,\"share\":0,\"percent\":0,\"basis\":\"CAPACITY\",\"level\":\"EMPTY\"}]","shown":"지금 붐비는 정도실시간메인홀비어 있음0명정원 2명 중 0%정원이 정해진 곳은 정원 대비, 그 밖은 가장 붐비는 곳 기준"} |
| a-in | A가 게이트 스캔으로 입장 → B 화면 카드가 WS로 1명·정원 2명 중 50%·보통 (GATE-14) | ✅ | {"row":"메인홀보통1명정원 2명 중 50%"} |
| b-in | B도 입장 → 2명·100%·혼잡, 콘솔 장소별 2명 | ✅ | {"row":"메인홀혼잡2명정원 2명 중 100%","since":1797661043901} |
| staff-not-counted | (−) C를 콘솔 입장 처리로 입장시키면 혼잡도에 잡히지 않음 (장소 없음) | ✅ | {"occupancy":"{\"inside\":3,\"everEntered\":3,\"tickets\":3,\"bound\":3,\"stillInside\":[{\"ticket_id\":187,\"seat\":null,\"holder_email\":\"taijun+f35-1219061659xb-a@localhost.localdomain\",\"inside_since\":\"2026-12-19T06:17:19.706Z\""} |
| crowding-viewer | (−) 패스키 확인 안 한 브라우저는 토큰만으로 혼잡도를 읽을 수 없음 (다른 보유자 API처럼 viewer 필요) | ✅ |  |
| cleanup | 정리: 게이트 토큰 폐기와 삭제 | ✅ | "gate token 200, gate delete 200" |

### F36 장내 채팅과 운영 — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | 테스트 이벤트와 보유자 A·B·C(휴대폰 등록) | ✅ | {"sid":101} |
| locked | (−) 입장 전에는 채팅 탭이 `채팅 · 입장 후 이용`으로 잠김, API 403 (TIX-30, COMM-02) | ✅ |  |
| rules | 채팅 규칙: 입력 간격 0초, 인기 고정 좋아요 2, 자동 가림 신고 2 (COMM-10) | ✅ |  |
| enter | 콘솔 발급 현황 상세의 `입장 처리`로 A 입장, B·C도 입장 (TIX-19) | ✅ |  |
| write | A가 쓰면 B 화면에 WS CHAT으로 나타남 (COMM-03) | ✅ | {"nickname":"주주황 부엉이"} |
| reply | B가 A 글에 답장 → A 화면에 인용과 함께 보임 | ✅ |  |
| hot | 좋아요 2개(B·C) → A 글이 인기로 자동 고정 (COMM-04) | ✅ |  |
| own-like | (−) 내 글에는 좋아요를 누를 수 없음 (400) | ✅ |  |
| report | 신고 2건(B·C) → A의 두 번째 글이 자동으로 가려짐, WS CHAT_HIDE (COMM-05) | ✅ |  |
| console-feed | 콘솔 메시지 피드: 가려짐·신고 표시, `다시 보이기`로 되살림, `고정` (COMM-08) | ✅ | {"row":"주황 부엉이12. 19. 오후 03:17 · K3MAAIXFQKD5E2E 12190617319w 신고될 글 0 0가려짐다시 보이기채팅 제한차단"} |
| notice | 공지(고정 + 알림판 + 입장권 화면에 알림) → 보유자 ALERT 배너, 알림판 글 (COMM-06, COMM-07) | ✅ |  |
| alert-dismiss | 알림 닫기 → 새로고침해도 다시 안 보임 (로컬) | ✅ |  |
| alert-off | 콘솔에서 공지 알림 내리기 | ✅ |  |
| mute | C를 채팅 제한 → C는 쓰지 못함(문구, API 403), 읽기는 됨 (COMM-09) | ✅ |  |
| ban | C를 차단 → B 화면에서 C의 글이 사라지고 C에게 차단 문구 (WS CHAT_HIDE) | ✅ |  |
| rules-copy | 채팅 규칙 문구가 서버 동작과 맞음 (퇴장해도 쓸 수 있으니 "장내에 있을 때만 쓸 수 있어요"가 아니어야 함) | ✅ |  |
| after-exit | A가 퇴장한 뒤에도 쓸 수 있음 (서버 기준, 기대값 주의) | ✅ |  |
| cooldown | (−) 입력 간격 60초로 바꾸면 바로 다시 쓸 때 429 | ✅ |  |

### F37 알림판·부스 글 승인·행사장 탭 — ❌ 실패

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | 테스트 이벤트, 보유자 A(입장), 부스와 부스 관리자(OTP+패스키) | ✅ | {"sid":104} |
| op-post | 콘솔 운영 글(사진 포함) 올리기 → 보유자 알림판에 WS ADS로 나타남 (LIVE-02, LIVE-01) | ✅ |  |
| views | 보유자가 글을 열면 조회 1, 다시 열어도 1 (중복 제외) | ✅ | {"meta":"15:18 올림 · 조회 1","row":"게시 중[E2E] 1219061802ls 운영 글운영팀운영 공지12. 19. 오후 03:18 – 종일1수정내리기삭제"} |
| booth-post | 부스 관리자 `알림판` 탭에서 할인 글 승인 요청 → 콘솔 `승인 대기 1건` (BOOTH-14, LIVE-03) | ✅ |  |
| reject | (−) 반려(사유 포함) → 보유자에게 안 보이고 관리자에게 반려 사유 | ✅ | {"item":0} |
| approve | 관리자가 고쳐서 다시 요청 → 콘솔 승인 → 보유자 알림판에 보임 (WS ADS) | ✅ |  |
| hide-delete | 운영 글 내리기 → 보유자에게 사라짐, 삭제(확인창) → 콘솔 목록에서 사라짐 | ✅ |  |
| venue-text-link | 안내문·링크 섹션 추가 (VENUE-01, VENUE-02) | ✅ |  |
| venue-timetable | 타임테이블: 오늘 날짜, 10:00–11:00·14:00–15:00 일정 (VENUE-05) | ❌ | locator.fill: Timeout 30000ms exceeded. \| Call log: \| [2m  - waiting for locator('form.venue-editor').locator('input[aria-label="날짜"]')[22m \|  |
| cleanup | 정리: 단말 토큰 폐기, 부스 삭제 | ✅ | "terminal token 200, booth delete 200" |

### F38 얼굴 입장(실패 경로만) — ⚠️ 경고

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | 테스트 이벤트와 보유자 A(휴대폰 등록, 가짜 카메라) | ✅ | {"sid":105} |
| enable | 콘솔 이벤트 설정에서 `얼굴 입장 사용` 켜기(필수 아님) (FACE-05) | ✅ |  |
| consent | 보유자 `입장권 관리`의 얼굴 입장: 동의 → `동의를 기록했어요` (FACE-01, FACE-02) | ✅ |  |
| enrol-503 | (−) 셀피 촬영 후 등록 → `얼굴 인식 서비스를 사용할 수 없어요…` (503) (FACE-03) | ✅ | {"error":"얼굴 인식 서비스를 사용할 수 없어요. 안내 데스크에서 도움을 받아 주세요."} |
| withdraw | 동의 철회(화면에 철회 버튼이 없어 API) → 동의 없음 상태로 돌아감 (FACE-04) | ✅ | {"withdrawButtonOnScreen":false} |
| inside | (−) 장내에 있으면 등록 거부: 화면 안내 + API 409 | ✅ |  |
| gate-connect | 얼굴 레인을 끈 채로 게이트 태블릿 연결 | ✅ |  |
| face-lane | 얼굴 레인을 약 8초 켜 둠: 서비스 장애면 3번 실패 뒤 스스로 꺼지고 안내해야 함 (GATE-10, FACE-06) | ✅ | {"seconds":6.4,"statuses":[503,503,503]} |
| face-lane-off | 얼굴 레인을 껐고 더 이상 /face 요청이 없음 (시도 기록 중단) | ✅ | {"calls":3} |
| face-only | (−) 얼굴 전용 이벤트에 QR → `이 이벤트는 얼굴 인식으로만 입장할 수 있어요.` | ✅ | {"verdict":"거부이 이벤트는 얼굴 인식으로만 입장할 수 있어요.거부됨 1"} |
| cleanup | 정리: 얼굴 입장 끄기, 게이트 토큰 폐기·삭제 | ✅ | "face off 200; gate token 200, gate delete 200" |

문제 기록:
- `[F38-a] HTTP 503 POST /api/tickets/105/I4hMibJIusmV4iTwPWdCdQ/face/enroll`
- `[F38-gate] HTTP 503 POST /api/gates/g-bqpthpmp/face`
- `[F38-gate] HTTP 503 POST /api/gates/g-bqpthpmp/face`
- `[F38-gate] HTTP 503 POST /api/gates/g-bqpthpmp/face`

### F39 관리자 데이터: 개요 → 로그 → 저장한 보기 → 내보내기 → /x/ → 닫기 — ❌ 실패

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | [E2E] 테스트 이벤트 만들기, 입장권 1장 발급(메일 없이), 콘솔 입장 처리 1건 | ✅ | {"reused":34} |
| denied | (−) canAccounts 없는 계정(org)은 /admin/data "권한이 없어요", API 403 (DATA-01) | ✅ |  |
| layout | 데이터 화면: 관리 메뉴 탭과 개요/로그/내보내기 전환 (DATA-01) | ❌ | switch 개요,내보내기 |

### F40 비밀번호 변경·리셋 (API만 있음) — ✅ 통과

| 단계 | 내용 | 결과 | 비고 |
|---|---|---|---|
| setup | owner가 1회용 계정 3개를 만든다 (일반 T, 소유자 O, 잠금용 L) | ✅ | {"T":15,"O":16,"L":17} |
| two-sessions | T가 두 브라우저에서 로그인한다 | ✅ |  |
| no-csrf | (−) CSRF 헤더 없는 비밀번호 변경은 403 (ACC-04) | ✅ |  |
| empty-current | (−) 현재 비밀번호가 비면 400 "현재 비밀번호를 입력해 주세요." (ACC-08) | ✅ |  |
| wrong-current | (−) 현재 비밀번호가 틀리면 403 "현재 비밀번호가 일치하지 않아요." (ACC-08) | ✅ |  |
| short-new | (−) 새 비밀번호가 10자 미만이면 400 (ACC-08) | ✅ |  |
| change | 맞는 현재 비밀번호로 바꾸면 성공하고 바꾼 세션은 남는다 (ACC-08) | ✅ |  |
| other-session-cut | (−) 같은 계정의 다른 세션은 다음 요청에서 끊긴다 (ACC-07) | ✅ |  |
| old-refused | (−) 옛 비밀번호는 401, 새 비밀번호로는 로그인된다 | ✅ |  |
| reset-short | (−) owner 리셋도 10자 미만이면 400 (ACC-26) | ✅ |  |
| reset | owner가 T의 비밀번호를 리셋한다 (ACC-26) | ✅ |  |
| reset-cuts | (−) 리셋하면 T의 열린 세션이 모두 끊긴다 (ACC-07) | ✅ |  |
| reset-login | 리셋한 비밀번호로 로그인된다 | ✅ |  |
| self-reset | (−) owner가 자기 비밀번호를 현재 비밀번호 없이 리셋할 수 없어야 한다 (ACC-26 결함 후보) | ✅ |  |
| reset-unlocks | (−) 잠긴 계정을 owner가 리셋하면 새 비밀번호로 로그인되어야 한다 (ACC-02, ACC-26) | ✅ |  |
| cleanup | 1회용 계정 3개 삭제 (ACC-25) | ✅ |  |
