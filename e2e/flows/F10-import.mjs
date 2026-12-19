// F10 PDF·URL에서 콘텐츠 가져오기: PDF 성공→편집·저장, PDF·이미지 형식/크기 거절, URL은 거절 경우만, 콘텐츠 삭제.
import { execFileSync } from 'node:child_process';
import { flow, launch, expect, DIR } from '../lib.mjs';
import { admin, e2eName, keep, notice, waitText, makeContent, image, pdf, textFile, BRUN } from '../lib-b.mjs';

const F = 'F10';
await flow(F, 'PDF·URL 콘텐츠 가져오기', async ({ step, setPage }) => {
  await launch();
  const { page } = await admin('org');
  setPage(page);
  const baseName = `[E2E]_F10_${BRUN}`;
  const title = `[E2E] F10 ${BRUN}`;
  let contentId;

  const work = (i, t) => [`Artist: E2E Artist ${i}`, `Title: ${t}`, 'Year: 2026', 'Medium: Bronze',
    'Dimensions: 100 x 70 x 30 mm', `Price: USD 1,${i}00`];
  const good = pdf(`${baseName}.pdf`, [work(1, 'E2E PDF Work One'), work(2, 'E2E PDF Work Two')]);

  const tryPdf = async (file, re) => {
    await page.goto('/links/contents/new?source=pdf');
    await page.locator('#import-pdf').setInputFiles(file);
    await page.getByRole('button', { name: '작품 정보 가져오기' }).click();
    await notice(page, re, 60000);
    expect(/source=pdf/.test(page.url()), 'left the import page');
  };

  await step('cont08-import', 'PDF 가져오기(라벨 양식 2점) → 저장되고 편집 화면, 결과 확인 경고', async () => {
    await page.goto('/links/contents/new?source=pdf');
    expect(await page.locator('form.import-panel button[type=submit]').isDisabled(), 'enabled without file');
    await page.locator('#import-pdf').setInputFiles(good);
    await page.getByRole('button', { name: '작품 정보 가져오기' }).click();
    await page.waitForURL(/\/links\/contents\/\d+\/edit/, { timeout: 60000 });
    contentId = Number(page.url().match(/contents\/(\d+)/)[1]);
    keep('F10.contentId', contentId);
    await notice(page, /2개 작품을 내 콘텐츠에 저장했어요/);
    const warn = page.locator('div.import-warnings');
    await warn.waitFor();
    expect((await warn.locator('li').count()) === 3, 'warnings');
    return { contentId };
  });

  await step('cont08-parsed', '가져온 작품: 2점, 작가·제목·연도·재료, 규격 세로×가로×깊이(mm→cm)', async () => {
    await waitText(page.locator('.panel-head h3').first(), /작품 2점/);
    const d = await page.evaluate(async id => (await (await fetch(`/api/contents/${id}`)).json()), contentId);
    expect(d.title === title, `title ${d.title}`);
    expect(d.sourceType === 'PDF', d.sourceType);
    const [a, b] = d.body.artworks;
    expect(a.artist === 'E2E Artist 1' && a.title === 'E2E PDF Work One' && a.year === '2026' && a.medium === 'Bronze', JSON.stringify(a));
    expect(a.height === '10' && a.width === '7' && a.depth === '3' && a.unit === 'cm', JSON.stringify(a));
    expect(b.title === 'E2E PDF Work Two' && !a.image, JSON.stringify(b));
  });

  await step('cont03-imported-title', '(−) 가져온 콘텐츠도 제목을 고칠 수 있어야 함(지금은 전시 정보 칸이 숨겨짐)', async () => {
    expect(await page.locator('#content-title').count() === 1, 'no title field for imported content');
  }, { soft: true });

  await step('cont05-jpeg', '가져온 작품에 JPEG 업로드·연도 수정 → 저장 → 다시 열어도 유지', async () => {
    await page.locator('#art-upload-0').setInputFiles(image('f10-art.jpg', { color: 'orange' }));
    await notice(page, /이미지를 업로드했어요/);
    await page.fill('#art-year-0', '2025');
    await page.getByRole('button', { name: '저장', exact: true }).click();
    await notice(page, /저장했어요/);
    await page.reload();
    await page.locator('#art-year-0').waitFor();
    await waitText(page.locator('[data-artwork-index="0"] .artwork-summary'), /E2E PDF Work One/);
    expect(await page.inputValue('#art-year-0') === '2025', await page.inputValue('#art-year-0'));
    expect(/^\/api\/content-images\//.test(await page.inputValue('#art-image-0')), 'image not kept');
  });

  await step('cont05-notimage', '(−) PNG로 이름만 바꾼 텍스트 → 서버 거절(이미지를 읽을 수 없어요)', async () => {
    await page.locator('#art-upload-0').setInputFiles(textFile('f10-fake.png', 'not an image'));
    await notice(page, /이미지를 읽을 수 없어요\. 10MB 이하의 JPEG 또는 PNG 파일을 선택해 주세요\./);
  });

  await step('cont05-gif', '(−) GIF → 화면에서 거절(JPEG 또는 PNG)', async () => {
    await page.locator('#art-upload-0').setInputFiles(image('f10-art.gif'));
    await notice(page, /^이미지는 10MB 이하의 JPEG 또는 PNG 파일을 선택해 주세요\.$/);
  });

  await step('cont05-pixels', '(−) 5000×5000 PNG(2,500만 화소) → 해상도 거절', async () => {
    await page.locator('#art-upload-0').setInputFiles(image('f10-huge.png', { w: 5000, h: 5000 }));
    await notice(page, /이미지 해상도는 2,400만 화소 이하로 줄여 주세요/, 30000);
    expect(/^\/api\/content-images\//.test(await page.inputValue('#art-image-0')), 'previous image lost');
  });

  await step('cont01-pdfmeta', '콘텐츠 목록: PDF 표시와 원본 파일명', async () => {
    await page.goto('/links/contents');
    const row = page.locator('li.openable', { hasText: title });
    await row.waitFor();
    const t = await row.innerText();
    expect(/PDF/.test(t) && t.includes(`${baseName}.pdf`), t);
  });

  await step('cont08-broken', '(−) 텍스트 파일을 .pdf로 → PDF를 읽지 못했어요', async () => {
    await tryPdf(textFile(`f10-broken-${BRUN}.pdf`, 'this is not a pdf'), /PDF를 읽지 못했어요/);
  });

  await step('cont08-name', '(−) 진짜 PDF라도 파일명이 .txt → PDF 파일만 가져올 수 있어요', async () => {
    const copy = `${DIR.media}f10-real-${BRUN}.txt`;
    execFileSync('cp', [good, copy]);
    await tryPdf(copy, /PDF 파일만 가져올 수 있어요/);
  });

  await step('cont08-scan', '(−) 텍스트 없는 PDF(스캔본 흉내) → 텍스트를 읽을 수 없습니다', async () => {
    await tryPdf(pdf(`f10-blank-${BRUN}.pdf`, [[]]), /이 PDF에서 텍스트를 읽을 수 없습니다/);
  });

  await step('cont08-noworks', '(−) 작품 캡션 없는 PDF → 작품 단위를 구분하지 못했어요', async () => {
    await tryPdf(pdf(`f10-prose-${BRUN}.pdf`, [['Hello from the E2E test.', 'Nothing here is an artwork caption.']]),
      /PDF에서 작품 단위를 구분하지 못했어요/);
  });

  await step('cont08-100mb', '(−) 100MB 넘는 PDF → 올리기 전에 화면에서 거절', async () => {
    const big = `${DIR.media}f10-big.pdf`;
    execFileSync('truncate', ['-s', String(101 * 1024 * 1024), big]);
    await tryPdf(big, /PDF는 100MB 이하로 줄여서 다시 올려 주세요/);
  });

  const tryUrl = async (url, re) => {
    await page.goto('/links/contents/new?source=url');
    await page.fill('#import-url', url);
    await page.getByRole('button', { name: '작품 정보 가져오기' }).click();
    await notice(page, re, 30000);
    expect(/source=url/.test(page.url()), 'left the import page');
  };
  for (const [id, url, re] of [
    ['loopback', 'http://127.0.0.1/', /공개 웹페이지만 가져올 수 있어요/],
    ['localhost', 'http://localhost:11080/api/auth/session', /공개 웹페이지만 가져올 수 있어요/],
    ['private', 'http://10.0.0.1/', /공개 웹페이지만 가져올 수 있어요/],
    ['metadata', 'http://169.254.169.254/latest/meta-data/', /공개 웹페이지만 가져올 수 있어요/],
    ['ipv6', 'http://[::1]/', /공개 웹페이지만 가져올 수 있어요/],
    ['ftp', 'ftp://example.com/list', /http 또는 https 웹 주소를 입력해 주세요/],
    ['userinfo', 'https://user@example.com/', /http 또는 https 웹 주소를 입력해 주세요/],
  ]) {
    await step(`cont07-${id}`, `(−) URL 가져오기 거절: ${url}`, () => tryUrl(url, re));
  }

  await step('cont01-delete', '콘텐츠 삭제: 확인 취소하면 남고, 확인하면 목록에서 사라짐', async () => {
    const throwaway = await makeContent(page, e2eName(F, '삭제용'));
    await page.goto('/links/contents');
    const row = page.locator('li.openable', { hasText: throwaway.title });
    await row.waitFor();
    let asked = '';
    page.once('dialog', d => { asked = d.message(); d.dismiss(); });
    await row.getByRole('button', { name: '삭제' }).click();
    await page.waitForTimeout(800);
    expect(asked === `“${throwaway.title}” 콘텐츠를 삭제할까요?`, asked);
    expect(await row.count() === 1, 'deleted despite cancel');
    page.once('dialog', d => d.accept());
    await row.getByRole('button', { name: '삭제' }).click();
    await row.waitFor({ state: 'detached' });
    const r = await page.evaluate(async id => (await fetch(`/api/contents/${id}`)).status, throwaway.id);
    expect(r === 404, `after delete ${r}`);
  });
});
