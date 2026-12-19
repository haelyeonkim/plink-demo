// F13. 선착순 정원 → 대기열 → 자리가 나면 승격 메일 (INV-13, 12, 09, 01, 08, 17, 03)
import { flow, launch, context, signIn, expect, remember, RUN, pause } from '../lib.mjs';
import { addr, daysAhead, squash, createInvitation, openInvite, inviteRow, addGuestUI, guestRow, inviteSummary,
  phone, claimInvite, rsvp, status, linkIn, mark, waitMail, noMail, mailsTo, inviteDetail } from '../lib-c.mjs';
import { CRUN } from '../lib-c.mjs';

const TITLE = `[E2E] F13 ${CRUN} 선착순`;
const who = { A: addr('F13', 'a'), B: addr('F13', 'b'), C: addr('F13', 'c') };
const CONFIRMED_MAIL = /참석이 확정됐어요/;

await flow('F13', '선착순 정원 → 대기열 → 자리가 나면 승격 메일', async ({ step, setPage }) => {
  await launch();
  const admin = await context('org');
  const page = await admin.newPage(); setPage(page);
  await step('login', 'org 로그인', () => signIn(page, 'org'));

  let inv;
  await step('INV-02-note', '선착순 + 정원 1을 고르면 정원 안내 문구가 바뀐다', async () => {
    await page.goto('/links/invites/new');
    await page.waitForSelector('#invite-title');
    await page.locator('.segmented label', { hasText: '선착순' }).click();
    await page.fill('#invite-capacity', '1');
    const note = squash(await page.locator('#invite-capacity-note').innerText());
    expect(note.startsWith('먼저 참석을 누른 1명까지 확정되고, 그 뒤는 대기로 받아요.'), note);
    await page.locator('.segmented label', { hasText: '추첨' }).click();
    expect(squash(await page.locator('#invite-capacity-note').innerText()) === '추첨은 아직 시스템이 하지 않아요. 정원은 받는 분에게 안내로만 보여요.', 'lottery note');
  }, { soft: true });
  await step('create', '선착순 정원 1명 초대장 만들기', async () => {
    inv = await createInvitation(page, { title: TITLE, startsAt: daysAhead(10, 18), place: '[E2E] 테스트홀', admission: 'FIRST_COME', capacity: 1 });
    expect(inv.admission === 'FIRST_COME' && inv.capacity === 1, JSON.stringify(inv));
    remember('f13.inviteId', inv.id, 'c');
    return { id: inv.id };
  });

  const li = page.locator('li.openable.is-open');
  const g = {};
  await step('add-guests', '받는 분 A·B·C 추가(A만 메일)', async () => {
    await openInvite(page, inv.id);
    for (const k of ['A', 'B', 'C']) {
      const body = await addGuestUI(page, li, who[k], { notify: k === 'A', label: `게스트 ${k}` });
      g[k] = { url: body.url, id: body.id };
    }
    remember('f13.guests', g, 'c');
  });

  for (const k of ['A', 'B', 'C']) {
    await step(`claim-${k}`, `게스트 ${k} 패스키로 초대장 열기`, async () => {
      Object.assign(g[k], await phone(`guest${k}`));
      setPage(g[k].page);
      await claimInvite(g[k].page, g[k].url);
    });
  }

  await step('INV-13-seats', '게스트 화면: "정원 1명 · 남은 자리 1", 참가 방식 선착순', async () => {
    const meta = squash(await g.A.page.locator('dl.invitation-meta').innerText());
    expect(meta.includes('선착순') && meta.includes('1명') && meta.includes('남은 자리 1'), meta);
  });
  let fromA;
  await step('INV-13-A-confirmed', 'A 참석 → "참석이 확정됐어요."', async () => {
    setPage(g.A.page); fromA = mark();
    const b = await rsvp(g.A.page, 'ATTENDING');
    expect(b.standing === 'CONFIRMED' && b.seatsLeft === 0, JSON.stringify(b));
    expect(squash(await status(g.A.page)) === '참석이 확정됐어요. 마감 전까지는 바꿀 수 있어요.', await status(g.A.page));
  });
  await step('INV-13-B-full', '(−) B 화면: 정원이 찼다는 안내와 "마감, 대기 접수 중"', async () => {
    setPage(g.B.page);
    await g.B.page.reload();
    await g.B.page.locator('.invitation-card').waitFor();
    expect(squash(await status(g.B.page)) === '정원이 찼어요. 참석을 누르면 대기로 올려 드려요.', await status(g.B.page));
    expect(squash(await g.B.page.locator('.invitation-seats').innerText()) === '· 마감, 대기 접수 중', await g.B.page.locator('.invitation-seats').innerText());
  });
  await step('INV-13-B-wait', '(−) B 참석 → 정원 초과라 대기 1번째', async () => {
    const b = await rsvp(g.B.page, 'ATTENDING');
    expect(b.standing === 'WAITLIST' && b.waitlistPosition === 1, JSON.stringify(b));
    expect(squash(await status(g.B.page)).startsWith('정원이 차서 대기 1번째예요. 자리가 나면 차례대로 확정되고, 메일로 알려 드려요.'), await status(g.B.page));
  });
  await step('INV-13-C-wait', '(−) C 참석 → 대기 2번째', async () => {
    setPage(g.C.page);
    await g.C.page.reload(); await g.C.page.locator('.invitation-card').waitFor();
    const b = await rsvp(g.C.page, 'ATTENDING');
    expect(b.standing === 'WAITLIST' && b.waitlistPosition === 2, JSON.stringify(b));
    expect(squash(await status(g.C.page)).startsWith('정원이 차서 대기 2번째예요.'), await status(g.C.page));
  });
  await step('INV-13-no-self-mail', '본인 응답으로 바로 확정된 A에게는 확정 메일이 가지 않는다', () =>
    noMail(who.A, { from: fromA, subject: CONFIRMED_MAIL, ms: 3000 }), { soft: true });

  await step('INV-08-standings', '관리자 표: A 확정 1번, B 대기 1번, C 대기 2번', async () => {
    setPage(page);
    await openInvite(page, inv.id);
    expect(squash(await guestRow(li, who.A).answer()) === '확정 1번', await guestRow(li, who.A).answer());
    expect(squash(await guestRow(li, who.B).answer()) === '대기 1번', await guestRow(li, who.B).answer());
    expect(squash(await guestRow(li, who.C).answer()) === '대기 2번', await guestRow(li, who.C).answer());
  });
  await step('INV-01-pills', '목록: "확정 1/1", "대기 2", "불참 0", "미응답 0"', async () => {
    const row = squash(await inviteRow(page).innerText());
    for (const s of ['확정 1/1', '대기 2', '불참 0', '미응답 0', '3명']) expect(row.includes(s), `row lacks ${s}: ${row}`);
    const s = await inviteSummary(page, inv.id);
    expect(s.confirmed === 1 && s.waitlist === 2 && s.attending === 3, JSON.stringify(s));
  });
  await step('INV-16-waiting-count', '입장권 버튼은 확정된 1명만 센다(대기자 제외)', async () => {
    const t = squash(await li.locator('section.invite-tickets button.btn-primary').innerText());
    expect(t === '확정된 1명에게 입장권 발급', t);
  }, { soft: true });

  let fromDecline;
  await step('INV-13-A-declines', 'A가 불참으로 바꾸면 B가 확정되고 "참석이 확정됐어요" 메일을 받는다', async () => {
    setPage(g.A.page); fromDecline = mark();
    await rsvp(g.A.page, 'DECLINED');
    const m = await waitMail(who.B, { from: fromDecline, subject: CONFIRMED_MAIL });
    expect(m.subject === `[${TITLE}] 참석이 확정됐어요`, m.subject);
    expect(m.text.includes(`기다려 주셔서 감사해요. 자리가 나서 [${TITLE}] 참석이 확정됐어요.`), 'body first line');
    expect(m.text.includes('참석이 어려워지셨다면 아래 주소를 열어 불참으로 바꿔 주세요.'), 'body decline hint');
    expect(linkIn(m, /\/i\//) === g.B.url, `link ${linkIn(m, /\/i\//)}`);
  });
  await step('INV-13-C-no-mail', '아직 대기인 C에게는 메일이 가지 않는다', () =>
    noMail(who.C, { from: fromDecline, subject: CONFIRMED_MAIL, ms: 2000 }), { soft: true });
  await step('INV-13-B-page', 'B 화면 새로고침 → "참석이 확정됐어요.", C는 대기 1번째', async () => {
    setPage(g.B.page);
    await g.B.page.reload(); await g.B.page.locator('.invitation-card').waitFor();
    expect(squash(await status(g.B.page)).startsWith('참석이 확정됐어요.'), await status(g.B.page));
    setPage(g.C.page);
    await g.C.page.reload(); await g.C.page.locator('.invitation-card').waitFor();
    expect(squash(await status(g.C.page)).startsWith('정원이 차서 대기 1번째예요.'), await status(g.C.page));
  });
  await step('INV-13-A-back-of-line', '불참→참석으로 다시 바꾼 A는 줄 맨 뒤(대기 2번째)', async () => {
    setPage(g.A.page);
    const b = await rsvp(g.A.page, 'ATTENDING');
    expect(b.standing === 'WAITLIST' && b.waitlistPosition === 2, JSON.stringify(b));
  });
  await step('INV-01-pills-2', '목록: "확정 1/1", "대기 2", "불참 0"', async () => {
    setPage(page);
    await openInvite(page, inv.id);
    const row = squash(await inviteRow(page).innerText());
    for (const s of ['확정 1/1', '대기 2', '불참 0']) expect(row.includes(s), `row lacks ${s}: ${row}`);
    expect(squash(await guestRow(li, who.B).answer()) === '확정 1번', 'B');
    expect(squash(await guestRow(li, who.C).answer()) === '대기 1번', 'C');
    expect(squash(await guestRow(li, who.A).answer()) === '대기 2번', 'A');
  });

  // ---- INV-09: switching a confirmed guest off, and back on ----
  let fromRevoke;
  await step('INV-09-revoke-B', '확정된 B를 비활성화하면 C가 확정되고 메일을 받는다', async () => {
    fromRevoke = mark();
    await guestRow(li, who.B).button('비활성화').click();
    await li.locator('p.notice-text', { hasText: `${who.B} 초대장을 비활성화했어요.` }).waitFor();
    await guestRow(li, who.B).waitAnswer('비활성');
    expect(squash(await guestRow(li, who.B).answer()) === '비활성', await guestRow(li, who.B).answer());
    expect(await guestRow(li, who.B).tr.getAttribute('class') === 'is-off', 'row not dimmed');
    expect(await guestRow(li, who.B).button('다시 보내기').count() === 0, 'resend shown for a revoked guest');
    expect(squash(await guestRow(li, who.C).answer()) === '확정 1번', await guestRow(li, who.C).answer());
    const m = await waitMail(who.C, { from: fromRevoke, subject: CONFIRMED_MAIL });
    expect(linkIn(m, /\/i\//) === g.C.url, 'C link');
    const s = await inviteSummary(page, inv.id);
    expect(s.guests === 2 && s.confirmed === 1 && s.waitlist === 1, `revoked guest counted: ${JSON.stringify(s)}`);
  });
  await step('INV-09-B-page', '(−) 비활성화된 B의 화면: "사용할 수 없는 초대장이에요."', async () => {
    setPage(g.B.page);
    await g.B.page.reload();
    await g.B.page.locator('.passkey-card p.error-text', { hasText: '사용할 수 없는 초대장이에요. 보낸 분에게 문의해 주세요.' }).waitFor({ timeout: 15000 });
    expect(await g.B.page.locator('.invitation-card').count() === 0, 'invitation still shown');
  });
  let fromRestore;
  await step('INV-09-restore-B', 'B를 "다시 사용"하면 확정된 C가 그대로 확정이어야 한다(B는 줄 뒤로)', async () => {
    setPage(page); fromRestore = mark();
    await guestRow(li, who.B).button('다시 사용').click();
    await li.locator('p.notice-text', { hasText: `${who.B} 초대장을 다시 열었어요.` }).waitFor();
    await guestRow(li, who.B).tr.locator('td.row-actions button', { hasText: '비활성화' }).waitFor();
    const b = squash(await guestRow(li, who.B).answer()), c = squash(await guestRow(li, who.C).answer());
    expect(c === '확정 1번', `C는 메일로 확정을 받았는데 "${c}"로 밀려났다 (B는 "${b}")`);
  }, { soft: true });
  await step('INV-09-restore-mail', 'B가 다시 사용되며 C가 밀려났다면 C에게 알림이 가야 한다', async () => {
    const c = squash(await guestRow(li, who.C).answer());
    if (c === '확정 1번') return 'C는 밀려나지 않음';
    await pause(4000);
    const got = mailsTo(who.C, { from: fromRestore });
    expect(got.length > 0, `C가 "${c}"로 밀려났지만 아무 메일도 받지 못했다`);
  }, { soft: true });

  // ---- INV-03 side effect: more seats confirm whoever waits ----
  await step('INV-03-capacity-up', '정원을 3명으로 늘려 저장하면 대기자가 모두 확정되고 확정 메일을 받는다', async () => {
    const waiting = (await inviteDetail(page, inv.id)).guests
      .filter(x => x.standing === 'WAITLIST').map(x => x.email);
    const from = mark();
    await page.goto(`/links/invites/${inv.id}/edit`);
    await page.locator('#invite-title').waitFor();
    await page.waitForFunction(() => document.querySelector('#invite-capacity')?.value === '1');
    await page.fill('#invite-capacity', '3');
    await page.click('form.form-card button[type=submit]');
    await page.waitForURL(u => u.searchParams.get('open') === String(inv.id));
    await page.locator('p.notice-text', { hasText: '초대장을 저장했어요. 받은 분께 따로 알리지 않았어요.' }).waitFor();
    for (const e of waiting) await waitMail(e, { from, subject: CONFIRMED_MAIL });
    const s = await inviteSummary(page, inv.id);
    expect(s.confirmed === 3 && s.waitlist === 0, JSON.stringify(s));
    return { promoted: waiting.length };
  }, { soft: true });

  await step('INV-17-no-export', '초대장 게스트 명단 내보내기(CSV)는 없다 — 표와 목록 집계뿐', async () => {
    await openInvite(page, inv.id);
    const t = await li.innerText();
    expect(!/내보내기|CSV 내려받기|엑셀/.test(t.replace('양식 내려받기', '')), 'an export control exists');
    return '내보내기 기능 없음(기능 목록과 일치)';
  }, { soft: true });
});
