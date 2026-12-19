// F17. 초대장 격리와 권한 (INV-01, INV-16, INV-11, INV-12, TIX-02) — 행위자 org, org2, linkonly
import { flow, launch, context, signIn, api, expect, remember } from '../lib.mjs';
import { CRUN, addr, daysAhead, squash, openInvite, phone, claimInvite, rsvp, guestApi, createTestEvent } from '../lib-c.mjs';

const TITLE = `[E2E] F17 ${CRUN} org 초대`;
const G = addr('F17', 'g');
const NOT_FOUND = '초대장을 찾을 수 없어요.';

await flow('F17', '초대장 격리와 권한', async ({ step, setPage }) => {
  await launch();
  const orgCtx = await context('org');
  const org = await orgCtx.newPage(); setPage(org);
  await step('login-org', 'org 로그인', () => signIn(org, 'org'));

  let inv, guest;
  await step('setup', 'org: 초대장과 게스트 1명(메일 없이) 만들기', async () => {
    const r = await api(org, 'POST', '/api/links/invitations', { eventTitle: TITLE, startsAt: daysAhead(12, 19).toISOString(), place: '[E2E] 격리홀' });
    expect(r.status === 201, JSON.stringify(r)); inv = r.body;
    const gr = await api(org, 'POST', `/api/links/invitations/${inv.id}/guests`, { email: G, label: 'F17', notify: false });
    expect(gr.status === 201 && gr.body.deliveredVia === 'LINK', JSON.stringify(gr)); guest = gr.body;
    remember('f17.inviteId', inv.id, 'c'); remember('f17.guest', { id: guest.id, url: guest.url }, 'c');
    return { inviteId: inv.id, guestId: guest.id };
  });

  // ---- org2 cannot see or touch org's invitation ----
  const org2Ctx = await context('org2');
  const org2 = await org2Ctx.newPage(); setPage(org2);
  await step('login-org2', 'org2 로그인', () => signIn(org2, 'org2'));
  await step('INV-01-list', '(−) org2의 초대 목록에는 org의 초대장이 없다', async () => {
    const r = await api(org2, 'GET', '/api/links/invitations');
    expect(r.status === 200 && !r.body.some(x => x.id === inv.id), 'org invitation listed for org2');
    await org2.goto(`/links/invites?open=${inv.id}`);
    await org2.locator('h2 span[aria-current=page]', { hasText: '초대 관리' }).waitFor();
    await org2.waitForLoadState('networkidle');
    expect(!(await org2.locator('main').innerText()).includes(TITLE), 'title shown to org2');
  });
  const tries = () => [
    ['GET', `/api/links/invitations/${inv.id}`],
    ['PUT', `/api/links/invitations/${inv.id}`, { eventTitle: '[E2E] F17 hijack' }],
    ['POST', `/api/links/invitations/${inv.id}/guests`, { email: addr('F17', 'x'), notify: false }],
    ['POST', `/api/links/invitations/${inv.id}/guests/bulk`, { notify: false, rows: [{ email: addr('F17', 'y') }] }],
    ['POST', `/api/links/invitations/${inv.id}/guests/${guest.id}/status`, { revoked: true }],
    ['POST', `/api/links/invitations/${inv.id}/guests/${guest.id}/resend`],
    ['POST', `/api/links/invitations/${inv.id}/tickets`, { createEvent: true, notify: false }],
    ['DELETE', `/api/links/invitations/${inv.id}/guests/${guest.id}`],
    ['DELETE', `/api/links/invitations/${inv.id}`],
  ];
  for (const [method, path, body] of tries()) {
    const short = path.replace(`/api/links/invitations/${inv.id}`, '{org초대장}').replace(`/${guest.id}/`, '/{게스트}/').replace(new RegExp(`/${guest.id}$`), '/{게스트}');
    await step(`org2-${method}-${short}`, `(−) org2가 ${method} ${short} → 404`, async () => {
      const r = await api(org2, method, path, body);
      expect(r.status === 404 && r.body.error === NOT_FOUND, `${r.status} ${JSON.stringify(r.body)}`);
    }, { soft: true });
  }
  let inv2;
  await step('org2-guest-cross', '(−) org2 자기 초대장 경로에 org의 게스트 id를 넣으면 404 "받는 분을 찾을 수 없어요."', async () => {
    const r = await api(org2, 'POST', '/api/links/invitations', { eventTitle: `[E2E] F17 ${CRUN} org2 초대` });
    inv2 = r.body; remember('f17.org2InviteId', inv2.id, 'c');
    const s = await api(org2, 'POST', `/api/links/invitations/${inv2.id}/guests/${guest.id}/status`, { revoked: true });
    expect(s.status === 404 && s.body.error === '받는 분을 찾을 수 없어요.', JSON.stringify(s));
  }, { soft: true });
  await step('org-intact', 'org의 초대장과 게스트는 그대로다', async () => {
    setPage(org);
    const d = (await api(org, 'GET', `/api/links/invitations/${inv.id}`)).body;
    expect(d.invitation.eventTitle === TITLE && d.guests.length === 1 && d.guests[0].revoked === false, JSON.stringify(d).slice(0, 300));
  });

  // ---- linkonly: no ticket scope ----
  const loCtx = await context('linkonly');
  const lo = await loCtx.newPage(); setPage(lo);
  await step('login-linkonly', 'linkonly 로그인', () => signIn(lo, 'linkonly'));
  let invLo;
  await step('INV-16-hidden', '(−) linkonly: 입장권 패널 대신 "입장권 발급은 입장권 관리 권한이 있는 계정에서 할 수 있어요."', async () => {
    const r = await api(lo, 'POST', '/api/links/invitations', { eventTitle: `[E2E] F17 ${CRUN} linkonly 초대`, startsAt: daysAhead(12, 19).toISOString() });
    expect(r.status === 201, JSON.stringify(r)); invLo = r.body; remember('f17.linkonlyInviteId', invLo.id, 'c');
    const li = await openInvite(lo, invLo.id);
    const panel = li.locator('section.invite-tickets');
    expect(squash(await panel.innerText()).includes('입장권 발급은 입장권 관리 권한이 있는 계정에서 할 수 있어요.'), await panel.innerText());
    expect(await panel.locator('select, button').count() === 0, 'controls shown');
  });
  await step('INV-16-403', '(−) linkonly가 발급 API를 부르면 403 "입장권을 발급하려면 입장권 관리 권한이 필요해요."', async () => {
    const r = await api(lo, 'POST', `/api/links/invitations/${invLo.id}/tickets`, { createEvent: true, notify: false });
    expect(r.status === 403 && r.body.error === '입장권을 발급하려면 입장권 관리 권한이 필요해요.', JSON.stringify(r));
  });
  await step('TIX-02-403', '(−) linkonly는 입장 이벤트 목록 API도 403', async () => {
    const r = await api(lo, 'GET', '/api/admin/sessions');
    expect(r.status === 403, `${r.status}`);
  }, { soft: true });

  // ---- §4-1: ticket events are not per account ----
  let ev2;
  await step('TIX-02-cross-event', '[기대값 주의 §4-1] org2가 만든 [E2E] 테스트 이벤트가 org의 초대장 이벤트 목록에 보인다', async () => {
    setPage(org2);
    ev2 = await createTestEvent(org2, { name: `[E2E] F17 ${CRUN} org2 이벤트`, venue: '[E2E] org2홀', startsAt: new Date(Date.now() + 3 * 3600e3) });
    remember('f17.org2SessionId', ev2.id, 'c');
    setPage(org);
    const li = await openInvite(org, inv.id);
    const has = await li.locator(`section.invite-tickets select option[value="${ev2.id}"]`).count();
    return { org2SessionId: ev2.id, visibleToOrg: has === 1 };
  }, { soft: true });
  await step('INV-16-cross-attach', '[기대값 주의 §4-1] org 초대장을 org2의 이벤트에 연결할 수 있다(발급 대상 0명이라 입장권은 만들지 않음)', async () => {
    const r = await api(org, 'POST', `/api/links/invitations/${inv.id}/tickets`, { sessionId: ev2.id, notify: false });
    const d = (await api(org, 'GET', `/api/links/invitations/${inv.id}`)).body.invitation;
    return { status: r.status, issued: r.body.issued, attachedTo: d.ticketSessionId, attachedName: d.ticketSessionName };
  }, { soft: true });

  // ---- slug on the guest's POSTs ----
  const g = await phone('guest');
  await step('guest-open', '게스트가 패스키로 열고 참석', async () => {
    setPage(g.page);
    await claimInvite(g.page, guest.url);
    await rsvp(g.page, 'ATTENDING');
  });
  const code = guest.url.split('/').pop();
  await step('INV-11-slug-get', '(−) 다른 계정의 slug로 GET하면 404', async () => {
    for (const slug of ['e2e-org2', 'no-such-slug-e2e']) {
      const r = await api(g.page, 'GET', `/api/links/i/${slug}/${code}`);
      expect(r.status === 404, `${slug}: ${r.status}`);
    }
  });
  await step('INV-12-slug-rsvp', '(−) 다른 계정의 slug로 RSVP POST하면 404여야 한다', async () => {
    const r = await api(g.page, 'POST', `/api/links/i/e2e-org2/${code}/rsvp`, { answer: 'DECLINED' });
    const after = (await api(g.page, 'GET', guestApi(guest.url))).body.invitation?.rsvp;
    if (after !== 'ATTENDING') await api(g.page, 'POST', `${guestApi(guest.url)}/rsvp`, { answer: 'ATTENDING' });
    expect(r.status === 404, `wrong slug accepted: ${r.status}, answer became ${after}`);
  }, { soft: true });
  await step('INV-11-slug-passkey', '(−) 없는 slug로 패스키 options POST하면 404여야 한다', async () => {
    const r = await api(g.page, 'POST', `/api/links/i/no-such-slug-e2e/${code}/passkey/options`, { choice: 'existing' });
    expect(r.status === 404, `wrong slug accepted: ${r.status}`);
  }, { soft: true });
});
