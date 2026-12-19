// F33. 콘솔 쿠폰 발급 규칙: 목표 장수, 무효 → 보충 → 되살리기, CSV, 입장권 상세의 쿠폰 기록
import { readFileSync } from 'node:fs';
import { flow, launch, api, expect } from '../lib.mjs';
import {
  consoleCtx, createTestEvent, createBooth, holder, issue, addr, title, keep, own, text, seen, cleanup,
} from '../lib-f.mjs';

const F = 'F33';
const OFFER = '[E2E] 굿즈 교환권';

await flow(F, '콘솔 쿠폰 발급 규칙', async ({ step, setPage }) => {
  await launch();
  const { page: con } = await consoleCtx('F33-console');
  setPage(con);
  let sid, booth, a, b, offerId;
  const coupons = async (q = {}) => {
    const qs = new URLSearchParams({ size: '100', ...q }).toString();
    const r = await api(con, 'GET', `/api/admin/sessions/${own(F)}/coupons?${qs}`);
    expect(r.status === 200, `coupons ${r.status}`);
    return r.body;
  };
  const mine = (list, ticketId) => (list.items || []).filter(c => c.ticketId === ticketId);
  const openIssued = async (q) => {
    await con.goto(`/tickets/admin/${own(F)}?tab=coupons`);
    await con.locator('[role=tablist][aria-label="쿠폰 보기"]').getByRole('tab', { name: /발급 내역/ }).click();
    if (q) await con.fill('#coupon-q', q);
    await con.waitForTimeout(800);
  };
  const statusCall = () => con.waitForResponse(r => /\/coupons\/status$/.test(r.url()) && r.request().method() === 'POST');
  const giveSheet = async (quantity) => {
    await con.goto(`/tickets/admin/${own(F)}?tab=coupons`);
    await con.getByRole('button', { name: '쿠폰 발급', exact: true }).first().click();
    const sheet = con.locator('[role=dialog][aria-labelledby=coupon-sheet]');
    await sheet.waitFor();
    const opt = await sheet.locator('#give-offer option').filter({ hasText: OFFER }).first().getAttribute('value');
    await sheet.locator('#give-offer').selectOption(opt);
    await sheet.locator('#give-quantity').fill(String(quantity));
    expect(await sheet.locator('#coupon-scope').inputValue() === 'all', 'scope is not all');
    const [res] = await Promise.all([
      con.waitForResponse(r => r.url().endsWith(`/api/admin/sessions/${sid}/coupons`) && r.request().method() === 'POST'),
      sheet.locator('button[type=submit]').click(),
    ]);
    return { status: res.status(), body: await res.json() };
  };

  try {
    await step('event', '테스트 이벤트 만들기', async () => { sid = (await createTestEvent(con, F)).id; return { sid }; });
    await step('booth', '부스 만들기 (COUPON-01, API)', async () => { booth = await createBooth(con, F, sid, title(F, '굿즈'), 'E2E 2층'); });
    await step('tickets', '입장권 2장: A는 휴대폰 등록(좌석 `=1+2`), B는 미등록', async () => {
      a = await holder(con, F, sid, 'a', { issue: { seat: '=1+2 E2E' } });
      b = await issue(con, F, sid, addr(F, 'b'), { notify: false });
      keep(F, 'ticket.b', b.ticketId);
      return { a: a.ticket.ticketRef, b: b.ticketRef };
    });

    await step('offer', '쿠폰 탭에서 쿠폰 종류 추가 (COUPON-02)', async () => {
      await con.goto(`/tickets/admin/${own(F)}?tab=coupons`);
      await con.getByRole('button', { name: '+ 쿠폰 종류 추가' }).click();
      const form = con.locator('form.inline-form');
      await form.locator('input[name=title]').fill(OFFER);
      await form.locator('input[name=detail]').fill('E2E 기념품 1개');
      await form.getByRole('button', { name: '추가' }).click();
      await seen(con, `${OFFER} 쿠폰을 추가했어요.`);
      const r = await api(con, 'GET', `/api/admin/sessions/${sid}/booths`);
      offerId = r.body.find(x => x.boothId === booth.boothId).offers.find(o => o.title === OFFER).offerId;
      return { offerId };
    });

    await step('give2', '1인당 2장 발급 → 전체(미등록 포함) 2장에 4장 (COUPON-03)', async () => {
      const r = await giveSheet(2);
      expect(r.status === 201 && r.body.given === 4 && r.body.tickets === 2, JSON.stringify(r.body));
      await seen(con, `${OFFER} 쿠폰을 입장권 2장에 모두 4장 발급했어요 (1인당 2장까지)`);
    });

    await step('give2-again', '(−) 다시 실행해도 목표 장수라 4장 그대로', async () => {
      const r = await giveSheet(2);
      expect(r.status === 201 && r.body.given === 0, JSON.stringify(r.body));
      await seen(con, `모두 이미 ${OFFER} 쿠폰을 2장 이상 가지고 있어 새로 발급하지 않았어요.`);
      const list = await coupons();
      expect(list.items.length === 4, `coupons ${list.items.length}`);
    });

    await step('wallet', '보유자 A 지갑에 쓸 수 있는 쿠폰 2장 (COUPON-07)', async () => {
      setPage(a.page);
      await a.page.goto(`${a.link}?view=coupons`);
      await a.page.getByText('쓸 수 있는 쿠폰 2장').waitFor();
      setPage(con);
    }, { soft: true });

    let voided;
    await step('void', '발급 내역에서 A의 쿠폰 1장 무효화 (COUPON-05)', async () => {
      await openIssued(a.ticket.ticketRef);
      await con.getByRole('checkbox', { name: `${a.ticket.ticketRef} ${OFFER} 선택` }).first().check();
      const [res] = await Promise.all([statusCall(),
        con.locator('[role=region][aria-label="선택한 쿠폰"]').getByRole('button', { name: '무효화' }).click()]);
      const body = await res.json();
      expect(body.changed === 1, JSON.stringify(body));
      const list = mine(await coupons(), a.ticket.ticketId);
      voided = list.find(c => c.status === 'VOID');
      expect(voided && list.filter(c => c.status === 'ISSUED').length === 1, JSON.stringify(list.map(c => c.status)));
      keep(F, 'voidedCoupon', voided.couponId);
    });

    await step('topup', '다시 발급 → A에게만 1장 보충', async () => {
      const r = await giveSheet(2);
      expect(r.body.given === 1 && r.body.already === 1, JSON.stringify(r.body));
      const list = mine(await coupons(), a.ticket.ticketId);
      expect(list.filter(c => c.status === 'ISSUED').length === 2, JSON.stringify(list.map(c => c.status)));
    });

    await step('restore-replaced', '(−) 보충으로 대체된 무효 쿠폰 되살리기 → 건너뜀 (#43 회귀)', async () => {
      await openIssued(a.ticket.ticketRef);
      await con.locator('[role=group][aria-label="상태"]').getByRole('button', { name: /무효/ }).click();
      await con.waitForTimeout(600);
      await con.getByRole('checkbox', { name: '이 페이지 전체 선택' }).check();
      const [res] = await Promise.all([statusCall(),
        con.locator('[role=region][aria-label="선택한 쿠폰"]').getByRole('button', { name: '되살리기' }).click()]);
      const body = await res.json();
      expect(body.changed === 0 && body.skipped === 1, JSON.stringify(body));
      const still = mine(await coupons(), a.ticket.ticketId).find(c => c.couponId === voided.couponId);
      expect(still.status === 'VOID', still.status);
      await seen(con, /1장은 이미 그 상태이거나 바꿀 수 없어 그대로 뒀어요/);
    });

    let redeemed;
    await step('redeem', '상세에서 B의 쿠폰 1장 운영자 사용 처리', async () => {
      await openIssued(b.ticketRef);
      await con.locator('button.ticket-ref').filter({ hasText: OFFER }).first().click();
      const detail = con.locator(`aside.ticket-detail[aria-label="${OFFER} 상세"]`);
      const [res] = await Promise.all([statusCall(), detail.getByRole('button', { name: '사용 처리' }).click()]);
      const body = await res.json();
      expect(body.changed === 1, JSON.stringify(body));
      redeemed = mine(await coupons(), b.ticketId).find(c => c.status === 'REDEEMED');
      expect(redeemed && redeemed.redeemedAtGate == null, JSON.stringify(redeemed));
    });

    await step('unredeem', '(−) 사용한 쿠폰을 미사용으로 되돌리기 → 건너뜀', async () => {
      const r = await api(con, 'POST', `/api/admin/sessions/${sid}/coupons/status`, { couponIds: [redeemed.couponId], status: 'ISSUED' });
      expect(r.status === 200 && r.body.changed === 0 && r.body.skipped === 1, JSON.stringify(r.body));
    });

    await step('bulk-mixed', '여러 장 무효화: 미사용·사용함 섞어도 한 번에 바뀜, 범위 밖 0장은 400', async () => {
      const issuedB = mine(await coupons(), b.ticketId).find(c => c.status === 'ISSUED');
      const r = await api(con, 'POST', `/api/admin/sessions/${sid}/coupons/status`,
        { couponIds: [issuedB.couponId, redeemed.couponId], status: 'VOID' });
      expect(r.status === 200 && r.body.changed === 2, JSON.stringify(r.body));
      const empty = await api(con, 'POST', `/api/admin/sessions/${sid}/coupons/status`, { couponIds: [], status: 'VOID' });
      expect(empty.status === 400 && /1장부터 1,000장까지/.test(empty.body.error || ''), JSON.stringify(empty));
      return { changed: r.body.changed };
    }, { soft: true });

    await step('csv', '쿠폰 CSV: BOM, 머리글, KST 시각, 상태 문구, 테스트 이벤트 이메일 원문, 수식 방지 (COUPON-06)', async () => {
      await openIssued();
      const [dl] = await Promise.all([con.waitForEvent('download'), con.locator('a.coupon-csv').click()]);
      expect(dl.suggestedFilename() === `coupons-${sid}.csv`, dl.suggestedFilename());
      const buf = readFileSync(await dl.path());
      expect(buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF, 'no BOM');
      const csv = buf.toString('utf8').slice(1);
      const lines = csv.trim().split(/\r\n/);
      expect(lines[0] === '쿠폰,부스,입장권,좌석,이메일,상태,받은 시각,사용 시각,사용한 곳', lines[0]);
      expect(lines.length === 6, `rows ${lines.length - 1}`);
      const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
      expect(lines.slice(1).every(l => l.includes(today + ' ')), 'issued time not KST today');
      expect(/미사용/.test(csv) && /무효/.test(csv), 'status labels');
      expect(csv.includes(a.email), 'email masked in test event');
      expect(csv.includes("'=1+2 E2E"), 'formula seat not escaped');
      return { rows: lines.length - 1 };
    });

    await step('detail', '콘솔 입장권 상세의 쿠폰 기록 (COUPON-08)', async () => {
      await con.goto(`/tickets/admin/${own(F)}?tab=tickets`);
      await con.locator('button.ticket-ref').filter({ hasText: a.ticket.ticketRef }).first().click();
      const part = con.locator(`aside.ticket-detail[aria-label="${a.ticket.ticketRef} 상세"] .ticket-detail-part`).filter({ hasText: '쿠폰' });
      await part.getByText(OFFER).first().waitFor();
      const t = await text(part);
      expect((t.match(/미사용/g) || []).length === 2 && /무효/.test(t), t);
      return { part: t.slice(0, 120) };
    });
  } finally {
    await step('cleanup', '정리: 단말 토큰 폐기, 부스 삭제', () => cleanup(con, F), { soft: true });
  }
});
