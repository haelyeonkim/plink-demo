// F04 콘텐츠 링크: 콘텐츠 작성(이미지) → 링크 → 한 명 발급(메일) → 휴대폰 패스키 → 열람 → 기록.
import { flow, launch, context, api, expect, BASE, pickerValue } from '../lib.mjs';
import { admin, phone, e2eName, addr, keep, claim, reopen, notice, waitText, image, codeOf, pathOf, mailTo, squash } from '../lib-b.mjs';

const F = 'F04';
await flow(F, '콘텐츠 링크: 발급→메일→패스키→열람→기록', async ({ step, setPage }) => {
  await launch();
  const { page } = await admin('org');
  setPage(page);
  const contentTitle = e2eName(F, '콘텐츠');
  const linkTitle = e2eName(F, '링크');
  const email = addr(F, 'rcpt');
  let contentId, imageUrl, linkId, issuedUrl, mailUrl;

  await step('cont02-sources', '새 콘텐츠: 시작 방법 3가지(직접 작성·웹페이지·PDF)', async () => {
    await page.goto('/links/contents/new');
    const cards = page.locator('a.content-source-card');
    await cards.first().waitFor();
    const texts = await cards.allInnerTexts();
    expect(texts.length === 3, `cards ${texts.length}`);
    expect(/직접 작성/.test(texts[0]) && /웹페이지에서 가져오기/.test(texts[1]) && /PDF에서 가져오기/.test(texts[2]), texts.join('|'));
  });

  await step('cont05-upload', '작품 이미지 업로드(PNG) → 비공개 이미지 주소', async () => {
    await page.locator('a.content-source-card', { hasText: '직접 작성' }).click();
    await page.waitForURL(/source=manual/);
    await page.locator('#art-upload-0').setInputFiles(image('f04-art.png'));
    await notice(page, /이미지를 업로드했어요/);
    imageUrl = await page.inputValue('#art-image-0');
    expect(/^\/api\/content-images\/[0-9a-f-]{36}$/.test(imageUrl), imageUrl);
  });

  await step('cont03-save', '직접 작성 콘텐츠 저장 → 편집 주소로 이동', async () => {
    await page.fill('#content-title', contentTitle);
    await page.fill('#content-intro', 'E2E 소개글입니다.');
    await page.fill('#art-artist-0', 'E2E 작가');
    await page.fill('#art-title-0', 'E2E 작품 하나');
    await page.fill('#art-year-0', '2026');
    await page.fill('#art-medium-0', 'Oil on canvas');
    await page.fill('#art-width-0', '30');
    await page.fill('#art-height-0', '40');
    await page.getByRole('button', { name: '콘텐츠 저장' }).click();
    await page.waitForURL(/\/links\/contents\/\d+\/edit/);
    contentId = Number(page.url().match(/contents\/(\d+)\/edit/)[1]);
    keep('F04.contentId', contentId); keep('F04.imageUrl', imageUrl);
    await notice(page, /저장했어요/);
    return { contentId };
  });

  await step('cont01-list', '콘텐츠 목록에 직접 작성·연결된 링크 0개로 보임', async () => {
    await page.goto('/links/contents');
    const row = page.locator('li.openable', { hasText: contentTitle });
    await row.waitFor();
    const t = await row.innerText();
    expect(/직접 작성/.test(t) && /연결된 링크 0개/.test(t), t);
  });

  await step('link03-create', '링크 추가: 여기서 만든 콘텐츠 대상 → 발급 탭으로 이동', async () => {
    await page.goto('/links/new');
    await page.selectOption('#link-target', 'content');
    await page.selectOption('#link-content', String(contentId));
    await page.fill('#title', linkTitle);
    expect(await pickerValue(page, '#expiresAt'), 'default expiry empty');
    await page.getByRole('button', { name: '링크 만들기' }).click();
    await page.waitForURL(/\/links\/\d+\?tab=issue/);
    linkId = Number(page.url().match(/links\/(\d+)/)[1]);
    keep('F04.linkId', linkId); keep('F04.linkTitle', linkTitle);
    return { linkId };
  });

  await step('link23-card', '발급 탭 "이 링크" 카드: 콘텐츠 편집 링크', async () => {
    const a = page.locator('.console-card dl.detail-list a', { hasText: contentTitle });
    await a.waitFor();
    expect((await a.getAttribute('href')) === `/links/contents/${contentId}/edit`, await a.getAttribute('href'));
  });

  await step('link01-list', '링크 목록에 사용 중으로 보이고 검색된다', async () => {
    await page.goto('/links');
    await page.locator('table.link-table').waitFor();
    await page.fill('input[type=search]', `${F} ${linkTitle.split(' ')[2]}`);
    const rows = page.locator('tr.row-link');
    await waitText(rows.first(), new RegExp(linkTitle.replace(/[[\]]/g, '\\$&')));
    expect(await rows.count() === 1, `rows ${await rows.count()}`);
    expect(/사용 중/.test(await rows.first().innerText()), await rows.first().innerText());
    await rows.first().click();
    await page.waitForURL(new RegExp(`/links/${linkId}$|/links/${linkId}\\?`));
  });

  await step('link07-issue', '한 명 발급: 메일 기본 ON → 발급하고 메일 보내기', async () => {
    await page.goto(`/links/${linkId}?tab=issue`);
    await page.fill('#recipient-email', email);
    await page.fill('#recipient-label', 'E2E 수신자');
    const box = page.locator('label.field-inline input[type=checkbox]').last();
    expect(await box.isChecked(), 'notify should default ON');
    await page.getByRole('button', { name: '발급하고 메일 보내기' }).click();
    await notice(page, new RegExp(`${email.replace(/[+.]/g, '\\$&')} 주소로 링크를 보냈어요`));
    issuedUrl = await page.locator('.issued-link code').innerText();
    expect(new RegExp(`^${BASE}/s/e2e-org/[A-Za-z0-9]{24}$`).test(issuedUrl), issuedUrl);
    keep('F04.recipientUrl', issuedUrl);
    return { path: pathOf(issuedUrl) };
  });

  await step('link21-mail', '발급 메일: 제목·주소·만료 안내', async () => {
    const m = await mailTo(email, { subjectHas: '보호 링크가 도착했어요' });
    expect(squash(m.subject) === squash(`[${linkTitle}] 보호 링크가 도착했어요`), m.subject);
    mailUrl = m.links.find(u => u.includes('/s/'));
    expect(mailUrl === issuedUrl, `mail ${mailUrl} vs console ${issuedUrl}`);
    expect(/본인 확인을 마치면 문서가 열립니다/.test(m.text), 'body intro');
    expect(/다른 사람에게 전달해도 열리지 않습니다/.test(m.text), 'body forward notice');
    expect(/\d{4}년 \d{1,2}월 \d{1,2}일 .*까지 열 수 있어요/.test(m.text), 'expiry line');
  });

  // ---------- recipient on a phone ----------
  const r = await phone('rcpt');
  await step('link14-consent', '수신자 첫 열람: 동의 화면, 동의 전 버튼 비활성', async () => {
    setPage(r.page);
    await r.page.goto(pathOf(mailUrl));
    await r.page.locator('p.secure-label', { hasText: 'PROTECTED LINK' }).waitFor();
    expect((await r.page.locator('.access-card h2').innerText()) === linkTitle, 'title');
    const status = await r.page.locator('p.passkey-status').innerText();
    expect(/지금 수신할 수 있는 링크예요/.test(status) && /t\*\*\*@localhost\.localdomain 님에게 발급/.test(status), status);
    expect(await r.page.locator('.claim-notice h3').innerText() === '처음 등록한 휴대폰에서만 열려요', 'notice');
    const primary = r.page.locator('.claim-consent .btn-primary');
    expect(await primary.innerText() === '이 휴대폰으로 받기', await primary.innerText());
    expect(await primary.isDisabled() && await r.page.locator('.claim-other').isDisabled(), 'buttons enabled before consent');
  });

  await step('link14-claim', '새 패스키로 받기 → 콘텐츠가 같은 페이지에 열림', async () => {
    const result = await claim(r.page);
    expect(result === 'content', result);
    expect(await r.page.locator('article.content-view h2').innerText() === contentTitle, 'content title');
    expect(/E2E 소개글입니다/.test(await r.page.locator('p.content-intro').innerText()), 'intro');
    const cap = await r.page.locator('article.content-view figcaption').first().innerText();
    expect(/E2E 작품 하나/.test(cap) && /E2E 작가/.test(cap) && /2026 · Oil on canvas/.test(cap) && /30 × 40 cm/.test(cap), cap);
    expect(await r.page.evaluate(() => localStorage.getItem('passlink.passkey.made')) === '1', 'made flag');
  });

  await step('link20-image', '비공개 이미지가 수신자 화면에 실제로 보임', async () => {
    const img = r.page.locator('article.content-view figure img').first();
    expect((await img.getAttribute('src')) === imageUrl, await img.getAttribute('src'));
    await r.page.waitForFunction(src => [...document.images].some(i => i.getAttribute('src') === src && i.naturalWidth > 0), imageUrl, { timeout: 10000 });
    const res = await r.page.request.get(imageUrl);
    expect(res.status() === 200, `recipient image ${res.status()}`);
    expect(res.headers()['cache-control']?.includes('no-store'), `cache-control ${res.headers()['cache-control']}`);
  });

  await step('cont06-anon', '(−) 쿠키 없는 context에서 이미지 주소 → 404', async () => {
    const anon = await context('anon');
    const res = await anon.request.get(imageUrl);
    expect(res.status() === 404, `anon image ${res.status()}`);
    await anon.close();
  });

  await step('link13-bare', 'slug 없는 /s/<code> → slug 주소로 바뀌고 확정 상태', async () => {
    const code = codeOf(mailUrl);
    await r.page.goto(`/s/${code}`);
    await r.page.waitForURL(u => u.pathname === `/s/e2e-org/${code}`, { timeout: 15000 });
    await waitText(r.page.locator('p.passkey-status'), /수신이 확정된 링크예요/);
    expect(await r.page.locator('#passkey-notice h3').innerText() === '처음 등록한 패스키로 열어 주세요.', 'notice');
  });

  await step('link16-reopen', '같은 휴대폰 패스키로 다시 열기 → 콘텐츠', async () => {
    const result = await reopen(r.page);
    expect(result === 'content', result);
  });

  await step('link13-wrongslug', '(−) 다른 계정 slug(/s/e2e-org2/<code>) → 링크를 열 수 없어요', async () => {
    const anon = await context('anon2', { mobile: true });
    const p = await anon.newPage(); setPage(p);
    await p.goto(`/s/e2e-org2/${codeOf(mailUrl)}`);
    await p.getByRole('heading', { name: '링크를 열 수 없어요' }).waitFor();
    expect(/링크를 찾을 수 없어요/.test(await p.locator('[role=alert]').innerText()), 'message');
    await anon.close();
    setPage(page);
  });

  // ---------- console reflects it ----------
  await step('link10-views', '열람 기록 탭: 링크 열림 1·패스키 인증 2, 마스킹된 수신자', async () => {
    await page.goto(`/links/${linkId}?tab=views`);
    const table = page.locator('table.views-table');
    await table.waitFor();
    const rows = await table.locator('tbody tr').allInnerTexts();
    const opens = rows.filter(t => /링크 열림/.test(t)).length;
    const auths = rows.filter(t => /패스키 인증/.test(t)).length;
    expect(opens === 1 && auths === 2, `opens ${opens} auths ${auths}: ${rows.join(' / ')}`);
    expect(rows.every(t => /t\*\*\*@localhost\.localdomain/.test(t)), rows.join(' / '));
    const kpi = await page.locator('.kpi').first().innerText();
    expect(/열람\s*2/.test(kpi), kpi);
  });

  await step('link06-overview', '개요 탭: 발급 1·등록 완료 1·열람 2, 모든 수신자가 등록했어요', async () => {
    await page.goto(`/links/${linkId}?tab=overview`);
    const kpis = page.locator('.kpi-grid .kpi');
    await kpis.first().waitFor();
    const t = (await kpis.allInnerTexts()).map(s => s.replace(/\s+/g, ' '));
    expect(/발급 1/.test(t[0]) && /등록 완료 1/.test(t[1]) && /열람 2/.test(t[2]), t.join(' | '));
    await page.locator('li.todo-done', { hasText: '모든 수신자가 등록했어요' }).waitFor();
    expect(await page.locator('nav.event-nav a[aria-current=page]').innerText() === '개요', 'current tab');
  });

  await step('link09-status', '발급 현황: 등록 완료·열람 2·사용 중', async () => {
    await page.goto(`/links/${linkId}?tab=links`);
    const row = page.locator('table.recipient-table tbody tr', { hasText: email });
    await row.waitFor();
    const t = (await row.innerText()).replace(/\s+/g, ' ');
    expect(/E2E 수신자/.test(t) && /등록 완료/.test(t) && / 2 /.test(t) && /사용 중/.test(t), t);
    expect(t.includes(pathOf(issuedUrl)), 'address column');
  });

  await step('cont01-linked', '콘텐츠 목록: 연결된 링크 1개', async () => {
    await page.goto('/links/contents');
    const row = page.locator('li.openable', { hasText: contentTitle });
    await waitText(row, /연결된 링크 1개/);
  });

  await step('title', '탭 제목: 링크 관리 | …', async () => {
    await page.goto('/links');
    await page.locator('table.link-table').waitFor();
    expect(/^링크 관리 \|/.test(await page.title()), await page.title());
    const rr = await api(r.page, 'GET', '/api/auth/session');
    expect(!rr.body?.user, 'recipient context must not be an admin session');
  }, { soft: true });
});
