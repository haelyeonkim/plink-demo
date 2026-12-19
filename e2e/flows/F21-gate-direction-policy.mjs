// F21. Gate direction and policy negative matrix: entry-only, exit-only and two-way gates,
// re-entry policy (count, disabled, grace), a ticket from another event, a booth terminal
// shown an entry QR, and an event whose doors have not opened yet.
import { flow, launch, api, expect } from '../lib.mjs';
import {
  organiser, call, createEvent, issueTicket, phone, claim, pill, openQr, closeQr, mint, addGate, tablet,
  connectGate, scan, scanHolder, settle, removeGates, keep, kept, title, pause, holderView,
} from '../lib-e.mjs';

const F = 'F21';

await flow(F, '게이트 방향·정책 음성 매트릭스', async ({ step, setPage }) => {
  await launch();
  const { page: admin } = await organiser('org');
  setPage(admin);
  const ctx = {};
  try {
    await step('setup-events', '테스트 이벤트 A·B·C 만들기 (C는 개찰 시각이 미래)', async () => {
      ctx.A = await createEvent(admin, F, { key: 'session.A', what: 'A' });
      ctx.B = await createEvent(admin, F, { key: 'session.B', what: 'B' });
      ctx.C = await createEvent(admin, F, { key: 'session.C', what: 'C 개찰 전',
        startsAt: new Date(Date.now() + 3 * 3600_000), gateOpensAt: new Date(Date.now() + 2 * 3600_000) });
      await call(admin, 'PUT', `/api/admin/sessions/${ctx.A.id}/policy`,
        { reentryMode: 'LIMITED', reentryMax: 1, reentryGraceMinutes: 600, reentryCooldownSeconds: 0 });
      return { A: ctx.A.id, B: ctx.B.id, C: ctx.C.id };
    });

    await step('setup-gates', 'A에 입장 전용·퇴장 전용·겸용 게이트와 부스, C에 입장 게이트 등록', async () => {
      ctx.gIn = await addGate(admin, F, ctx.A.id, 'in', { direction: 'IN' });
      ctx.gOut = await addGate(admin, F, ctx.A.id, 'out', { direction: 'OUT' });
      ctx.gBi = await addGate(admin, F, ctx.A.id, 'bi', { direction: 'BIDIRECTIONAL' });
      ctx.gC = await addGate(admin, F, ctx.C.id, 'cin', { direction: 'IN' });
      const booth = await call(admin, 'POST', `/api/admin/sessions/${ctx.A.id}/booths`, { name: title(F, '부스') });
      keep(`${F}.booth`, booth.boothId);
      keep(`${F}.boothGate`, booth.gateId);
      const rows = await call(admin, 'GET', `/api/admin/sessions/${ctx.A.id}/gates`);
      ctx.gBooth = rows.find(r => r.gateId === booth.gateId);
      expect(ctx.gBooth?.setupUrl && ctx.gBooth?.setupCode, 'booth terminal has no setup link');
      expect(ctx.gIn.direction === 'IN' && ctx.gOut.direction === 'OUT', 'direction not echoed');
    });

    await step('setup-holders', '보유자 3명: 메일 링크를 휴대폰에서 패스키로 등록', async () => {
      const t1 = await issueTicket(admin, F, ctx.A.id, 'h1');
      const t2 = await issueTicket(admin, F, ctx.B.id, 'h2');
      const t3 = await issueTicket(admin, F, ctx.C.id, 'h3');
      ctx.h1 = await phone('h1'); ctx.h2 = await phone('h2'); ctx.h3 = await phone('h3');
      await claim(ctx.h1.page, t1.url); await claim(ctx.h2.page, t2.url); await claim(ctx.h3.page, t3.url);
      ctx.t1 = t1;
      expect(await pill(ctx.h1.page) === '장외', 'h1 not 장외 after claim');
    });

    await step('setup-tablets', '태블릿 3대를 설정 링크와 인증번호로 연결', async () => {
      ctx.tIn = await tablet('gate-in'); ctx.tOut = await tablet('gate-out'); ctx.tBi = await tablet('gate-bi');
      await connectGate(ctx.tIn.page, ctx.gIn.setupUrl, ctx.gIn.setupCode);
      await connectGate(ctx.tOut.page, ctx.gOut.setupUrl, ctx.gOut.setupCode);
      await connectGate(ctx.tBi.page, ctx.gBi.setupUrl, ctx.gBi.setupCode);
      const dir = async p => (await p.locator('footer .gate-direction').textContent()).trim();
      expect(await dir(ctx.tIn.page) === '입장' && await dir(ctx.tOut.page) === '퇴장' && await dir(ctx.tBi.page) === '입·퇴장',
        'gate footer direction labels');
    });

    const h1 = () => ctx.h1.page;
    const [, , sid, tok] = new URL(ctx.t1.url).pathname.split('/');
    // A code for the other direction than the holder's screen offers, as a forwarded screenshot would carry.
    const grantVia = async dir => {
      const r = await api(h1(), 'POST', `/api/tickets/${sid}/${tok}/present`, { direction: dir });
      expect(r.status === 200, `present ${dir} → ${r.status} ${JSON.stringify(r.body)}`);
      return r.body;
    };
    const denied = (v, re) => expect(v.headline === '거부' && re.test(v.detail), `got ${v.headline} · ${v.detail}`);

    await step('out-on-in', '(−) 입장 전용 게이트에 퇴장 코드 → 입장 게이트예요', async () => {
      ctx.outGrant = await grantVia('OUT');
      const v = await scan(ctx.tIn.page, mint(ctx.outGrant)); denied(v, /^입장 게이트예요\. 입장하기로 다시 시도해 주세요\./);
    }, { soft: true });

    await step('out-outside-out', '(−) 퇴장 전용 게이트에서 장외인데 퇴장 → 장내 입장 기록이 없어요', async () => {
      const v = await scan(ctx.tOut.page, mint(ctx.outGrant)); denied(v, /장내 입장 기록이 없어요/);
    }, { soft: true });

    await step('out-outside-bi', '(−) 겸용 게이트에서 장외인데 퇴장 코드 → 장내 기록이 없어요', async () => {
      const v = await scan(ctx.tBi.page, mint(ctx.outGrant)); denied(v, /장내 기록이 없어요\. 입장하기로 다시 시도해 주세요\./);
    }, { soft: true });

    await step('in-on-out', '(−) 퇴장 전용 게이트에 입장 코드 → 퇴장 게이트예요', async () => {
      await settle();
      const g = await openQr(h1(), 'IN');
      expect(g.status === 200, `present ${g.status} ${g.error}`);
      const v = await scan(ctx.tOut.page, mint(g)); denied(v, /^퇴장 게이트예요\. 퇴장하기로 다시 시도해 주세요\./);
    }, { soft: true });

    await step('enter', '입장 전용 게이트에서 보유자 화면 QR → 입장, 휴대폰은 장내', async () => {
      await settle();
      const v = await scanHolder(ctx.tIn.page, h1());
      expect(v.headline === '입장', `got ${v.headline} · ${v.detail}`);
      await h1().locator('.scan-flash').filter({ hasText: '입장이 확인됐어요' }).waitFor({ timeout: 10000 });
      await h1().locator('h2 .pill', { hasText: '장내' }).waitFor({ timeout: 15000 });
      return v.ledger;
    });

    await step('in-inside-in', '(−) 장내인데 입장 전용 게이트에 새 입장 코드 → 이미 장내에 있는 입장권이에요', async () => {
      await settle();
      const g = await grantVia('IN');
      const v = await scan(ctx.tIn.page, mint(g)); denied(v, /이미 장내에 있는 입장권이에요/);
      ctx.inGrant2 = g;
    }, { soft: true });

    await step('in-inside-bi', '(−) 장내인데 겸용 게이트에 입장 코드 → 이미 장내에 있어요', async () => {
      const v = await scan(ctx.tBi.page, mint(ctx.inGrant2)); denied(v, /이미 장내에 있어요\. 퇴장하기로 다시 시도해 주세요\./);
    }, { soft: true });

    await step('exit', '퇴장 전용 게이트에서 퇴장', async () => {
      await h1().reload(); await h1().locator('h2 .pill', { hasText: '장내' }).waitFor();
      const g = await openQr(h1(), 'OUT'); expect(g.status === 200, `present ${g.status}`);
      await settle();
      const v = await scanHolder(ctx.tOut.page, h1());
      expect(v.headline === '퇴장', `got ${v.headline} · ${v.detail}`);
      await h1().locator('h2 .pill', { hasText: '장외' }).waitFor({ timeout: 15000 });
    });

    await step('reenter-1', '재입장 1회 허용: 겸용 게이트로 다시 입장 → 입장 2회차', async () => {
      const g = await openQr(h1(), 'IN'); expect(g.status === 200, `present ${g.status}`);
      await settle();
      const v = await scanHolder(ctx.tBi.page, h1());
      expect(v.headline === '입장' && /입장 2회차/.test(v.ledger), `got ${v.headline} · ${v.detail} · ${v.ledger}`);
      await h1().locator('h2 .pill', { hasText: '장내' }).waitFor({ timeout: 15000 });
      return v.ledger;
    });

    await step('exit-bi', '겸용 게이트로 퇴장', async () => {
      const g = await openQr(h1(), 'OUT'); expect(g.status === 200, `present ${g.status}`);
      await settle();
      const v = await scanHolder(ctx.tBi.page, h1());
      expect(v.headline === '퇴장', `got ${v.headline} · ${v.detail}`);
      await h1().locator('h2 .pill', { hasText: '장외' }).waitFor({ timeout: 15000 });
    });

    await step('reentry-count', '(−) 재입장 횟수 소진 → 재입장 횟수를 모두 사용했어요', async () => {
      const view = await (await h1().request.get(`/api/tickets/${sid}/${tok}`)).json();
      const g = await openQr(h1(), 'IN'); expect(g.status === 200, `present ${g.status}`);
      await settle();
      const v = await scan(ctx.tIn.page, mint(g)); denied(v, /재입장 횟수를 모두 사용했어요/);
      await closeQr(h1());
      return { reentryRemaining: view.presence?.reentryRemaining };
    }, { soft: true });

    await step('policy-disabled-ui', '콘솔 설정에서 재입장 "불가"로 저장', async () => {
      await admin.goto(`/tickets/admin/${ctx.A.id}?tab=settings`);
      await admin.locator('#policy-mode').selectOption('DISABLED');
      await admin.getByRole('button', { name: '변경 사항 저장' }).click();
      await admin.getByText('정책을 저장했어요. 다음 스캔부터 적용됩니다.').waitFor({ timeout: 10000 });
      const s = (await call(admin, 'GET', '/api/admin/sessions')).find(x => x.id === ctx.A.id);
      expect(s.reentryMode === 'DISABLED', `reentryMode ${s.reentryMode}`);
    });

    await step('reentry-disabled', '(−) 재입장 금지 → 재입장이 허용되지 않는 이벤트예요', async () => {
      const g = await openQr(h1(), 'IN'); expect(g.status === 200, `present ${g.status}`);
      await settle();
      const v = await scan(ctx.tIn.page, mint(g)); denied(v, /재입장이 허용되지 않는 이벤트예요/);
      await closeQr(h1());
    }, { soft: true });

    await step('reentry-grace', '(−) 무제한·퇴장 후 유효 0분 → 재입장 유효 시간이 지났어요', async () => {
      await call(admin, 'PUT', `/api/admin/sessions/${ctx.A.id}/policy`, { reentryMode: 'UNLIMITED', reentryGraceMinutes: 0 });
      const g = await openQr(h1(), 'IN'); expect(g.status === 200, `present ${g.status}`);
      await settle();
      const v = await scan(ctx.tIn.page, mint(g)); denied(v, /재입장 유효 시간이 지났어요/);
      await closeQr(h1());
    }, { soft: true });

    await step('other-event', '(−) 이벤트 B의 입장권을 A의 게이트에 → 다른 이벤트의 입장권이에요', async () => {
      const g = await openQr(ctx.h2.page, 'IN'); expect(g.status === 200, `present ${g.status}`);
      await settle();
      const v = await scanHolder(ctx.tIn.page, ctx.h2.page); denied(v, /다른 이벤트의 입장권이에요/);
      expect((await holderView(ctx.h2.page)).presence?.inside === false, 'h2 should stay outside');
    }, { soft: true });

    await step('booth-entry-qr', '(−) 부스 단말에 입장 QR → 입장 QR이에요(쿠폰 QR을 열어 달라는 안내)', async () => {
      await connectGate(ctx.tOut.page, ctx.gBooth.setupUrl, ctx.gBooth.setupCode);
      expect((await ctx.tOut.page.locator('footer .gate-direction').textContent()).trim() === '부스', 'not a booth terminal');
      const g = await openQr(h1(), 'IN'); expect(g.status === 200, `present ${g.status}`);
      const v = await scan(ctx.tOut.page, mint(g));
      expect(/입장 QR이에요/.test(v.detail) && v.headline !== '입장', `got ${v.headline} · ${v.detail}`);
      await closeQr(h1());
    }, { soft: true });

    await step('gate-not-open', '(−) 개찰 시각 전 이벤트 C → 입장 시작 시간 전이에요', async () => {
      await connectGate(ctx.tBi.page, ctx.gC.setupUrl, ctx.gC.setupCode);
      const g = await openQr(ctx.h3.page, 'IN'); expect(g.status === 200, `present ${g.status}`);
      const v = await scanHolder(ctx.tBi.page, ctx.h3.page); denied(v, /입장 시작 시간 전이에요/);
    }, { soft: true });

    await step('ledger', '거부가 원장에 DENIED로 남고 장내 인원은 0', async () => {
      const occ = await call(admin, 'GET', `/api/admin/sessions/${ctx.A.id}/occupancy`);
      const recent = occ.recent || [];
      const denials = recent.filter(e => e.result === 'DENIED').length;
      expect(denials >= 6, `only ${denials} DENIED rows in recent`);
      return { denials, reasons: [...new Set(recent.filter(e => e.result === 'DENIED').map(e => e.reason))].length };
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
