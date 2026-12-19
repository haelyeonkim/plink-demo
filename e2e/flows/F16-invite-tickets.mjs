// F16. 초대장 → 확정 게스트에게 입장권 발급 → 보유자 등록 → 게이트, 그리고 불참하면 무효
// (INV-16, INV-12, TIX-03, TIX-11, TIX-22, TIX-23, TIX-26, GATE-05, GATE-06, REV-02, TIX-17, TIX-29)
// Tickets go only into the [E2E] test event this flow makes; its id comes from that POST alone.
import { flow, launch, context, signIn, api, expect, remember, pause } from '../lib.mjs';
import { CRUN, addr, daysAhead, squash, createInvitation, openInvite, addGuestUI, guestRow, phone, claimInvite, rsvp,
  claimTicket, createTestEvent, createGate, gateTablet, scanEntry, linkIn, mark, waitMail, mailsTo } from '../lib-c.mjs';

const TITLE = `[E2E] F16 ${CRUN} 초대`;
const EVENT = `[E2E] F16 ${CRUN} 입장 이벤트`;
const G = addr('F16', 'g');
const TICKET_MAIL = /입장권이 발급되었어요/;

await flow('F16', '초대장 → 확정 게스트 입장권 → 등록 → 게이트, 불참하면 무효', async ({ step, setPage }) => {
  await launch();
  const admin = await context('org');
  const page = await admin.newPage(); setPage(page);
  await step('login', 'org 로그인(링크+입장권 권한)', () => signIn(page, 'org'));

  let ev;
  await step('TIX-03-event', '입장권 콘솔에서 [E2E] 이벤트를 만들고 테스트 이벤트로 표시', async () => {
    ev = await createTestEvent(page, { name: EVENT, venue: '[E2E] 테스트홀', startsAt: new Date(Date.now() + 2 * 3600e3) });
    remember('f16.sessionId', ev.id, 'c');
    return { sessionId: ev.id, testEvent: ev.testEvent };
  });
  await step('REV-01-price', '이 이벤트의 기본 입장료를 15,000원으로 정한다', async () => {
    const r = await api(page, 'PUT', `/api/admin/sessions/${ev.id}/prices`, { base: 15000 });
    expect(r.status === 200, JSON.stringify(r));
  });

  let inv, guest;
  const li = page.locator('li.openable.is-open');
  await step('setup', '초대장 + 게스트 1명(메일) 추가', async () => {
    inv = await createInvitation(page, { title: TITLE, startsAt: daysAhead(4, 19), place: '[E2E] 테스트홀' });
    remember('f16.inviteId', inv.id, 'c');
    await openInvite(page, inv.id);
    guest = await addGuestUI(page, li, G);
    remember('f16.guestUrl', guest.url, 'c');
  });
  await step('INV-16-none', '아직 아무도 참석하지 않으면 버튼은 "발급할 분이 없어요"(비활성)', async () => {
    const b = li.locator('section.invite-tickets button.btn-primary');
    expect(squash(await b.innerText()) === '발급할 분이 없어요' && await b.isDisabled(), await b.innerText());
  });
  const g = await phone('guest');
  await step('INV-12-attend', '게스트가 패스키로 열고 참석', async () => {
    setPage(g.page);
    await claimInvite(g.page, guest.url);
    await rsvp(g.page, 'ATTENDING');
  });

  await step('INV-16-panel', '입장권 패널: 이벤트 선택(새로 만들기 + 내 테스트 이벤트), 메일 체크 기본, "확정된 1명에게 입장권 발급"', async () => {
    setPage(page);
    await openInvite(page, inv.id);
    const panel = li.locator('section.invite-tickets');
    expect(squash(await panel.locator('h3').innerText()) === '입장권', 'heading');
    const sel = panel.locator('select[aria-label="입장 이벤트"]');
    expect(await sel.inputValue() === 'new', 'default is not "new"');
    expect(squash(await sel.locator('option[value=new]').innerText()) === '초대장 내용으로 새 입장 이벤트 만들기', 'new option');
    await sel.locator(`option[value="${ev.id}"]`).waitFor({ state: 'attached' });
    expect(await panel.locator('label.field-inline input[type=checkbox]').isChecked(), 'mail not checked');
    expect(squash(await panel.locator('button.btn-primary').innerText()) === '확정된 1명에게 입장권 발급', 'button');
  });

  // Decision 2026-12-19: "새 입장 이벤트 만들기" asks first. The flow cancels, so its
  // tickets still go only into the [E2E] test event it made above.
  await step('INV-16-new-confirm', '"새 입장 이벤트 만들기"로 발급을 누르면 확인 대화상자(초대장 이름·일시·장소)가 먼저 뜨고, 취소하면 아무것도 만들지 않는다', async () => {
    const panel = li.locator('section.invite-tickets');
    expect(await panel.locator('select[aria-label="입장 이벤트"]').inputValue() === 'new', 'not on "new"');
    let posted = false;
    const onReq = r => { if (r.url().endsWith(`/api/links/invitations/${inv.id}/tickets`) && r.method() === 'POST') posted = true; };
    page.on('request', onReq);
    try {
      await panel.locator('button.btn-primary', { hasText: '확정된 1명에게 입장권 발급' }).click();
      const dlg = page.locator('div.modal[role=alertdialog]');
      await dlg.waitFor();
      expect(squash(await dlg.locator('h3').innerText()) === '새 입장 이벤트를 만들까요?', await dlg.locator('h3').innerText());
      const text = squash(await dlg.innerText());
      expect(text.includes('새 입장 이벤트를 만들고') && text.includes(TITLE) && text.includes('[E2E] 테스트홀'), text);
      expect(await dlg.getByRole('button', { name: '이벤트 만들고 발급' }).isEnabled(), 'confirm disabled');
      await dlg.getByRole('button', { name: '취소' }).click();
      await dlg.waitFor({ state: 'detached' });
      await pause(1500);
    } finally {
      page.off('request', onReq);
    }
    expect(!posted, 'tickets were requested without the confirm');
    const d = (await api(page, 'GET', `/api/links/invitations/${inv.id}`)).body;
    expect(!d.invitation.ticketSessionId, `an event was attached: ${d.invitation.ticketSessionId}`);
  });

  let issueMail, ticketUrl;
  await step('INV-16-issue', '내 테스트 이벤트를 골라 발급(확인 대화상자 없이 바로) → 안내, 표 "발급함", 패널에 연결된 이벤트', async () => {
    const panel = li.locator('section.invite-tickets');
    await panel.locator('select[aria-label="입장 이벤트"]').selectOption(String(ev.id));
    const from = mark();
    const [res] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith(`/api/links/invitations/${inv.id}/tickets`)),
      panel.locator('button.btn-primary').click(),
    ]);
    const run = await res.json();
    expect(res.status() === 200 && run.sessionId === ev.id && run.issued === 1 && run.failed.length === 0, JSON.stringify(run));
    expect(await page.locator('div.modal[role=alertdialog]').count() === 0, 'a confirm for an existing event');
    await li.locator('p.notice-text', { hasText: `${EVENT}: 입장권 1장을 발급했어요.` }).waitFor();
    await guestRow(li, G).waitTicket('발급함');
    const a = panel.locator(`a[href="/tickets/admin/${ev.id}"]`);
    await a.waitFor();
    expect(squash(await a.innerText()) === EVENT, 'attached event link');
    expect(squash(await panel.innerText()).includes('발급 1장'), 'count');
    issueMail = await waitMail(G, { from, subject: TICKET_MAIL });
  });
  await step('INV-16-mail', '입장권 메일: "[이벤트] 입장권이 발급되었어요", /tickets/{이벤트}/{토큰} 링크', async () => {
    expect(issueMail.subject === `[${EVENT}] 입장권이 발급되었어요`, issueMail.subject);
    ticketUrl = linkIn(issueMail, new RegExp(`/tickets/${ev.id}/[A-Za-z0-9_-]{16,64}$`));
    expect(ticketUrl, `no ticket link: ${issueMail.links.join(' ')}`);
    expect(issueMail.text.includes('아래 링크를 휴대폰에서 열고 본인 확인을 마치면 입장권이 활성화됩니다.'), 'body');
    return { claimHours: (issueMail.text.match(/(\d+)시간 안에 등록/) || [])[1] };
  });
  await step('INV-16-guest-card', '게스트 초대장 화면에 "입장권이 발급됐어요" + "입장권 받기"(메일과 같은 링크)', async () => {
    setPage(g.page);
    await g.page.goto(guest.url);
    const t = g.page.locator('.invitation-ticket');
    await t.waitFor({ timeout: 15000 });
    expect(squash(await t.innerText()).includes('입장권이 발급됐어요'), await t.innerText());
    const href = await t.locator('a.btn-primary', { hasText: '입장권 받기' }).getAttribute('href');
    expect(href === ticketUrl, `href ${href} vs mail ${ticketUrl}`);
  });
  await step('TIX-23-claim', '"입장권 받기" → 동의 → 같은 휴대폰 패스키로 등록 → "입장하기"', async () => {
    await g.page.locator('.invitation-ticket a.btn-primary').click();
    await g.page.waitForURL(u => u.pathname.startsWith(`/tickets/${ev.id}/`));
    await claimTicket(g.page);
  });
  await step('INV-16-bound', '관리자 표: 입장권 "등록함", 초대장 화면은 "입장권 열기"', async () => {
    setPage(page);
    await openInvite(page, inv.id);
    expect(squash(await guestRow(li, G).ticket()) === '등록함', await guestRow(li, G).ticket());
    setPage(g.page);
    await g.page.goto(guest.url);
    await g.page.locator('.invitation-ticket a.btn-primary', { hasText: '입장권 열기' }).waitFor({ timeout: 15000 });
  }, { soft: true });

  let gate, tablet;
  try {
    await step('GATE-01-register', '이 테스트 이벤트에 게이트 등록 → 태블릿이 설정 링크와 인증번호로 연결', async () => {
      setPage(page);
      gate = await createGate(page, ev.id, `[E2E] F16 ${CRUN} 정문`);
      remember('f16.gateId', gate.gateId, 'c');
      tablet = await gateTablet('gate', gate.setupUrl, gate.setupCode);
      setPage(tablet.page);
      const r = squash(await tablet.page.locator('.gate-result').innerText());
      expect(r.includes('입장권을 비춰 주세요'), r);
    });
    await step('GATE-05-admit', '보유자가 "입장하기" QR을 게이트에 비추면 "입장"', async () => {
      setPage(g.page);
      await g.page.goto(ticketUrl);
      await g.page.locator('button', { hasText: /^입장하기$/ }).waitFor({ timeout: 20000 });
      setPage(tablet.page);
      const verdict = await scanEntry(g.page, tablet.page);
      expect(verdict === '입장', `gate said "${verdict}"`);
    });
    await step('TIX-26-read', '보유자 화면: "읽혔어요" 뒤 장내 상태', async () => {
      setPage(g.page);
      await g.page.locator('h2', { hasText: '읽혔어요' }).waitFor({ timeout: 10000 });
      await g.page.locator('button', { hasText: /^퇴장하기$/ }).waitFor({ timeout: 15000 });
    }, { soft: true });
    await step('REV-02-revenue', '매출: 초대 경로 입장권에도 정가 15,000원이 기록되고 입장 1', async () => {
      setPage(page);
      const r = await api(page, 'GET', `/api/admin/sessions/${ev.id}/revenue`);
      const t = r.body.totals;
      expect(r.status === 200 && t.tickets === 1 && t.revenue === 15000 && t.admitted === 1 && t.admittedRevenue === 15000, JSON.stringify(t));
    });

    // ---- declining revokes the ticket ----
    await step('INV-16-decline', '게스트가 불참으로 바꾸면 입장권이 무효가 된다(표 "무효", 초대장에서 입장권 사라짐)', async () => {
      setPage(g.page);
      await g.page.goto(guest.url);
      await g.page.locator('.invitation-card').waitFor({ timeout: 15000 });
      await rsvp(g.page, 'DECLINED');
      expect(await g.page.locator('.invitation-ticket').count() === 0, 'ticket still offered');
      setPage(page);
      await openInvite(page, inv.id);
      expect(squash(await guestRow(li, G).ticket()) === '무효', await guestRow(li, G).ticket());
    });
    await step('TIX-29-revoked', '(−) 무효가 된 입장권 링크: "입장권을 열 수 없어요" + "사용할 수 없는 입장권이에요."', async () => {
      setPage(g.page);
      await g.page.goto(ticketUrl);
      await g.page.locator('h2', { hasText: '입장권을 열 수 없어요' }).waitFor({ timeout: 15000 });
      expect(squash(await g.page.locator('p.error-text[role=alert]').first().innerText()) === '사용할 수 없는 입장권이에요.', 'message');
    });
    await step('REV-04-revoked', '무효가 된 입장권은 매출에서 빠진다', async () => {
      const t = (await api(page, 'GET', `/api/admin/sessions/${ev.id}/revenue`)).body.totals;
      expect(t.tickets === 0 && t.revenue === 0 && t.revoked === 1 && t.revokedAmount === 15000, JSON.stringify(t));
    }, { soft: true });
    await step('INV-16-reattend', '다시 참석해도 입장권은 저절로 살아나지 않는다(표 "무효", 버튼 "확정된 1명에게…")', async () => {
      setPage(g.page);
      await g.page.goto(guest.url);
      await g.page.locator('.invitation-card').waitFor({ timeout: 15000 });
      await rsvp(g.page, 'ATTENDING');
      expect(await g.page.locator('.invitation-ticket').count() === 0, 'ticket offered again by itself');
      setPage(page);
      await openInvite(page, inv.id);
      expect(squash(await guestRow(li, G).ticket()) === '무효', await guestRow(li, G).ticket());
      expect(squash(await li.locator('section.invite-tickets button.btn-primary').innerText()) === '확정된 1명에게 입장권 발급', 'button');
    });
    let fromRestore;
    await step('INV-16-restore', '주최가 다시 발급하면 restored 1장, 표 "등록함"', async () => {
      fromRestore = mark();
      const [res] = await Promise.all([
        page.waitForResponse(r => r.url().endsWith(`/api/links/invitations/${inv.id}/tickets`)),
        li.locator('section.invite-tickets button.btn-primary').click(),
      ]);
      const run = await res.json();
      expect(run.restored === 1 && run.issued === 0 && run.sessionId === ev.id, JSON.stringify(run));
      await li.locator('p.notice-text', { hasText: `${EVENT}: 입장권 1장을 발급했어요.` }).waitFor();
      await guestRow(li, G).waitTicket('등록함');
    });
    await step('INV-16-restore-mail', '되살린 입장권: "[이벤트] 입장권을 다시 사용할 수 있어요" 메일, 처음 받은 링크 그대로', async () => {
      const m = await waitMail(G, { from: fromRestore, subject: /입장권을 다시 사용할 수 있어요/ });
      expect(m.subject === `[${EVENT}] 입장권을 다시 사용할 수 있어요`, m.subject);
      expect(m.links.includes(ticketUrl), `link ${m.links.join(' ')} vs ${ticketUrl}`);
      expect(m.text.includes('처음 받은 링크와 같은 링크입니다.'), 'body');
      expect(mailsTo(G, { from: fromRestore, subject: TICKET_MAIL }).length === 0, 'mailed as a new ticket');
    }, { soft: true });
    await step('INV-16-ticket-back', '되살린 입장권은 같은 휴대폰에서 다시 열린다', async () => {
      setPage(g.page);
      await g.page.goto(ticketUrl);
      await g.page.locator('button', { hasText: /^(입장하기|퇴장하기)$/ }).waitFor({ timeout: 20000 });
    }, { soft: true });
    await step('INV-16-switch-event', '(−) 이미 발급한 뒤 다른 이벤트(새로 만들기)로 바꾸려 하면 400', async () => {
      setPage(page);
      const r = await api(page, 'POST', `/api/links/invitations/${inv.id}/tickets`, { createEvent: true, notify: false });
      expect(r.status === 400 && r.body.error === '이미 입장권을 발급한 뒤에는 이벤트를 바꿀 수 없어요.', JSON.stringify(r));
    });
  } finally {
    if (gate) {
      await step('GATE-12-cleanup', '정리: 만든 게이트 삭제 → 태블릿은 연결 안내 화면으로', async () => {
        setPage(page);
        const r = await api(page, 'DELETE', `/api/admin/gates/${gate.gateId}`);
        expect(r.status === 200 && r.body.deleted === true, JSON.stringify(r));
        if (tablet) {
          setPage(tablet.page);
          await tablet.page.reload();
          await tablet.page.locator('h2', { hasText: '이 태블릿을 게이트로 연결해 주세요' }).waitFor({ timeout: 15000 });
        }
      });
    }
  }

  // ---- "새 입장 이벤트 만들기": checked on invitations with nobody to issue to ----
  setPage(page);
  let noDate, withDate;
  await step('INV-16-new-needs-date', '(−) 행사 일시가 없는 초대장: "새 입장 이벤트를 만들려면 … 일시를 먼저 정해 주세요."(화면·API)', async () => {
    noDate = (await api(page, 'POST', '/api/links/invitations', { eventTitle: `[E2E] F16 ${CRUN} 일시 없음` })).body;
    remember('f16.noDateInviteId', noDate.id, 'c');
    await openInvite(page, noDate.id);
    await li.locator('section.invite-tickets p.error-text', { hasText: '새 입장 이벤트를 만들려면 초대장의 행사 일시를 먼저 정해 주세요.' }).waitFor();
    const r = await api(page, 'POST', `/api/links/invitations/${noDate.id}/tickets`, { createEvent: true });
    expect(r.status === 400 && r.body.error === '새 입장 이벤트를 만들려면 초대장의 행사 일시를 먼저 정해 주세요.', JSON.stringify(r));
  });
  await step('INV-16-no-event', '(−) 이벤트를 고르지 않고 발급하면 400 "입장권을 발급할 이벤트를 골라 주세요."', async () => {
    const r = await api(page, 'POST', `/api/links/invitations/${noDate.id}/tickets`, {});
    expect(r.status === 400 && r.body.error === '입장권을 발급할 이벤트를 골라 주세요.', JSON.stringify(r));
  }, { soft: true });
  await step('INV-16-create-event', '새 입장 이벤트 만들기: 초대장의 이름·장소·일시로 이벤트가 생긴다(발급 대상 0명) → 테스트 이벤트로 표시', async () => {
    const starts = daysAhead(8, 18);
    withDate = (await api(page, 'POST', '/api/links/invitations', { eventTitle: `[E2E] F16 ${CRUN} 새 이벤트`, place: '[E2E] 새 장소', startsAt: starts.toISOString() })).body;
    remember('f16.newEventInviteId', withDate.id, 'c');
    const r = await api(page, 'POST', `/api/links/invitations/${withDate.id}/tickets`, { createEvent: true, notify: false });
    expect(r.status === 200 && r.body.issued === 0 && r.body.sessionName === withDate.eventTitle, JSON.stringify(r));
    remember('f16.createdSessionId', r.body.sessionId, 'c');
    const s = (await api(page, 'GET', '/api/admin/sessions')).body.find(x => x.id === r.body.sessionId);
    expect(s && s.venue === '[E2E] 새 장소' && Date.parse(s.startsAt) === starts.getTime(), JSON.stringify(s));
    const put = await api(page, 'PUT', `/api/admin/sessions/${s.id}`, { name: s.name, venue: s.venue, testEvent: 'true' });
    expect(put.status === 200 && put.body.testEvent === true, 'mark test');
    return { createdSessionId: s.id, testEventAtCreation: s.testEvent };
  });
});
