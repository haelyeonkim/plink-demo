// F08 외부 URL 링크: 만들며 붙여넣기 발급, 콘솔 CSV 일괄 발급, 한 명 발급(메일 끔), 삭제, 복사, 수신자 열람.
import { readFileSync } from 'node:fs';
import { flow, launch, expect, pickerValue } from '../lib.mjs';
import { admin, phone, e2eName, addr, keep, claim, notice, waitText, call, mailTo, mailsTo, squash, textFile, pickedMs,
  pathOf, pause, BRUN } from '../lib-b.mjs';

const F = 'F08';
await flow(F, '외부 URL 링크, 붙여넣기·CSV 일괄 발급', async ({ step, setPage }) => {
  await launch();
  const { page } = await admin('org');
  setPage(page);
  const title = e2eName(F, '외부');
  const target = `https://example.com/?e2e=${F}-${BRUN}`;
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(r => addr(F, r));
  let linkId;

  await step('link02-form', '링크 추가 폼: 외부 주소 기본, 원본 주소 공개 경고, 만료 기본 72시간', async () => {
    await page.goto('/links/new');
    expect(await page.inputValue('#link-target') === 'url', 'default target');
    expect(/원래 주소도 볼 수 있습니다/.test(await page.locator('#original-url-notice').innerText()), 'notice');
    const shown = await pickerValue(page, '#expiresAt');
    const exp = pickedMs(shown);
    expect(!Number.isNaN(exp), `expiry shown as ${shown}`);
    const hours = (exp - Date.now()) / 3600e3;
    expect(hours > 71.9 && hours <= 72, `default expiry ${hours}h`);
  });

  // B-1 fix (#80): the title box stops at 50 characters, and a server refusal shows the
  // server's own reason. A 51st character can no longer be typed, so the server's title
  // rule is checked through the API and the shown reason with an ftp:// address (the
  // browser's url check lets it through, the server refuses it).
  await step('link02-title51', '(−) 제목 칸은 50자에서 멈추고, 서버는 51자 제목을 "링크 제목은 50자 이내로…"로 거절한다', async () => {
    await page.fill('#originalUrl', target);
    await page.fill('#title', (title + ' ').padEnd(51, 'x'));
    const typed = await page.inputValue('#title');
    expect(typed.length === 50, `title box holds ${typed.length} characters`);
    const r = await call(page, 'POST', '/api/links', { originalUrl: target, title: (title + ' ').padEnd(51, 'x') }, 400);
    expect(r.error === '링크 제목은 50자 이내로 입력해 주세요.', `server: ${r.error}`);
  });

  await step('link02-server-reason', '(−) 서버가 거절한 주소(ftp://)는 서버 사유가 그대로 보인다', async () => {
    await page.fill('#originalUrl', `ftp://example.com/e2e-${F}-${BRUN}`);
    await page.fill('#title', title);
    await page.getByRole('button', { name: '링크 만들기' }).click();
    const err = page.locator('form .error-text[role=alert]');
    await err.waitFor();
    const text = await err.innerText();
    expect(text === 'http 또는 https로 시작하는 웹 주소를 입력해 주세요.', `shown: ${text}`);
    expect(new URL(page.url()).pathname === '/links/new', 'left the form');
  });

  await step('link05-validate', '(−) 붙여넣기 검증: 잘못된 형식·같은 줄 중복 → 줄별 오류, 제출 비활성', async () => {
    await page.goto('/links/new');
    await page.fill('#originalUrl', target);
    await page.fill('#title', title);
    await page.fill('#recipients', [a, 'not-an-email', a.toUpperCase()].join('\n'));
    const errs = await page.locator('#recipient-errors li').allInnerTexts();
    expect(errs.includes('2번째 줄: 이메일 형식을 확인해 주세요.') && errs.includes('3번째 줄: 1번째 줄과 이메일이 중복됩니다.'), errs.join(' | '));
    expect(await page.locator('#recipients').getAttribute('aria-invalid') === 'true', 'aria-invalid');
    expect(await page.locator('.form-submit button[type=submit]').isDisabled(), 'submit enabled');
  });

  await step('link05-create', '링크 만들고 2명 발급(메일 체크는 기본 OFF → 켬) → 발급 현황으로 이동', async () => {
    await page.fill('#recipients', `${a}\n${b}`);
    const box = page.locator('label.form-check input');
    expect(!(await box.isChecked()), 'notify should default OFF');
    expect(/발급하면서 2명에게 메일로 보내기/.test(await page.locator('label.form-check').innerText()), 'notify label');
    await box.check();
    await page.getByRole('button', { name: '링크 만들고 2명 발급' }).click();
    await page.waitForURL(/\/links\/\d+\?tab=links/);
    linkId = Number(page.url().match(/links\/(\d+)/)[1]);
    keep('F08.linkId', linkId);
    await page.locator('table.recipient-table tbody tr').nth(1).waitFor();
    expect(await page.locator('table.recipient-table tbody tr').count() === 2, 'rows');
    return { linkId };
  });

  let aUrl;
  await step('link21-mail-two', '두 사람 모두 발급 메일을 받는다(주소가 서로 다름)', async () => {
    const ma = await mailTo(a, { subjectHas: '보호 링크가 도착했어요' });
    const mb = await mailTo(b, { subjectHas: '보호 링크가 도착했어요' });
    expect(squash(ma.subject) === squash(`[${title}] 보호 링크가 도착했어요`), ma.subject);
    aUrl = ma.links.find(u => u.includes('/s/'));
    const bUrl = mb.links.find(u => u.includes('/s/'));
    expect(aUrl && bUrl && aUrl !== bUrl, `${aUrl} ${bUrl}`);
  });

  await step('link08-sample', 'CSV 양식 내려받기: 파일명·BOM·헤더', async () => {
    await page.goto(`/links/${linkId}?tab=issue`);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '양식 내려받기' }).click()]);
    expect(dl.suggestedFilename() === '수신자-발급-양식.csv', dl.suggestedFilename());
    const text = readFileSync(await dl.path(), 'utf8');
    expect(text.startsWith('﻿이메일,메모\n'), JSON.stringify(text.slice(0, 30)));
  });

  await step('link08-preview', 'CSV 파일 선택: 미리보기·필수 값 없음 건너뜀·메일 기본 OFF', async () => {
    const csv = textFile(`f08-${BRUN}.csv`, `﻿이메일,메모\n${c},"홍, 길동"\n,메모만\nnot-an-email,잘못\n${a},중복 발급\n`);
    await page.locator('.issue-bulk input[type=file]').setInputFiles(csv);
    await waitText(page.locator('.issue-bulk .file-name'), /f08-.*\.csv/);
    const rows = page.locator('.bulk-preview tbody tr');
    await rows.nth(3).waitFor();
    const t = await rows.allInnerTexts();
    expect(/홍, 길동/.test(t[0]) && /발급/.test(t[0]), t[0]);
    expect(/필수 값 없음/.test(t[1]), t[1]);
    expect(await rows.nth(1).evaluate(tr => tr.classList.contains('row-bad')), 'row-bad');
    const tally = (await page.locator('.bulk-tally').innerText()).replace(/\s+/g, ' ');
    expect(/발급 3/.test(tally) && /필수 값 없음 1 · 건너뜀/.test(tally), tally);
    expect(!(await page.locator('.issue-bulk label.field-inline input').isChecked()), 'bulk notify should default OFF');
  });

  // Decision 2026-12-19: one address per email per link. The CSV's row for a, who already
  // has an address on this link, is skipped and reported like any other failed row.
  await step('link08-submit', 'CSV 3건 발급 → 성공 1·실패 2(서버 형식 검사 + 이미 받은 이메일은 건너뜀)', async () => {
    await page.getByRole('button', { name: '3건 발급하기' }).click();
    const res = page.locator('.bulk-result');
    await waitText(res, /성공 1건 · 실패 2건/);
    const err = await page.locator('ul.bulk-errors li').allInnerTexts();
    // B-7 fix (#80): a malformed address has its own reason, not the empty-field one.
    expect(err.length === 2 && /not-an-email/.test(err[0]) && /수신자 이메일 형식을 확인해 주세요/.test(err[0]), err.join(' | '));
    expect(err[1].includes(a) && /이미 수신자로 등록된 이메일이에요/.test(err[1]), err.join(' | '));
    await notice(page, /1건 발급했어요 · 2건 실패\./);
  });

  await step('link08-rownum', '(−) 실패 행 번호가 미리보기의 # (3행, 4행)과 같아야 함', async () => {
    const err = await page.locator('ul.bulk-errors li').allInnerTexts();
    expect(/^3행/.test(err[0]) && /^4행/.test(err[1]), `shown: ${err.join(' | ')} (preview showed them as #3, #4)`);
  }, { soft: true });

  await step('link08-tab', '시트에서 복사한 탭 구분 표도 열을 맞춰 읽는다(미리보기만)', async () => {
    await page.fill('.issue-bulk textarea.bulk-text', `메모\t이메일\n탭 메모\t${d}`);
    const t = await page.locator('.bulk-preview tbody tr').first().innerText();
    expect(t.includes(d) && /탭 메모/.test(t), t);
    await page.fill('.issue-bulk textarea.bulk-text', '');
  });

  await step('link07-nomail', '한 명 발급, 메일 끔 → 링크 발급 문구, 메일이 가지 않음', async () => {
    await page.fill('#recipient-email', d);
    await page.locator('form.console-card label.field-inline input').uncheck();
    await page.getByRole('button', { name: '링크 발급', exact: true }).click();
    await notice(page, /링크를 발급했어요\. 아래 주소를 전달해 주세요\./);
    await page.locator('.issued-link code').waitFor();
    await pause(5000);
    expect(mailsTo(d).length === 0, 'mail was sent');
  });

  await step('link09-copy', '발급 현황: 복사 → 복사됨, 클립보드에 주소', async () => {
    await page.goto(`/links/${linkId}?tab=links`);
    const row = page.locator('table.recipient-table tbody tr', { hasText: c });
    await row.getByRole('button', { name: '복사' }).click();
    await waitText(row, /복사됨/);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(/\/s\/e2e-org\/[A-Za-z0-9]{24}$/.test(clip) && (await row.innerText()).includes(pathOf(clip)), clip);
  });

  await step('link09-dup', '같은 이메일은 한 링크에 한 주소뿐: a는 한 줄, 전체 4명(a, b, c, d)', async () => {
    const d1 = await call(page, 'GET', `/api/links/${linkId}`);
    const rows = d1.recipients.filter(r => r.email === a);
    expect(rows.length === 1 && rows[0].url === aUrl, `rows for a: ${rows.length}`);
    expect(d1.recipients.length === 4, `total ${d1.recipients.length}`);
  });

  await step('link07-dup-one', '(−) 한 명 발급에 이미 받은 이메일(대소문자·공백 달라도) → 409 "이미 수신자로 등록된 이메일이에요."', async () => {
    await page.goto(`/links/${linkId}?tab=issue`);
    await page.fill('#recipient-email', a.toUpperCase());
    await page.locator('form.console-card label.field-inline input').uncheck();
    await page.getByRole('button', { name: '링크 발급', exact: true }).click();
    await page.locator('.error-text[role=alert]', { hasText: '이미 수신자로 등록된 이메일이에요.' }).waitFor();
    const r = await call(page, 'POST', `/api/links/${linkId}/recipients`, { email: `  ${a.toUpperCase()} `, notify: false }, 409);
    expect(r.error === '이미 수신자로 등록된 이메일이에요.', r.error);
    expect((await call(page, 'GET', `/api/links/${linkId}`)).recipients.length === 4, 'a second address was issued');
  });

  await step('link07-dup-revoked', '(−) 비활성화한 수신자의 이메일도 중복: 409, "다시 사용" 안내', async () => {
    const bRow = (await call(page, 'GET', `/api/links/${linkId}`)).recipients.find(r => r.email === b);
    await call(page, 'POST', `/api/links/${linkId}/recipients/${bRow.id}/status`, { revoked: true });
    const r = await call(page, 'POST', `/api/links/${linkId}/recipients`, { email: b, notify: false }, 409);
    expect(/다시 사용/.test(r.error), r.error);
    await call(page, 'POST', `/api/links/${linkId}/recipients/${bRow.id}/status`, { revoked: false });
  });

  let dUrl;
  await step('link09-delete', '수신자 삭제: 확인 대화상자 → 영구 삭제 → 그 주소는 404', async () => {
    await page.goto(`/links/${linkId}?tab=links`);
    dUrl = (await call(page, 'GET', `/api/links/${linkId}`)).recipients.find(r => r.email === d).url;
    const row = page.locator('table.recipient-table tbody tr', { hasText: pathOf(dUrl) });
    await row.getByRole('button', { name: '삭제' }).click();
    const dlg = page.locator('div.modal[role=alertdialog]');
    await dlg.waitFor();
    expect(await dlg.locator('h3').innerText() === '발급한 링크를 지울까요?', 'title');
    expect((await dlg.innerText()).includes(pathOf(dUrl)), 'details');
    await dlg.getByRole('button', { name: '영구 삭제' }).click();
    await notice(page, /발급한 링크를 지웠어요/);
    expect(await page.locator('table.recipient-table tbody tr').count() === 3, 'rows after delete');
    const r = await page.request.get(pathOf(dUrl).replace(/^\/s\//, '/api/links/s/'));
    expect(r.status() === 404, `deleted address ${r.status()}`);
  });

  await step('link07-after-delete', '지운 수신자의 이메일은 다시 발급할 수 있다(새 주소)', async () => {
    const r = await call(page, 'POST', `/api/links/${linkId}/recipients`, { email: d, notify: false }, 201);
    expect(r.email === d && r.url !== dUrl, JSON.stringify(r).slice(0, 200));
  });

  const R = await phone('a');
  await step('link19-open', '수신자 a가 메일 주소로 받기 → 원본 링크 열기 주소가 외부 URL', async () => {
    setPage(R.page);
    await R.page.goto(pathOf(aUrl));
    expect((await claim(R.page)) === 'url', 'not opened');
    expect(await R.page.getByRole('link', { name: '원본 링크 열기' }).getAttribute('href') === target, 'href');
  });
});
