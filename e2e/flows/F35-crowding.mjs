// F35. 혼잡도: 장소 정원 → 게이트 스캔 입장 → 보유자 혼잡도 카드(WS CROWDING), 콘솔 입장 처리는 잡히지 않음
import { flow, launch, api, expect, pause, context } from '../lib.mjs';
import {
  consoleCtx, tablet, createTestEvent, createGate, connect, holder, own, staffMove, screenQr, showImage, blank,
  text, seen, waitFrame, cleanup,
} from '../lib-f.mjs';

const F = 'F35';
const ZONE = '메인홀';

await flow(F, '혼잡도', async ({ step, setPage }) => {
  await launch();
  const { page: con } = await consoleCtx('F35-console');
  setPage(con);
  let sid, gate, gt, a, b, c;
  const card = p => p.locator('.crowding-card');
  const zoneRow = p => card(p).locator('ul.crowding-list > li').filter({ hasText: ZONE });
  const admit = async (h) => {
    await h.page.goto(h.link);
    await h.page.getByRole('button', { name: '입장하기' }).click();
    const qr = await screenQr(h.page, '입장 QR 코드');
    await showImage(gt.page, qr);
    const v = gt.page.locator('.gate-verdict');
    await v.waitFor({ timeout: 15000 });
    const t = await text(v);
    await blank(gt.page);
    expect(/^입장/.test(t), t);
    await pause(4000); // the gate rests after a verdict
    return t;
  };
  try {
    await step('setup', '테스트 이벤트, 장소 메인홀 게이트, 보유자 3명(A·B 등록, C 등록)', async () => {
      sid = (await createTestEvent(con, F)).id;
      gate = await createGate(con, F, sid, { label: '[E2E] 메인홀 문', zone: ZONE, direction: 'BIDIRECTIONAL' });
      gt = await tablet('F35-gate');
      await connect(gt.page, gate.setupUrl, gate.setupCode);
      a = await holder(con, F, sid, 'a');
      b = await holder(con, F, sid, 'b');
      c = await holder(con, F, sid, 'c');
      return { sid, gate: gate.gateId };
    });

    await step('policy-invalid', '(−) 보통 기준 ≥ 혼잡 기준이면 저장 거부', async () => {
      await con.goto(`/tickets/admin/${own(F)}?tab=settings&sec=crowd`);
      await con.fill('#crowd-busy', '40');
      await con.fill('#crowd-steady', '60');
      await con.locator('#crowd-steady').dispatchEvent('change');
      await con.locator('div.save-bar').getByRole('button', { name: '변경 사항 저장' }).click();
      await seen(con, "'보통' 기준은 '혼잡' 기준보다 낮아야 해요.");
    }, { soft: true });

    await step('capacity', '혼잡도 설정에서 메인홀 정원 2명 저장 → 보유자에게 WS CROWDING (TIX-09)', async () => {
      await con.goto(`/tickets/admin/${own(F)}?tab=settings&sec=crowd`);
      await b.page.goto(b.link);
      const since = Date.now();
      await con.fill('#crowd-busy', '75');
      await con.fill('#crowd-steady', '40');
      await con.fill(`#zone-${ZONE}`, '2');
      await con.locator(`#zone-${ZONE}`).dispatchEvent('change');
      await con.locator('div.save-bar').getByRole('button', { name: '변경 사항 저장' }).click();
      await seen(con, '혼잡도 기준을 저장했어요.');
      await waitFrame(b.page, 'CROWDING', { since });
    });

    await step('card-empty', '입장 전 보유자 화면 혼잡도 카드: 메인홀 0명 (LIVE-04)', async () => {
      setPage(b.page);
      await b.page.reload();
      const r = await api(b.page, 'GET', `/api/tickets/${b.link.split('/tickets/')[1]}/crowding`);
      const shown = await card(b.page).count() ? await text(card(b.page)) : '(카드 없음)';
      return { zones: JSON.stringify(r.body.zones || r.body).slice(0, 160), shown };
    }, { soft: true });

    await step('a-in', 'A가 게이트 스캔으로 입장 → B 화면 카드가 WS로 1명·정원 2명 중 50%·보통 (GATE-14)', async () => {
      setPage(gt.page);
      await b.page.goto(b.link);
      await b.page.getByRole('button', { name: '입장하기' }).waitFor();
      const since = Date.now();
      await admit(a);
      await waitFrame(b.page, 'CROWDING', { since, where: f => JSON.stringify(f).includes(ZONE) });
      setPage(b.page);
      await zoneRow(b.page).getByText('1명', { exact: true }).waitFor({ timeout: 10000 });
      const t = await text(zoneRow(b.page));
      expect(/보통/.test(t) && /정원 2명 중 50%/.test(t), t);
      return { row: t };
    });

    await step('b-in', 'B도 입장 → 2명·100%·혼잡, 콘솔 장소별 2명', async () => {
      setPage(gt.page);
      const since = Date.now();
      await admit(b);
      setPage(a.page);
      await a.page.goto(a.link);
      await zoneRow(a.page).getByText('2명', { exact: true }).waitFor({ timeout: 10000 });
      const t = await text(zoneRow(a.page));
      expect(/혼잡/.test(t) && /정원 2명 중 100%/.test(t), t);
      const occ = await api(con, 'GET', `/api/admin/sessions/${sid}/occupancy`);
      expect(JSON.stringify(occ.body).includes(ZONE), JSON.stringify(occ.body).slice(0, 200));
      return { row: t, since };
    });

    await step('staff-not-counted', '(−) C를 콘솔 입장 처리로 입장시키면 혼잡도에 잡히지 않음 (장소 없음)', async () => {
      await staffMove(con, F, c.ticket.ticketId, 'IN');
      await pause(1500);
      const r = await api(a.page, 'GET', `/api/tickets/${a.link.split('/tickets/')[1]}/crowding`);
      const z = (r.body.zones || []).find(x => x.zone === ZONE);
      expect(z && z.inside === 2, JSON.stringify(r.body).slice(0, 200));
      const occ = await api(con, 'GET', `/api/admin/sessions/${sid}/occupancy`);
      return { occupancy: JSON.stringify(occ.body).slice(0, 200) };
    });

    await step('crowding-viewer', '(−) 패스키 확인 안 한 브라우저는 토큰만으로 혼잡도를 읽을 수 없음 (다른 보유자 API처럼 viewer 필요)', async () => {
      const ctx = await context('F35-stranger', { mobile: true });
      const p = await ctx.newPage();
      setPage(p);
      await p.goto('/ticketmain');
      const path = `/api/tickets/${a.link.split('/tickets/')[1]}`;
      const crowd = await api(p, 'GET', `${path}/crowding`);
      const chat = await api(p, 'GET', `${path}/community/chat?after=0`);
      await ctx.close();
      expect(crowd.status === 403, `crowding ${crowd.status} (community/chat ${chat.status}) — 등록한 기기가 아닌데 장소별 인원을 돌려줌`);
    }, { soft: true });
  } finally {
    setPage(con);
    await step('cleanup', '정리: 게이트 토큰 폐기와 삭제', () => cleanup(con, F), { soft: true });
  }
});
