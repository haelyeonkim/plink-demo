// F12. 초대장 만들기 → 초대 메일 → 게스트 패스키 → RSVP (INV-01, 02, 05, 06, 08, 11, 12)
import { flow, launch, context, signIn, api, expect, remember, RUN, account, pause, pickerValue, clearPicker } from '../lib.mjs';
import { pickedMs } from '../lib-b.mjs';
import { addr, daysAhead, kst, squash, createInvitation, fillInvitation, openInvite, inviteRow, addGuestUI, guestRow,
  inviteSummary, phone, claimInvite, rsvp, status, guestApi, linkIn, mark, waitMail, pickerRefuses } from '../lib-c.mjs';
import { CRUN } from '../lib-c.mjs';

const TITLE = `[E2E] F12 ${CRUN} 초대`;
const PLACE = '성수 갤러리 2층';
const STARTS = daysAhead(7, 19);
const A = addr('F12', 'a');

await flow('F12', '초대장 만들기 → 초대 메일 → 게스트 패스키 → RSVP', async ({ step, setPage }) => {
  await launch();
  const admin = await context('org');
  const page = await admin.newPage(); setPage(page);
  await step('login', 'org 로그인', () => signIn(page, 'org'));

  await step('INV-01-list', '초대 관리 목록 화면(제목, 개수, 만들기 버튼)', async () => {
    await page.goto('/links/invites');
    await page.locator('h2 span[aria-current=page]', { hasText: '초대 관리' }).waitFor();
    await page.locator('.page-head span.count').waitFor();
    expect(await page.locator('a.btn-primary', { hasText: '초대장 만들기' }).getAttribute('href') === '/links/invites/new', 'create link');
  });

  // ---- INV-02 form checks (nothing saved) ----
  await page.goto('/links/invites/new');
  await step('INV-02-empty-title', '(−) 행사 이름 없이 저장하면 막힌다', async () => {
    await page.waitForSelector('#invite-title');
    await page.click('form.form-card button[type=submit]');
    await page.locator('form.form-card p.error-text[role=alert]', { hasText: '행사 이름을 입력해 주세요.' }).waitFor();
    expect(await page.evaluate(() => document.activeElement?.id) === 'invite-title', 'focus not on title');
  });
  await step('INV-02-capacity-0', '(−) 정원 0은 안내 문구가 오류로 바뀐다', async () => {
    await page.fill('#invite-capacity', '0');
    await page.locator('#invite-capacity-note.error-text', { hasText: '정원은 1명 이상의 숫자로 입력해 주세요.' }).waitFor();
    await page.fill('#invite-capacity', '');
  }, { soft: true });
  await step('INV-02-contact-default', '문의 칸에 계정 이메일이 미리 들어 있다', async () => {
    const v = await page.inputValue('#invite-contact');
    expect(v === account('org').email, `contact=${v}`);
  }, { soft: true });
  // The calendar (InviteEdit: DateTimeField min=now) does not offer a past day or a past
  // half hour, so a past start can no longer be entered at all.
  await step('INV-02-past-start', '(−) 지난 일시는 화면에서 막힌다: 어제 날짜와 오늘 지난 시간은 고를 수 없다', async () => {
    await page.fill('#invite-title', TITLE);
    const day = await pickerRefuses(page, '#invite-starts', new Date(Date.now() - 2 * 86400e3));
    const time = await pickerRefuses(page, '#invite-starts', new Date(Date.now() - 3600e3));
    // Tapping today already fills today's first allowed time, never a past one.
    const shown = await pickerValue(page, '#invite-starts');
    expect(!shown || pickedMs(shown) >= Date.now() - 60e3, `a past start was kept: ${shown}`);
    expect(await page.locator('#invite-starts-error').isHidden(), 'error shown for an allowed value');
    await clearPicker(page, '#invite-starts');
    return { day, time, shown };
  }, { soft: true });

  let inv;
  await step('INV-02-create', '초대장을 만들면 목록으로 돌아가 그 행이 열리고 안내가 뜬다', async () => {
    await fillInvitation(page, { title: TITLE, startsAt: STARTS, duration: '약 2시간', place: PLACE, fee: '무료',
      message: 'E2E 테스트 초대장입니다.', presets: [0, 3] });
    await page.locator('aside.invite-preview .invitation-card h2', { hasText: TITLE }).waitFor();
    const [res] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/api/links/invitations') && r.request().method() === 'POST'),
      page.click('form.form-card button[type=submit]'),
    ]);
    inv = await res.json();
    expect(res.status() === 201, `status ${res.status()}`);
    remember('f12.inviteId', inv.id, 'c');
    await page.waitForURL(u => u.searchParams.get('open') === String(inv.id));
    await page.locator('p.notice-text[role=status]', { hasText: '초대장을 만들었어요. 이제 받는 분을 추가해 보내 주세요.' }).waitFor();
    return { id: inv.id };
  });

  const li = page.locator('li.openable.is-open');
  await step('INV-05-detail', '상세 패널: 안내 문구, 진행 시간·요금·안내 사항 2개·문의, 자료 없음, 빈 표 안내', async () => {
    await li.locator('.invite-detail .invite-add').waitFor();
    const info = squash(await li.locator('.invite-info').innerText());
    for (const s of ['E2E 테스트 초대장입니다.', '진행 시간', '약 2시간', '요금', '무료', '안내 사항', '2개', '문의', '함께 보낸 자료', '없음'])
      expect(info.includes(s), `missing "${s}" in ${info}`);
    await li.locator('p.muted', { hasText: '아직 받는 분이 없어요.' }).waitFor();
  });
  await step('INV-01-row', '목록 행: 일시·장소·받는 분 0명, 참석 0 · 불참 0 · 미응답 0', async () => {
    const row = squash(await inviteRow(page).innerText());
    for (const s of ['장소', PLACE, '받는 분', '0명', '참석 0', '불참 0', '미응답 0']) expect(row.includes(s), `row lacks "${s}": ${row}`);
  });

  // ---- INV-06 add a guest with mail ----
  let guest, mail;
  await step('INV-06-add', '받는 분 1명 추가(메일 보내기 기본 체크) → 안내와 개인 주소', async () => {
    expect(await li.locator('form.invite-add-one input[type=checkbox]').isChecked(), 'notify not checked by default');
    const from = mark();
    await li.locator('input[aria-label="받는 분 이메일"]').fill(A);
    expect(squash(await li.locator('form.invite-add-one button[type=submit]').innerText()) === '추가하고 보내기', 'button label');
    guest = await addGuestUI(page, li, A, { label: '게스트 A' });
    expect(guest.deliveredVia === 'EMAIL' && guest.mailFailed === false, JSON.stringify(guest));
    await li.locator('p.notice-text', { hasText: `${A} 주소로 초대장을 보냈어요.` }).waitFor();
    const shown = await li.locator('.issued-link code').innerText();
    expect(shown === guest.url && /\/i\/e2e-org\/[^/]+$/.test(shown), `url ${shown}`);
    remember('f12.guestUrl', guest.url, 'c'); remember('f12.guestId', guest.id, 'c');
    mail = await waitMail(A, { from, subject: /초대장이 도착했어요/ });
  });
  await step('INV-06-mail', '초대 메일: 제목, 일시·장소·지도·요금, 안내 사항, 개인 주소, 전달 금지 문구', async () => {
    expect(mail.subject === `[${TITLE}] 초대장이 도착했어요`, `subject ${mail.subject}`);
    const t = mail.text;
    for (const s of [`[${TITLE}]에 초대합니다.`, '일시: ', `장소: ${PLACE}`, `지도: https://map.naver.com/p/search/${encodeURIComponent(PLACE)}`,
      '요금: 무료', '안내 사항', '아래 주소를 휴대폰에서 열고 본인 확인을 마치면', '이 주소는 회원님에게만 발급된 것이라', `문의: ${account('org').email}`])
      expect(t.includes(s), `mail lacks "${s}"`);
    expect(linkIn(mail, /\/i\//) === guest.url, `mail link ${linkIn(mail, /\/i\//)} != ${guest.url}`);
  });
  await step('INV-08-table-new', '게스트 표: 미응답 · 응답 시각 - · 열람 아직 · 입장권 -', async () => {
    const r = guestRow(li, A);
    expect(squash(await r.answer()) === '미응답', await r.answer());
    expect(squash(await r.answeredAt()) === '-', await r.answeredAt());
    expect(squash(await r.opened()) === '아직', await r.opened());
    expect(squash(await r.ticket()) === '-', await r.ticket());
    expect(squash(await r.tr.locator('small.cell-note').innerText()) === '게스트 A', 'memo');
  });

  // ---- INV-11 guest opens with passkey ----
  const g = await phone('guestA');
  await step('INV-11-locked', '게스트 첫 화면: INVITATION, 행사 이름, 마스킹된 이메일, 동의 전 버튼 비활성', async () => {
    setPage(g.page);
    await g.page.goto(guest.url);
    await g.page.locator('.passkey-card p.secure-label', { hasText: 'INVITATION' }).waitFor({ timeout: 15000 });
    expect(squash(await g.page.locator('.passkey-card h2').innerText()) === TITLE, 'title');
    const st = squash(await g.page.locator('p.passkey-status').innerText());
    expect(st.startsWith('본인 확인 후 초대장을 볼 수 있어요') && st.includes('님에게 발송') && !st.includes(A), `status ${st}`);
    expect(await g.page.locator('.claim-consent button.btn-primary').isDisabled(), 'primary enabled before consent');
    expect(squash(await g.page.locator('.claim-consent button.btn-primary').innerText()) === '이 휴대폰으로 받기', 'primary label');
    expect(await g.page.locator('.passkey-card').innerText().then(t => !t.includes('일시') && !t.includes(PLACE)), 'details visible before passkey');
  });
  await step('INV-08-opened', '관리자 표: 패스키 전에 열어 보기만 해도 열람 "열어 봄"', async () => {
    setPage(page);
    await openInvite(page, inv.id);
    expect(squash(await guestRow(li, A).opened()) === '열어 봄', await guestRow(li, A).opened());
  }, { soft: true });

  await step('INV-11-claim', '동의 후 "이 휴대폰으로 받기" → 패스키 등록 → 초대장 내용', async () => {
    setPage(g.page);
    const card = await claimInvite(g.page, guest.url);
    const t = squash(await card.innerText());
    for (const s of [TITLE, '일시', '진행 시간', '약 2시간', '장소', PLACE, '지도 보기', '요금', '무료', '안내 사항', 'E2E 테스트 초대장입니다.'])
      expect(t.includes(s), `card lacks "${s}"`);
    expect(await card.locator('a.invitation-map').getAttribute('href') === `https://map.naver.com/p/search/${encodeURIComponent(PLACE)}`, 'map href');
    expect(await card.locator('p.invitation-contact a').getAttribute('href') === `mailto:${account('org').email}`, 'contact mailto');
    expect(squash(await status(g.page)).startsWith('참석 여부를 알려 주세요.'), await status(g.page));
    expect((await g.auth.credentials()).length === 1, 'no passkey on the authenticator');
  });

  // ---- INV-12 RSVP ----
  await step('INV-12-attend', '참석할게요 → "참석으로 알려 드렸어요. 마감 전까지는 바꿀 수 있어요."', async () => {
    const b = await rsvp(g.page, 'ATTENDING');
    expect(b.rsvp === 'ATTENDING', JSON.stringify(b));
    expect(squash(await status(g.page)) === '참석으로 알려 드렸어요. 마감 전까지는 바꿀 수 있어요.', await status(g.page));
  });
  await step('INV-08-attending', '관리자 표: 참석 · 응답 시각 · 본인 확인, 목록 "참석 1"', async () => {
    setPage(page);
    await openInvite(page, inv.id);
    const r = guestRow(li, A);
    expect(squash(await r.answer()) === '참석', await r.answer());
    expect(squash(await r.answeredAt()) !== '-', 'no answer time');
    expect(squash(await r.opened()) === '본인 확인', await r.opened());
    expect(squash(await inviteRow(page).innerText()).includes('참석 1'), 'pill 참석 1');
  });
  await step('INV-12-decline', '이번엔 어려워요로 바꾸면 "불참으로 알려 드렸어요."', async () => {
    setPage(g.page);
    await rsvp(g.page, 'DECLINED');
    expect(squash(await status(g.page)) === '불참으로 알려 드렸어요. 마감 전까지는 바꿀 수 있어요.', await status(g.page));
  });
  await step('INV-08-declined', '관리자 표 "불참", 목록 "참석 0 · 불참 1 · 미응답 0"', async () => {
    setPage(page);
    await openInvite(page, inv.id);
    expect(squash(await guestRow(li, A).answer()) === '불참', await guestRow(li, A).answer());
    const s = await inviteSummary(page, inv.id);
    expect(s.attending === 0 && s.declined === 1 && s.pending === 0 && s.guests === 1, JSON.stringify(s));
    const row = squash(await inviteRow(page).innerText());
    expect(row.includes('불참 1') && row.includes('미응답 0') && row.includes('1명'), row);
  });

  // ---- session reuse, slug redirect, new device ----
  await step('INV-11-same-session', '같은 세션에서 다시 열면 패스키 없이 초대장(불참 상태 유지)', async () => {
    setPage(g.page);
    let asked = false;
    g.page.on('request', r => { if (r.url().includes('/passkey/options')) asked = true; });
    await g.page.goto(guest.url);
    await g.page.locator('.invitation-card #invitation-title').waitFor({ timeout: 15000 });
    expect(!asked, 'passkey asked again');
    expect(await g.page.locator('.invitation-answers button[aria-pressed=true]', { hasText: '이번엔 어려워요' }).count() === 1, 'answer not kept');
  });
  await step('INV-11-slugless', '/i/<code>로 열면 /i/e2e-org/<code>로 바뀐다', async () => {
    const code = guest.url.split('/').pop();
    await g.page.goto(`/i/${code}`);
    await g.page.waitForURL(u => u.pathname === `/i/e2e-org/${code}`, { timeout: 10000 });
  });
  await step('INV-12-bad-answer', '(−) RSVP 값이 잘못되면 400 "참석 또는 불참을 골라 주세요."', async () => {
    const r = await api(g.page, 'POST', `${guestApi(guest.url)}/rsvp`, { answer: 'MAYBE' });
    expect(r.status === 400 && r.body.error === '참석 또는 불참을 골라 주세요.', JSON.stringify(r));
  }, { soft: true });

  const other = await phone('guestA-other');
  await step('INV-11-new-device', '(−) 새 기기: "본인 확인이 끝난 초대장이에요", 다른 패스키로는 열리지 않는다', async () => {
    setPage(other.page);
    await other.page.goto(guest.url);
    await other.page.locator('p.passkey-status', { hasText: '본인 확인이 끝난 초대장이에요' }).waitFor({ timeout: 15000 });
    await other.page.locator('#passkey-notice', { hasText: '처음 등록한 패스키로 열어 주세요.' }).waitFor();
    await other.page.locator('button.btn-primary', { hasText: '내 패스키로 초대장 열기' }).click();
    await other.page.locator('.passkey-card p.error-text[role=alert]').waitFor({ timeout: 20000 });
    const err = squash(await other.page.locator('.passkey-card p.error-text[role=alert]').innerText());
    expect(err.startsWith('이 초대장에 등록된 패스키가 이 기기에 없어요.'), err);
    expect(await other.page.locator('.invitation-card').count() === 0, 'invitation shown on another device');
  });
  await step('INV-12-no-grant', '(−) 패스키로 열지 않은 세션의 RSVP는 403', async () => {
    const r = await api(other.page, 'POST', `${guestApi(guest.url)}/rsvp`, { answer: 'ATTENDING' });
    expect(r.status === 403 && r.body.error === '패스키로 초대장을 다시 연 뒤에 응답해 주세요.', JSON.stringify(r));
  });
  await step('INV-11-unknown', '(−) 없는 코드는 "초대장을 열 수 없어요"', async () => {
    await other.page.goto('/i/e2e-org/ZZZZE2E' + RUN);
    await other.page.locator('.access-card h2', { hasText: '초대장을 열 수 없어요' }).waitFor({ timeout: 15000 });
    expect(squash(await other.page.locator('.access-card p[role=alert]').innerText()) === '초대장을 찾을 수 없어요. 전달받은 주소를 확인해 주세요.', 'message');
  });

  // ---- INV-02 server validation (nothing is saved on refusal) ----
  setPage(page);
  const bad = async (body, message) => {
    const r = await api(page, 'POST', '/api/links/invitations', body);
    expect(r.status === 400 && r.body.error === message, `${JSON.stringify(body)} → ${r.status} ${JSON.stringify(r.body)}`);
  };
  await step('INV-02-api-title', '(−) API: 제목 없음 400', () => bad({ eventTitle: ' ' }, '행사 이름을 입력해 주세요.'), { soft: true });
  await step('INV-02-api-past', '(−) API: 지난 일시 400', () => bad({ eventTitle: `[E2E] F12 ${CRUN} x`, startsAt: new Date(Date.now() - 3600e3).toISOString() },
    '행사 일시는 지금 이후로 정해 주세요.'), { soft: true });
  await step('INV-02-api-reply-after', '(−) API: 마감이 일시 뒤면 400', () => bad({ eventTitle: `[E2E] F12 ${CRUN} x`, startsAt: daysAhead(3).toISOString(),
    replyBy: daysAhead(4).toISOString() }, '응답 마감은 행사 일시 전으로 정해 주세요.'), { soft: true });
  await step('INV-02-api-capacity', '(−) API: 정원 0 400', () => bad({ eventTitle: `[E2E] F12 ${CRUN} x`, capacity: 0 },
    '정원은 1명에서 100000명 사이로 입력해 주세요.'), { soft: true });
  await step('INV-02-api-admission', '(−) API: 참가 방식이 이상하면 400', () => bad({ eventTitle: `[E2E] F12 ${CRUN} x`, admission: 'RAFFLE' },
    '참가 방식은 선착순 또는 추첨으로 골라 주세요.'), { soft: true });
  await step('INV-02-api-title-long', '(−) API: 제목 81자 400', () => bad({ eventTitle: '[E2E]' + 'x'.repeat(76) },
    '행사 이름은 80자 이내로 입력해 주세요.'), { soft: true });

  // Decision 2026-12-19: one guest per email per invitation (trimmed, case ignored).
  await step('INV-06-duplicate', '(−) 같은 이메일(대소문자·공백 달라도)을 한 번 더 추가하면 409 "이미 받는 분으로 등록된 이메일이에요."', async () => {
    const r = await api(page, 'POST', `/api/links/invitations/${inv.id}/guests`, { email: ` ${A.toUpperCase()} `, label: '중복', notify: false });
    const d = (await api(page, 'GET', `/api/links/invitations/${inv.id}`)).body;
    const same = d.guests.filter(x => x.email.toLowerCase() === A.toLowerCase()).length;
    if (r.status === 201) await api(page, 'DELETE', `/api/links/invitations/${inv.id}/guests/${r.body.id}`);
    expect(r.status === 409 && r.body.error === '이미 받는 분으로 등록된 이메일이에요.', JSON.stringify(r));
    expect(same === 1, `guests with the same email: ${same}`);
  }, { soft: true });
});
