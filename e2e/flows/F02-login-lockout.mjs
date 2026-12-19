// F02. Failed sign-ins, the lockout, CSRF, safe "next", sign-out and what the log keeps.
// Only a made-up address and a throwaway account ever fail a sign-in here.
import { flow, launch, context, signIn, api, expect, RUN } from '../lib.mjs';
import { addr, tryLogin, sessionUser, textOf, makeAccount, dropAccounts, signInWith } from '../lib-a.mjs';

const REFUSED = '이메일 또는 비밀번호가 올바르지 않아요.';
const LOCKED = '로그인 시도가 많아 잠시 잠겼어요. 15분 후에 다시 시도해 주세요.';
const NOBODY = addr('F02', 'nobody');      // no account has this address
const NOBODY2 = addr('F02', 'ghost');
const WRONG = `Wrong-${RUN}-pw!`;           // a made-up wrong password, fine to search for

await flow('F02', '로그인 실패, 잠금, 로그아웃', async ({ step, setPage }) => {
  await launch();
  const ownerCtx = await context('owner');
  const owner = await ownerCtx.newPage(); setPage(owner);
  let T; // the throwaway account that gets locked
  const requestIds = {};

  await step('setup', 'owner가 1회용 계정을 만든다 (링크 권한만)', async () => {
    await signIn(owner, 'owner', '/login');
    await dropAccounts(owner, 'F02');
    T = await makeAccount(owner, 'F02', 'lock');
    return { id: T.id };
  });

  const anonCtx = await context('anon');
  const anon = await anonCtx.newPage();

  await step('google-off', 'stage는 Google 로그인이 꺼져 있고 버튼이 없다 (ACC-03)', async () => {
    setPage(anon);
    await anon.goto('/login');
    await anon.locator('#login-email').waitFor();
    const s = (await api(anon, 'GET', '/api/auth/session')).body;
    expect(s.googleEnabled === false && s.user === null && s.csrfHeader === 'X-CSRF-TOKEN' && s.csrfToken, JSON.stringify({ ...s, csrfToken: !!s.csrfToken }));
    expect(await anon.locator('a.google-login').count() === 0, 'google button shown');
    expect((await anon.locator('h1').textContent()) === '반가워요, 패스링크입니다', 'site login title');
  });

  await step('google-error', '/login?error=google-denied와 ?error=x 문구 (ACC-03)', async () => {
    await anon.goto('/login?error=google-denied');
    expect(/이 Google 계정은 로그인이 허용되지 않았어요/.test(await textOf(anon, 'p.error-text[role=alert]')), 'denied text');
    await anon.goto('/login?error=x');
    expect(/Google 로그인을 완료하지 못했습니다/.test(await textOf(anon, 'p.error-text[role=alert]')), 'generic text');
  });

  await step('wrong-password', '(−) 틀린 비밀번호는 401과 공통 문구', async () => {
    await anon.goto('/links/login');
    const [res] = await Promise.all([
      anon.waitForResponse(r => r.url().endsWith('/api/auth/login')),
      (async () => { await anon.fill('#login-email', T.email); await anon.fill('#login-password', WRONG); await anon.click('button[type=submit]'); })(),
    ]);
    requestIds.wrong = res.headers()['x-request-id'];
    expect(res.status() === 401, `status ${res.status()}`);
    expect((await textOf(anon, 'p.error-text[role=alert]')) === REFUSED, await textOf(anon, 'p.error-text'));
    expect(new URL(anon.url()).pathname === '/links/login', 'left the login page');
  });

  await step('unknown-email', '(−) 없는 이메일도 같은 401 문구 (계정 존재를 드러내지 않음)', async () => {
    const status = await tryLogin(anon, NOBODY2, WRONG);
    expect(status === 401, `status ${status}`);
    expect((await textOf(anon, 'p.error-text[role=alert]')) === REFUSED, 'different message');
  });

  await step('csrf-missing', '(−) CSRF 헤더 없는 로그인 POST는 403 (ACC-04)', async () => {
    const r = await anon.request.post('/api/auth/login', { data: { email: addr('F02', 'csrf'), password: WRONG } });
    expect(r.status() === 403, `status ${r.status()}`);
  });

  await step('lock-unknown', '(−) 없는 이메일로 5회 실패하면 6번째는 429 잠금 문구 (ACC-02)', async () => {
    const seen = [];
    for (let i = 0; i < 6; i++) seen.push(await tryLogin(anon, NOBODY, WRONG));
    expect(seen.slice(0, 5).every(s => s === 401) && seen[5] === 429, `statuses ${seen}`);
    expect((await textOf(anon, 'p.error-text[role=alert]')) === LOCKED, await textOf(anon, 'p.error-text'));
    return { statuses: seen.join(',') };
  });

  await step('lock-right-password', '(−) 잠긴 1회용 계정은 맞는 비밀번호도 429로 거부', async () => {
    const seen = [];
    for (let i = 0; i < 4; i++) seen.push(await tryLogin(anon, T.email, WRONG)); // 2nd..5th attempt
    const [res] = await Promise.all([
      anon.waitForResponse(r => r.url().endsWith('/api/auth/login')),
      (async () => { await anon.fill('#login-email', T.email); await anon.fill('#login-password', T.password); await anon.click('button[type=submit]'); })(),
    ]);
    requestIds.right = res.headers()['x-request-id'];
    seen.push(res.status());
    expect(seen.slice(0, 4).every(s => s === 401) && seen[4] === 429, `statuses ${seen}`);
    expect((await textOf(anon, 'p.error-text[role=alert]')) === LOCKED, 'lock text');
    expect(!(await sessionUser(anon)), 'signed in while locked');
  });

  await step('unauth-api', '(−) 로그인 없이 보호 API는 401 JSON 문구 (ACC-04)', async () => {
    const r = await api(anon, 'GET', '/api/links');
    expect(r.status === 401 && r.body.error === '로그인이 만료됐어요. 다시 로그인해 주세요.', `${r.status} ${JSON.stringify(r.body)}`);
  });

  await step('guard-redirect', '(−) 로그아웃 상태에서 /admin/data/logs?q=x → /login?next=… (ACC-06)', async () => {
    await anon.goto('/admin/data/logs?q=x');
    await anon.waitForURL(u => u.pathname === '/login', { timeout: 10000 });
    expect(new URL(anon.url()).search === '?next=%2Fadmin%2Fdata%2Flogs%3Fq%3Dx', anon.url());
    await anon.goto('/tickets');
    await anon.waitForURL(u => u.pathname === '/tickets/login', { timeout: 10000 });
    expect(new URL(anon.url()).search === '?next=%2Ftickets', anon.url());
  });

  // A real sign-in, in its own browser: org's password is right, so this never counts against it.
  const orgCtx = await context('org');
  const org = await orgCtx.newPage();

  await step('csrf-rotated', '(−) 로그인 전에 받은 CSRF 토큰은 로그인 뒤 403 (ACC-01, ACC-04)', async () => {
    setPage(org);
    await org.goto('/links/login');
    const old = (await api(org, 'GET', '/api/auth/session')).body.csrfToken;
    await signIn(org, 'org', '/links/login');
    const status = await org.evaluate(async t => (await fetch('/api/auth/logout', { method: 'POST', headers: { 'X-CSRF-TOKEN': t } })).status, old);
    expect(status === 403, `logout with old token ${status}`);
    expect(!!(await sessionUser(org)), 'logged out by a stale token');
  });

  await step('already-signed-in', '로그인한 채 /links/login을 열면 /links로 바로 간다', async () => {
    await org.goto('/links/login');
    await org.waitForURL(u => u.pathname === '/links', { timeout: 10000 });
  });

  await step('logout-desktop', '데스크톱 계정 메뉴 → 로그아웃 → 로그인 화면 (ACC-05)', async () => {
    await org.locator('button.account-avatar').click();
    await org.locator('div.account-menu button[role=menuitem]', { hasText: '로그아웃' }).click();
    await org.waitForURL(u => u.pathname === '/links/login', { timeout: 10000 });
    expect(new URL(org.url()).searchParams.get('next') === '/links', org.url());
    await org.locator('header a.login').waitFor();
    expect(!(await sessionUser(org)), 'still signed in');
  });

  await step('next-evil', '(−) /links/login?next=//evil.example로 로그인 → /links (open redirect 방어)', async () => {
    await signIn(org, 'org', '/links/login?next=//evil.example');
    await org.waitForLoadState();
    expect(new URL(org.url()).origin + new URL(org.url()).pathname === new URL('/links', org.url()).href, org.url());
  });

  await step('next-backslash', '(−) ?next=/%5Cevil.example 도 /links', async () => {
    await api(org, 'POST', '/api/auth/logout');
    await signIn(org, 'org', '/links/login?next=/%5Cevil.example');
    expect(new URL(org.url()).host === 'passlink-stage.ddak.app' && new URL(org.url()).pathname === '/links', org.url());
  });

  await step('next-ok', '?next=/links/contents 는 그 화면으로 돌아간다', async () => {
    await api(org, 'POST', '/api/auth/logout');
    await signIn(org, 'org', '/links/login?next=%2Flinks%2Fcontents');
    expect(new URL(org.url()).pathname === '/links/contents', org.url());
  });

  await step('site-login', '/login(사이트)으로 로그인하면 /ticketmain에 도착 (ACC-01)', async () => {
    await api(org, 'POST', '/api/auth/logout');
    await signIn(org, 'org', '/login');
    await org.waitForURL(u => u.pathname === '/ticketmain', { timeout: 10000 });
  });

  await step('logout-api', '로그아웃 API는 204이고 이후 세션은 비어 있다 (ACC-05)', async () => {
    const r = await api(org, 'POST', '/api/auth/logout');
    expect(r.status === 204 || r.status === 200, `status ${r.status}`);
    expect(!(await sessionUser(org)), 'still signed in');
  });

  const mobileCtx = await context('mobile', { mobile: true });
  const mobile = await mobileCtx.newPage();

  await step('logout-mobile', '휴대폰 메뉴 → 로그아웃 → /tickets/login (ACC-05, ACC-10)', async () => {
    setPage(mobile);
    await signIn(mobile, 'org', '/tickets/login');
    expect(new URL(mobile.url()).pathname === '/tickets', mobile.url());
    await mobile.locator('button.menu-toggle').click();
    await mobile.locator('#mobile-menu .mobile-account button', { hasText: '로그아웃' }).click();
    await mobile.waitForURL(u => u.pathname === '/tickets/login', { timeout: 10000 });
    expect(!(await sessionUser(mobile)), 'still signed in');
  });

  // What the log kept.
  await step('log-auth-locked', '로그 AUTH·실패 필터에 없는 이메일의 unknown_account 5건과 locked 1건 (DATA-03)', async () => {
    setPage(owner);
    const r = await api(owner, 'GET', `/api/admin/data/logs?categories=AUTH&result=FAIL&q=${encodeURIComponent(NOBODY)}&size=50`);
    expect(r.status === 200, `status ${r.status}`);
    const results = r.body.rows.map(x => x.result);
    expect(results.filter(x => x === 'unknown_account').length === 5 && results.filter(x => x === 'locked').length === 1, `results ${results}`);
    return { ip: r.body.rows[0]?.ip };
  });

  await step('log-auth-ui', '로그 화면: 필터 칩, 건수, 실패 행 표시 (DATA-03, DATA-04)', async () => {
    await owner.goto(`/admin/data/logs?categories=AUTH&result=FAIL&q=${encodeURIComponent(NOBODY)}`);
    await owner.locator('table.log-table tr.log-row').first().waitFor();
    const chips = await owner.locator('div.filter-chips').textContent();
    expect(/로그인/.test(chips) && /거절 · 실패만/.test(chips) && chips.includes(NOBODY) && /6건/.test(chips), chips);
    expect(await owner.locator('tr.log-row.failed').count() === 6, 'failed rows');
    expect(/locked/.test(await owner.locator('tr.log-row').first().textContent()), 'newest row is not locked');
  });

  await step('log-redacted', '로그인 요청 로그의 원본에 비밀번호가 없고 [가림]으로 남는다 (ACC-01, DATA-04)', async () => {
    const bad = [];
    for (const [k, rid] of Object.entries(requestIds)) {
      expect(rid, `no X-Request-Id for ${k}`);
      const r = await api(owner, 'GET', `/api/admin/data/logs?categories=REQUEST&q=${rid}`);
      const row = r.body.rows[0];
      if (!row) { bad.push(`${k}: no REQUEST row`); continue; }
      const raw = JSON.stringify(row);
      if (raw.includes(WRONG) || raw.includes(T.password)) bad.push(`${k}: password in log`);
      if (row.detail?.body?.password !== '[가림]') bad.push(`${k}: body ${JSON.stringify(row.detail?.body)}`);
    }
    expect(!bad.length, bad.join('; '));
  });

  await step('log-redacted-ui', '로그 행을 눌러 원본을 펼쳐도 비밀번호가 보이지 않는다 (DATA-04)', async () => {
    await owner.goto(`/admin/data/logs?categories=REQUEST&q=${requestIds.right}`);
    const row = owner.locator('tr.log-row').first();
    await row.waitFor();
    await row.click();
    const pre = await owner.locator('tr.log-raw pre').textContent();
    expect(pre.includes('[가림]') && !pre.includes(T.password) && pre.includes('/api/auth/login'), 'raw row');
  });

  await step('locked-chip', '잠긴 1회용 계정 행에 "잠김" 표시가 보인다 (ACC-21)', async () => {
    await owner.goto('/admin');
    const row = owner.locator('ul.entity-list > li').filter({ hasText: T.email });
    await row.waitFor();
    const listed = (await api(owner, 'GET', '/api/accounts')).body.find(a => a.email === T.email);
    expect(listed.locked === true && await row.locator('span.expired', { hasText: '잠김' }).count() === 1,
      `locked=${listed.locked}, chip=${await row.locator('span.expired').count()}`);
  }, { soft: true });

  await step('client-ip', '로그의 클라이언트 주소가 실제 주소다 (127.0.0.1이 아니어야 잠금이 사람마다 걸림)', async () => {
    const r = await api(owner, 'GET', `/api/admin/data/logs?categories=REQUEST&q=${requestIds.right}`);
    const row = r.body.rows[0];
    expect(row.ip && row.ip !== '127.0.0.1' && row.ip !== '0:0:0:0:0:0:0:1', `ip=${row.ip}, forwardedFor=${row.detail?.forwardedFor}`);
  }, { soft: true });

  await step('cleanup', '1회용 계정 삭제', async () => {
    const gone = await dropAccounts(owner, 'F02');
    expect(gone.includes(T.email), `not deleted: ${gone}`);
  });
});
