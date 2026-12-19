// F20. 비활성화된 입장권과 게이트 (열린 QR, 보유자 화면, 다시 사용하기, 오프라인 동기화 충돌, 같은 주소 409)
import { flow, launch, expect, mailCount, pause, api } from '../lib.mjs';
import {
  admin, ensureEvent, issueOne, ticketMail, holder, claim, pill, openCode, openDetail, issueApi,
  addGate, gateTablet, connectGate, scan, dropGate, keep, addr,
} from '../lib-d.mjs';

const F = 'F20';
await flow(F, '비활성화된 입장권과 게이트', async ({ step, setPage }) => {
  await launch();
  const name = `[E2E] ${F} 비활성화`;
  const email = addr(F, 'holder');
  let org, sessionId, t, mail, h, g, gate;
  const gatesMade = [];
  let syncReason = '';

  const setRevoked = async (revoke) => {
    const detail = await openDetail(org.page, sessionId, t.ticketRef);
    const res = org.page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/admin/tickets/${t.ticketId}/status`);
    await detail.getByRole('button', { name: revoke ? /^비활성화/ : /^다시 사용하기/ }).click();
    const r = await res;
    return { status: r.status(), body: await r.json().catch(() => ({})) };
  };

  try {
    await step('setup', '테스트 이벤트·겸용 게이트·입장권 준비, 휴대폰에서 등록 (TIX-11, TIX-23, GATE-01, GATE-03)', async () => {
      org = await admin('org'); setPage(org.page);
      sessionId = await ensureEvent(org.page, `${F}.event`, name);
      const before = mailCount();
      t = await issueOne(org.page, sessionId, email);
      keep(`${F}.ticketId`, t.ticketId);
      mail = await ticketMail(email, { after: before });
      gate = await addGate(org.page, sessionId, { label: `[E2E] ${F} 문`, zone: 'E2E홀' });
      gatesMade.push(gate.gateId);
      g = await gateTablet('gate', { allow: [/502 POST \/api\/gates\/[^/]+\/scan/] });
      await connectGate(g.page, gate.setupUrl, gate.setupCode);
      h = await holder('holder');
      await claim(h.page, mail.link);
      return { sessionId, ref: t.ticketRef, gateId: gate.gateId };
    });

    let shown;
    await step('revoke-open-qr', '보유자가 입장 QR을 띄운 상태에서 콘솔 상세 `비활성화`(확인 없음) → 알림 (TIX-17)', async () => {
      setPage(h.page);
      shown = await openCode(h.page, '입장하기');
      setPage(org.page);
      const r = await setRevoked(true);
      expect(r.status === 200 && r.body.status === 'REVOKED', `${r.status} ${JSON.stringify(r.body)}`);
      await org.page.locator('text=비활성화했어요. 링크가 열리지 않고 게이트도 거부합니다.').waitFor({ timeout: 5000 });
    });
    await step('gate-expired', '게이트가 그 화면을 읽으면 `거부 · 만료된 코드예요. 다시 인증해 주세요.` (−, §4-6)', async () => {
      setPage(g.page);
      const r = await scan(g.page, shown.image);
      expect(r.status === 403 && r.body.error === '만료된 코드예요. 다시 인증해 주세요.', `${r.status} ${JSON.stringify(r.body)}`);
      expect(r.headline === '거부', r.headline);
    });
    await step('holder-410', '보유자 화면은 다시 불러오면 `입장권을 열 수 없어요` + `사용할 수 없는 입장권이에요.`(410) (−, TIX-17, TIX-29)', async () => {
      setPage(h.page);
      const res = h.page.waitForResponse(r => new URL(r.url()).pathname === `/api/tickets/${mail.sessionId}/${mail.token}`);
      await h.page.reload();
      expect((await res).status() === 410, 'not 410');
      await h.page.locator('h2', { hasText: '입장권을 열 수 없어요' }).waitFor();
      await h.page.locator('.error-text', { hasText: '사용할 수 없는 입장권이에요.' }).waitFor();
    });
    await step('console-revoked', '발급 현황에서 그 행이 `비활성` (TIX-14)', async () => {
      setPage(org.page);
      await org.page.goto(`/tickets/admin/${sessionId}?tab=tickets`);
      const row = org.page.locator('table.ticket-list tr', { hasText: t.ticketRef });
      await row.locator('.pill', { hasText: '비활성' }).waitFor({ timeout: 10000 });
      expect(/is-off/.test(await row.getAttribute('class') || ''), 'row not is-off');
    }, { soft: true });
    await step('restore', '`다시 사용하기` → 같은 브라우저에서 패스키 없이 다시 열리고 입장 (TIX-17)', async () => {
      const r = await setRevoked(false);
      expect(r.status === 200 && r.body.status === 'BOUND', `${r.status} ${JSON.stringify(r.body)}`);
      setPage(h.page);
      await h.page.reload();
      await h.page.getByRole('button', { name: '입장하기' }).waitFor({ timeout: 15000 });
      const code = await openCode(h.page, '입장하기');
      setPage(g.page);
      const s = await scan(g.page, code.image);
      expect(s.status === 200 && s.body.outcome === 'ADMITTED', `${s.status} ${JSON.stringify(s.body).slice(0, 160)}`);
      setPage(h.page);
      await h.page.locator('h2 .pill', { hasText: '장내' }).waitFor({ timeout: 15000 });
    });

    await step('offline-queue', '게이트가 서버에 닿지 않을 때(502) 퇴장을 읽으면 `오프라인 기록`, `오프라인 대기 1건` (GATE-09)', async () => {
      setPage(g.page);
      await g.page.route('**/api/gates/*/scan', route => route.fulfill({ status: 502, body: 'bad gateway' }));
      setPage(h.page);
      const out = await openCode(h.page, '퇴장하기');
      setPage(g.page);
      const s = await scan(g.page, out.image);
      expect(s.status === 502 && s.headline === '오프라인 기록', `${s.status} ${s.headline}`);
      await g.page.locator('.gate-queued', { hasText: '오프라인 대기 1건' }).waitFor({ timeout: 5000 });
    });
    await step('offline-revoke-sync', '대기 중에 입장권을 비활성화하고 연결이 돌아오면 `오프라인 기록 1건이 장내 상태와 어긋나…` (−, GATE-09)', async () => {
      setPage(org.page);
      const r = await setRevoked(true);
      expect(r.status === 200, `revoke ${r.status}`);
      setPage(g.page);
      await g.page.unroute('**/api/gates/*/scan');
      const synced = g.page.waitForResponse(r => /\/api\/gates\/[^/]+\/sync$/.test(new URL(r.url()).pathname), { timeout: 30000 });
      await g.page.evaluate(() => window.dispatchEvent(new Event('online')));
      const res = await synced;
      const body = await res.json();
      expect(body.flagged === 1, JSON.stringify(body));
      syncReason = body.conflicts?.[0]?.reason ?? '';
      await g.page.locator('.gate-error', { hasText: '오프라인 기록 1건이 장내 상태와 어긋나 조사 큐로 넘어갔어요.' }).waitFor({ timeout: 5000 });
      return { reason: syncReason };
    });
    await step('offline-reason', '충돌 사유가 `사용할 수 없는 입장권이에요.`(비활성) — `미등록`이 아님 (−, GATE-06, GATE-09)', async () => {
      expect(/사용할 수 없는 입장권이에요/.test(syncReason), `reason ${syncReason}`);
    }, { soft: true });
    await step('anomalies', '`GET …/anomalies`의 offlineConflicts에 그 기록이 있음 (TIX-21)', async () => {
      const r = await api(org.page, 'GET', `/api/admin/sessions/${sessionId}/anomalies`);
      const list = r.body?.offlineConflicts ?? [];
      expect(r.status === 200 && list.length >= 1, `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
      expect(JSON.stringify(list).includes('오프라인 동기화 충돌'), JSON.stringify(list).slice(0, 300));
    }, { soft: true });
    await step('still-inside', '비활성화는 장내에 있는 사람을 내보내지 않음 — 콘솔 상세 `장내` 유지 (TIX-17)', async () => {
      const detail = await openDetail(org.page, sessionId, t.ticketRef);
      const text = await detail.textContent();
      expect(/장내/.test(text), text.slice(0, 200));
    }, { soft: true });

    await step('restore-409', '같은 주소로 새 입장권을 발급한 뒤 옛 입장권 `다시 사용하기` → 409 `사용 중인 입장권이 이미 있어요` (−, TIX-17)', async () => {
      const t2 = await issueApi(org.page, sessionId, { email });
      keep(`${F}.ticketId2`, t2.ticketId);
      const r = await setRevoked(false);
      expect(r.status === 409 && /사용 중인 입장권이 이미 있어요/.test(r.body.error), `${r.status} ${JSON.stringify(r.body)}`);
      await org.page.getByText(/사용 중인 입장권이 이미 있어요/).first().waitFor({ timeout: 5000 });
    });
    await step('revoked-api-scan', '비활성 입장권은 새 QR도 열 수 없음: 보유자 `/present` 410 (−, TIX-17)', async () => {
      const r = await api(h.page, 'POST', `/api/tickets/${mail.sessionId}/${mail.token}/present`, { direction: 'OUT' });
      expect(r.status === 410, `${r.status} ${JSON.stringify(r.body)}`);
    }, { soft: true });
  } finally {
    for (const id of gatesMade) if (org) console.log('  cleanup gate', id, await dropGate(org.page, id).catch(e => String(e)));
  }
});
