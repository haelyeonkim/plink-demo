// F18. 입장권 기본 흐름: 발급 → 메일 → 휴대폰 등록 → 게이트 설정 → 입장 → 같은 코드 재스캔 → 퇴장 → 재입장 → 통계
import { flow, launch, expect, mailCount, pause, RUN, api } from '../lib.mjs';
import {
  admin, createEvent, makeTestEvent, issueOne, ticketMail, holder, claim, pill, openCode, presentApi, mint,
  addGate, gateTablet, connectGate, scan, dropGate, kpi, wsTypes, keep, addr, flat,
  watchResp,
} from '../lib-d.mjs';

const F = 'F18';
await flow(F, '입장권 기본: 발급→메일→등록→게이트→입장·재스캔·퇴장·재입장→통계', async ({ step, setPage }) => {
  await launch();
  const name = `[E2E] ${F} ${RUN}`;
  const email = addr(F, 'holder');
  let org, h, g, sessionId, ticket, mail, gate, entry;
  const gatesMade = [];
  try {
    await step('login', 'org 계정으로 입장권 콘솔 로그인 (TIX-01)', async () => {
      org = await admin('org'); setPage(org.page);
    });
    await step('create', '이벤트 추가 폼으로 이벤트 생성, 목록으로 이동 (TIX-03)', async () => {
      sessionId = await createEvent(org.page, name);
      keep(`${F}.event`, sessionId);
      return { sessionId };
    });
    await step('list', '이벤트 목록에서 검색하면 새 이벤트가 보임 (TIX-02)', async () => {
      await org.page.fill('input[type=search][placeholder="이벤트명·장소 검색"]', name);
      const tests = org.page.getByLabel('테스트 이벤트 보기');
      if (await tests.count()) await tests.check().catch(() => {});
      await org.page.locator(`table.event-table a[href="/tickets/admin/${sessionId}"]`).waitFor({ timeout: 10000 });
    }, { soft: true });
    await step('test-event', '설정에서 테스트 이벤트 켜기(확인 대화상자) + 재입장 횟수 제한 1회 저장 (TIX-05, TIX-07)', async () => {
      const s = await makeTestEvent(org.page, sessionId, { reentryMode: 'LIMITED', reentryMax: 1 });
      expect(s.testEvent === true && s.reentryMode === 'LIMITED' && s.reentryMax === 1, JSON.stringify({ t: s.testEvent, m: s.reentryMode, x: s.reentryMax }));
      await org.page.locator('.event-bar .eb-test', { hasText: '테스트' }).waitFor({ timeout: 10000 });
    });

    let before;
    await step('issue', '한 명 발급(메일 보내기 기본 체크) → 결과 카드 `에게 보냈어요` (TIX-11)', async () => {
      before = mailCount();
      ticket = await issueOne(org.page, sessionId, email);
      keep(`${F}.ticketId`, ticket.ticketId);
      const title = await org.page.locator('#issue-done-title').textContent();
      expect(/에게 보냈어요/.test(title), `title ${title}`);
      expect(ticket.deliveredVia === 'EMAIL', `deliveredVia ${ticket.deliveredVia}`);
      return { ticketRef: ticket.ticketRef };
    });
    await step('dup', '같은 주소로 다시 발급하면 409 `이미 있어요` (−, TIX-11)', async () => {
      const r = await api(org.page, 'POST', `/api/admin/sessions/${sessionId}/tickets`, { email, notify: false });
      expect(r.status === 409 && /이미 있어요/.test(r.body?.error), `${r.status} ${JSON.stringify(r.body)}`);
    });
    await step('mail', '발급 메일: 제목 `[이벤트명] 입장권이 발급되었어요`, 입장권 링크 포함 (TIX-11)', async () => {
      mail = await ticketMail(email, { after: before });
      expect(flat(mail.mail.subject) === flat(`[${name}] 입장권이 발급되었어요`), `subject ${mail.mail.subject}`);
      expect(String(mail.sessionId) === String(sessionId), 'link session differs');
      keep(`${F}.link`, mail.link);
    });
    await step('mail-ttl', '발급 메일의 등록 기한 문장 (stage는 87600시간으로 찍히는지 기록)', async () => {
      const m = mail.mail.text.match(/이 링크는 (\d+)시간 안에 등록해야/);
      expect(m, 'TTL sentence missing');
      return { hours: Number(m[1]) };
    }, { soft: true });

    await step('holder-open', '휴대폰에서 링크 열기: 미등록 화면, 동의 전에는 받기 버튼 비활성 (TIX-22)', async () => {
      h = await holder('holder'); setPage(h.page);
      await h.page.goto(mail.link);
      await h.page.locator('h3', { hasText: '입장권 등록' }).waitFor({ timeout: 15000 });
      const btn = h.page.locator('.access-card button.btn-primary', { hasText: /이 휴대폰으로 받기|내 패스키로 받기/ });
      expect((await btn.textContent()).includes('이 휴대폰으로 받기'), `new address offered ${await btn.textContent()}`);
      expect(await btn.isDisabled(), 'claim button enabled before consent');
      const masked = await h.page.locator('dl.ticket-meta').textContent();
      expect(/\*/.test(masked), 'holder email not masked');
    });
    await step('claim', '동의 체크 → `이 휴대폰으로 받기` → 등록 완료, `장외` 표시 (TIX-23)', async () => {
      await claim(h.page, mail.link);
      expect(await pill(h.page) === '장외', 'pill not 장외');
      expect((await h.auth.credentials()).length === 1, 'no passkey on authenticator');
    });
    await step('reload', '같은 휴대폰에서 새로고침하면 잠금 없이 다시 열림 (TIX-24)', async () => {
      await h.page.reload();
      await h.page.getByRole('button', { name: '입장하기' }).waitFor({ timeout: 15000 });
      expect(!(await h.page.locator('h2', { hasText: '본인 확인이 필요해요' }).isVisible()), 'locked after reload');
    }, { soft: true });
    await step('remain-1', '보유자 화면에 `남은 재입장 1회` (TIX-07)', async () => {
      const meta = await h.page.locator('dl.ticket-meta').textContent();
      expect(/남은 재입장\s*1회/.test(meta), meta);
    }, { soft: true });

    setPage(org.page);
    await step('gate-add', '게이트 탭에서 겸용 게이트 추가 → 설정 링크와 6자리 인증번호 (GATE-01)', async () => {
      gate = await addGate(org.page, sessionId, { label: `[E2E] ${F} 정문`, zone: 'E2E홀' });
      gatesMade.push(gate.gateId); keep(`${F}.gateId`, gate.gateId);
      return { gateId: gate.gateId };
    });
    await step('gate-add-panel', '추가 직후 폼 아래에 설정 링크·인증번호 안내(`.issued-link`)가 보임 (GATE-01)', async () => {
      await org.page.locator('.issued-link .code-timer', { hasText: gate.setupCode }).waitFor({ state: 'visible', timeout: 5000 });
    }, { soft: true });
    await step('gate-card-code', '게이트 카드의 인증번호는 `••• •••`로 가려져 있고 `보기`로 보임 (GATE-02)', async () => {
      const card = org.page.locator('article.gate-card', { hasText: '정문' });
      const code = card.locator('dd.setup-code');
      expect((await code.textContent()).includes('••• •••'), 'code not hidden');
      await code.getByRole('button', { name: '보기' }).click();
      await code.filter({ hasText: gate.setupCode }).waitFor({ timeout: 3000 });
    }, { soft: true });
    await step('gate-connect', '태블릿에서 설정 링크 열고 인증번호 입력 → 게이트 화면 `읽는 중` (GATE-03, GATE-05)', async () => {
      g = await gateTablet('gate'); setPage(g.page);
      await connectGate(g.page, gate.setupUrl, gate.setupCode);
      const label = await g.page.locator('.gate-label').textContent();
      expect(label.includes(name) || label.includes('정문'), `gate label ${label}`);
    });
    await step('gate-card', '콘솔 게이트 카드가 `연결됨`, 배지 1/1 (GATE-15)', async () => {
      setPage(org.page);
      await org.page.reload();
      const card = org.page.locator('article.gate-card', { hasText: '정문' });
      await card.locator('.gate-status.on', { hasText: '연결됨' }).waitFor({ timeout: 15000 });
      const nav = await org.page.locator('nav.event-nav').textContent();
      expect(/1\/1/.test(nav), `nav ${nav.slice(0, 200)}`);
    }, { soft: true });

    // Console watching the live tab while people move.
    const types = wsTypes(org.page);
    await org.page.goto(`/tickets/admin/${sessionId}?tab=movements`);
    await org.page.locator('.kpi-label', { hasText: '지금 장내' }).waitFor();
    await pause(1500);

    await step('present-in', '보유자 `입장하기` → 회전 QR 화면(입장, 타이머) (TIX-26)', async () => {
      setPage(h.page);
      entry = await openCode(h.page, '입장하기');
      expect(entry.grant.direction === 'IN' && entry.grant.prefix === 'PLK2S', JSON.stringify({ d: entry.grant.direction }));
      await h.page.locator('.code-panel .eyebrow', { hasText: '입장' }).waitFor();
      const timer = await h.page.locator('.code-timer').textContent();
      expect(/초 후 만료 · \d+초 후 갱신/.test(timer), timer);
    });
    await step('scan-in', '게이트가 보유자 화면의 QR을 읽음 → `입장` (GATE-05, GATE-06)', async () => {
      setPage(g.page);
      const r = await scan(g.page, entry.image);
      expect(r.status === 200 && r.body.outcome === 'ADMITTED', `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
      expect(r.headline === '입장', `headline ${r.headline}`);
      expect(r.body.entryCount === 1, `entryCount ${r.body.entryCount}`);
      return { detail: r.detail };
    });
    await step('flash-in', '보유자 폰에 ScanFlash `입장이 확인됐어요`, 이어서 `장내` (GATE-06, LIVE-05)', async () => {
      setPage(h.page);
      await h.page.locator('.scan-flash .flash-headline', { hasText: '입장이 확인됐어요' }).waitFor({ timeout: 10000 });
      await h.page.locator('h2 .pill', { hasText: '장내' }).waitFor({ timeout: 15000 });
    });
    await step('live-console', '콘솔 실시간 입·퇴장: 새로고침 없이 `지금 장내` 1 (WS OCCUPANCY) (TIX-21, LIVE-05)', async () => {
      setPage(org.page);
      const t0 = Date.now();
      for (;;) {
        if (await kpi(org.page, '지금 장내') === '1') break;
        if (Date.now() - t0 > 10000) throw new Error(`지금 장내 ${await kpi(org.page, '지금 장내')}, ws ${[...new Set(types)].join(',')}`);
        await pause(500);
      }
      expect(types.includes('OCCUPANCY'), `no OCCUPANCY frame (${[...new Set(types)].join(',')})`);
      return { ms: Date.now() - t0 };
    }, { soft: true });

    await step('rescan', '같은 코드를 다시 읽으면 `거부 · 이미 사용한 코드예요.` (−, §4-5)', async () => {
      setPage(g.page);
      const r = await scan(g.page, entry.image);
      expect(r.status === 403 && r.body.error === '이미 사용한 코드예요.', `${r.status} ${JSON.stringify(r.body)}`);
      expect(r.headline === '거부' && /이미 사용한 코드예요/.test(r.detail), `${r.headline} / ${r.detail}`);
    });
    await step('in-while-inside', '장내에서 새 입장 코드를 보여 주면 `이미 장내에 있어요. 퇴장하기로…` (−, GATE-06)', async () => {
      const p = await presentApi(h.page, sessionId, mail.token, 'IN');
      expect(p.status === 200, `present IN ${p.status} ${p.error}`);
      const r = await scan(g.page, mint(p.grant));
      expect(r.status === 403 && r.body.error === '이미 장내에 있어요. 퇴장하기로 다시 시도해 주세요.', `${r.status} ${JSON.stringify(r.body)}`);
      expect(r.headline === '거부', r.headline);
    });

    // Overview watching while the holder goes out.
    await org.page.goto(`/tickets/admin/${sessionId}?tab=overview`);
    await org.page.locator('.kpi-label', { hasText: '지금 장내' }).waitFor();
    await pause(1000);
    await step('scan-out', '보유자 `퇴장하기` → 게이트 `퇴장`, 보유자 `장외` (GATE-07)', async () => {
      setPage(h.page);
      await h.page.reload();
      const out = await openCode(h.page, '퇴장하기');
      expect(out.grant.direction === 'OUT', out.grant.direction);
      setPage(g.page);
      const r = await scan(g.page, out.image);
      expect(r.status === 200 && r.body.outcome === 'EXITED' && r.headline === '퇴장', `${r.status} ${r.headline} ${JSON.stringify(r.body).slice(0, 160)}`);
      setPage(h.page);
      await h.page.locator('.scan-flash .flash-headline', { hasText: '퇴장이 확인됐어요' }).waitFor({ timeout: 10000 });
      await h.page.locator('h2 .pill', { hasText: '장외' }).waitFor({ timeout: 15000 });
    });
    await step('overview-live', '콘솔 개요의 `지금 장내`가 새로고침 없이 0으로 바뀜 (STAT-02)', async () => {
      setPage(org.page);
      const t0 = Date.now();
      while (await kpi(org.page, '지금 장내') !== '0') {
        if (Date.now() - t0 > 10000) throw new Error(`지금 장내 ${await kpi(org.page, '지금 장내')}`);
        await pause(500);
      }
      const gates = await kpi(org.page, '게이트 연결');
      expect(/^1\s*\/\s*1$/.test(gates.replace(/\s+/g, ' ')), `게이트 연결 ${gates}`);
    }, { soft: true });

    await org.page.goto(`/tickets/admin/${sessionId}?tab=stats`);
    await org.page.locator('#stats-funnel').waitFor({ timeout: 15000 });
    await step('reentry', '다시 `입장하기` → 게이트 `입장`, 원장 `입장 2회차`, 남은 재입장 0회 (GATE-07, TIX-07)', async () => {
      setPage(h.page);
      const again = await openCode(h.page, '입장하기');
      setPage(g.page);
      const r = await scan(g.page, again.image);
      expect(r.status === 200 && r.body.outcome === 'ADMITTED' && r.body.entryCount === 2, `${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
      expect(r.body.reentryRemaining === 0, `reentryRemaining ${r.body.reentryRemaining}`);
      await g.page.locator('.gate-verdict .verdict-ledger', { hasText: '입장 2회차' }).waitFor({ timeout: 5000 });
      setPage(h.page);
      await h.page.locator('h2 .pill', { hasText: '장내' }).waitFor({ timeout: 15000 });
      const meta = await h.page.locator('dl.ticket-meta').textContent();
      expect(/남은 재입장\s*0회/.test(meta), meta);
    });
    await step('stats-live', '통계 탭이 새로고침 없이 `입장한 사람 1`, `재입장 1회`, 깔때기 발급→입장 (STAT-01)', async () => {
      setPage(org.page);
      const t0 = Date.now();
      for (;;) {
        const note = await org.page.locator('.kpi', { hasText: '입장한 사람' }).locator('.kpi-note').textContent();
        if (await kpi(org.page, '입장한 사람') === '1' && /재입장 1회/.test(note)) break;
        if (Date.now() - t0 > 12000) throw new Error(`입장한 사람 ${await kpi(org.page, '입장한 사람')} / ${note}`);
        await pause(500);
      }
      const reg = (await kpi(org.page, '등록')).replace(/\s+/g, '');
      expect(reg === '1/1', `등록 ${reg}`);
      const funnel = await org.page.locator('section.console-card[aria-labelledby=stats-funnel]').textContent();
      expect(/발급/.test(funnel) && /입장/.test(funnel), funnel.slice(0, 200));
    }, { soft: true });

    await step('reentry-limit', '한 번 더 나갔다 들어오면 `재입장 횟수를 모두 사용했어요.` (−, GATE-07)', async () => {
      setPage(h.page);
      const out = await openCode(h.page, '퇴장하기');
      setPage(g.page);
      const o = await scan(g.page, out.image);
      expect(o.body.outcome === 'EXITED', `exit ${o.status} ${JSON.stringify(o.body).slice(0, 120)}`);
      setPage(h.page);
      await h.page.locator('h2 .pill', { hasText: '장외' }).waitFor({ timeout: 15000 });
      const third = await openCode(h.page, '입장하기');
      setPage(g.page);
      const r = await scan(g.page, third.image);
      expect(r.status === 403 && r.body.error === '재입장 횟수를 모두 사용했어요.', `${r.status} ${JSON.stringify(r.body)}`);
    }, { soft: true });

    await step('movements', '실시간 입·퇴장 탭: 게이트별 표에 입장·퇴장·거부, 최근 기록 (TIX-21)', async () => {
      setPage(org.page);
      await org.page.goto(`/tickets/admin/${sessionId}?tab=movements`);
      const occ = await api(org.page, 'GET', `/api/admin/sessions/${sessionId}/occupancy`);
      const row = (occ.body.byGate || []).find(x => x.gate_id === gate.gateId || x.gateId === gate.gateId) || (occ.body.byGate || [])[0];
      expect(row, `byGate ${JSON.stringify(occ.body.byGate)}`);
      const n = k => Number(row[k] ?? 0);
      expect(n('admitted') === 2 && n('exited') === 2 && n('denied') >= 3, JSON.stringify(row));
      expect((await kpi(org.page, '입장 거부')) !== '0', 'denied KPI 0');
      const recent = await org.page.locator('table', { hasText: '구분' }).last().locator('tbody tr').count();
      expect(recent >= 5, `recent rows ${recent}`);
    }, { soft: true });
    await step('detail', '발급 현황 상세: `입장 2회 (재입장 1)`과 입·퇴장 기록 (TIX-14)', async () => {
      await org.page.goto(`/tickets/admin/${sessionId}?tab=tickets`);
      await org.page.locator(`button.ticket-ref`, { hasText: ticket.ticketRef }).click();
      const detail = org.page.locator('aside.ticket-detail');
      await detail.waitFor();
      const text = await detail.textContent();
      expect(/입장\s*2회\s*\(재입장 1\)/.test(text), text.slice(0, 300));
      expect(/입·퇴장 기록/.test(text) && /거부/.test(text), 'history');
    }, { soft: true });

    await step('gate-revoke', '게이트 카드 메뉴 `토큰 폐기` → 태블릿 `단말 인증에 실패했어요.` (GATE-12)', async () => {
      await org.page.goto(`/tickets/admin/${sessionId}?tab=gates`);
      await org.page.locator(`button[aria-haspopup=menu][aria-label="[E2E] ${F} 정문 관리"]`).click();
      await org.page.getByRole('menuitem', { name: '토큰 폐기' }).click();
      await org.page.locator('[role=alertdialog]').getByRole('button', { name: '토큰 폐기' }).click();
      await org.page.locator('text=토큰을 새로 발급했어요').waitFor({ timeout: 10000 });
      setPage(g.page);
      await g.page.reload();
      await g.page.locator('.gate-error, [role=alert]', { hasText: '단말 인증에 실패했어요.' }).first().waitFor({ timeout: 15000 });
    }, { soft: true });
    await step('gate-delete', '게이트 카드 메뉴 `게이트 삭제` → 목록에서 사라짐 (GATE-12)', async () => {
      setPage(org.page);
      await org.page.locator(`button[aria-haspopup=menu][aria-label="[E2E] ${F} 정문 관리"]`).click();
      await org.page.getByRole('menuitem', { name: '게이트 삭제' }).click();
      await org.page.locator('[role=alertdialog]').getByRole('button', { name: '삭제', exact: true }).click();
      await org.page.locator('article.gate-card', { hasText: '정문' }).waitFor({ state: 'detached', timeout: 10000 });
      gatesMade.splice(gatesMade.indexOf(gate.gateId), 1);
    }, { soft: true });
  } finally {
    for (const id of gatesMade) if (org) console.log('  cleanup gate', id, await dropGate(org.page, id).catch(e => String(e)));
  }
});
