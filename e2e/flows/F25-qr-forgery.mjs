// F25. Forged, stale, future, replayed and superseded QR codes at a gate, a coupon QR at
// an entry gate, a screenshot shown too late, and the 60-per-hour limit on opening QRs
// (once, on a dedicated ticket). Codes are minted in Node from the grant the holder's
// phone received, and shown to the gate's camera; nothing bypasses the scanner.
import { flow, launch, api, expect } from '../lib.mjs';
import {
  organiser, call, createEvent, issueTicket, phone, claim, openQr, closeQr, mint, addGate, tablet,
  connectGate, scan, holderQrImage, settle, removeGates, keep, kept, title, pause, holderView,
} from '../lib-e.mjs';

const F = 'F25';

await flow(F, 'QR 위조·시간·한도 음성', async ({ step, setPage }) => {
  await launch();
  const { page: admin } = await organiser('org');
  setPage(admin);
  const c = {};
  const denied = (v, re) => expect(v.headline === '거부' && re.test(v.detail), `got ${v.headline} · ${v.detail}`);
  try {
    await step('setup', '테스트 이벤트, 겸용 게이트, 부스·쿠폰, 보유자 2명(하나는 한도 전용) 준비', async () => {
      c.ev = await createEvent(admin, F);
      c.gate = await addGate(admin, F, c.ev.id, 'bi');
      const booth = await call(admin, 'POST', `/api/admin/sessions/${c.ev.id}/booths`, { name: title(F, '부스') });
      keep(`${F}.booth`, booth.boothId);
      const offer = await call(admin, 'POST', `/api/admin/booths/${booth.boothId}/offers`, { title: '[E2E] 음료' });
      c.t1 = await issueTicket(admin, F, c.ev.id, 'h1');
      c.t2 = await issueTicket(admin, F, c.ev.id, 'limit');
      await call(admin, 'POST', `/api/admin/sessions/${c.ev.id}/coupons`, { offerId: offer.offerId, ticketIds: [c.t1.ticketId] });
      c.h1 = await phone('h1'); c.h2 = await phone('limit');
      await claim(c.h1.page, c.t1.url); await claim(c.h2.page, c.t2.url);
      c.tab = await tablet('gate');
      await connectGate(c.tab.page, c.gate.setupUrl, c.gate.setupCode);
    });
    const gate = () => c.tab.page, h1 = () => c.h1.page;
    const [, , sid, tok] = new URL(c.t1.url).pathname.split('/');

    await step('coupon-on-gate', '(−) 쿠폰 QR을 입장 게이트에 → 쿠폰 QR이에요', async () => {
      const coupon = (await holderView(h1())).coupons?.[0];
      expect(coupon?.couponId, 'holder has no coupon');
      const r = await api(h1(), 'POST', `/api/tickets/${sid}/${tok}/coupons/${coupon.couponId}/present`);
      expect(r.status === 200 && r.body.direction === 'CPN', `coupon present ${r.status} ${JSON.stringify(r.body).slice(0, 100)}`);
      const v = await scan(gate(), mint(r.body));
      denied(v, /쿠폰 QR이에요\. 입장권 화면의 입장·퇴장 QR을 보여 주세요\./);
    }, { soft: true });

    await step('open', '보유자가 입장 QR을 연다 (grant 90초, 10초 회전)', async () => {
      c.g = await openQr(h1(), 'IN');
      expect(c.g.status === 200 && c.g.prefix === 'PLK2S' && c.g.periodSeconds === 10, JSON.stringify(c.g).slice(0, 120));
      const life = (Date.parse(c.g.expiresAt) - Date.parse(c.g.serverTime)) / 1000;
      expect(Math.abs(life - 90) <= 1, `grant life ${life}s`);
      return { life };
    });

    await step('screenshot-late', '(−) 화면을 캡처해 15초 뒤 보여 주기 → 지난 코드예요', async () => {
      const image = await holderQrImage(h1());
      await pause(16000);
      denied(await scan(gate(), { image }), /지난 코드예요/);
    }, { soft: true });
    // A fresh grant for the rest, so its 90 seconds cover every negative and the valid scan.
    await closeQr(h1());
    c.g = await openQr(h1(), 'IN');


    await step('bad-mac', '(−) 서명을 바꾼 코드 → 코드 서명이 올바르지 않아요', async () => {
      denied(await scan(gate(), mint(c.g, { mac: '0'.repeat(32) })), /코드 서명이 올바르지 않아요/);
    }, { soft: true });

    await step('stale', '(−) 20초 전 시각의 코드(스크린샷) → 지난 코드예요', async () => {
      denied(await scan(gate(), mint(c.g, { shift: -20 })), /지난 코드예요\. 화면의 새 코드를 보여 주세요\./);
    }, { soft: true });

    await step('future', '(−) 30초 뒤 시각의 코드 → 코드 시각이 올바르지 않아요', async () => {
      denied(await scan(gate(), mint(c.g, { shift: 30, counter: 1 })), /코드 시각이 올바르지 않아요/);
    }, { soft: true });

    // The grant starts at last_counter = -1 (V3__ticketing.sql) and is spent by its first
    // accepted code, so only a counter below 0 can reach the "went backwards" check.
    await step('counter-back', '(−) 카운터 -1(시작값 이하) 코드 → 이미 지난 코드예요', async () => {
      denied(await scan(gate(), mint(c.g, { counter: -1 })), /이미 지난 코드예요/);
    }, { soft: true });

    await step('not-plk', '(−) 형식이 아닌 QR(URL) → 입장권 코드가 아니에요', async () => {
      denied(await scan(gate(), 'https://example.com/not-a-ticket'), /입장권 코드가 아니에요/);
    }, { soft: true });

    await step('unknown-grant', '(−) 없는 grant id → 만료된 코드예요', async () => {
      denied(await scan(gate(), mint({ ...c.g, grantId: 'ZZZZZZZZZZZZ' })), /만료된 코드예요\. 다시 인증해 주세요\./);
    }, { soft: true });

    await step('valid', '음성 시도 뒤에도 정상 코드 하나로 입장 (음성 시도는 grant를 쓰지 않음)', async () => {
      c.valid = mint(c.g);
      const v = await scan(gate(), c.valid);
      expect(v.headline === '입장', `got ${v.headline} · ${v.detail}`);
    });

    await step('replay', '(−) 같은 코드를 다시 → 이미 사용한 코드예요', async () => {
      // The scanner ignores the same string until it has been out of view for 3 s (GateScanner.tsx:546-554).
      await pause(3500);
      denied(await scan(gate(), c.valid), /이미 사용한 코드예요/);
    }, { soft: true });

    await step('superseded', '(−) 새 QR을 열면 이전 grant의 코드는 만료된 코드예요', async () => {
      const first = await api(h1(), 'POST', `/api/tickets/${sid}/${tok}/present`, { direction: 'OUT' });
      const second = await api(h1(), 'POST', `/api/tickets/${sid}/${tok}/present`, { direction: 'OUT' });
      expect(first.status === 200 && second.status === 200, `present ${first.status}/${second.status}`);
      c.g3 = second.body;
      denied(await scan(gate(), mint(first.body)), /만료된 코드예요\. 다시 인증해 주세요\./);
    }, { soft: true });

    await step('expired-grant', '(−) 90초가 지난 grant의 새 코드 → 코드 유효 시간이 지났어요', async () => {
      const wait = Date.parse(c.g3.expiresAt) - Date.now() + 2000;
      await pause(Math.max(0, wait));
      denied(await scan(gate(), mint(c.g3)), /코드 유효 시간이 지났어요\. 다시 인증해 주세요\./);
      expect((await holderView(h1())).presence?.inside === true, 'holder should still be inside');
    }, { soft: true });

    // The 60-per-hour check runs once only (stage rule); later runs skip it.
    if (kept(`${F}.rateLimitDone`)) {
      await step('rate-limit', '(−) QR 61번째 열기 429 — 이미 한 번 확인함(재실행 생략)', async () => ({ skipped: true, done: kept(`${F}.rateLimitDone`) }));
    } else await step('rate-limit', '(−) 전용 입장권으로 QR을 61번째 열면 429 · QR은 1시간에 60번까지', async () => {
      const p = c.h2.page;
      const [, , s2, t2] = new URL(c.t2.url).pathname.split('/');
      let ok = 0;
      for (let i = 0; i < 60; i++) {
        const r = await api(p, 'POST', `/api/tickets/${s2}/${t2}/present`, { direction: 'IN' });
        if (r.status === 200) ok++; else throw new Error(`present #${i + 1} → ${r.status} ${JSON.stringify(r.body)}`);
      }
      await p.reload();
      const res = await openQr(p, 'IN');
      expect(res.status === 429 && /^QR은 1시간에 60번까지 열 수 있어요\. \d+분 뒤에 다시 열어 주세요\.$/.test(res.error || ''),
        `61st → ${res.status} ${res.error}`);
      keep(`${F}.rateLimitDone`, new Date().toISOString());
      await p.locator('.error-text[role=alert]', { hasText: 'QR은 1시간에 60번까지' }).waitFor({ timeout: 10000 });
      return { ok, message: res.error };
    }, { soft: true });

    await step('ledger', '위조·지난 코드 거부가 원장에 DENIED로 남음', async () => {
      const occ = await call(admin, 'GET', `/api/admin/sessions/${c.ev.id}/occupancy`);
      const reasons = (occ.recent || []).filter(e => e.result === 'DENIED').map(e => e.reason);
      expect(reasons.some(r => /서명/.test(r)) && reasons.some(r => /지난 코드/.test(r)), JSON.stringify(reasons).slice(0, 300));
      return { denied: reasons.length };
    }, { soft: true });
  } finally {
    await step('cleanup', '이 흐름의 게이트와 부스 삭제', async () => {
      const n = await removeGates(admin, F);
      const boothId = kept(`${F}.booth`);
      if (boothId) { await call(admin, 'DELETE', `/api/admin/booths/${boothId}`, undefined, [200, 404]); keep(`${F}.booth`, null); }
      return { gates: n };
    }, { soft: true });
  }
});
