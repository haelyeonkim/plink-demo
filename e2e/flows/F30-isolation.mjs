// F30. 이벤트 소유권 격리 — org가 만든 이벤트를 org2가 보고 고칠 수 있는지 (지금 동작 기록)
// org2는 이 흐름이 만든 [E2E] 이벤트와 입장권만 건드린다. 받은 bearer 링크는 열지도 출력하지도 않는다.
import { flow, launch, expect, api, context, signIn } from '../lib.mjs';
import { admin, ensureEvent, issueApi, keep, addr, S } from '../lib-d.mjs';

const F = 'F30';
await flow(F, '이벤트 소유권 격리(현재 동작 기록)', async ({ step, setPage }) => {
  await launch();
  const name = `[E2E] ${F} 격리`;
  let org, org2, sessionId, ticket;

  await step('setup', 'org가 테스트 이벤트를 만들고 입장권 1장(메일 없이) 발급 (TIX-03, TIX-11)', async () => {
    org = await admin('org'); setPage(org.page);
    sessionId = await ensureEvent(org.page, `${F}.event`, name);
    ticket = await issueApi(org.page, sessionId, { email: addr(F, 'holder') });
    keep(`${F}.ticketId`, ticket.ticketId);
    return { sessionId, ticketId: ticket.ticketId };
  });
  await step('org2-login', 'org2 로그인(canTickets)', async () => {
    org2 = await admin('org2'); setPage(org2.page);
    const u = (await api(org2.page, 'GET', '/api/auth/session')).body.user;
    expect(u?.canTickets === true, JSON.stringify(u));
  });

  // Each check below asserts isolation (what links, contents and invitations already do).
  // They fail today by design of the code (§4-1); the results record what org2 can reach.
  await step('list', '격리 기대: org2의 `/tickets` 목록에 org의 이벤트가 보이지 않음 (TIX-02, §4-1)', async () => {
    await org2.page.goto('/tickets');
    await org2.page.fill('input[type=search][placeholder="이벤트명·장소 검색"]', name);
    const tests = org2.page.getByLabel('테스트 이벤트 보기');
    if (await tests.count()) await tests.check().catch(() => {});
    await org2.page.waitForTimeout(1500);
    const seen = await org2.page.locator(`table.event-table a[href="/tickets/admin/${sessionId}"]`).count();
    const viaApi = (await api(org2.page, 'GET', '/api/admin/sessions')).body.some?.(s => s.id === sessionId);
    expect(seen === 0 && !viaApi, `org2 sees org's event (list ${seen}, api ${viaApi})`);
  }, { soft: true });
  await step('console', '격리 기대: org2가 `/tickets/admin/{id}`를 열면 `이 이벤트를 찾을 수 없어요` (TIX-01, §4-1)', async () => {
    await org2.page.goto(`/tickets/admin/${sessionId}?tab=tickets`);
    await org2.page.waitForTimeout(2500);
    const rows = await org2.page.locator('table.ticket-list tbody tr').count();
    const none = await org2.page.locator('.console-none', { hasText: '이 이벤트를 찾을 수 없어요' }).count();
    expect(none === 1 && rows === 0, `org2 opened the console (rows ${rows})`);
  }, { soft: true });
  await step('read-api', '격리 기대: org2의 `GET …/tickets`(발급 현황, 테스트 이벤트라 이메일 전체 노출)는 403/404 (TIX-14, §4-1)', async () => {
    const r = await api(org2.page, 'GET', `/api/admin/sessions/${sessionId}/tickets`);
    const plain = JSON.stringify(r.body).includes('localhost.localdomain');
    expect([403, 404].includes(r.status), `status ${r.status}, unmasked emails visible: ${plain}`);
  }, { soft: true });
  await step('edit', '격리 기대: org2가 이벤트 장소(무해한 필드)를 고치면 403/404 (TIX-05, §4-1)', async () => {
    const before = (await api(org.page, 'GET', '/api/admin/sessions')).body.find(s => s.id === sessionId);
    const r = await api(org2.page, 'PUT', `/api/admin/sessions/${sessionId}`, { name: before.name, venue: '[E2E] org2가 고친 장소' });
    const after = (await api(org.page, 'GET', '/api/admin/sessions')).body.find(s => s.id === sessionId);
    if (after.venue !== before.venue) {
      // Put it back as org had it.
      await api(org.page, 'PUT', `/api/admin/sessions/${sessionId}`, { name: before.name, venue: before.venue ?? '' });
    }
    expect([403, 404].includes(r.status) && after.venue === before.venue, `status ${r.status}, venue changed: ${after.venue !== before.venue}`);
  }, { soft: true });
  await step('bearer-link', '격리 기대: org2가 org 입장권의 `GET /api/admin/tickets/{id}/link`(등록 전 bearer 링크)를 받을 수 없음 — 링크는 열지 않음 (TIX-15, §4-1)', async () => {
    const r = await api(org2.page, 'GET', `/api/admin/tickets/${ticket.ticketId}/link`);
    const gotLink = typeof r.body?.url === 'string' && /\/tickets\/\d+\//.test(r.body.url);
    expect([403, 404].includes(r.status) && !gotLink, `status ${r.status}, bearer link returned: ${gotLink}`);
  }, { soft: true });
  await step('own-still-works', 'org 자신은 자기 이벤트와 링크를 그대로 봄 (TIX-15)', async () => {
    const r = await api(org.page, 'GET', `/api/admin/tickets/${ticket.ticketId}/link`);
    expect(r.status === 200 && typeof r.body.url === 'string', `status ${r.status}`);
  });

  await step('linkonly-ui', 'linkonly(입장권 권한 없음)는 `/tickets`에서 `권한이 없어요` (−, TIX-01)', async () => {
    const lo = await admin('linkonly'); setPage(lo.page);
    await lo.page.goto('/tickets');
    await lo.page.locator('h2', { hasText: '권한이 없어요' }).waitFor({ timeout: 10000 });
    await lo.page.goto(`/tickets/admin/${sessionId}`);
    await lo.page.locator('h2', { hasText: '권한이 없어요' }).waitFor({ timeout: 10000 });
    const a = await api(lo.page, 'GET', '/api/admin/sessions');
    const b = await api(lo.page, 'GET', `/api/admin/tickets/${ticket.ticketId}/link`);
    expect(a.status === 403 && b.status === 403, `sessions ${a.status}, link ${b.status}`);
  });
  await step('anon-api', '로그인하지 않으면 `/api/admin/sessions`는 401 `로그인이 만료됐어요…`, 화면은 로그인으로 (−, TIX-01)', async () => {
    const ctx = await context('anon'); const page = await ctx.newPage(); setPage(page);
    await page.goto(`/tickets/admin/${sessionId}`);
    await page.waitForURL(u => /\/tickets\/login/.test(u.pathname), { timeout: 10000 });
    const r = await api(page, 'GET', '/api/admin/sessions');
    expect(r.status === 401 && /로그인이 만료됐어요/.test(r.body?.error), `${r.status} ${JSON.stringify(r.body)}`);
  });
});
