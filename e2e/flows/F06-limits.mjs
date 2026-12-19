// F06 링크 한도·만료·비활성화: 최대 열람, 수신자 비활성화/다시 사용, 과거 만료와 연장.
import { flow, launch, context, expect, setMoment, pickerValue, kstMoment } from '../lib.mjs';
import { admin, phone, e2eName, addr, keep, claim, reopen, outcome, notice, waitText, makeLink, issue, call,
  options, pathOf, BRUN } from '../lib-b.mjs';

const F = 'F06';

await flow(F, '링크 한도·만료·비활성화', async ({ step, setPage }) => {
  await launch();
  const { page } = await admin('org');
  setPage(page);
  const title = e2eName(F, '한도');
  let link, r1, r2;

  const settings = async (fill) => {
    await page.goto(`/links/${link.id}?tab=settings`);
    await page.locator('form.settings-form').waitFor();
    await fill();
    await page.getByRole('button', { name: '저장하고 바로 적용' }).click();
    await notice(page, /설정을 저장했어요/);
  };
  const reload = async () => { await R.page.goto(pathOf(r1.url)); await R.page.locator('.access-card').waitFor(); };
  const unavailable = () => R.page.locator('.access-card .error-text[role=alert]');

  await step('setup', '외부 URL 링크와 수신자 2명 준비(API, 메일 없음)', async () => {
    link = await makeLink(page, { title, originalUrl: `https://example.com/?e2e=${F}` });
    r1 = await issue(page, link.id, addr(F, 'r1'));
    r2 = await issue(page, link.id, addr(F, 'r2'));
    keep('F06.linkId', link.id);
    return { linkId: link.id };
  });

  await step('link11-max', '링크 설정: 최대 열람 2로 저장 → 현재값 2회', async () => {
    await settings(() => page.fill('#settings-max', '2'));
    await waitText(page.locator('dl.settings-now'), /최대 열람\s*2회/);
  });

  const R = await phone('r1');
  await step('views-1-2', '수신자가 두 번 연다(등록 1회 + 재열람 1회)', async () => {
    setPage(R.page);
    await R.page.goto(pathOf(r1.url));
    expect((await claim(R.page)) === 'url', 'claim');
    await reload();
    expect((await reopen(R.page)) === 'url', 'reopen');
  });

  await step('link18-exhausted', '(−) 세 번째: 열람 가능한 횟수를 모두 사용했어요, options 410', async () => {
    await reload();
    await waitText(unavailable(), /열람 가능한 횟수를 모두 사용했어요/);
    expect(!(await R.page.getByRole('button', { name: '내 패스키로 링크 열기' }).count()), 'open button still shown');
    const o = await options(R.page, r1.url);
    expect(o.status === 410 && o.body.error === '열람 가능한 횟수를 모두 사용했어요.', JSON.stringify(o));
  });

  await step('link06-exhausted', '콘솔: 개요 "열람 한도에 도달했어요", 목록 "열람 한도 도달"', async () => {
    setPage(page);
    await page.goto(`/links/${link.id}?tab=overview`);
    await page.locator('li.todo', { hasText: '열람 한도에 도달했어요' }).waitFor();
    await page.goto('/links');
    await page.fill('input[type=search]', `${F} ${BRUN}`);
    await waitText(page.locator('tr.row-link').first(), /열람 한도 도달/);
  });

  await step('link11-unlimit', '최대 열람 0(제한 없음)으로 바꾸면 다시 열린다', async () => {
    await settings(() => page.fill('#settings-max', '0'));
    setPage(R.page);
    await reload();
    expect((await reopen(R.page)) === 'url', 'reopen after unlimit');
  });

  await step('link09-revoke', '발급 현황: 수신자 비활성화 → 비활성 표시', async () => {
    setPage(page);
    await page.goto(`/links/${link.id}?tab=links`);
    const row = page.locator('table.recipient-table tbody tr', { hasText: r1.email });
    await row.getByRole('button', { name: '비활성화' }).click();
    await notice(page, new RegExp(`${r1.email.replace(/[+.]/g, '\\$&')} 링크를 비활성화했어요`));
    await waitText(row, /비활성/);
    expect(await row.evaluate(tr => tr.classList.contains('is-off')), 'row not marked off');
    expect(await row.getByRole('button', { name: '다시 사용' }).count() === 1, 'no 다시 사용 button');
  });

  await step('link18-revoked', '(−) 비활성화된 주소: 수신자에게 만료로 보이고 options 410', async () => {
    setPage(R.page);
    await reload();
    await waitText(unavailable(), /이 링크는 만료되었어요/);
    const o = await options(R.page, r1.url);
    expect(o.status === 410 && o.body.error === '사용할 수 없는 링크예요.', JSON.stringify(o));
  });

  await step('link09-restore', '다시 사용 → 같은 패스키로 다시 열린다', async () => {
    setPage(page);
    const row = page.locator('table.recipient-table tbody tr', { hasText: r1.email });
    await row.getByRole('button', { name: '다시 사용' }).click();
    await notice(page, /링크를 다시 사용할 수 있어요/);
    await waitText(row, /사용 중/);
    setPage(R.page);
    await reload();
    expect((await reopen(R.page)) === 'url', 'reopen after restore');
  });

  await step('link10-revoked-open', '폐기된 주소를 GET해도 링크 열림(INITIAL_OPEN) 기록이 남는다(현재 동작 기록)', async () => {
    setPage(page);
    await call(page, 'POST', `/api/links/${link.id}/recipients/${r2.id}/status`, { revoked: true });
    const opens = async () => (await call(page, 'GET', `/api/links/${link.id}`)).views.filter(v => v.eventType === 'INITIAL_OPEN').length;
    const before = await opens();
    const anon = await context('r2', { mobile: true });
    const p = await anon.newPage();
    await p.goto(pathOf(r2.url));
    await p.locator('.access-card .error-text', { hasText: '이 링크는 만료되었어요' }).waitFor();
    await anon.close();
    const after = await opens();
    return { initialOpensBefore: before, after, recorded: after > before };
  }, { soft: true });

  await step('link11-past', '만료 일시를 과거로 저장 → 개요 "만료된 링크예요", 목록 만료 필터', async () => {
    // The settings calendar has no lower bound (LinkAdmin: DateTimeField without min), so a
    // person can pick a past half hour; two hours back stays past after rounding up to a slot.
    let picked;
    await settings(async () => {
      picked = await setMoment(page, '#settings-expires', kstMoment(Date.now() - 2 * 3600e3));
      expect((await pickerValue(page, '#settings-expires')) === picked, 'picked value not in the form');
      expect(Date.parse(picked + ':00+09:00') < Date.now(), `picked ${picked} is not past`);
    });
    await page.goto(`/links/${link.id}?tab=overview`);
    await page.locator('li.todo', { hasText: '만료된 링크예요' }).waitFor();
    await page.goto('/links');
    await page.locator('input[name=link-period][value=expired]').check({ force: true });
    await page.fill('input[type=search]', `${F} ${BRUN}`);
    await waitText(page.locator('tr.row-link').first(), /만료/);
  });

  await step('link07-expired', '(−) 만료된 링크: 발급 탭 경고·버튼 비활성, API 발급 400', async () => {
    await page.goto(`/links/${link.id}?tab=issue`);
    await page.locator('[role=alert]', { hasText: '이 링크는 만료됐어요. 설정 탭에서 만료일을 늘려야 발급할 수 있어요.' }).waitFor();
    await page.fill('#recipient-email', addr(F, 'late'));
    expect(await page.locator('form.console-card button[type=submit]').isDisabled(), 'issue button enabled');
    const r = await call(page, 'POST', `/api/links/${link.id}/recipients`, { email: addr(F, 'late'), notify: false }, 400);
    expect(/만료된 링크에는 발급할 수 없어요/.test(r.error), r.error);
  });

  await step('link18-expired', '(−) 수신자 화면: 이 링크는 만료되었어요, options 410', async () => {
    setPage(R.page);
    await reload();
    await waitText(unavailable(), /이 링크는 만료되었어요/);
    const o = await options(R.page, r1.url);
    expect(o.status === 410 && o.body.error === '이 링크는 만료되었어요.', JSON.stringify(o));
  });

  await step('link11-extend', '만료를 미래로 늘리면 다시 열린다', async () => {
    setPage(page);
    await settings(() => setMoment(page, '#settings-expires', kstMoment(Date.now() + 7 * 86400e3)));
    setPage(R.page);
    await reload();
    expect((await reopen(R.page)) === 'url', 'reopen after extend');
  });

  await step('link06-kpi', '개요 KPI: 발급 2(비활성 1개 포함), 등록 완료 1', async () => {
    setPage(page);
    await page.goto(`/links/${link.id}?tab=overview`);
    await page.locator('.kpi-grid .kpi').first().waitFor();
    const t = (await page.locator('.kpi-grid .kpi').allInnerTexts()).map(s => s.replace(/\s+/g, ' '));
    expect(/발급 2 비활성 1개 포함/.test(t[0]) && /등록 완료 1/.test(t[1]), t.join(' | '));
  });
});
