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
| F10 | `e2e/flows/F10-import.mjs` | 작성중 | |
| F11 | `e2e/flows/F11-isolation.mjs` | 대기 | |

- 묶음 전용 도우미는 `e2e/lib-b.mjs`, 상태는 `e2e/.state/b.json`(`F04.linkId` 등)에 있다.
- 실행: `bash e2e/run.sh F05`. 흐름마다 새 RUN으로 새 데이터를 만들므로 다시 돌려도 충돌하지 않는다.

## 버그

| id | 흐름/단계 | 현상 → 기대 | 재현 | 코드 위치 | 심각도 | 수정 제안 |
|---|---|---|---|---|---|---|
| B-1 | F08 `link02-title51` | 링크 만들기가 서버에서 거절되면(51자 제목, http/https가 아닌 주소 등) 화면에 서버 사유 대신 영어 `Failed to create link`가 뜬다. 서버는 `{"error":"링크 제목은 50자 이내로 입력해 주세요."}`를 보낸다. 제목 입력에는 maxLength도 없다. | `/links/new`에서 외부 주소를 넣고 제목을 51자로 → `링크 만들기` | `frontend/apps/link/src/api.ts:30` (`createLink`가 본문을 버림), 같은 패턴 `api.ts:14,20,36,72`(`deleteLink` 실패도 영어). 제목 칸 `LinkCreate.tsx:163` | 중간 | `createLink`/`deleteLink`에서 `issueRecipient`처럼 `data.error`를 읽어 던진다. `#title`에 `maxLength={50}`. |
| B-2 | F08 `link08-rownum` | CSV 일괄 발급 결과의 실패 행 번호가 미리보기의 `#`와 다르다. `필수 값 없음` 행을 빼고 보낸 배열 기준으로 서버가 번호를 매기므로, 미리보기 3번 행의 실패가 `2행 not-an-email - …`로 표시된다. 운영자가 엉뚱한 행을 고치게 된다. | 콘솔 `수신자 발급` 탭에 `이메일,메모` / `c,…` / `,메모만` / `not-an-email,…` CSV → 발급 | `frontend/shared/src/components/BulkImport.tsx:152`(행을 걸러서 보냄), `:237`(서버 `row`를 그대로 표시); 서버 `LinkController.java:286`(`index + 1`) | 중간 | `submit()`에서 보낸 행의 원래 index를 기억했다가 결과 `row`를 원래 번호로 바꿔 표시한다. 같은 컴포넌트를 쓰는 초대장(`InviteAdmin.tsx:309`)·입장권 일괄 발급에도 같은 영향이 있는지 함께 본다. |
| B-3 | F09 `art01-stale-error` | 수신자 작품 요청이 거절되면(409·400) 서버 사유 대신 늘 같은 일반 문구 `상태가 변경되었거나 지금 처리할 수 없는 요청입니다…`가 뜬다. 서버는 `{"error":"상태가 변경되었습니다. 새로고침 후 다시 시도해 주세요."}`, `현재 홀딩 요청을 할 수 없는 작품입니다.` 같은 구체적 사유를 보낸다(F09 `art01-api-error`로 확인). 관리자 인박스 처리(`submit`)도 같은 `send()`를 쓴다. | 관리자가 B의 홀딩을 승인한 직후(수신자 A 화면의 15초 폴링 전) A가 `관심 해제` | `frontend/apps/link/src/components/ArtworkRequests.tsx:55`(`body.detail \|\| body.message`만 읽음) ↔ `src/main/java/com/plink/controller/ApiErrors.java:17-20`(`error` 키) | 낮음 | `body.error \|\| body.detail \|\| body.message`로 읽는다. 409면 화면 상태도 다시 불러온다(이미 `refresh()` 호출함). |
| B-4 | F09 `link04-settings` | 작품 선택(SELECTION) 링크의 `링크 설정`을 저장할 수 없다. 대상 select가 `여기서 만든 콘텐츠`로 열리지만 `#settings-content`에 이 링크의 스냅샷 콘텐츠 옵션이 없어 값이 비고, `required` 검증에 막혀 아무 요청도 가지 않는다(오류 표시도 없음). 만료·최대 열람·비밀번호도 못 바꾼다. 옵션에는 다른 콘텐츠가 있어 고르면 작품 선택 링크가 다른 콘텐츠로 바뀌어 버린다. | 작품 선택 링크 → `?tab=settings` → `최대 열람` 변경 → `저장하고 바로 적용` | `frontend/apps/link/src/components/LinkAdmin.tsx:457-465`(옵션은 `fetchContents()`), `src/main/java/com/plink/repository/ContentRepository.java:37-38`(목록에서 SELECTION 제외) | 중간 | 링크 상세에 콘텐츠 종류를 내려 주고, SELECTION이면 대상 칸을 "작품 선택 N점(바꿀 수 없음)"으로 보여 주고 PUT에서 `contentId`를 빼고 보낸다. |

## 테스트하지 못한 것

## 하네스 메모

- `lib.mjs`의 메일 제목 디코더가 붙어 있는 RFC 2047 조각 사이 공백을 남겨서 긴 한글 제목이 깨졌다(`보호  링크가`). 코디네이터가 `lib.mjs`에서 고쳤다. `lib-b.mjs`의 `mailTo()`는 공백을 무시하고 비교하므로 그대로 둔다.
