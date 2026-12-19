// F14. 초대장 변경 알림과 응답 마감 (INV-03, 14, 12, 11)
import { flow, launch, context, signIn, api, expect, remember, RUN, pause, setMoment, clearPicker, pickerValue } from '../lib.mjs';
import { addr, daysAhead, inMinutes, kst, squash, createInvitation, openInvite, addGuestUI, phone, claimInvite, rsvp,
  status, guestApi, linkIn, mark, waitMail, noMail, pickerRefuses, saveInvitationApi } from '../lib-c.mjs';
import { CRUN } from '../lib-c.mjs';

const T1 = `[E2E] F14 ${CRUN} 변경 전`, T2 = `[E2E] F14 ${CRUN} 변경 후`;
const P1 = '[E2E] 장소 A', P2 = '[E2E] 장소 B';
const G = addr('F14', 'g');
const CHANGED = /초대장 내용이 바뀌었어요/;

await flow('F14', '초대장 변경 알림과 응답 마감', async ({ step, setPage }) => {
  await launch();
  const admin = await context('org');
  const page = await admin.newPage(); setPage(page);
  await step('login', 'org 로그인', () => signIn(page, 'org'));

  let inv, guest;
  const li = page.locator('li.openable.is-open');
  await step('setup', '초대장(장소 A, 요금 무료) + 게스트 1명 추가', async () => {
    inv = await createInvitation(page, { title: T1, startsAt: daysAhead(5, 19), place: P1, fee: '무료' });
    remember('f14.inviteId', inv.id, 'c');
    await openInvite(page, inv.id);
    guest = await addGuestUI(page, li, G);
    remember('f14.guestUrl', guest.url, 'c');
    return { id: inv.id };
  });
  const g = await phone('guest');
  await step('guest-attend', '게스트가 패스키로 열고 참석', async () => {
    setPage(g.page);
    await claimInvite(g.page, guest.url);
    await rsvp(g.page, 'ATTENDING');
  });

  setPage(page);
  const edit = async () => {
    await page.goto(`/links/invites/${inv.id}/edit`);
    await page.locator('#invite-title').waitFor();
    await page.waitForFunction(() => document.querySelector('#invite-title')?.value !== '');
  };
  const notifyBox = () => page.locator('.form-submit-note label.form-check input[type=checkbox]');
  const save = async () => {
    await page.click('form.form-card button[type=submit]');
    await page.waitForURL(u => u.pathname === '/links/invites' && u.searchParams.get('open') === String(inv.id), { timeout: 15000 });
    return squash(await page.locator('p.notice-text[role=status]').first().innerText());
  };

  await step('INV-03-form', '수정 화면: 제목 "초대장 수정", 안내 문구, 알림 체크박스(기본 해제)', async () => {
    await edit();
    await page.locator('h2', { hasText: '초대장 수정' }).first().waitFor();
    expect((await page.locator('form.form-card').locator('..').locator('..').innerText()).includes('고쳐도 이미 보낸 메일은 다시 나가지 않아요.'), 'form head');
    const label = squash(await page.locator('.form-submit-note label.form-check').innerText());
    expect(label === '받은 분 1명에게 변경 사항을 메일로 알리기', label);
    expect(!(await notifyBox().isChecked()), 'checked by default');
    expect(squash(await page.locator('form.form-card button[type=submit]').innerText()) === '저장', 'button');
  });

  let fromChange, changeMail;
  await step('INV-03-notify', '제목·장소·일시를 고치고 알림을 체크해 저장 → "받은 분 1명에게 변경 알림 메일을 보냈어요."', async () => {
    await page.fill('#invite-title', T2);
    await page.fill('#invite-place', P2);
    await setMoment(page, '#invite-starts', kst(daysAhead(6, 20)));
    await notifyBox().check();
    fromChange = mark();
    const notice = await save();
    expect(notice === '초대장을 저장하고, 받은 분 1명에게 변경 알림 메일을 보냈어요.', notice);
    changeMail = await waitMail(G, { from: fromChange, subject: CHANGED });
  });
  await step('INV-03-mail', '변경 메일: 새 제목으로 된 제목, 바뀐 줄(행사 이름, 일시, 장소), 다시 응답 안내, 개인 주소', async () => {
    expect(changeMail.subject === `[${T2}] 초대장 내용이 바뀌었어요`, changeMail.subject);
    const t = changeMail.text;
    for (const s of [`[${T2}] 초대장에서 아래 내용이 바뀌었어요.`, `- 행사 이름: ${T1} → ${T2}`, `- 장소: ${P1} → ${P2}`,
      '바뀐 초대장 전체는 아래 주소에서 볼 수 있어요. 참석 여부가 달라졌다면 같은 화면에서 바꿔 주세요.'])
      expect(t.includes(s), `mail lacks "${s}"\n${t}`);
    expect(/- 일시: .+ → .+/.test(t), 'no 일시 line');
    expect(!t.includes('- 요금'), 'unchanged fee listed');
    expect(linkIn(changeMail, /\/i\//) === guest.url, 'link');
  });
  await step('INV-03-guest-sees', '게스트가 다시 열면 바뀐 내용이 보이고 참석 응답은 그대로', async () => {
    setPage(g.page);
    await g.page.goto(guest.url);
    await g.page.locator('.invitation-card #invitation-title', { hasText: T2 }).waitFor({ timeout: 15000 });
    expect(squash(await g.page.locator('dl.invitation-meta').innerText()).includes(P2), 'place');
    expect(squash(await status(g.page)).startsWith('참석으로 알려 드렸어요.'), await status(g.page));
  });

  setPage(page);
  await step('INV-03-nochange', '바뀐 것 없이 알림을 체크해 저장 → "바뀐 내용이 없어서…", 메일 없음', async () => {
    await edit();
    await notifyBox().check();
    const from = mark();
    const notice = await save();
    expect(notice === '바뀐 내용이 없어서 알림 메일을 보내지 않았어요.', notice);
    await noMail(G, { from, subject: CHANGED, ms: 4000 });
  });
  await step('INV-03-silent', '요금만 바꾸고 알림 없이 저장 → "따로 알리지 않았어요.", 메일 없음', async () => {
    await edit();
    await page.fill('#invite-fee', '10,000원');
    const from = mark();
    const notice = await save();
    expect(notice === '초대장을 저장했어요. 받은 분께 따로 알리지 않았어요.', notice);
    await noMail(G, { from, subject: CHANGED, ms: 4000 });
  });

  // ---- INV-14 reply deadline ----
  // The reply-deadline calendar runs from now (min) to the event's start (max), so a past
  // or a too-late deadline cannot be picked at all; the server's own check is INV-14-api-past.
  await step('INV-14-past', '(−) 응답 마감 달력에서 지난 날짜와 오늘 지난 시간은 고를 수 없다', async () => {
    await edit();
    const day = await pickerRefuses(page, '#invite-reply-by', new Date(Date.now() - 2 * 86400e3));
    const time = await pickerRefuses(page, '#invite-reply-by', new Date(Date.now() - 3600e3));
    expect(await page.locator('#invite-reply-error').isHidden(), 'error for an allowed value');
    await clearPicker(page, '#invite-reply-by');
    return { day, time };
  });
  await step('INV-14-after-start', '(−) 행사 일시(6일 뒤 20시) 뒤의 날짜도 응답 마감으로 고를 수 없다', async () => {
    const day = await pickerRefuses(page, '#invite-reply-by', daysAhead(7, 12));
    await clearPicker(page, '#invite-reply-by');
    expect(!(await pickerValue(page, '#invite-reply-by')), 'reply-by not cleared');
    return { day };
  });
  await step('INV-14-api-past', '(−) API로 지난 마감을 보내도 400 "응답 마감은 지금 이후로 정해 주세요."', async () => {
    const r = await api(page, 'POST', '/api/links/invitations', { eventTitle: `[E2E] F14 ${CRUN} x`, replyBy: new Date(Date.now() - 60e3).toISOString() });
    expect(r.status === 400 && r.body.error === '응답 마감은 지금 이후로 정해 주세요.', JSON.stringify(r));
  }, { soft: true });

  let deadline;
  // A deadline a few minutes ahead is off the calendar's 30-minute grid, so the form offers
  // only :00/:30 slots; the exact time is saved through the form's own endpoint instead.
  await step('INV-14-set', '응답 마감은 30분 단위만 고를 수 있다 → 3분 뒤 마감은 API(PUT)로 저장 → 상세에 "응답 마감", 게스트 화면에 마감 안내', async () => {
    await edit();
    await page.locator('#invite-reply-by').click();
    const slots = await page.locator('.dp-popover [data-time]').evaluateAll(els => els.map(e => e.getAttribute('data-time')));
    await page.keyboard.press('Escape');
    expect(slots.length === 48 && slots.every(t => /:(00|30)$/.test(t)), `slots ${slots.length}: ${slots.slice(0, 4)}`);
    // Whole minutes, as the form sends them: the edit form later re-sends this deadline to the
    // minute, and a value with seconds would read as a changed (and by then past) deadline.
    const at = new Date(Math.ceil(inMinutes(3).getTime() / 60e3) * 60e3);
    await saveInvitationApi(page, inv.id, { replyBy: at.toISOString() });
    await openInvite(page, inv.id);
    const d = (await api(page, 'GET', `/api/links/invitations/${inv.id}`)).body.invitation;
    deadline = Date.parse(d.replyBy);
    expect(d.open === true && deadline > Date.now(), JSON.stringify(d));
    const info = squash(await li.locator('.invite-info').innerText());
    expect(info.includes('응답 마감') && !info.includes('마감됨'), info);
    setPage(g.page);
    await g.page.reload(); await g.page.locator('.invitation-card').waitFor();
    expect(squash(await status(g.page)).includes('응답 마감은'), await status(g.page));
    return { secondsLeft: Math.round((deadline - Date.now()) / 1000) };
  });
  await step('INV-14-wait', '마감 시각까지 기다린다', async () => {
    await pause(Math.max(0, deadline - Date.now()) + 3000);
    const d = (await api(page, 'GET', `/api/links/invitations/${inv.id}`)).body.invitation;
    expect(d.open === false, 'still open after the deadline');
  });
  await step('INV-14-guest-closed', '(−) 마감 뒤 게스트 화면: 버튼이 없고 "응답 마감이 지났어요. 참석으로 알려 드렸어요."', async () => {
    setPage(g.page);
    await g.page.reload(); await g.page.locator('.invitation-card').waitFor();
    expect(await g.page.locator('.invitation-answers').count() === 0, 'answer buttons still shown');
    expect(squash(await status(g.page)) === '응답 마감이 지났어요. 참석으로 알려 드렸어요.', await status(g.page));
  });
  await step('INV-14-api-closed', '(−) 마감 뒤 RSVP API는 409 "응답 마감이 지났어요."', async () => {
    const r = await api(g.page, 'POST', `${guestApi(guest.url)}/rsvp`, { answer: 'DECLINED' });
    expect(r.status === 409 && r.body.error === '응답 마감이 지났어요.', JSON.stringify(r));
  });
  await step('INV-14-admin-closed', '관리자 상세: "응답 마감 … · 마감됨"', async () => {
    setPage(page);
    await openInvite(page, inv.id);
    expect(squash(await li.locator('.invite-info').innerText()).includes('· 마감됨'), 'no 마감됨');
  });
  await step('INV-03-after-deadline', '지난 마감은 그대로 두고 저장할 수 있고, 마감 뒤 변경 메일에는 "다시 응답" 안내가 없다', async () => {
    await edit();
    await page.fill('#invite-fee', '20,000원');
    await notifyBox().check();
    const from = mark();
    const notice = await save();
    expect(notice === '초대장을 저장하고, 받은 분 1명에게 변경 알림 메일을 보냈어요.', notice);
    const m = await waitMail(G, { from, subject: CHANGED });
    expect(m.text.includes('- 요금: 10,000원 → 20,000원'), 'fee line');
    expect(!m.text.includes('참석 여부가 달라졌다면'), 'still invites a new answer after the deadline');
  });
  await step('INV-14-reopen', '마감을 다시 미래로 늘리면 게스트가 다시 응답할 수 있다', async () => {
    await edit();
    await setMoment(page, '#invite-reply-by', kst(inMinutes(120)));
    await save();
    setPage(g.page);
    await g.page.reload(); await g.page.locator('.invitation-card').waitFor();
    await rsvp(g.page, 'DECLINED');
    expect(squash(await status(g.page)).startsWith('불참으로 알려 드렸어요.'), await status(g.page));
  }, { soft: true });
});
