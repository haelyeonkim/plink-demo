# 스테이지 브라우저 점검 결과

`node e2e/report.mjs`로 `e2e/results/*.json`에서 생성한 표예요. 직접 고치지 마세요.

## 흐름별 요약

| 흐름 | 내용 | 결과 | 단계 | 문제 | 마지막 실행 |
|---|---|---|---|---|---|
| F00 | 테스트 계정 로그인과 권한 | ✅ 통과 | 6/6 | 0 | 2026-12-18 12:37 UTC |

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
