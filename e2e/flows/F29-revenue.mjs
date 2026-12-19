// F29. 입장료 가격표, 발급 금액 기록, 일괄 기록, 일행 초대 0원, 비활성 제외, 매출 보고서
import { flow, launch, expect, mailCount, pause, RUN, api } from '../lib.mjs';
import {
  admin, createEvent, makeTestEvent, issueOne, ticketMail, holder, claim, openDetail, keep, addr, addCatalogValue,
  watchResp,
} from '../lib-d.mjs';

const F = 'F29';
await flow(F, '입장료와 매출', async ({ step, setPage }) => {
  await launch();
  const name = `[E2E] ${F} ${RUN}`;
  const who = { g: addr(F, 'g'), v: addr(F, 'v'), d: addr(F, 'd'), b1: addr(F, 'b1'), b2: addr(F, 'b2'), inv: addr(F, 'inv') };
  const T = {};
  let org, sessionId;
  const price = async id => {
    const r = await api(org.page, 'GET', `/api/admin/sessions/${sessionId}/tickets?size=200`);
    const row = (r.body.items || []).find(x => x.ticketId === id);
    return row ? (row.price ?? row.priceAmount ?? null) : undefined;
  };

  await step('setup', '흐름 전용 이벤트(테스트) + 등급 VIP·일반 (TIX-03, TIX-10)', async () => {
    org = await admin('org'); setPage(org.page);
    sessionId = await createEvent(org.page, name);
    keep(`${F}.event`, sessionId);
    await makeTestEvent(org.page, sessionId);
    await org.page.goto(`/tickets/admin/${sessionId}?tab=settings&sec=fields`);
    for (const v of ['VIP', '일반']) await addCatalogValue(org.page, '예: VIP · 입력하고 추가', v);
    return { sessionId };
  });
  await step('prices', '입장료 설정: 기본 10,000 / VIP 30,000 → `입장료 저장` (REV-01)', async () => {
    await org.page.goto(`/tickets/admin/${sessionId}?tab=settings&sec=price`);
    await org.page.locator('#price-base:not([disabled])').waitFor({ timeout: 10000 });
    await org.page.fill('#price-base', '10,000');
    await org.page.fill('#price-tier-VIP', '30000');
    const res = watchResp(org.page, r => r.request().method() === 'PUT' && /\/prices$/.test(new URL(r.url()).pathname));
    await org.page.getByRole('button', { name: '입장료 저장' }).click();
    expect((await res).ok(), 'save prices');
    const p = (await api(org.page, 'GET', `/api/admin/sessions/${sessionId}/prices`)).body;
    expect(p.base === 10000 && p.tiers?.VIP === 30000, JSON.stringify(p));
  });
  await step('price-bad', '잘못된 금액은 400 `입장료는 0원 이상의 숫자로 입력해 주세요.` (−, REV-01)', async () => {
    const r = await api(org.page, 'PUT', `/api/admin/sessions/${sessionId}/prices`, { base: '-5', tiers: {} });
    expect(r.status === 400 && /0원 이상의 숫자/.test(r.body.error), `${r.status} ${JSON.stringify(r.body)}`);
  });

  await step('issue-list', '단건 발급: 일반은 가격표 10,000, VIP는 30,000, 직접 5,000 입력은 5,000으로 기록 (REV-02)', async () => {
    await org.page.goto(`/tickets/admin/${sessionId}?tab=issue`);
    const hint = await org.page.locator('label[for=ticket-price]').locator('..').textContent();
    T.g = await issueOne(org.page, sessionId, who.g, { fields: { 등급: '일반' } });
    T.v = await issueOne(org.page, sessionId, who.v, { fields: { 등급: 'VIP' } });
    T.d = await issueOne(org.page, sessionId, who.d, { fields: { 등급: '일반' }, price: 5000 });
    const got = [await price(T.g.ticketId), await price(T.v.ticketId), await price(T.d.ticketId)];
    expect(JSON.stringify(got) === '[10000,30000,5000]', `prices ${JSON.stringify(got)}`);
    return { hint: hint.replace(/\s+/g, ' ').slice(0, 80) };
  });
  await step('issue-bulk', '일괄 발급: 입장료 칸 비움 → 가격표 10,000, `0` → 무료 0 (REV-02, TIX-12)', async () => {
    await org.page.goto(`/tickets/admin/${sessionId}?tab=issue&mode=bulk`);
    await org.page.fill('#issue-bulk-text', ['이메일,등급,입장료', `${who.b1},일반,`, `${who.b2},일반,0`].join('\n'));
    await org.page.getByRole('button', { name: '다음: 확인하기' }).click();
    const res = watchResp(org.page, r => r.request().method() === 'POST' && /\/tickets\/bulk$/.test(new URL(r.url()).pathname));
    await org.page.getByRole('button', { name: /장 발급하기$/ }).click();
    const body = await (await res).json();
    expect(body.issued === 2, JSON.stringify(body).slice(0, 300));
    T.b1 = body.results[0]; T.b2 = body.results[1];
    const got = [await price(T.b1.ticketId), await price(T.b2.ticketId)];
    expect(JSON.stringify(got) === '[10000,0]', `prices ${JSON.stringify(got)}`);
  });
  await step('bulk-record', '발급 현황에서 2장 선택 → `입장료 기록` 8,000원 → `2장의 입장료를 8,000원으로 기록했어요.` (REV-03)', async () => {
    await org.page.goto(`/tickets/admin/${sessionId}?tab=tickets`);
    for (const t of [T.g, T.b1]) await org.page.getByLabel(`${t.ticketRef} 선택`).check();
    await org.page.locator('.bulk-bar').getByRole('button', { name: '입장료 기록' }).click();
    await org.page.fill('#price-dialog-amount', '8000');
    await org.page.getByRole('button', { name: '8,000원으로 기록' }).click();
    await org.page.getByText('2장의 입장료를 8,000원으로 기록했어요.').first().waitFor({ timeout: 10000 });
    const got = [await price(T.g.ticketId), await price(T.b1.ticketId)];
    expect(JSON.stringify(got) === '[8000,8000]', `prices ${JSON.stringify(got)}`);
  });

  await step('invite-zero', 'VIP 보유자가 일행 1명을 초대하면 초대 입장권은 0원 (REV-02, GROUP-08)', async () => {
    const q = await api(org.page, 'PUT', `/api/admin/tickets/${T.v.ticketId}/invite-quota`, { quota: 1 });
    expect(q.status === 200, `quota ${q.status} ${JSON.stringify(q.body)}`);
    const h = await holder('vip'); setPage(h.page);
    const link = new URL(T.v.url).pathname;
    await claim(h.page, link);
    const [, , sid, tok] = link.split('/');
    const r = await api(h.page, 'POST', `/api/tickets/${sid}/${tok}/invites`, { email: who.inv, name: 'E2E 일행' });
    expect(r.status === 200 && r.body.ticketId, `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    T.inv = r.body;
    setPage(org.page);
    const got = await price(r.body.ticketId);
    expect(got === 0, `invite price ${got}`);
  });
  await step('admit-vip', '테스트 이벤트 콘솔 `입장 처리`로 VIP 입장 (TIX-19)', async () => {
    const detail = await openDetail(org.page, sessionId, T.v.ticketRef);
    await detail.getByRole('button', { name: '입장 처리' }).click();
    await org.page.getByText(`${T.v.ticketRef} 입장 처리했어요.`).first().waitFor({ timeout: 10000 });
  });
  await step('revoke-one', '직접 5,000원 입장권을 비활성화 (TIX-17)', async () => {
    const detail = await openDetail(org.page, sessionId, T.d.ticketRef);
    await detail.getByRole('button', { name: /^비활성화/ }).click();
    await org.page.getByText(/비활성화했어요/).first().waitFor({ timeout: 10000 });
  });

  await step('report-api', '매출 보고서 API: 총 46,000, 입장 기준 30,000, 노쇼 16,000, 비활성 1장 5,000 제외, 유료 3·무료 2·미기록 0, 초대 1 (REV-04)', async () => {
    const r = (await api(org.page, 'GET', `/api/admin/sessions/${sessionId}/revenue`)).body;
    const t = r.totals;
    const want = { tickets: 5, revenue: 46000, admittedRevenue: 30000, noShowRevenue: 16000, revoked: 1, revokedAmount: 5000, paid: 3, free: 2, unpriced: 0, invited: 1, averagePaid: 15333 };
    const bad = Object.entries(want).filter(([k, v]) => t[k] !== v).map(([k, v]) => `${k}=${t[k]} (기대 ${v})`);
    expect(bad.length === 0, bad.join(', '));
    const vip = r.tiers.find(x => x.tier === 'VIP');
    expect(vip && vip.tickets === 1 && vip.revenue === 30000 && vip.listPrice === 30000, JSON.stringify(vip));
  });
  await step('report-ui', '매출 탭: `총 매출 46,000원`, `유효한 입장권 5장 · 비활성화 1장 제외`, 등급별 표 (REV-04)', async () => {
    await org.page.goto(`/tickets/admin/${sessionId}?tab=revenue`);
    const card = org.page.locator('.kpi', { hasText: '총 매출' });
    await card.waitFor({ timeout: 10000 });
    const text = (await card.textContent()).replace(/\s+/g, ' ');
    expect(/46,000원/.test(text) && /유효한 입장권 5장/.test(text) && /비활성화 1장 제외/.test(text), text);
    const report = (await org.page.locator('article.revenue-report').textContent()).replace(/\s+/g, ' ');
    expect(/VIP/.test(report) && /일반/.test(report) && /30,000원/.test(report), report.slice(0, 300));
  });
  await step('tickets-column', '발급 현황 `입장료` 열에 금액 표시(초대 0원 포함) (REV-02)', async () => {
    await org.page.goto(`/tickets/admin/${sessionId}?tab=tickets`);
    const head = await org.page.locator('table.ticket-list thead').textContent();
    expect(/입장료/.test(head), head);
    const row = await org.page.locator('table.ticket-list tr', { hasText: T.v.ticketRef }).textContent();
    expect(/30,000원/.test(row), row);
  }, { soft: true });
});
