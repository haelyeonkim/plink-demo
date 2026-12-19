// F19. 다른 기기, 잠금 화면, 복구(재발급) 한도, 동시 등록 409
import { flow, launch, expect, mailCount, pause, RUN, api } from '../lib.mjs';
import {
  admin, ensureEvent, issueOne, issueApi, ticketMail, holder, claim, pill, openDetail, keep, addr, flat,
} from '../lib-d.mjs';

const F = 'F19';
const path = url => new URL(url, 'https://x').pathname;

await flow(F, '다른 기기·잠금 화면·복구 한도·동시 등록', async ({ step, setPage }) => {
  await launch();
  const name = `[E2E] ${F} 기기 변경`;
  const email = addr(F, 'holder');
  let org, sessionId, first, A, B, C, latest, ref;

  await step('setup', 'org 로그인, 흐름 전용 테스트 이벤트 준비, 입장권 발급(메일) (TIX-11)', async () => {
    org = await admin('org'); setPage(org.page);
    sessionId = await ensureEvent(org.page, `${F}.event`, name);
    const before = mailCount();
    const t = await issueOne(org.page, sessionId, email);
    keep(`${F}.ticketId`, t.ticketId);
    first = await ticketMail(email, { after: before });
    ref = t.ticketRef;
    return { sessionId, ref };
  });
  await step('claim-a', '휴대폰 A에서 등록 (TIX-23)', async () => {
    A = await holder('phoneA'); setPage(A.page);
    await claim(A.page, first.link);
  });

  await step('lock-b', '다른 휴대폰 B(패스키 없음)로 같은 링크를 열면 `본인 확인이 필요해요` 잠금 화면 (−, TIX-24)', async () => {
    B = await holder('phoneB'); setPage(B.page);
    await B.page.goto(first.link);
    await B.page.locator('h2', { hasText: '본인 확인이 필요해요' }).waitFor({ timeout: 15000 });
    const meta = await B.page.locator('.access-card').textContent();
    expect(!/등록 이메일|남은 재입장/.test(meta), 'locked screen shows ticket details');
  });
  await step('lock-b-auto', '잠금 화면이 자동으로 패스키 확인을 시도하고, 실패하면 문구를 보이고 잠금 유지 (TIX-24)', async () => {
    await B.page.locator('.error-text[role=alert]').waitFor({ timeout: 70000 });
    const err = await B.page.locator('.error-text[role=alert]').textContent();
    expect(await B.page.locator('h2', { hasText: '본인 확인이 필요해요' }).isVisible(), 'not locked any more');
    return { error: err.trim() };
  }, { soft: true });
  await step('lock-b-api', '잠금 상태에서 QR 요청은 403 `패스키로 본인 확인을 먼저 해 주세요.` (−, TIX-24)', async () => {
    const r = await api(B.page, 'POST', `/api/tickets/${first.sessionId}/${first.token}/present`, { direction: 'IN' });
    expect(r.status === 403 && /패스키로 본인 확인을 먼저/.test(r.body?.error), `${r.status} ${JSON.stringify(r.body)}`);
  });
  await step('recover-wrong', '`휴대폰을 바꿨거나 패스키가 없어요`에 틀린 이메일 → 403 `일치하지 않아요` (−, TIX-25)', async () => {
    await B.page.getByRole('button', { name: /휴대폰을 바꿨거나 패스키가 없어요/ }).click();
    await B.page.fill('#recover-contact', addr(F, 'someone-else'));
    const res = B.page.waitForResponse(r => /\/recover$/.test(new URL(r.url()).pathname));
    await B.page.getByRole('button', { name: '새 링크 받기' }).click();
    const r = await res;
    expect(r.status() === 403, `status ${r.status()}`);
    const err = await B.page.locator('.error-text[role=alert]', { hasText: '일치하지 않아요' }).textContent({ timeout: 5000 });
    return { error: err.trim() };
  });
  let second;
  await step('recover-1', '맞는 이메일 → `새 링크를 보냈어요`, `[…] 입장권 재발급 링크` 메일, 남은 횟수 1 (TIX-25)', async () => {
    const before = mailCount();
    await B.page.fill('#recover-contact', email);
    const res = B.page.waitForResponse(r => /\/recover$/.test(new URL(r.url()).pathname));
    await B.page.getByRole('button', { name: '새 링크 받기' }).click();
    const r = await res; const body = await r.json();
    expect(r.status() === 200 && body.remaining === 1, `${r.status()} ${JSON.stringify(body)}`);
    await B.page.locator('h2', { hasText: '새 링크를 보냈어요' }).waitFor();
    second = await ticketMail(email, { after: before });
    expect(flat(second.mail.subject) === flat(`[${name}] 입장권 재발급 링크`), `subject ${second.mail.subject}`);
    expect(second.token !== first.token, 'same token');
  });
  await step('old-link-404', '옛 링크는 `입장권을 열 수 없어요` + `입장권을 찾을 수 없어요.`(404) (−, TIX-29)', async () => {
    setPage(A.page);
    const res = A.page.waitForResponse(r => new URL(r.url()).pathname === `/api/tickets/${first.sessionId}/${first.token}`);
    await A.page.goto(first.link);
    expect((await res).status() === 404, 'old link not 404');
    await A.page.locator('h2', { hasText: '입장권을 열 수 없어요' }).waitFor();
    await A.page.locator('.error-text', { hasText: '입장권을 찾을 수 없어요.' }).waitFor();
  });
  await step('claim-b', '새 링크를 휴대폰 B에서 등록 → `장외` (TIX-23, TIX-25)', async () => {
    setPage(B.page);
    await claim(B.page, second.link);
    expect(await pill(B.page) === '장외', 'pill');
  });
  await step('old-device-locked', '옛 휴대폰 A가 새 링크를 열면 잠금 화면(A의 패스키로는 안 열림) (−, TIX-24)', async () => {
    setPage(A.page);
    await A.page.goto(second.link);
    await A.page.locator('h2', { hasText: '본인 확인이 필요해요' }).waitFor({ timeout: 15000 });
    await A.page.locator('.error-text[role=alert]').waitFor({ timeout: 70000 });
    expect(await A.page.locator('h2', { hasText: '본인 확인이 필요해요' }).isVisible(), 'A opened the ticket');
  });

  let third;
  await step('recover-2', '두 번째 복구(휴대폰 C, 잠금 화면 경로) 성공, 남은 횟수 0 (TIX-25)', async () => {
    C = await holder('phoneC'); setPage(C.page);
    await C.page.goto(second.link);
    await C.page.locator('h2', { hasText: '본인 확인이 필요해요' }).waitFor({ timeout: 15000 });
    await C.page.getByRole('button', { name: /휴대폰을 바꿨거나 패스키가 없어요/ }).click();
    await C.page.fill('#recover-contact', email);
    const before = mailCount();
    const res = C.page.waitForResponse(r => /\/recover$/.test(new URL(r.url()).pathname));
    await C.page.getByRole('button', { name: '새 링크 받기' }).click();
    const r = await res; const body = await r.json();
    expect(r.status() === 200 && body.remaining === 0, `${r.status()} ${JSON.stringify(body)}`);
    third = await ticketMail(email, { after: before });
    await claim(C.page, third.link);
    latest = third;
  });
  await step('recover-3', '세 번째 복구(등록 기기의 `입장권 관리 › 기기를 바꿨어요`)는 429 `재발급 가능 횟수를 모두 사용했어요…` (−, TIX-25)', async () => {
    await C.page.getByRole('button', { name: /입장권 관리/ }).click();
    await C.page.getByRole('button', { name: '기기를 바꿨어요' }).click();
    const res = C.page.waitForResponse(r => /\/recover$/.test(new URL(r.url()).pathname));
    await C.page.locator('[role=alertdialog]').getByRole('button', { name: '새 링크 보내기' }).click();
    const r = await res;
    expect(r.status() === 429, `status ${r.status()}`);
    await C.page.locator('.error-text', { hasText: '재발급 가능 횟수를 모두 사용했어요' }).waitFor({ timeout: 5000 });
    expect(await pill(C.page) === '장외', 'ticket gone after refused move');
  });
  await step('b-retired', '두 번째 복구 뒤 휴대폰 B의 링크(두 번째 링크)는 404 (−, TIX-25)', async () => {
    const r = await api(B.page, 'GET', `/api/tickets/${second.sessionId}/${second.token}`);
    expect(r.status === 404, `status ${r.status}`);
  });
  await step('detail-count', '콘솔 상세의 `전달`에 `재발급 2회` 표시 (TIX-14)', async () => {
    setPage(org.page);
    const detail = await openDetail(org.page, sessionId, ref);
    const text = await detail.textContent();
    expect(/재발급 2회/.test(text), text.slice(0, 300));
  }, { soft: true });

  // Console reissue spends the same allowance (TIX-16).
  const email2 = addr(F, 'console');
  let t2;
  await step('console-reissue', '콘솔 `새 링크로 재발급` 두 번 → 매번 `[…] 입장권 링크` 메일, 이전 링크 404 (TIX-16)', async () => {
    t2 = await issueApi(org.page, sessionId, { email: email2 });
    let prev = path(t2.url);
    for (let i = 0; i < 2; i++) {
      const before = mailCount();
      const detail = await openDetail(org.page, sessionId, t2.ticketRef);
      await detail.getByRole('button', { name: /새 링크로 재발급/ }).click();
      const res = org.page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/admin/tickets/${t2.ticketId}/link`);
      await org.page.locator('[role=alertdialog]').getByRole('button', { name: '재발급하고 보내기' }).click();
      expect((await res).ok(), 'reissue failed');
      const m = await ticketMail(email2, { after: before });
      expect(flat(m.mail.subject) === flat(`[${name}] 입장권 링크`), `subject ${m.mail.subject}`);
      const old = prev.split('/');
      const r = await api(org.page, 'GET', `/api/tickets/${old[2]}/${old[3]}`);
      expect(r.status === 404, `previous link ${r.status}`);
      prev = m.link;
    }
    t2.link = prev;
  });
  await step('console-then-recover', '콘솔 재발급 2회 뒤 보유자 복구는 429 (횟수 공유) (−, TIX-16, TIX-25)', async () => {
    const D = await holder('phoneD'); setPage(D.page);
    await D.page.goto(t2.link);
    await D.page.locator('h3', { hasText: '입장권 등록' }).waitFor({ timeout: 15000 });
    const [, , sid, tok] = t2.link.split('/');
    const r = await api(D.page, 'POST', `/api/tickets/${sid}/${tok}/recover`, { contact: email2 });
    expect(r.status === 429 && /재발급 가능 횟수를 모두 사용했어요/.test(r.body?.error), `${r.status} ${JSON.stringify(r.body)}`);
  });

  await step('race-409', '등록 전 링크를 두 휴대폰이 동시에 등록하면 늦게 끝낸 쪽은 409 `이미 등록이 끝난 입장권이에요.` (−, TIX-23)', async () => {
    setPage(org.page);
    const t3 = await issueApi(org.page, sessionId, { email: addr(F, 'race') });
    const link = path(t3.url);
    const X = await holder('raceX'), Y = await holder('raceY');
    let release; const held = new Promise(r => { release = r; });
    let caught; const intercepted = new Promise(r => { caught = r; });
    await X.page.route('**/passkey/finish', async route => { caught(); await held; await route.continue(); });
    await X.page.goto(link);
    await X.page.locator('label.claim-agree input[type=checkbox]').check({ timeout: 15000 });
    const xFinish = X.page.waitForResponse(r => /\/passkey\/finish$/.test(new URL(r.url()).pathname), { timeout: 60000 });
    await X.page.getByRole('button', { name: '이 휴대폰으로 받기' }).click();
    await intercepted;
    setPage(Y.page);
    await claim(Y.page, link);
    release();
    const r = await xFinish;
    const body = await r.json().catch(() => ({}));
    expect(r.status() === 409 && body.error === '이미 등록이 끝난 입장권이에요.', `${r.status()} ${JSON.stringify(body)}`);
    setPage(X.page);
    await X.page.locator('.error-text', { hasText: '이미 등록이 끝난 입장권이에요.' }).waitFor({ timeout: 10000 });
  });
});
