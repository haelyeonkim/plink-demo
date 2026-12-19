// F40. Changing one's own password and an owner's reset (both API only), on throwaway
// accounts the flow makes and deletes. No test account's password is ever touched.
import { flow, launch, context, signIn, api, expect } from '../lib.mjs';
import { freshPassword, signInWith, sessionUser, makeAccount, dropAccounts, tryLogin } from '../lib-a.mjs';

await flow('F40', '비밀번호 변경·리셋 (API만 있음)', async ({ step, setPage }) => {
  await launch();
  const ownerCtx = await context('owner');
  const owner = await ownerCtx.newPage(); setPage(owner);
  let T, O, L;

  await step('setup', 'owner가 1회용 계정 3개를 만든다 (일반 T, 소유자 O, 잠금용 L)', async () => {
    await signIn(owner, 'owner', '/login');
    await dropAccounts(owner, 'F40');
    T = await makeAccount(owner, 'F40', 'self');
    O = await makeAccount(owner, 'F40', 'owner', { canLinks: true, canTickets: false, owner: true });
    L = await makeAccount(owner, 'F40', 'lock');
    return { T: T.id, O: O.id, L: L.id };
  });

  const a = await (await context('T-a')).newPage();
  const b = await (await context('T-b')).newPage();
  const pw = body => api(a, 'POST', '/api/auth/password', body);

  await step('two-sessions', 'T가 두 브라우저에서 로그인한다', async () => {
    setPage(a);
    await signInWith(a, T.email, T.password);
    await signInWith(b, T.email, T.password);
    expect((await sessionUser(a))?.email === T.email && (await sessionUser(b))?.email === T.email, 'not both signed in');
  });

  await step('no-csrf', '(−) CSRF 헤더 없는 비밀번호 변경은 403 (ACC-04)', async () => {
    const r = await a.request.post('/api/auth/password', { data: { currentPassword: T.password, newPassword: freshPassword() } });
    expect(r.status() === 403, `status ${r.status()}`);
  });

  await step('empty-current', '(−) 현재 비밀번호가 비면 400 "현재 비밀번호를 입력해 주세요." (ACC-08)', async () => {
    const r = await pw({ currentPassword: '', newPassword: freshPassword() });
    expect(r.status === 400 && r.body.error === '현재 비밀번호를 입력해 주세요.', `${r.status} ${JSON.stringify(r.body)}`);
  });

  await step('wrong-current', '(−) 현재 비밀번호가 틀리면 403 "현재 비밀번호가 일치하지 않아요." (ACC-08)', async () => {
    const r = await pw({ currentPassword: 'Not-the-password-1', newPassword: freshPassword() });
    expect(r.status === 403 && r.body.error === '현재 비밀번호가 일치하지 않아요.', `${r.status} ${JSON.stringify(r.body)}`);
  });

  await step('short-new', '(−) 새 비밀번호가 10자 미만이면 400 (ACC-08)', async () => {
    const r = await pw({ currentPassword: T.password, newPassword: 'short9chr' });
    expect(r.status === 400 && /10자 이상/.test(r.body.error), `${r.status} ${JSON.stringify(r.body)}`);
  });

  const changed = freshPassword();
  await step('change', '맞는 현재 비밀번호로 바꾸면 성공하고 바꾼 세션은 남는다 (ACC-08)', async () => {
    const r = await pw({ currentPassword: T.password, newPassword: changed });
    expect(r.status === 200 && r.body.changed === true, `${r.status} ${JSON.stringify(r.body)}`);
    expect((await sessionUser(a))?.email === T.email, 'changing session was signed out');
    expect((await api(a, 'GET', '/api/links')).status === 200, 'changing session cannot use the API');
  });

  await step('other-session-cut', '(−) 같은 계정의 다른 세션은 다음 요청에서 끊긴다 (ACC-07)', async () => {
    setPage(b);
    const r = await api(b, 'GET', '/api/links');
    expect(r.status === 401, `other session ${r.status}`);
    await b.goto('/links');
    await b.waitForURL(u => u.pathname === '/links/login', { timeout: 10000 });
  });

  const c = await (await context('T-c')).newPage();
  await step('old-refused', '(−) 옛 비밀번호는 401, 새 비밀번호로는 로그인된다', async () => {
    setPage(c);
    const s = await tryLogin(c, T.email, T.password);
    expect(s === 401, `old password ${s}`);
    await signInWith(c, T.email, changed);
    expect((await sessionUser(c))?.email === T.email, 'new password did not sign in');
  });

  const reset = freshPassword();
  await step('reset-short', '(−) owner 리셋도 10자 미만이면 400 (ACC-26)', async () => {
    setPage(owner);
    const r = await api(owner, 'POST', `/api/accounts/${T.id}/password`, { newPassword: 'short' });
    expect(r.status === 400 && /10자 이상/.test(r.body.error), `${r.status} ${JSON.stringify(r.body)}`);
  });

  await step('reset', 'owner가 T의 비밀번호를 리셋한다 (ACC-26)', async () => {
    const r = await api(owner, 'POST', `/api/accounts/${T.id}/password`, { newPassword: reset });
    expect(r.status === 200 && r.body.reset === true, `${r.status} ${JSON.stringify(r.body)}`);
  });

  await step('reset-cuts', '(−) 리셋하면 T의 열린 세션이 모두 끊긴다 (ACC-07)', async () => {
    const out = { a: (await api(a, 'GET', '/api/links')).status, c: (await api(c, 'GET', '/api/links')).status };
    expect(out.a === 401 && out.c === 401, JSON.stringify(out));
    expect((await api(owner, 'GET', '/api/accounts')).status === 200, 'owner session cut by resetting someone else');
  });

  await step('reset-login', '리셋한 비밀번호로 로그인된다', async () => {
    setPage(c);
    await signInWith(c, T.email, reset);
    expect((await sessionUser(c))?.email === T.email, 'reset password did not sign in');
  });

  // An owner resetting its own password goes around the current-password check of /api/auth/password.
  const o = await (await context('O')).newPage();
  await step('self-reset', '(−) owner가 자기 비밀번호를 현재 비밀번호 없이 리셋할 수 없어야 한다 (ACC-26 결함 후보)', async () => {
    setPage(o);
    await signInWith(o, O.email, O.password, '/login');
    const r = await api(o, 'POST', `/api/accounts/${O.id}/password`, { newPassword: freshPassword() });
    const after = (await api(o, 'GET', '/api/accounts')).status;
    expect(r.status >= 400 && r.status < 500, `self reset answered ${r.status} ${JSON.stringify(r.body)}; own session afterwards ${after}`);
  }, { soft: true });

  // A reset is how an owner helps someone who is locked out.
  const anon = await (await context('anon')).newPage();
  await step('reset-unlocks', '(−) 잠긴 계정을 owner가 리셋하면 새 비밀번호로 로그인되어야 한다 (ACC-02, ACC-26)', async () => {
    setPage(anon);
    const fails = [];
    for (let i = 0; i < 5; i++) fails.push(await tryLogin(anon, L.email, 'Not-the-password-1'));
    expect(fails.every(s => s === 401), `fails ${fails}`);
    const fresh = freshPassword();
    const r = await api(owner, 'POST', `/api/accounts/${L.id}/password`, { newPassword: fresh });
    expect(r.status === 200, `reset ${r.status}`);
    const s = await tryLogin(anon, L.email, fresh);
    expect(s === 200 || s === 204, `login after reset ${s} (the in-memory lock survives a reset)`);
  }, { soft: true });

  await step('cleanup', '1회용 계정 3개 삭제 (ACC-25)', async () => {
    setPage(owner);
    const gone = await dropAccounts(owner, 'F40');
    expect([T, O, L].every(x => gone.includes(x.email)), `deleted ${gone}`);
  });
});
