# 묶음 B 발견 — 링크 도구 (2026-12-18 스테이지 점검)

## 상태 (이어서 할 때 여기부터)

| 흐름 | 파일 | 상태 | 결과 |
|---|---|---|---|
| F04 | `e2e/flows/F04-content-link.mjs` | 완료 | 21/21 통과 |
| F05 | `e2e/flows/F05-other-device.mjs` | 완료 | 8/8 통과 |
| F06 | `e2e/flows/F06-limits.mjs` | 완료 | 15/15 통과 |
| F07 | `e2e/flows/F07-password.mjs` | 완료 | 11/11 통과 |
| F08 | `e2e/flows/F08-url-bulk.mjs` | 완료 | 13/15 (실패 2 = 버그 B-1, B-2) |
| F09 | `e2e/flows/F09-artwork-requests.mjs` | 완료 | 19/21 (실패 2 = 버그 B-3, B-4) |
| F10 | `e2e/flows/F10-import.mjs` | 완료 | 20/21 (실패 1 = 버그 B-5) |
| F11 | `e2e/flows/F11-isolation.mjs` | 완료 | 16/17 (실패 1 = 버그 B-6) |

- 묶음 전용 도우미는 `e2e/lib-b.mjs`, 상태는 `e2e/.state/b.json`(`F04.linkId` 등)에 있다.
- 실행: `bash e2e/run.sh F05`. 흐름마다 새 이름(`BRUN` = RUN + 무작위 2자)으로 새 데이터를 만들므로 다시 돌려도 충돌하지 않는다. F11은 F04·F09가 남긴 상태(`F04.*`, `F09.*`)를 쓰므로 그 둘을 먼저 돌린다.
- 합계 129단계 중 123 통과. 실패 6개는 모두 아래 버그(B-1~B-6)이며, 고쳐질 때까지 빨간색으로 남도록 올바른 동작을 기대값으로 둔다(soft).
- 만든 데이터(남겨 둠): org 계정의 `[E2E] F04~F11 …` 링크·콘텐츠·작품, org2의 `[E2E] F11 … org2 링크`. 지운 것은 F10·F11이 삭제 시험용으로 만든 콘텐츠 2개와 링크 2개뿐이다. 실데이터는 읽지도 바꾸지도 않았다(owner의 `/admin/artworks`·인박스는 `[E2E]` 작품·링크로 걸러 읽기만).

## 버그

| id | 흐름/단계 | 현상 → 기대 | 재현 | 코드 위치 | 심각도 | 수정 제안 |
|---|---|---|---|---|---|---|
| B-1 | F08 `link02-title51` | 링크 만들기가 서버에서 거절되면(51자 제목, http/https가 아닌 주소 등) 화면에 서버 사유 대신 영어 `Failed to create link`가 뜬다. 서버는 `{"error":"링크 제목은 50자 이내로 입력해 주세요."}`를 보낸다. 제목 입력에는 maxLength도 없다. | `/links/new`에서 외부 주소를 넣고 제목을 51자로 → `링크 만들기` | `frontend/apps/link/src/api.ts:30` (`createLink`가 본문을 버림), 같은 패턴 `api.ts:14,20,36,72`(`deleteLink` 실패도 영어). 제목 칸 `LinkCreate.tsx:163` | 중간 | `createLink`/`deleteLink`에서 `issueRecipient`처럼 `data.error`를 읽어 던진다. `#title`에 `maxLength={50}`. |
| B-2 | F08 `link08-rownum` | CSV 일괄 발급 결과의 실패 행 번호가 미리보기의 `#`와 다르다. `필수 값 없음` 행을 빼고 보낸 배열 기준으로 서버가 번호를 매기므로, 미리보기 3번 행의 실패가 `2행 not-an-email - …`로 표시된다. 운영자가 엉뚱한 행을 고치게 된다. | 콘솔 `수신자 발급` 탭에 `이메일,메모` / `c,…` / `,메모만` / `not-an-email,…` CSV → 발급 | `frontend/shared/src/components/BulkImport.tsx:152`(행을 걸러서 보냄), `:237`(서버 `row`를 그대로 표시); 서버 `LinkController.java:286`(`index + 1`) | 중간 | `submit()`에서 보낸 행의 원래 index를 기억했다가 결과 `row`를 원래 번호로 바꿔 표시한다. 같은 컴포넌트를 쓰는 초대장(`InviteAdmin.tsx:309`)·입장권 일괄 발급에도 같은 영향이 있는지 함께 본다. |
| B-3 | F09 `art01-stale-error` | 수신자 작품 요청이 거절되면(409·400) 서버 사유 대신 늘 같은 일반 문구 `상태가 변경되었거나 지금 처리할 수 없는 요청입니다…`가 뜬다. 서버는 `{"error":"상태가 변경되었습니다. 새로고침 후 다시 시도해 주세요."}`, `현재 홀딩 요청을 할 수 없는 작품입니다.` 같은 구체적 사유를 보낸다(F09 `art01-api-error`로 확인). 관리자 인박스 처리(`submit`)도 같은 `send()`를 쓴다. | 관리자가 B의 홀딩을 승인한 직후(수신자 A 화면의 15초 폴링 전) A가 `관심 해제` | `frontend/apps/link/src/components/ArtworkRequests.tsx:55`(`body.detail \|\| body.message`만 읽음) ↔ `src/main/java/com/plink/controller/ApiErrors.java:17-20`(`error` 키) | 낮음 | `body.error \|\| body.detail \|\| body.message`로 읽는다. 409면 화면 상태도 다시 불러온다(이미 `refresh()` 호출함). |
| B-4 | F09 `link04-settings` | 작품 선택(SELECTION) 링크의 `링크 설정`을 저장할 수 없다. 대상 select가 `여기서 만든 콘텐츠`로 열리지만 `#settings-content`에 이 링크의 스냅샷 콘텐츠 옵션이 없어 값이 비고, `required` 검증에 막혀 아무 요청도 가지 않는다(오류 표시도 없음). 만료·최대 열람·비밀번호도 못 바꾼다. 옵션에는 다른 콘텐츠가 있어 고르면 작품 선택 링크가 다른 콘텐츠로 바뀌어 버린다. | 작품 선택 링크 → `?tab=settings` → `최대 열람` 변경 → `저장하고 바로 적용` | `frontend/apps/link/src/components/LinkAdmin.tsx:457-465`(옵션은 `fetchContents()`), `src/main/java/com/plink/repository/ContentRepository.java:37-38`(목록에서 SELECTION 제외) | 중간 | 링크 상세에 콘텐츠 종류를 내려 주고, SELECTION이면 대상 칸을 "작품 선택 N점(바꿀 수 없음)"으로 보여 주고 PUT에서 `contentId`를 빼고 보낸다. |
| B-5 | F10 `cont03-imported-title` | PDF·웹페이지에서 가져온 콘텐츠는 편집 화면에서 전시 정보(제목·소개·열)가 통째로 숨겨져, 파일명에서 만든 제목(`[E2E]_F10_x.pdf` → `[E2E] F10 x`)을 바꿀 방법이 없다. 목록·링크 선택지·수신자 화면 제목에 파일명이 그대로 남는다. | `?source=pdf`로 가져오기 → 편집 화면에 `#content-title`이 없음 | `frontend/apps/link/src/components/ContentCreate.tsx:242`(`!importedContent &&`) | 낮음 | 가져온 콘텐츠도 `전시 제목` 칸은 보여 준다(소개·열은 의도에 따라). 의도된 제한이라면 이 항목은 닫는다. |
| B-6 | F11 `link13-slug-passkey` | 수신자 주소 GET은 slug가 발급 계정과 다르면 404인데(`/api/links/s/e2e-org2/<org 코드>` → 404), 같은 주소의 패스키 시작 `POST /api/links/s/e2e-org2/<org 코드>/passkey/options`는 slug를 보지 않고 200을 준다. 작품 요청·작품 상태 SSE의 slug 경로도 slug를 받기만 하고 검사하지 않는다. 코드 자체가 비밀이라 직접 피해는 작지만 "slug가 다르면 그 주소가 아니다"는 규칙이 엔드포인트마다 다르다. | 익명 context에서 `POST /api/links/s/<다른 slug>/<코드>/passkey/options {"choice":"new"}` | `src/main/java/com/plink/controller/PasskeyController.java:11,20-35`(slug 미사용), `ArtworkRequestController.java:19,23`, `ArtworkStatusController.java:15` ↔ `LinkController.java:353`(`addresses.matches`) | 낮음 | slug가 있으면 `LinkAddresses.matches`로 확인해 404를 준다(초대장 게스트 쪽 §4-12와 함께). |
| B-7 | F08 `link08-submit` | 형식이 틀린 이메일(`not-an-email`)도 서버 사유가 `수신자 이메일을 입력해 주세요.`라서 빈칸처럼 읽힌다. 반대로 점 없는 `a@b`는 서버가 받는다(링크 만들기 폼은 거절). | 콘솔 CSV 일괄 발급에 `not-an-email` 행 | `src/main/java/com/plink/service/LinkService.java:160-164` | 낮음 | 빈값과 형식 오류의 문구를 나누고(`이메일 형식을 확인해 주세요.`), 서버 검증을 `recipientValidation.ts`와 같은 규칙으로 맞춘다. |

## 확인한 현재 동작(결함으로 보지 않음)

- 폐기된 수신자 주소를 GET해도 `링크 열림`(INITIAL_OPEN)이 기록된다(F06 `link10-revoked-open`). "주소가 도착했다"는 신호라 의도로 본다. 운영자가 "비활성화했는데 열람 기록이 늘었다"고 헷갈릴 수 있으니 문구 검토 정도.
- 같은 링크에 같은 이메일을 여러 번 발급할 수 있다(F08 `link09-dup`). 링크에는 재발급 API가 없어서 이것이 패스키 분실 시 유일한 재발급 경로다.
- 콘솔 CSV 일괄 발급은 이메일 형식·파일 안 중복을 미리 걸러 내지 않고 서버의 줄별 결과로 보여 준다(`BulkImport.tsx:73-75`의 의도된 분기).
- 제목 없는 링크는 삭제 확인에서 입력 없이 바로 지워진다(F11 `link12-untitled`). 제목이 있을 때만 타이핑을 요구하는 설계.
- 작품 요청이 걸린 원본 콘텐츠 삭제는 409지만, 사유는 `작품 요청 이력…`이 아니라 스냅샷 링크가 참조한다는 `이 콘텐츠를 쓰고 있는 링크가 1개 있어요…`가 먼저 나온다(F11 `cont01-requests`).
- 동기화 기기 시험에서 같은 자격증명을 두 가상 인증기가 번갈아 쓰면 서명 카운터 역행으로 `등록한 패스키로 다시 시도해 주세요.`가 난다. 실제 동기화 패스키는 카운터 0이라 해당 없음, 복제 탐지로서 올바른 동작이다(F05는 순서를 바꿔 피함).

## 테스트하지 못한 것

- canLinks가 없는 계정으로 `/links/requests`(scope 가드 없음, FEATURES 파트 B §9-8): 테스트 계정 4개가 모두 canLinks를 가져서 재현할 계정이 없다. 계정을 새로 만드는 것은 묶음 A(F01) 영역이라 하지 않았다. 코드상 화면은 열리고 목록 API가 403 → `요청 목록을 불러오지 못했습니다.`가 된다(`App.tsx:92`).
- 서버 413(업로드 100MB 초과): 화면이 100MB 넘는 PDF를 올리기 전에 막아서(`api.ts:121`) 서버까지 가지 않는다. 스테이지에 100MB를 직접 올리는 것은 하지 않았다.
- URL 가져오기 성공 경로, 리디렉션 3회 초과, 8MB 초과, 30초 시간 초과: 스테이지가 외부 페이지를 가져와야 해서 거절 경우(루프백·localhost·사설·링크로컬·IPv6 루프백·ftp·userinfo)만 봤다.
- 메일 발송 실패(`mailFailed`, `메일을 보내지 못했어요…`): 스테이지 SMTP를 끌 수 없다.
- 패스키 의례 120초 만료, 이미지 grant 30분 만료, 미참조 업로드 24시간 정리, 홀딩 자동 만료(ART-06): 시간 대기가 필요해 이번 흐름에서 뺐다(ART-06은 승인 종료 시각을 2~3분 뒤로 두는 장시간 흐름으로 따로 돌릴 수 있다).
- 다른 holder의 패스키로 등록된 링크에 응답하는 경우(403 `이 링크에 등록된 패스키가 아니에요.`): 브라우저가 allowCredentials로 걸러서 화면에서는 만들 수 없다. 다른 기기 차단은 F05에서 화면 문구로 확인했다.
- 콘텐츠 대상 링크에서 수신자 비활성화 → 열린 화면이 SSE `unavailable`로 닫히는 것(LINK-20), 판매 상태를 `/admin/artworks`에서 바꾸는 것(CONT-10): 앞은 시간이 남으면 F06에 붙일 수 있고, 뒤는 실제 작품 변경 위험 때문에 읽기만 했다.

## 하네스 메모

- `lib.mjs`의 메일 제목 디코더가 붙어 있는 RFC 2047 조각 사이 공백을 남겨서 긴 한글 제목이 깨졌다(`보호  링크가`). 코디네이터가 `lib.mjs`에서 고쳤다. `lib-b.mjs`의 `mailTo()`는 공백을 무시하고 비교하므로 그대로 둔다.
- 실행 중에 메일함이 비워진 적이 있다. `mailTo()`/`mailsTo()`는 메일함 위치가 아니라 실행마다 다른 주소로만 찾는다.
- `RUN`은 분 단위라 같은 분에 다시 돌리면 이메일이 겹쳐 서버가 `existing`을 권한다(F05에서 겪음). 그래서 묶음 B는 `BRUN`을 쓴다.
