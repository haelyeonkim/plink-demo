// F11 링크 소유권 격리와 권한: org2가 org의 링크·콘텐츠·작품·요청에 접근(404/400), linkonly·익명의 거부,
// slug 검사, 그리고 이 흐름이 직접 만든 링크·콘텐츠의 삭제(제목 입력)와 사용 중 콘텐츠 삭제 거부(409).
import { flow, launch, context, api, expect } from '../lib.mjs';
import { admin, e2eName, addr, keep, bState, notice, waitText, call, makeContent, makeLink, issue, pathOf, codeOf } from '../lib-b.mjs';

const F = 'F11';
await flow(F, '링크 소유권 격리와 권한', async ({ step, setPage }) => {
  await launch();
  const s = bState();
  const { page } = await admin('org');
  setPage(page);
  const ids = {};

  await step('setup', 'org: F04·F09가 남긴 내 데이터의 id를 확인하고, 이 흐름 전용 링크·콘텐츠를 만든다', async () => {
    for (const k of ['F04.linkId', 'F04.contentId', 'F04.imageUrl', 'F09.linkId', 'F09.contentId']) expect(s[k], `state ${k} missing: run F04 and F09 first`);
    const l4 = await call(page, 'GET', `/api/links/${s['F04.linkId']}`);
    ids.f04RecipientId = l4.recipients[0].id;
    const works = await call(page, 'GET', '/api/contents/artworks');
    ids.artworkId = works.find(w => w.sourceContentId === s['F09.contentId'])?.id;
    const inbox = await call(page, 'GET', `/api/links/artwork-requests?filter=all&page=0&linkId=${s['F09.linkId']}`);
    ids.requestId = inbox.items[0]?.id;
    expect(ids.artworkId && ids.requestId, JSON.stringify(ids));
    ids.content = await makeContent(page, e2eName(F, '삭제용 콘텐츠'));
    ids.link = await makeLink(page, { title: e2eName(F, '삭제용'), contentId: ids.content.id });
    ids.recipient = await issue(page, ids.link.id, addr(F, 'r'));
    ids.untitled = await makeLink(page, { originalUrl: `https://example.com/?e2e=${F}` });
    keep('F11.linkIds', [ids.link.id, ids.untitled.id]);
    return { requestId: ids.requestId };
  });

  const o2 = await admin('org2');
  const p2 = o2.page;
  const st = async (method, path, body) => (await api(p2, method, path, body)).status;

  await step('link22-api404', '(−) org2 → org 링크 GET/PUT/DELETE·발급·상태·수신자 삭제 = 모두 404', async () => {
    setPage(p2);
    const L = s['F04.linkId'], R = ids.f04RecipientId;
    const got = {
      get: await st('GET', `/api/links/${L}`),
      put: await st('PUT', `/api/links/${L}`, { title: '[E2E] hijack' }),
      issue: await st('POST', `/api/links/${L}/recipients`, { email: addr(F, 'x'), notify: false }),
      bulk: await st('POST', `/api/links/${L}/recipients/bulk`, { notify: false, rows: [{ email: addr(F, 'y') }] }),
      status: await st('POST', `/api/links/${L}/recipients/${R}/status`, { revoked: true }),
      delRecipient: await st('DELETE', `/api/links/${L}/recipients/${R}`),
      del: await st('DELETE', `/api/links/${L}`),
    };
    expect(Object.values(got).every(v => v === 404), JSON.stringify(got));
    const list = await call(p2, 'GET', '/api/links');
    expect(!list.some(l => l.id === L), 'org link in org2 list');
  });

  await step('link22-ui', '(−) org2가 org 링크 콘솔 주소를 열면 링크 정보를 불러오지 못했어요', async () => {
    await p2.goto(`/links/${s['F04.linkId']}`);
    await notice(p2, /링크 정보를 불러오지 못했어요/);
    expect(!(await p2.locator('nav.event-nav').count()), 'console shown');
  });

  await step('cont-api404', '(−) org2 → org 콘텐츠 GET/PUT/DELETE = 404, 편집 화면은 불러오지 못했어요', async () => {
    const C = s['F04.contentId'];
    const got = { get: await st('GET', `/api/contents/${C}`),
      put: await st('PUT', `/api/contents/${C}`, { title: '[E2E] hijack', body: { artworks: [] }, sourceType: 'MANUAL' }),
      del: await st('DELETE', `/api/contents/${C}`) };
    expect(Object.values(got).every(v => v === 404), JSON.stringify(got));
    await p2.goto(`/links/contents/${C}/edit`);
    await notice(p2, /콘텐츠를 불러오지 못했어요/);
  });

  await step('link22-content400', '(−) org2가 org의 contentId로 링크 만들기·바꾸기 → 400 콘텐츠를 찾을 수 없어요', async () => {
    const create = await api(p2, 'POST', '/api/links', { title: e2eName(F, 'org2'), contentId: s['F04.contentId'] });
    expect(create.status === 400 && create.body.error === '콘텐츠를 찾을 수 없어요.', JSON.stringify(create));
    const own = await makeLink(p2, { title: e2eName(F, 'org2 링크'), originalUrl: `https://example.com/?e2e=${F}-org2` });
    keep('F11.org2LinkId', own.id);
    const put = await api(p2, 'PUT', `/api/links/${own.id}`, { contentId: s['F04.contentId'] });
    expect(put.status === 400 && put.body.error === '콘텐츠를 찾을 수 없어요.', JSON.stringify(put));
  });

  await step('link22-artwork400', '(−) org2가 org의 작품 id로 작품 선택 링크 → 400 선택한 작품을 다시 확인해 주세요', async () => {
    const r = await api(p2, 'POST', '/api/links/artworks', { artworkIds: [ids.artworkId], notify: false, title: e2eName(F, 'org2 작품') });
    expect(r.status === 400 && r.body.error === '선택한 작품을 다시 확인해 주세요.', JSON.stringify(r));
    const mine = await call(p2, 'GET', '/api/contents/artworks');
    expect(!mine.some(w => w.id === ids.artworkId), 'org artwork in org2 library');
  });

  await step('cont06-org2', '(−) org2 관리자 세션으로 org의 비공개 이미지 → 404', async () => {
    const r = await p2.request.get(s['F04.imageUrl']);
    expect(r.status() === 404, `${r.status()}`);
    const own = await page.request.get(s['F04.imageUrl']);
    expect(own.status() === 200, `owner ${own.status()}`);
  });

  await step('art07-org2', '(−) org2 → org 작품 요청 처리·이력 = 404, 인박스에 org 요청 없음', async () => {
    const R = ids.requestId;
    const got = {
      act: await st('POST', `/api/links/artwork-requests/${R}`, { action: 'RELEASE', version: 0, key: 'e2e-f11-0000000000000000', reason: 'x' }),
      work: await st('POST', `/api/links/artwork-requests/${R}/work`, { workVersion: 0, processingState: 'DONE', assignee: '', internalNote: '' }),
      history: await st('GET', `/api/links/artwork-requests/${R}/recipient-history?page=0`),
      work_history: await st('GET', `/api/links/artwork-requests/${R}/work-history?page=0`),
    };
    expect(Object.values(got).every(v => v === 404), JSON.stringify(got));
    const inbox = await call(p2, 'GET', `/api/links/artwork-requests?filter=all&page=0&linkId=${s['F09.linkId']}`);
    expect(inbox.total === 0 && !inbox.links.some(l => l.value === String(s['F09.linkId'])), JSON.stringify(inbox).slice(0, 200));
  });

  await step('art07-owner', 'owner 인박스: 모든 계정의 요청과 발신 계정 표시(읽기만)', async () => {
    const o = await admin('owner');
    setPage(o.page);
    await o.page.goto(`/links/requests?linkId=${s['F09.linkId']}`);
    const row = o.page.locator('table.admin-artwork-table tbody tr').first();
    await waitText(row, /발신 계정:/);
    expect(!/이전 기록 · 알 수 없음/.test(await row.innerText()), await row.innerText());
    await o.ctx.close();
    setPage(p2);
  });

  await step('link13-slug-passkey', '(−) 다른 계정 slug 주소로 패스키 시작(/s/e2e-org2/<org 코드>/passkey/options) → 404여야 함', async () => {
    const anon = await context('anon', { mobile: true });
    const p = await anon.newPage();
    setPage(p);
    await p.goto('/linkmain');
    const code = codeOf(ids.recipient.url);
    const get = await api(p, 'GET', `/api/links/s/e2e-org2/${code}`);
    const opt = await api(p, 'POST', `/api/links/s/e2e-org2/${code}/passkey/options`, { password: '', choice: 'new' });
    await anon.close();
    setPage(p2);
    expect(get.status === 404, `GET ${get.status}`);
    expect(opt.status === 404, `options ${opt.status} (GET was ${get.status})`);
  }, { soft: true });

  await step('acc06-linkonly', '(−) linkonly: /tickets 권한이 없어요, 입장권 API 403; 링크 화면은 열림', async () => {
    const lo = await admin('linkonly');
    setPage(lo.page);
    await lo.page.goto('/tickets');
    await lo.page.getByRole('heading', { name: '권한이 없어요' }).waitFor();
    const r = await api(lo.page, 'GET', '/api/admin/sessions');
    expect(r.status === 403, `admin sessions ${r.status}`);
    await lo.page.goto('/links');
    await lo.page.locator('h2', { hasText: '링크 관리' }).waitFor();
    await lo.page.goto('/links/requests');
    await lo.page.locator('h2', { hasText: '작품 요청 관리' }).waitFor();
    expect(!(await lo.page.locator('[role=alert]', { hasText: '요청 목록을 불러오지 못했습니다' }).count()), 'inbox refused');
    await lo.ctx.close();
  });

  await step('acc06-anon', '(−) 익명: /links → 로그인으로(next 유지), /api/links 401 문구', async () => {
    const anon = await context('anon2');
    const p = await anon.newPage();
    setPage(p);
    await p.goto('/links/contents');
    await p.waitForURL(u => u.pathname === '/links/login' && u.searchParams.get('next') === '/links/contents');
    const r = await api(p, 'GET', '/api/links');
    expect(r.status === 401 && r.body.error === '로그인이 만료됐어요. 다시 로그인해 주세요.', JSON.stringify(r));
    await anon.close();
  });

  await step('cont01-inuse', '(−) 링크가 쓰는 콘텐츠 삭제 → 409 사유가 화면에 보이고 남는다', async () => {
    setPage(page);
    await page.goto('/links/contents');
    const row = page.locator('li.openable', { hasText: ids.content.title });
    await row.waitFor();
    page.once('dialog', d => d.accept());
    await row.getByRole('button', { name: '삭제' }).click();
    await notice(page, /이 콘텐츠를 쓰고 있는 링크가 1개 있어요\. 링크의 대상을 먼저 바꿔 주세요\./);
    expect(await row.count() === 1, 'content gone');
  });

  await step('cont01-requests', '(−) 작품 요청 이력이 있는 원본 콘텐츠(F09) 삭제 → 409로 거부', async () => {
    const r = await api(page, 'DELETE', `/api/contents/${s['F09.contentId']}`);
    expect(r.status === 409, JSON.stringify(r));
    return { reason: r.body.error };
  });

  await step('link12-delete', '링크 삭제: 제목을 입력해야 영구 삭제가 켜지고, 지우면 목록으로·주소 404', async () => {
    await page.goto(`/links/${ids.link.id}?tab=settings`);
    await page.getByRole('button', { name: '이 링크 삭제' }).click();
    const dlg = page.locator('div.modal[role=alertdialog]');
    await dlg.waitFor();
    expect(await dlg.locator('h3').innerText() === '링크를 삭제할까요?', 'title');
    const confirm = dlg.getByRole('button', { name: '영구 삭제' });
    expect(await confirm.isDisabled(), 'enabled before typing');
    await dlg.locator('#confirm-text').fill('틀린 제목');
    expect(await confirm.isDisabled(), 'enabled with wrong text');
    await dlg.locator('#confirm-text').fill(ids.link.title);
    await confirm.click();
    await page.waitForURL(u => u.pathname === '/links');
    await notice(page, /링크를 지웠어요/);
    const r = await page.request.get(pathOf(ids.recipient.url).replace(/^\/s\//, '/api/links/s/'));
    expect(r.status() === 404, `recipient address ${r.status()}`);
  });

  await step('cont01-free', '링크를 지운 뒤에는 그 콘텐츠를 지울 수 있다', async () => {
    const r = await api(page, 'DELETE', `/api/contents/${ids.content.id}`);
    expect(r.status === 204 || r.status === 200, JSON.stringify(r));
  });

  await step('link12-untitled', '제목 없는 링크는 입력 없이 바로 지워진다(현재 동작 기록)', async () => {
    await page.goto(`/links/${ids.untitled.id}?tab=settings`);
    await page.getByRole('button', { name: '이 링크 삭제' }).click();
    const dlg = page.locator('div.modal[role=alertdialog]');
    await dlg.waitFor();
    const hasInput = await dlg.locator('#confirm-text').count();
    await dlg.getByRole('button', { name: '영구 삭제' }).click();
    await page.waitForURL(u => u.pathname === '/links');
    return { confirmInput: hasInput > 0 };
  }, { soft: true });
});
