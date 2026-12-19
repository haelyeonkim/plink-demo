// F34. 보유자 일행 초대: 초대 → 메일 → 받는 사람 등록 → 이름 바꾸기 → 재전송 제한 → 취소
import { flow, launch, api, expect, pause } from '../lib.mjs';
import {
  consoleCtx, phone, createTestEvent, holder, claim, addr, keep, kept, own, staffMove, text, seen, mailTo,
  confirmDialog,
} from '../lib-f.mjs';

const F = 'F34';

await flow(F, '보유자 일행 초대', async ({ step, setPage }) => {
  await launch();
  const { page: con } = await consoleCtx('F34-console');
  setPage(con);
  let sid, a, eventName, bEmail = addr(F, 'b'), cEmail = addr(F, 'c'), bLink, cLink, b;
  const group = async () => {
    await a.page.goto(`${a.link}?view=group`);
    await a.page.locator('ul.group-members').waitFor();
  };
  const invite = async (email, name) => {
    await a.page.getByRole('button', { name: '초대하기' }).first().click();
    const sheet = a.page.locator('section.group-sheet[aria-labelledby=invite-sheet-title]');
    await sheet.locator('#invite-email').fill(email);
    if (name) await sheet.locator('#invite-name').fill(name);
    await sheet.getByRole('button', { name: '초대 입장권 보내기' }).click();
    await sheet.waitFor({ state: 'detached', timeout: 15000 });
  };
  const row = name => a.page.locator('ul.group-members > li').filter({ hasText: name });
  const holderApi = (method, path, body) => api(a.page, method, `/api/tickets/${sid}/${a.link.split('/').pop()}${path}`, body);

  await step('event', '테스트 이벤트와 보유자 A', async () => {
    ({ id: sid, name: eventName } = await createTestEvent(con, F));
    const p = await api(con, 'PUT', `/api/admin/sessions/${sid}/prices`, { base: 10000 });
    expect(p.status === 200, `prices ${p.status}`);
    a = await holder(con, F, sid, 'a');
    return { sid, a: a.ticket.ticketRef };
  });

  await step('settings', '콘솔 초대 설정: 모든 입장권 1명, 일행 모두에게 상태 공개 (GROUP-01)', async () => {
    await con.goto(`/tickets/admin/${own(F)}?tab=settings&sec=invite`);
    await con.fill('#quota-none', '1');
    await con.locator('#quota-none').dispatchEvent('change');
    await con.selectOption('#invite-status', 'GROUP');
    await con.locator('div.save-bar').getByRole('button', { name: '변경 사항 저장' }).click();
    await seen(con, '초대 설정을 저장했어요.');
    const r = await api(con, 'GET', `/api/admin/sessions`);
    const s = r.body.find(x => x.id === sid);
    expect(s.inviteQuotas[''] === 1 && s.inviteStatus === 'GROUP', JSON.stringify({ q: s.inviteQuotas, st: s.inviteStatus }));
  });

  await step('invite-b', 'A가 ?view=group에서 B 초대 → `[…] 초대 입장권이 도착했어요` 메일 (GROUP-04)', async () => {
    setPage(a.page);
    await group();
    const since = Date.now();
    await invite(bEmail, '민지');
    const m = await mailTo(bEmail, { since, subject: /초대 입장권이 도착했어요/ });
    expect(m.subject === `[${eventName}] 초대 입장권이 도착했어요` && /님이 초대했어요/.test(m.text), m.subject);
    bLink = m.links.find(l => /\/tickets\/\d+\//.test(l));
    keep(F, 'bLink', bLink);
    await row('민지').waitFor();
    return { pill: await text(row('민지').locator('.group-pill')) };
  });

  await step('invite-full', '(−) 두 번째 초대는 인원 초과: 버튼 대신 `1명 모두 초대했어요`, API 409', async () => {
    await a.page.getByText(/1명 모두 초대했어요/).first().waitFor();
    const r = await holderApi('POST', '/invites', { email: cEmail, name: '' });
    expect(r.status === 409 && /모두 채웠어요/.test(r.body.error || ''), `${r.status} ${JSON.stringify(r.body)}`);
  });

  await step('resend', '초대 메일 다시 보내기 1회 → 같은 링크 메일 (GROUP-06)', async () => {
    const since = Date.now();
    await row('민지').locator('.group-menu-button').click();
    await a.page.getByRole('menuitem', { name: /초대 메일 다시 보내기/ }).click();
    const m = await mailTo(bEmail, { since, subject: /초대 입장권을 다시 보내 드려요/ });
    expect(m.links.includes(bLink), 'resend link differs');
  });

  await step('resend-429', '(−) 바로 또 다시 보내기 → 429 `조금 전에 다시 보냈어요. 10분 뒤에`', async () => {
    await row('민지').locator('.group-menu-button').click();
    await a.page.getByRole('menuitem', { name: /초대 메일 다시 보내기/ }).click();
    await seen(a.page, /조금 전에 다시 보냈어요\. \d+분 뒤에 다시 보낼 수 있어요\./);
  });

  await step('rename', '부를 이름 바꾸기 민지 → 지수 (GROUP-05)', async () => {
    await a.page.keyboard.press('Escape').catch(() => {});
    await row('민지').locator('.group-menu-button').click();
    await a.page.getByRole('menuitem', { name: '부를 이름 바꾸기' }).click();
    await a.page.fill('#rename-input', '지수');
    await a.page.locator('section.group-sheet[aria-labelledby=rename-sheet-title]').getByRole('button', { name: '저장' }).click();
    await row('지수').waitFor();
  });

  await step('b-claim', 'B가 메일 링크로 열면 초대 환영 화면 → 등록 (GROUP-08)', async () => {
    b = await phone('F34-b');
    setPage(b.page);
    await b.page.goto(bLink);
    const hero = await text(b.page.locator('div.invite-hero'));
    expect(/님이 초대했어요/.test(hero) && hero.includes(eventName), hero);
    await claim(b.page, bLink);
    await b.page.getByText(/님이 초대한 입장권이에요/).first().waitFor();
    const inv = await api(con, 'GET', `/api/admin/sessions/${sid}/tickets?filter=INVITED`);
    const bRow = inv.body.items.find(t => (t.issuedToEmail || '').toLowerCase() === bEmail.toLowerCase());
    expect(bRow, 'invited ticket not listed');
    keep(F, 'ticket.b', bRow.ticketId);
    return { hero };
  });

  await step('b-free', '초대 입장권은 0원 (REV-02)', async () => {
    const r = await api(con, 'GET', `/api/admin/sessions/${sid}/revenue`);
    expect(r.status === 200, `revenue ${r.status}`);
    const t = r.body.totals || {};
    expect(t.invited === 1 && t.free === 1 && t.revenue === 10000, JSON.stringify(t).slice(0, 300));
    return { revenue: t.revenue, free: t.free, invited: t.invited };
  }, { soft: true });

  await step('a-sees-b', 'A의 일행 화면에 B가 등록됨 → 콘솔 입장 처리 뒤 `입장` 상태 (GROUP-03)', async () => {
    setPage(a.page);
    await group();
    const before = await text(row('지수').locator('.group-pill'));
    expect(!/등록 대기/.test(before), `before ${before}`);
    await staffMove(con, F, kept(F, 'ticket.b'), 'IN');
    await group();
    const after = await text(row('지수').locator('.group-pill'));
    expect(/입장/.test(after), `after ${after}`);
    return { before, after };
  });

  await step('console-group', '콘솔 A 상세의 일행 블록과 입장권별 초대 인원 2명으로 변경 (GROUP-02)', async () => {
    setPage(con);
    await con.goto(`/tickets/admin/${own(F)}?tab=tickets`);
    await con.locator('button.ticket-ref').filter({ hasText: a.ticket.ticketRef }).first().click();
    const detail = con.locator(`aside.ticket-detail[aria-label="${a.ticket.ticketRef} 상세"]`);
    await detail.getByText(bEmail).first().waitFor();
    await detail.locator('input[aria-label="이 입장권의 초대 인원"]').fill('2');
    await detail.locator('input[aria-label="이 입장권의 초대 인원"]').locator('xpath=..').getByRole('button', { name: '저장' }).click();
    await seen(con, '이 입장권의 초대 인원을 2명으로 정했어요.');
  });

  await step('cancel-c', 'A가 C를 초대한 뒤 취소 → `[…] 초대가 취소되었어요` 메일 (GROUP-07)', async () => {
    setPage(a.page);
    await group();
    let since = Date.now();
    await invite(cEmail, '도윤');
    const m = await mailTo(cEmail, { since, subject: /초대 입장권이 도착했어요/ });
    cLink = m.links.find(l => /\/tickets\/\d+\//.test(l));
    since = Date.now();
    await row('도윤').locator('.group-menu-button').click();
    await a.page.getByRole('menuitem', { name: '초대 취소' }).click();
    await confirmDialog(a.page, '초대 취소');
    await row('도윤').waitFor({ state: 'detached' });
    const c = await mailTo(cEmail, { since, subject: /초대가 취소되었어요/ });
    expect(c.subject === `[${eventName}] 초대가 취소되었어요`, c.subject);
  });

  await step('c-link', '(−) 취소된 초대 링크는 열리지 않음 (404)', async () => {
    const r = await api(a.page, 'GET', `/api/tickets/${cLink.split('/tickets/')[1]}`);
    expect(r.status === 404, `status ${r.status}`);
    await a.page.goto(cLink);
    await a.page.getByText(/입장권을 찾을 수 없어요|열 수 없/).first().waitFor();
    await a.page.goto(`${a.link}?view=group`);
  });

  await step('cancel-b', '(−) 등록을 마친 B의 초대는 취소할 수 없음 (409)', async () => {
    const tid = kept(F, 'ticket.b');
    const r = await holderApi('DELETE', `/invites/${tid}`);
    expect(r.status === 409 && /이미 등록을 마친 초대/.test(r.body.error || ''), `${r.status} ${JSON.stringify(r.body)}`);
  });
});
