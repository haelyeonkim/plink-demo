// F15. 게스트 비활성화·삭제, 자료(보호 링크) 연동, 명단 일괄 추가 (INV-15, 07, 08, 09, 10, 04, LINK-20)
import { flow, launch, context, signIn, api, expect, remember, pause, BASE } from '../lib.mjs';
import { CRUN, addr, daysAhead, squash, createInvitation, openInvite, addGuestUI, guestRow, phone, claimInvite,
  guestApi, mark, waitMail, noMail, mailsTo } from '../lib-c.mjs';

const TITLE = `[E2E] F15 ${CRUN} 자료`;
const LINK_TITLE = `[E2E] F15 ${CRUN} 자료 링크`;
const A = addr('F15', 'a');
const bulk = ['b', 'c', 'd'].map(r => addr('F15', r));

await flow('F15', '게스트 비활성화·삭제, 자료(보호 링크) 연동, 명단 일괄 추가', async ({ step, setPage }) => {
  await launch();
  const admin = await context('org');
  const page = await admin.newPage(); setPage(page);
  await step('login', 'org 로그인', () => signIn(page, 'org'));

  let link, inv, guestA;
  const li = page.locator('li.openable.is-open');
  await step('setup-link', '자료로 붙일 [E2E] 보호 링크 만들기(외부 주소 = 스테이지 소개 페이지)', async () => {
    const r = await api(page, 'POST', '/api/links', { title: LINK_TITLE, originalUrl: `${BASE}/linkmain` });
    expect(r.status === 201 && r.body.id, JSON.stringify(r));
    link = r.body; remember('f15.linkId', link.id, 'c');
    return { linkId: link.id };
  });
  await step('INV-15-pick', '초대장 만들기에서 "함께 보낼 자료"로 그 링크를 고르면 미리보기에 자료가 보인다', async () => {
    await page.goto('/links/invites/new');
    await page.waitForSelector('#invite-material');
    await page.locator(`#invite-material option[value="${link.id}"]`).waitFor({ state: 'attached' });
    await page.selectOption('#invite-material', String(link.id));
    await page.locator('aside.invite-preview .invitation-material', { hasText: LINK_TITLE }).waitFor();
    await page.locator('aside.invite-preview .invitation-material', { hasText: '자료 보기' }).waitFor();
  });
  await step('create', '자료를 붙인 초대장 저장', async () => {
    inv = await createInvitation(page, { title: TITLE, startsAt: daysAhead(9, 15), place: '[E2E] 자료실', linkId: link.id });
    expect(inv.linkId === link.id && inv.linkTitle === LINK_TITLE, JSON.stringify(inv));
    remember('f15.inviteId', inv.id, 'c');
    await openInvite(page, inv.id);
    const a = li.locator('.invite-info a', { hasText: LINK_TITLE });
    expect(await a.getAttribute('href') === `/links/${link.id}`, 'material link in detail');
  });

  let mailA;
  await step('INV-15-add', '게스트 A 추가 → 자료 주소도 생기고 메일에 자료 안내가 들어간다', async () => {
    const from = mark();
    guestA = await addGuestUI(page, li, A);
    expect(guestA.hasMaterial === true && guestA.materialSkipped === false, JSON.stringify(guestA));
    remember('f15.guestA', { id: guestA.id, url: guestA.url }, 'c');
    mailA = await waitMail(A, { from, subject: /초대장이 도착했어요/ });
    expect(mailA.text.includes('함께 보내 드린 자료도 그 화면에서 볼 수 있어요.'), 'material sentence');
    expect(!mailA.links.some(l => l.includes('/s/')), 'material address mailed separately');
  });

  const g = await phone('guestA');
  let materialPath;
  await step('INV-15-card', 'A가 초대장을 열면 "함께 보낸 자료" + "자료 보기"', async () => {
    setPage(g.page);
    const card = await claimInvite(g.page, guestA.url);
    const box = card.locator('.invitation-material');
    expect(squash(await box.innerText()).includes(LINK_TITLE), 'title');
    materialPath = await box.locator('a.btn-secondary', { hasText: '자료 보기' }).getAttribute('href');
    expect(/^\/s\/e2e-org\/[^/]+$/.test(materialPath), materialPath);
    remember('f15.materialPath', materialPath, 'c');
  });
  await step('INV-15-open', '자료 보기 → 패스키를 다시 묻지 않고 열린다(같은 세션 grant)', async () => {
    let asked = false;
    const onReq = r => { if (/\/passkey\/options$/.test(r.url())) asked = true; };
    g.page.on('request', onReq);
    const [sess] = await Promise.all([
      g.page.waitForResponse(r => r.url().endsWith('/passkey/session'), { timeout: 15000 }),
      g.page.locator('.invitation-material a.btn-secondary').click(),
    ]);
    expect(sess.status() === 200, `session ${sess.status()}`);
    const open = g.page.locator(`a.btn-primary[href="${BASE}/linkmain"]`);
    await open.waitFor({ timeout: 15000 });
    g.page.off('request', onReq);
    expect(!asked, 'passkey asked again for the material');
  });

  // ---- INV-07 bulk ----
  setPage(page);
  await step('INV-07-preview', '명단 붙여넣기: 미리보기 표와 "발급 N", 메일은 기본 꺼짐 (초대장 명단은 화면에서 주소를 미리 거르지 않는다)', async () => {
    await openInvite(page, inv.id);
    await li.locator('details.invite-add-bulk summary', { hasText: '명단으로 여러 명 추가' }).click();
    await li.locator('textarea.bulk-text').fill(`이메일,메모\n${bulk[0]},일괄 B\n${bulk[0]},중복\nnot-an-email,잘못\n`);
    expect(await li.locator('.bulk-preview tbody tr').count() === 3, 'preview rows');
    const tally = squash(await li.locator('.bulk-tally').innerText());
    expect(!(await li.locator('.bulk-import label.field-inline input[type=checkbox]').isChecked()), 'notify on by default');
    return { tally, note: '중복·형식 오류도 "발급"으로 표시됨(checkTaken 없는 업로드는 서버 판정에 맡김)' };
  }, { soft: true });
  await step('INV-07-api-rows', '(−) 서버: 잘못된 주소 행은 그 행만 실패, 빈 명단은 400', async () => {
    const r = await api(page, 'POST', `/api/links/invitations/${inv.id}/guests/bulk`, { notify: false, rows: [{ email: 'not-an-email', label: 'x' }] });
    expect(r.status === 200 && r.body.issued === 0 && r.body.failed === 1 && r.body.results[0].error === '받는 분 이메일을 입력해 주세요.', JSON.stringify(r.body));
    const e = await api(page, 'POST', `/api/links/invitations/${inv.id}/guests/bulk`, { notify: false, rows: [] });
    expect(e.status === 400 && e.body.error === '초대할 행이 없어요.', JSON.stringify(e));
  }, { soft: true });
  let fromBulk;
  await step('INV-07-submit', '3명 일괄 추가 → "성공 3건 · 실패 0건", "3명을 추가했어요."', async () => {
    if (!(await li.locator('details.invite-add-bulk').getAttribute('open') !== null)) await li.locator('details.invite-add-bulk summary').click();
    await li.locator('textarea.bulk-text').fill(`이메일,메모\n${bulk.map((e, i) => `${e},일괄 ${'BCD'[i]}`).join('\n')}\n`);
    expect(!(await li.locator('.bulk-import label.field-inline input[type=checkbox]').isChecked()), 'notify on by default');
    fromBulk = mark();
    await li.locator('.bulk-import button.btn-primary', { hasText: '3건 발급하기' }).click();
    await li.locator('.bulk-result', { hasText: '성공 3건 · 실패 0건' }).waitFor({ timeout: 15000 });
    await li.locator('p.notice-text', { hasText: '3명을 추가했어요.' }).waitFor();
    for (const e of bulk) expect(squash(await guestRow(li, e).opened()) === '아직', `${e} row`);
  });
  await step('INV-07-no-mail', '메일 체크를 하지 않은 일괄 추가는 메일을 보내지 않는다', async () => {
    await pause(4000);
    for (const e of bulk) expect(mailsTo(e, { from: fromBulk }).length === 0, `mail to ${e}`);
  });
  const ids = Object.fromEntries((await api(page, 'GET', `/api/links/invitations/${inv.id}`)).body.guests.map(x => [x.email, x]));
  remember('f15.bulk', bulk.map(e => ({ id: ids[e]?.id, url: ids[e]?.url })), 'c');
  await step('INV-07-material', '일괄 추가된 사람에게도 자료 주소가 생긴다', async () => {
    for (const e of bulk) expect(ids[e]?.hasMaterial === true, `${e} has no material`);
  }, { soft: true });

  // Decision 2026-12-19: one guest per email per invitation (trimmed, case ignored).
  const DUP = '이미 받는 분으로 등록된 이메일이에요.';
  await step('INV-06-dup-one', '(−) 이미 받는 분인 A를 한 명 추가(대소문자 달리) → 409 "이미 받는 분으로 등록된 이메일이에요.", 메일 없음', async () => {
    const from = mark();
    await li.locator('input[aria-label="받는 분 이메일"]').fill(A.toUpperCase());
    const [res] = await Promise.all([
      page.waitForResponse(r => /\/api\/links\/invitations\/\d+\/guests$/.test(r.url()) && r.request().method() === 'POST'),
      li.locator('form.invite-add-one button[type=submit]').click(),
    ]);
    const body = await res.json();
    expect(res.status() === 409 && body.error === DUP, `${res.status()} ${JSON.stringify(body)}`);
    await li.locator('.error-text[role=alert]', { hasText: DUP }).waitFor();
    const r = await api(page, 'POST', `/api/links/invitations/${inv.id}/guests`, { email: `  ${A} `, notify: false });
    expect(r.status === 409 && r.body.error === DUP, JSON.stringify(r));
    await pause(3000);
    expect(mailsTo(A, { from }).length === 0, 'a refused add sent mail');
  });
  await step('INV-07-dup-bulk', '(−) 명단에 이미 받는 분인 B가 있으면 그 행만 건너뛰고 행 번호와 함께 실패로 보고', async () => {
    await li.locator('input[aria-label="받는 분 이메일"]').fill('');
    if (!(await li.locator('details.invite-add-bulk').getAttribute('open') !== null)) await li.locator('details.invite-add-bulk summary').click();
    await li.locator('textarea.bulk-text').fill(`이메일,메모\n${bulk[0].toUpperCase()},중복 B\n`);
    await li.locator('.bulk-import button.btn-primary', { hasText: '1건 발급하기' }).click();
    await li.locator('.bulk-result', { hasText: '성공 0건 · 실패 1건' }).waitFor({ timeout: 15000 });
    const err = await li.locator('ul.bulk-errors li').allInnerTexts();
    expect(err.length === 1 && /^1행/.test(err[0]) && err[0].includes(DUP), err.join(' | '));
    const n = (await api(page, 'GET', `/api/links/invitations/${inv.id}`)).body.guests.length;
    expect(n === 4, `guests ${n}`);
  });

  // ---- INV-09 revoke ----
  await step('INV-09-revoke', 'A 비활성화 → 행이 흐려지고 "다시 보내기"가 사라진다', async () => {
    await guestRow(li, A).button('비활성화').click();
    await li.locator('p.notice-text', { hasText: `${A} 초대장을 비활성화했어요.` }).waitFor();
    await guestRow(li, A).waitAnswer('비활성');
    expect(squash(await guestRow(li, A).answer()) === '비활성', 'pill');
    expect(await guestRow(li, A).button('다시 보내기').count() === 0, 'resend still offered');
    expect(await guestRow(li, A).button('다시 사용').count() === 1, 'restore missing');
  });
  await step('INV-06-dup-revoked', '(−) 비활성화한 A의 이메일로 다시 추가 → 409, "다시 사용" 안내', async () => {
    const r = await api(page, 'POST', `/api/links/invitations/${inv.id}/guests`, { email: A, notify: false });
    expect(r.status === 409 && /다시 사용/.test(r.body.error), JSON.stringify(r));
  });
  await step('INV-09-guest', '(−) 비활성화된 A의 주소: "사용할 수 없는 초대장이에요.", RSVP 410', async () => {
    setPage(g.page);
    await g.page.goto(guestA.url);
    await g.page.locator('.passkey-card p.error-text', { hasText: '사용할 수 없는 초대장이에요. 보낸 분에게 문의해 주세요.' }).waitFor({ timeout: 15000 });
    const r = await api(g.page, 'POST', `${guestApi(guestA.url)}/rsvp`, { answer: 'ATTENDING' });
    expect(r.status === 410 && r.body.error === '사용할 수 없는 초대장이에요.', JSON.stringify(r));
  });
  await step('INV-09-material', '(−) 비활성화된 A의 자료 주소도 닫힌다(만료로 보이고 grant 없음)', async () => {
    const r = await api(g.page, 'GET', `/api/links${materialPath}`);
    expect(r.status === 200 && r.body.expired === true && !r.body.granted, JSON.stringify(r.body));
  });
  await step('INV-08-resend-revoked', '(−) 비활성화된 게스트에게 "다시 보내기" API는 거절되어야 한다(메일이 가면 안 됨)', async () => {
    setPage(page);
    const from = mark();
    const r = await api(page, 'POST', `/api/links/invitations/${inv.id}/guests/${guestA.id}/resend`);
    await pause(4000);
    const sent = mailsTo(A, { from, subject: /초대장이 도착했어요/ }).length;
    expect(r.status >= 400 && sent === 0, `status ${r.status} ${JSON.stringify(r.body)}, mails sent ${sent}`);
  }, { soft: true });
  await step('INV-09-restore', 'A "다시 사용" → 같은 세션에서 다시 초대장이 보인다', async () => {
    await openInvite(page, inv.id);
    await guestRow(li, A).button('다시 사용').click();
    await li.locator('p.notice-text', { hasText: `${A} 초대장을 다시 열었어요.` }).waitFor();
    setPage(g.page);
    await g.page.goto(guestA.url);
    await g.page.locator('.invitation-card #invitation-title').waitFor({ timeout: 15000 });
  });
  await step('INV-08-resend', '활성 게스트에게 "다시 보내기" → 같은 주소로 메일', async () => {
    setPage(page);
    await openInvite(page, inv.id);
    const from = mark();
    await guestRow(li, A).button('다시 보내기').click();
    await li.locator('p.notice-text', { hasText: `${A} 주소로 다시 보냈어요.` }).waitFor();
    const m = await waitMail(A, { from, subject: /초대장이 도착했어요/ });
    expect(m.links.includes(guestA.url), 'different address');
  });
  await step('INV-08-copy', '"주소 복사" → "복사됨", 클립보드에 개인 주소', async () => {
    await guestRow(li, A).button('주소 복사').click();
    await guestRow(li, A).button('복사됨').waitFor();
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip === guestA.url, clip);
  }, { soft: true });

  // ---- INV-10 delete a guest ----
  const D = bulk[2];
  await step('INV-10-delete', '게스트 D 삭제(확인 대화상자) → "받는 분을 지웠어요.", 주소 404', async () => {
    page.once('dialog', d => { expect(d.message() === `${D} 님을 받는 분에서 지울까요? 이 분의 응답과 자료 주소도 함께 지워져요.`, d.message()); d.accept(); });
    await guestRow(li, D).button('삭제').click();
    await li.locator('p.notice-text', { hasText: '받는 분을 지웠어요.' }).waitFor();
    expect(await guestRow(li, D).tr.count() === 0, 'row still there');
    const r = await api(page, 'GET', guestApi(ids[D].url));
    expect(r.status === 404, `guest url ${r.status}`);
  });
  await step('INV-10-readd', '지운 D의 이메일은 다시 추가할 수 있다(새 주소)', async () => {
    const r = await api(page, 'POST', `/api/links/invitations/${inv.id}/guests`, { email: D, notify: false });
    expect(r.status === 201 && r.body.email === D && r.body.url !== ids[D].url, JSON.stringify(r).slice(0, 200));
  });

  // ---- INV-04 delete the invitation ----
  await step('INV-04-delete', '초대장 삭제(확인) → "초대장을 삭제했어요.", 목록에서 사라짐', async () => {
    page.once('dialog', d => { expect(d.message() === '초대장을 삭제할까요? 받는 분과 응답, 받는 분들의 자료 주소도 함께 지워져요.', d.message()); d.accept(); });
    await li.locator('.invite-tools button', { hasText: '삭제' }).click();
    await page.locator('p.notice-text[role=status]', { hasText: '초대장을 삭제했어요.' }).waitFor();
    const list = (await api(page, 'GET', '/api/links/invitations')).body;
    expect(!list.some(x => x.id === inv.id), 'still listed');
  });
  await step('INV-04-guest', '(−) 삭제 후 A의 초대장 주소: "초대장을 열 수 없어요"', async () => {
    setPage(g.page);
    await g.page.goto(guestA.url);
    await g.page.locator('.access-card h2', { hasText: '초대장을 열 수 없어요' }).waitFor({ timeout: 15000 });
  });
  await step('INV-04-material', '(−) 삭제 후 A의 자료 주소도 사라진다(404)', async () => {
    const r = await api(g.page, 'GET', `/api/links${materialPath}`);
    expect(r.status === 404, `material ${r.status}`);
  });
  await step('INV-04-link-kept', '자료로 쓴 보호 링크 자체는 남는다', async () => {
    setPage(page);
    const r = await api(page, 'GET', `/api/links/${link.id}`);
    expect(r.status === 200, `link ${r.status}`);
  }, { soft: true });
});
