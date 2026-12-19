// F23. Gate offline queue → resync → conflict. The gate tablet goes offline (the holders'
// phones stay online in their own contexts), queues a scan, replays it when the network
// returns and the entry is recorded at the time of the scan (#42). A queued entry that
// the ledger has since contradicted is flagged rather than applied. A booth terminal does
// not queue, and a 5xx is treated like a lost network.
import { flow, launch, expect } from '../lib.mjs';
import {
  organiser, call, createEvent, issueTicket, phone, claim, openQr, closeQr, addGate, tablet, connectGate,
  scan, scanHolder, removeGates, keep, kept, title, pause, holderView,
} from '../lib-e.mjs';

const F = 'F23';
const when = v => (typeof v === 'number' ? v : Date.parse(v));

await flow(F, '게이트 오프라인 큐→재동기화→충돌', async ({ step, setPage }) => {
  await launch();
  const { page: admin } = await organiser('org');
  setPage(admin);
  const c = {};
  const queueOf = (p, gateId) => p.evaluate(k => JSON.parse(localStorage.getItem(k) || '[]'), `plink.gate.queue:${gateId}`);
  const queuedText = async p => ((await p.locator('footer .gate-queued:not(.gate-expiry)').textContent({ timeout: 3000 }).catch(() => '')) || '').trim();
  try {
    await step('setup', '테스트 이벤트, 겸용 게이트 2대, 보유자 A·B 등록, 태블릿 연결', async () => {
      c.ev = await createEvent(admin, F);
      await call(admin, 'PUT', `/api/admin/sessions/${c.ev.id}/policy`, { reentryMode: 'UNLIMITED', reentryGraceMinutes: 600, reentryCooldownSeconds: 0 });
      c.g1 = await addGate(admin, F, c.ev.id, 'g1', { zone: '메인홀' });
      c.g2 = await addGate(admin, F, c.ev.id, 'g2', { zone: '메인홀' });
      c.tA = await issueTicket(admin, F, c.ev.id, 'a');
      c.tB = await issueTicket(admin, F, c.ev.id, 'b');
      c.A = await phone('a'); c.B = await phone('b');
      await claim(c.A.page, c.tA.url); await claim(c.B.page, c.tB.url);
      c.t1 = await tablet('gate1', { allow: [/502 POST \/api\/gates\/[^/]+\/scan/] }); c.t2 = await tablet('gate2');
      await connectGate(c.t1.page, c.g1.setupUrl, c.g1.setupCode);
      await connectGate(c.t2.page, c.g2.setupUrl, c.g2.setupCode);
    });
    const g1 = () => c.t1.page, g2 = () => c.t2.page;

    await step('queue', '오프라인 게이트에서 A 스캔 → 오프라인 기록 · 오프라인 대기 1건', async () => {
      await c.t1.ctx.setOffline(true);
      const g = await openQr(c.A.page, 'IN'); expect(g.status === 200, `present ${g.status}`);
      c.capturedAt = Date.now();
      const v = await scanHolder(g1(), c.A.page);
      expect(v.headline === '오프라인 기록' && /연결이 돌아오면 서버와 맞춥니다/.test(v.detail) && /보류됨/.test(v.ledger),
        `got ${v.headline} · ${v.detail} · ${v.ledger}`);
      expect(await queuedText(g1()) === '오프라인 대기 1건', `footer "${await queuedText(g1())}"`);
      const q = await queueOf(g1(), c.g1.gateId);
      expect(q.length === 1 && q[0].method === 'QR' && q[0].capturedAt, JSON.stringify(q).slice(0, 200));
      c.capturedAt = Date.parse(q[0].capturedAt);
      expect((await holderView(c.A.page)).presence?.inside === false, 'A already inside before sync');
    });

    await step('resync', '25초 뒤 다시 연결 → 동기화되어 대기 0건, A는 장내', async () => {
      await pause(25000);
      c.syncAt = Date.now();
      await c.t1.ctx.setOffline(false);
      await g1().waitForFunction(() => !document.querySelector('footer .gate-queued:not(.gate-expiry)'), null, { timeout: 25000 });
      expect((await queueOf(g1(), c.g1.gateId)).length === 0, 'queue not emptied');
      expect((await holderView(c.A.page)).presence?.inside === true, 'A not inside after sync');
      return { waitedMs: Date.now() - c.syncAt };
    });

    await step('captured-time', '동기화된 입장은 스캔 시각으로 기록된다 (#42 회귀)', async () => {
      const occ = await call(admin, 'GET', `/api/admin/sessions/${c.ev.id}/occupancy`);
      const row = (occ.recent || []).find(e => e.ticket_id === c.tA.ticketId && e.result === 'ADMITTED');
      expect(row, `no ADMITTED row for A: ${JSON.stringify(occ.recent).slice(0, 300)}`);
      const at = when(row.occurred_at);
      const off = Math.round((at - c.capturedAt) / 1000);
      expect(Math.abs(off) <= 15 && at < c.syncAt - 5000, `recorded ${new Date(at).toISOString()}, captured ${new Date(c.capturedAt).toISOString()}, synced ${new Date(c.syncAt).toISOString()}`);
      return { offsetFromCaptureSec: off, beforeSyncSec: Math.round((c.syncAt - at) / 1000) };
    }, { soft: true });

    await step('conflict', '(−) B를 오프라인 큐에 넣고 온라인 게이트 2로 먼저 입장 → 복구 시 충돌 알림', async () => {
      await c.t1.ctx.setOffline(true);
      let g = await openQr(c.B.page, 'IN'); expect(g.status === 200, `present ${g.status}`);
      const q = await scanHolder(g1(), c.B.page);
      expect(q.headline === '오프라인 기록', `queue: ${q.headline} · ${q.detail}`);
      await closeQr(c.B.page);
      g = await openQr(c.B.page, 'IN'); expect(g.status === 200, `present ${g.status}`);
      const v = await scanHolder(g2(), c.B.page);
      expect(v.headline === '입장', `gate2: ${v.headline} · ${v.detail}`);
      await c.t1.ctx.setOffline(false);
      await g1().locator('p.gate-error[role=alert]', { hasText: '오프라인 기록 1건이 장내 상태와 어긋나 조사 큐로 넘어갔어요.' })
        .waitFor({ timeout: 25000 });
    }, { soft: true });

    await step('anomalies', '콘솔 anomalies의 offlineConflicts에 B의 충돌이 남는다', async () => {
      const a = await call(admin, 'GET', `/api/admin/sessions/${c.ev.id}/anomalies`);
      const rows = a.offlineConflicts || [];
      const hit = rows.find(r => r.ticket_id === c.tB.ticketId && /^오프라인 동기화 충돌: 이미 장내에 있어요/.test(r.reason || ''));
      expect(hit, JSON.stringify(rows).slice(0, 300));
      return { conflicts: rows.length };
    }, { soft: true });

    await step('http-502', '서버 5xx도 오프라인으로 큐에 넣고, 복구되면 15초 주기로 동기화', async () => {
      await c.A.page.reload();
      const g = await openQr(c.A.page, 'OUT'); expect(g.status === 200, `present ${g.status}`);
      await g1().route('**/api/gates/*/scan', r => r.fulfill({ status: 502, body: 'Bad Gateway' }));
      const v = await scanHolder(g1(), c.A.page);
      await g1().unroute('**/api/gates/*/scan');
      expect(v.headline === '오프라인 기록', `got ${v.headline} · ${v.detail}`);
      await g1().waitForFunction(() => !document.querySelector('footer .gate-queued:not(.gate-expiry)'), null, { timeout: 25000 });
      expect((await holderView(c.A.page)).presence?.inside === false, 'A still inside after 502 replay');
    }, { soft: true });

    await step('booth-no-queue', '(−) 부스 단말은 오프라인이어도 큐에 넣지 않는다 → 연결 안 됨 · 보류 안 함', async () => {
      const booth = await call(admin, 'POST', `/api/admin/sessions/${c.ev.id}/booths`, { name: title(F, '부스') });
      keep(`${F}.booth`, booth.boothId);
      const row = (await call(admin, 'GET', `/api/admin/sessions/${c.ev.id}/gates`)).find(r => r.gateId === booth.gateId);
      await connectGate(g2(), row.setupUrl, row.setupCode);
      await c.t2.ctx.setOffline(true);
      const v = await scan(g2(), 'PLK2S.E2EOFFLINE00.1.0.AAAAAAAAAAAA.' + '0'.repeat(32));
      await c.t2.ctx.setOffline(false);
      expect(v.headline === '연결 안 됨' && /서버에 연결되지 않아 쿠폰을 처리하지 못했어요/.test(v.detail) && /보류 안 함/.test(v.ledger),
        `got ${v.headline} · ${v.detail} · ${v.ledger}`);
      expect((await queueOf(g2(), booth.gateId)).length === 0, 'booth queued a code');
      expect(await queuedText(g2()) === '', 'booth shows 오프라인 대기');
    }, { soft: true });
  } finally {
    await step('cleanup', '이 흐름의 게이트와 부스 삭제', async () => {
      await c.t1?.ctx.setOffline(false).catch(() => {});
      const n = await removeGates(admin, F);
      const boothId = kept(`${F}.booth`);
      if (boothId) { await call(admin, 'DELETE', `/api/admin/booths/${boothId}`, undefined, [200, 404]); keep(`${F}.booth`, null); }
      return { gates: n };
    }, { soft: true });
  }
});
