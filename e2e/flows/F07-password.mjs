// F07 비밀번호 보호 링크: 설정, 틀린 비밀번호 403, 코드당 10회 → 429, 변경·제거.
import { flow, launch, expect } from '../lib.mjs';
import { admin, phone, e2eName, addr, keep, claim, reopen, outcome, notice, waitText, makeLink, issue,
  options, pathOf, BRUN } from '../lib-b.mjs';

const F = 'F07';
await flow(F, '비밀번호 보호 링크', async ({ step, setPage }) => {
  await launch();
  const { page } = await admin('org');
  setPage(page);
  const title = e2eName(F, '비밀번호');
  const pw1 = `e2e-${BRUN}-one`, pw2 = `e2e-${BRUN}-two`;
  let link, r1, r2;

  const settings = async (fill) => {
    await page.goto(`/links/${link.id}?tab=settings`);
    await page.locator('form.settings-form').waitFor();
    await fill();
    await page.getByRole('button', { name: '저장하고 바로 적용' }).click();
    await notice(page, /설정을 저장했어요/);
  };

  await step('setup', '외부 URL 링크와 수신자 2명(하나는 잠금 전용) 준비', async () => {
    link = await makeLink(page, { title, originalUrl: `https://example.com/?e2e=${F}` });
    r1 = await issue(page, link.id, addr(F, 'r1'));
    r2 = await issue(page, link.id, addr(F, 'lock'));
    keep('F07.linkId', link.id);
    return { linkId: link.id };
  });

  await step('link11-password', '설정 탭에서 비밀번호 지정 → 있음·비밀번호 보호·목록 배지', async () => {
    await settings(() => page.fill('#settings-password', pw1));
    await waitText(page.locator('dl.settings-now'), /비밀번호\s*있음/);
    expect(/비밀번호 보호/.test(await page.locator('.console-head p').innerText()), 'subtitle');
    expect(await page.locator('label[for=settings-password]').innerText() === '비밀번호 (바꾸려면 입력)', 'label');
    await page.goto('/links');
    await page.fill('input[type=search]', `${F} ${BRUN}`);
    await page.locator('tr.row-link span.pill', { hasText: '비밀번호' }).waitFor();
  });

  const R = await phone('r1');
  await step('link17-field', '수신자 화면: 비밀번호 칸, 입력 전에는 받기 버튼 비활성', async () => {
    setPage(R.page);
    await R.page.goto(pathOf(r1.url));
    await R.page.locator('label[for=link-password]', { hasText: '전달받은 비밀번호' }).waitFor();
    await R.page.locator('.claim-agree input').check();
    expect(await R.page.locator('.claim-consent .btn-primary').isDisabled(), 'enabled without password');
    await R.page.locator('.claim-agree input').uncheck();
  });

  await step('link14-enter', '(−) 동의 없이 비밀번호 칸에서 Enter → 먼저 받은 링크가 맞는지 확인해 주세요', async () => {
    await R.page.fill('#link-password', pw1);
    await R.page.press('#link-password', 'Enter');
    await waitText(R.page.locator('.access-card .error-text[role=alert]'), /먼저 받은 링크가 맞는지 확인해 주세요/);
  });

  await step('link17-wrong', '(−) 틀린 비밀번호 → 비밀번호를 확인해 주세요(403)', async () => {
    const result = await claim(R.page, { password: 'wrong-password' });
    expect(result === 'error:비밀번호를 확인해 주세요.', result);
  });

  await step('link17-right', '맞는 비밀번호로 받기 → 열림', async () => {
    await R.page.goto(pathOf(r1.url));
    expect((await claim(R.page, { password: pw1 })) === 'url', 'not opened');
  });

  await step('link17-limit', '(−) 전용 주소에 틀린 비밀번호 10회 → 11번째 429, 맞는 비밀번호도 429', async () => {
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await options(R.page, r2.url, `wrong-${i}`)).status);
    expect(statuses.slice(0, 10).every(s => s === 403) && statuses[10] === 429, statuses.join(','));
    const right = await options(R.page, r2.url, pw1);
    expect(right.status === 429 && right.body.error === '시도가 너무 많아요. 15분 뒤에 다시 시도해 주세요.', JSON.stringify(right));
    return { statuses: statuses.join(',') };
  });

  const L = await phone('lock');
  await step('link17-limit-ui', '(−) 잠긴 주소의 화면: 맞는 비밀번호로 받기 → 시도가 너무 많아요', async () => {
    setPage(L.page);
    await L.page.goto(pathOf(r2.url));
    const result = await claim(L.page, { password: pw1 });
    expect(/시도가 너무 많아요\. 15분 뒤에 다시 시도해 주세요\./.test(result), result);
  });

  await step('link17-reopen', '등록한 수신자도 다시 열 때 비밀번호가 필요(틀리면 403, 맞으면 열림)', async () => {
    setPage(R.page);
    await R.page.goto(pathOf(r1.url));
    await R.page.locator('#link-password').waitFor();
    expect((await reopen(R.page, { password: 'wrong-again' })) === 'error:비밀번호를 확인해 주세요.', 'wrong accepted?');
    await R.page.goto(pathOf(r1.url));
    expect((await reopen(R.page, { password: pw1 })) === 'url', 'right refused');
  });

  await step('link11-change', '비밀번호를 바꾸면 이미 등록한 수신자도 새 비밀번호가 필요', async () => {
    setPage(page);
    await settings(() => page.fill('#settings-password', pw2));
    setPage(R.page);
    await R.page.goto(pathOf(r1.url));
    expect((await reopen(R.page, { password: pw1 })) === 'error:비밀번호를 확인해 주세요.', 'old password still works');
    await R.page.goto(pathOf(r1.url));
    expect((await reopen(R.page, { password: pw2 })) === 'url', 'new password refused');
  });

  await step('link11-clear', '비밀번호 없애기 → 수신자 화면에 비밀번호 칸이 없고 바로 열림', async () => {
    setPage(page);
    await settings(() => page.locator('input[name=clearPassword]').check());
    await waitText(page.locator('dl.settings-now'), /비밀번호\s*없음/);
    setPage(R.page);
    await R.page.goto(pathOf(r1.url));
    await R.page.getByRole('button', { name: '내 패스키로 링크 열기' }).waitFor();
    expect(await R.page.locator('#link-password').count() === 0, 'password field still shown');
    expect((await reopen(R.page)) === 'url', 'not opened');
  });
});
