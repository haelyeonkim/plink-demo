// F01. The owner creates an account, narrows and widens its permissions, changes its
// slug and deletes it; the new account's open session follows each change.
import { flow, launch, context, signIn, api, expect, remember, state, RUN } from '../lib.mjs';
import { freshPassword, addr, signInWith, accountByEmail, sessionUser, textOf, waitText, accountRow, NO_ACCESS } from '../lib-a.mjs';

const EMAIL = addr('F01', 'new');
const NAME = `[E2E] F01 ${RUN}`;
const PASSWORD = freshPassword();
const SLUG = `e2e-f01-${RUN}`;

/** Deletes accounts an earlier, interrupted run of this flow left behind (only taijun+f01-… ones). */
async function cleanup(page) {
  const left = state('a')['f01.leftover'] || [];
  const rows = (await api(page, 'GET', '/api/accounts')).body;
  for (const email of left) {
    const row = rows.find(r => r.email === email && /^taijun\+f01-[0-9]+-[a-z]+@localhost\.localdomain$/.test(email));
    if (row) await api(page, 'DELETE', `/api/accounts/${row.id}`);
  }
  remember('f01.leftover', [EMAIL], 'a');
}

await flow('F01', '계정 만들기와 권한 매트릭스', async ({ step, setPage }) => {
  await launch();
  const ownerCtx = await context('owner');
  const owner = await ownerCtx.newPage(); setPage(owner);
  let id, ownerId;

  await step('owner-login', 'owner 로그인 후 /admin 진입 (ACC-20)', async () => {
    await signIn(owner, 'owner', '/login');
    await cleanup(owner);
    await owner.goto('/admin');
    await owner.getByRole('heading', { name: '관리자', level: 2 }).waitFor();
    const tabs = await owner.locator('div.tabs[role=tablist] button[role=tab]').allTextContents();
    expect(tabs.join('|') === '계정|메일 발송', `tabs ${tabs}`);
    expect(await owner.locator('div.tabs a[href="/admin/data"]').count() === 1, 'no 데이터 link');
  });

  await step('list', '계정 목록에 본인 행 "· 나"와 소유자 표시 (ACC-21)', async () => {
    const me = await accountByEmail(owner, (await sessionUser(owner)).email);
    ownerId = me.id;
    const row = accountRow(owner, me.email);
    await row.waitFor();
    expect(/· 나/.test(await row.locator('.entity-title').textContent()), 'self row lacks · 나');
    expect(await row.locator('span.claimed').count() === 1, 'no 소유자 chip');
  });

  await step('self-disabled', '본인 행의 권한 체크박스와 삭제 버튼은 disabled (ACC-23, ACC-25)', async () => {
    const row = accountRow(owner, (await sessionUser(owner)).email);
    const boxes = row.locator('.perm-toggles input[type=checkbox]');
    expect(await boxes.count() === 3, 'expected 3 toggles');
    for (let i = 0; i < 3; i++) expect(await boxes.nth(i).isDisabled(), `toggle ${i} enabled`);
    expect(await row.locator('button.btn-delete').isDisabled(), 'self delete enabled');
    expect((await row.locator('.perm-toggles label').first().getAttribute('title')) === '본인 권한은 바꿀 수 없어요', 'title');
  });

  await step('self-api-409', '(−) owner 자신의 권한 변경·삭제 API는 409', async () => {
    const me = await accountByEmail(owner, (await sessionUser(owner)).email);
    const p = await api(owner, 'PUT', `/api/accounts/${me.id}/permissions`, { canLinks: me.canLinks, canTickets: me.canTickets, owner: true });
    expect(p.status === 409 && /본인 계정의 권한은 바꿀 수 없어요/.test(p.body.error), `PUT ${p.status} ${JSON.stringify(p.body)}`);
    const d = await api(owner, 'DELETE', `/api/accounts/${me.id}`);
    expect(d.status === 409 && /본인 계정은 삭제할 수 없어요/.test(d.body.error), `DELETE ${d.status} ${JSON.stringify(d.body)}`);
  });

  await step('create', '계정 만들기 폼으로 새 계정 생성, 안내 문구와 목록 행 (ACC-22)', async () => {
    await owner.fill('#account-email', EMAIL);
    await owner.fill('#account-name', NAME);
    await owner.fill('#account-password', PASSWORD);
    await owner.click('form.create-form button[type=submit]');
    await waitText(owner, 'p.notice-text[role=status]', /계정을 만들었어요/);
    const row = accountRow(owner, EMAIL);
    await row.waitFor();
    expect((await row.locator('.entity-title').textContent()).trim() === NAME, 'title');
    expect(/로그인 기록 없음/.test(await row.textContent()), 'expected 로그인 기록 없음');
    const a = await accountByEmail(owner, EMAIL);
    expect(a && a.canLinks && a.canTickets && !a.owner, JSON.stringify(a));
    id = a.id; remember('f01.accountId', id, 'a');
    expect(await owner.locator('#account-email').inputValue() === '', 'form not reset');
    return { id, slug: a.slug };
  });

  await step('create-dup', '(−) 같은 이메일(대문자)로 다시 만들면 409 "이미 등록된 이메일이에요."', async () => {
    const r = await api(owner, 'POST', '/api/accounts', { email: ' ' + EMAIL.toUpperCase() + ' ', password: freshPassword(), canLinks: true });
    expect(r.status === 409 && /이미 등록된 이메일이에요/.test(r.body.error), `${r.status} ${JSON.stringify(r.body)}`);
  });

  await step('create-short', '(−) 10자 미만 비밀번호는 400', async () => {
    const r = await api(owner, 'POST', '/api/accounts', { email: addr('F01', 'short'), password: 'short', canLinks: true });
    expect(r.status === 400 && /10자 이상/.test(r.body.error), `${r.status} ${JSON.stringify(r.body)}`);
    expect(!(await accountByEmail(owner, addr('F01', 'short'))), 'short-password account exists');
  });

  await step('create-longname', '(−) 이름 101자는 5xx 없이 400으로 거절', async () => {
    const email = addr('F01', 'longname');
    const r = await api(owner, 'POST', '/api/accounts', { email, password: freshPassword(), displayName: '[E2E] ' + 'ㄱ'.repeat(95), canLinks: true });
    // Clean up if the server took it.
    const made = await accountByEmail(owner, email);
    if (made) await api(owner, 'DELETE', `/api/accounts/${made.id}`);
    expect(r.status === 400, `status ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  }, { soft: true });

  // The new account, in its own browser.
  const newCtx = await context('new');
  const fresh = await newCtx.newPage();

  await step('new-login', '새 계정이 임시 비밀번호로 로그인 → /links (ACC-01)', async () => {
    setPage(fresh);
    await signInWith(fresh, EMAIL, PASSWORD, '/links/login');
    expect(new URL(fresh.url()).pathname === '/links', fresh.url());
    const u = await sessionUser(fresh);
    expect(u.canLinks && u.canTickets && !u.canAccounts, JSON.stringify(u));
  });

  await step('last-login', '목록에 "최근 로그인" 날짜가 생긴다 (ACC-21)', async () => {
    setPage(owner);
    await owner.reload();
    const row = accountRow(owner, EMAIL);
    await row.waitFor();
    expect(/최근 로그인 \d{4}\. \d{1,2}\. \d{1,2}\./.test(await row.textContent()), await row.textContent());
  });

  await step('toggle-off', '입장권 체크 해제 → 바로 저장되고 안내 문구 (ACC-23)', async () => {
    // A controlled checkbox: it flips only after the save, so click rather than uncheck().
    await accountRow(owner, EMAIL).locator('label[title="입장권 관리 접근"] input').click();
    await waitText(owner, 'p.notice-text', new RegExp(`${EMAIL.replace(/[+.]/g, '\\$&')}의 권한을 저장했어요`));
    const a = await accountByEmail(owner, EMAIL);
    expect(a.canLinks && !a.canTickets && !a.owner, JSON.stringify(a));
  });

  await step('follow-off', '새 계정의 열린 세션이 다시 로그인 없이 canTickets=false로 바뀐다 (ACC-07)', async () => {
    setPage(fresh);
    const u = await sessionUser(fresh);
    expect(u && u.canLinks && !u.canTickets, JSON.stringify(u));
  });

  await step('links-open', '/links는 열린다 (링크 관리)', async () => {
    await fresh.goto('/links');
    await fresh.locator('h2 span[aria-current=page]', { hasText: '링크 관리' }).waitFor();
  });

  await step('menu-no-tickets', '계정 메뉴에 "입장권으로 이동"과 "계정 관리"가 없다 (ACC-10)', async () => {
    await fresh.click('button.account-avatar');
    const items = await fresh.locator('div.account-menu [role=menuitem]').allTextContents();
    expect(!items.some(t => /입장권으로 이동|계정 관리/.test(t)), `items ${items}`);
    expect(items.some(t => /로그아웃/.test(t)), `items ${items}`);
    await fresh.keyboard.press('Escape');
    expect(await fresh.locator('div.account-menu').count() === 0, 'menu still open after Esc');
  });

  await step('tickets-denied', '(−) /tickets는 "권한이 없어요"와 로그인 계정 표시 (ACC-06)', async () => {
    await fresh.goto('/tickets');
    await fresh.getByRole('heading', { name: NO_ACCESS }).waitFor();
    expect((await textOf(fresh, 'p.hint-text')).includes(EMAIL), 'hint lacks email');
  });

  await step('admin-denied', '(−) /admin, /admin/data는 "권한이 없어요"', async () => {
    for (const p of ['/admin', '/admin/data']) {
      await fresh.goto(p);
      await fresh.getByRole('heading', { name: NO_ACCESS }).waitFor();
    }
  });

  await step('api-403', '(−) API: /api/admin/sessions, /api/accounts, /api/admin/data/overview → 403', async () => {
    const out = {};
    for (const p of ['/api/admin/sessions', '/api/accounts', '/api/admin/data/overview']) out[p] = (await api(fresh, 'GET', p)).status;
    expect(Object.values(out).every(s => s === 403), JSON.stringify(out));
    const own = await api(fresh, 'GET', '/api/links');
    expect(own.status === 200, `/api/links ${own.status}`);
  });

  await step('toggle-on', 'owner가 입장권을 다시 켠다', async () => {
    setPage(owner);
    await accountRow(owner, EMAIL).locator('label[title="입장권 관리 접근"] input').click();
    await waitText(owner, 'p.notice-text', /권한을 저장했어요/);
  });

  await step('follow-on', '새 계정은 다시 로그인하지 않고 /tickets 이벤트 목록이 열린다 (ACC-07, TIX-01)', async () => {
    setPage(fresh);
    await fresh.goto('/tickets');
    await fresh.locator('h2 span[aria-current=page]', { hasText: '이벤트 관리' }).waitFor();
    expect(await fresh.locator('a.btn-primary', { hasText: '이벤트 추가' }).count() === 1, 'no 이벤트 추가');
    expect((await api(fresh, 'GET', '/api/admin/sessions')).status === 200, 'sessions not 200');
  });

  await step('menu-cross', '링크 화면 계정 메뉴에 "입장권으로 이동"이 생긴다 (ACC-10)', async () => {
    await fresh.goto('/links');
    await fresh.click('button.account-avatar');
    const items = await fresh.locator('div.account-menu [role=menuitem]').allTextContents();
    expect(items.some(t => /입장권으로 이동/.test(t)), `items ${items}`);
    await fresh.keyboard.press('Escape');
  });

  await step('slug-bad', '(−) slug 규칙: 예약어·형식·중복은 거절 (ACC-24)', async () => {
    setPage(owner);
    const cases = [['admin', 400, /사용할 수 없는 주소예요/], ['ab-', 400, /2~40자/], ['a--b', 400, /2~40자/], ['e2e-org', 409, /이미 사용 중인 주소예요/]];
    const bad = [];
    for (const [slug, status, re] of cases) {
      const r = await api(owner, 'PUT', `/api/accounts/${id}/slug`, { slug });
      if (r.status !== status || !re.test(r.body.error)) bad.push(`${slug}: ${r.status} ${r.body.error}`);
    }
    expect(!bad.length, bad.join('; '));
  });

  await step('slug-ui', 'slug 칩 → 입력 → Enter로 저장, 안내 문구와 새 주소 (ACC-24)', async () => {
    await owner.reload();
    const row = accountRow(owner, EMAIL);
    await row.locator('button.slug-chip').click();
    const input = row.locator('span.slug-edit input');
    await input.fill(SLUG.toUpperCase());
    await input.press('Enter');
    await waitText(owner, 'p.notice-text', /링크 주소를 바꿨어요/);
    expect((await row.locator('button.slug-chip').textContent()).includes(`/s/${SLUG}/`), await row.textContent());
    expect((await accountByEmail(owner, EMAIL)).slug === SLUG, 'slug not saved lowercase');
  });

  await step('slug-esc', 'slug 편집은 Esc로 취소된다', async () => {
    const row = accountRow(owner, EMAIL);
    await row.locator('button.slug-chip').click();
    await row.locator('span.slug-edit input').fill('e2e-should-not-save');
    await row.locator('span.slug-edit input').press('Escape');
    await row.locator('button.slug-chip').waitFor();
    expect((await accountByEmail(owner, EMAIL)).slug === SLUG, 'slug changed on Esc');
  });

  await step('delete-cancel', '삭제 확인창을 Esc로 닫으면 계정이 남는다 (ACC-25)', async () => {
    await accountRow(owner, EMAIL).locator('button.btn-delete').click();
    const dlg = owner.locator('div.modal[role=alertdialog]');
    await dlg.waitFor();
    expect((await dlg.locator('#confirm-title').textContent()) === '계정을 삭제할까요?', 'title');
    expect((await dlg.textContent()).includes(`${EMAIL} 계정이 사라집니다`), 'message');
    await owner.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached' });
    expect(!!(await accountByEmail(owner, EMAIL)), 'account gone after cancel');
  });

  await step('delete', '영구 삭제 → 안내 문구, 목록에서 사라짐 (ACC-25)', async () => {
    await accountRow(owner, EMAIL).locator('button.btn-delete').click();
    await owner.locator('div.modal button.btn-danger', { hasText: '영구 삭제' }).click();
    await waitText(owner, 'p.notice-text', new RegExp(`계정을 삭제했어요`));
    await accountRow(owner, EMAIL).waitFor({ state: 'detached' });
    expect(!(await accountByEmail(owner, EMAIL)), 'still listed');
    remember('f01.leftover', [], 'a');
  });

  await step('deleted-session', '(−) 삭제된 계정의 세션은 다음 요청에서 끊기고 콘솔은 로그인 화면으로 간다 (ACC-07)', async () => {
    setPage(fresh);
    const r = await api(fresh, 'GET', '/api/links');
    expect(r.status === 401, `/api/links ${r.status}`);
    expect(!(await sessionUser(fresh)), 'session still has user');
    await fresh.goto('/links');
    await fresh.waitForURL(u => u.pathname === '/links/login', { timeout: 10000 });
    expect(new URL(fresh.url()).searchParams.get('next') === '/links', fresh.url());
  });

  await step('deleted-login', '(−) 삭제된 계정으로는 로그인되지 않는다 (401 같은 문구)', async () => {
    await fresh.fill('#login-email', EMAIL);
    await fresh.fill('#login-password', PASSWORD);
    const [res] = await Promise.all([
      fresh.waitForResponse(r => r.url().endsWith('/api/auth/login')),
      fresh.click('button[type=submit]'),
    ]);
    expect(res.status() === 401, `status ${res.status()}`);
    expect(/이메일 또는 비밀번호가 올바르지 않아요/.test(await textOf(fresh, 'p.error-text[role=alert]')), 'message');
  });

  // Nothing else of the owner's own state changed.
  await step('owner-intact', 'owner 자신의 권한은 그대로 (자기 보호 확인)', async () => {
    setPage(owner);
    const me = (await api(owner, 'GET', '/api/accounts')).body.find(a => a.id === ownerId);
    expect(me.owner && me.canLinks && me.canTickets, JSON.stringify(me));
  });
});

// An interrupted run leaves its account behind; remove it now rather than at the next run.
if ((state('a')['f01.leftover'] || []).length) {
  const { launch: l, context: c, closeBrowser } = await import('../lib.mjs');
  await l();
  const page = await (await c('cleanup')).newPage();
  await signIn(page, 'owner', '/login');
  await cleanup(page);
  remember('f01.leftover', [], 'a');
  await closeBrowser();
}
