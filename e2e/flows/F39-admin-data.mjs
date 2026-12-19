// F39. Admin data: overview → (log is developer-only) → export → recipient /x/ → used up / closed.
// Everything is on an [E2E] test event this flow makes itself; recipients are local mail.
import { flow, launch, context, signIn, api, expect, remember, state, waitMail, mailCount, pause, RUN, BASE } from '../lib.mjs';
import { addr, waitText } from '../lib-a.mjs';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

// One test event per checkout, reused by later runs (its id comes only from the state file).
let EVENT = `[E2E] F39 ${RUN}`;
let HOLDER = addr('F39', 'holder');
const ORG = `[E2E] F39 ${RUN} 운영사무국`;
const ORG2 = `[E2E] F39 ${RUN} 숫자만`;
const RCPT = addr('F39', 'rcpt');
const RCPT2 = addr('F39', 'rcpt2');
const GONE = '이 링크는 열 수 없어요';

/** Closes exports an earlier, interrupted run left open (only ids this flow stored). */
async function closeLeftovers(page) {
  const mine = [state('a')['f39.exportId'], state('a')['f39.export2Id']].filter(Boolean).map(String);
  const rows = (await api(page, 'GET', '/api/admin/data/exports')).body;
  for (const row of rows) {
    if (mine.includes(String(row.id)) && row.status === 'OPEN' && row.recipientName.startsWith('[E2E] F39 '))
      await api(page, 'POST', `/api/admin/data/exports/${row.id}/close`);
  }
}

await flow('F39', '관리자 데이터: 개요 → 로그(개발자 전용) → 내보내기 → /x/ → 닫기', async ({ step, setPage }) => {
  await launch();
  const ownerCtx = await context('owner');
  const owner = await ownerCtx.newPage(); setPage(owner);
  let sid, ticketId, exportId, token, export2, token2;

  await step('setup', '[E2E] 테스트 이벤트 만들기, 입장권 1장 발급(메일 없이), 콘솔 입장 처리 1건', async () => {
    await signIn(owner, 'owner', '/login');
    const kept = state('a');
    if (kept['f39.sessionId'] && kept['f39.event']) {
      const found = (await api(owner, 'GET', '/api/admin/sessions')).body.find(x => x.id === kept['f39.sessionId']);
      if (found && found.name === kept['f39.event'] && found.name.startsWith('[E2E] F39 ')) {
        sid = found.id; EVENT = found.name; ticketId = kept['f39.ticketId']; HOLDER = kept['f39.holder'] || HOLDER;
        await closeLeftovers(owner);
        return { reused: sid };
      }
    }
    const s = await api(owner, 'POST', '/api/admin/sessions', { name: EVENT, venue: '[E2E] 테스트 장소', startsAt: new Date().toISOString() });
    expect(s.status === 201 && s.body.name === EVENT, `create ${s.status} ${JSON.stringify(s.body).slice(0, 200)}`);
    sid = s.body.id; remember('f39.sessionId', sid, 'a'); remember('f39.event', EVENT, 'a'); remember('f39.holder', HOLDER, 'a');
    const t = await api(owner, 'PUT', `/api/admin/sessions/${sid}`, { name: EVENT, venue: '[E2E] 테스트 장소', testEvent: 'true' });
    expect(t.status === 200 && t.body.testEvent === true, `testEvent ${t.status}`);
    const i = await api(owner, 'POST', `/api/admin/sessions/${sid}/tickets`, { email: HOLDER, notify: false });
    expect(i.status === 201, `issue ${i.status} ${JSON.stringify(i.body).slice(0, 200)}`);
    ticketId = i.body.ticketId; remember('f39.ticketId', ticketId, 'a');
    const m = await api(owner, 'POST', `/api/admin/tickets/${ticketId}/movement`, { direction: 'IN', reason: '[E2E] F39 입장 처리' });
    expect(m.status === 200, `movement ${m.status} ${JSON.stringify(m.body).slice(0, 200)}`);
    return { sid, ticketId };
  });

  const orgCtx = await context('org');
  const org = await orgCtx.newPage();
  await step('denied', '(−) canAccounts 없는 계정(org)은 /admin/data "권한이 없어요", API 403 (DATA-01)', async () => {
    setPage(org);
    await signIn(org, 'org', '/links/login');
    await org.goto('/admin/data/logs');
    await org.getByRole('heading', { name: '권한이 없어요' }).waitFor();
    const out = {};
    for (const p of ['/api/admin/data/logs', '/api/admin/data/overview', '/api/admin/data/exports', '/api/admin/data/views']) out[p] = (await api(org, 'GET', p)).status;
    expect(Object.values(out).every(s => s === 403), JSON.stringify(out));
  });
  await orgCtx.close();

  // Since 2311b94 the raw log (로그 살펴보기) is for developers only; the test owner is an
  // owner but not a developer, so the data screen offers 개요 and 내보내기.
  await step('layout', '데이터 화면: 관리 메뉴 탭과 개요/내보내기 전환, 로그 탭은 개발자가 아니라 없다 (DATA-01)', async () => {
    setPage(owner);
    await owner.goto('/admin/data');
    await owner.locator('nav.data-switch a').first().waitFor();
    const tabs = await owner.locator('nav.tabs[aria-label="관리 메뉴"] a').allTextContents();
    expect(tabs.join('|') === '계정|메일 발송|데이터', `tabs ${tabs}`);
    expect((await owner.locator('nav.tabs a.active').textContent()) === '데이터', 'active tab');
    const sw = await owner.locator('nav.data-switch a').allTextContents();
    expect(sw.join('|') === '개요|내보내기', `switch ${sw}`);
    await owner.locator('nav.data-switch a', { hasText: '내보내기' }).click();
    await owner.waitForURL(u => u.pathname === '/admin/data/exports');
    await owner.locator('nav.data-switch a[aria-current=page]', { hasText: '내보내기' }).waitFor({ timeout: 5000 });
    expect(await owner.locator('nav.data-switch a[aria-current=page]').count() === 1, 'more than one current screen');
  });

  await step('overview', '개요: 이 이벤트를 고르면 발급 1, 입장한 사람 1, 퍼널과 시간대 차트 (DATA-02)', async () => {
    await owner.goto('/admin/data');
    await owner.locator('#overview-event').selectOption(String(sid));
    await owner.waitForURL(u => u.searchParams.get('sessionId') === String(sid));
    const kpi = async label => (await owner.locator('section.kpi-grid .kpi', { has: owner.locator(`span:text-is("${label}")`) }).locator('b').textContent()).trim();
    await owner.waitForFunction(() => !document.querySelector('.data-overview.is-loading') && document.querySelector('section.kpi-grid'));
    const got = { issued: await kpi('발급'), admitted: await kpi('입장한 사람') };
    expect(got.issued === '1' && got.admitted === '1', JSON.stringify(got));
    expect(await owner.locator('ol.funnel li').count() >= 3, 'funnel');
    expect(await owner.locator('div.hourly-bars[role=img]').count() === 1, 'hourly chart');
    const ranges = await owner.locator('#overview-range option').allTextContents();
    expect(ranges.some(r => r.startsWith('행사 당일 · ')), `ranges ${ranges}`);
    return got;
  });

  await step('overview-range', '개요: "최근 7일"을 고르면 URL에 range가 남고 퍼널 제목이 바뀐다 (DATA-02)', async () => {
    await owner.locator('#overview-range').selectOption({ label: '최근 7일' });
    await owner.waitForURL(u => u.searchParams.get('range') === '7d' || u.searchParams.has('range'));
    await waitText(owner, '#overview-funnel', /이 기간의 발급 · 등록 · 입장/);
  }, { soft: true });

  await step('logs-dev-only', '(−) 로그 화면 주소를 직접 열면 개발자 전용 안내, 개요에 로그 링크 없음, 로그·저장한 보기 API 403 (DATA-03, DATA-05)', async () => {
    const me = (await api(owner, 'GET', '/api/auth/session')).body.user;
    expect(me?.canAccounts === true && !me?.canDevelop, `canDevelop=${me?.canDevelop}`);
    await owner.goto(`/admin/data/logs?sessionId=${sid}&categories=ADMISSION`);
    await owner.getByText('로그 원본은 개발자 권한이 있는 계정만 볼 수 있어요.', { exact: false }).waitFor({ timeout: 10000 });
    expect(await owner.locator('table.log-table').count() === 0, 'log table shown');
    await owner.goto(`/admin/data?sessionId=${sid}`);
    await owner.waitForFunction(() => !document.querySelector('.data-overview.is-loading') && document.querySelector('section.kpi-grid'));
    expect(await owner.locator('a[href^="/admin/data/logs"]').count() === 0, 'a link into the log on the overview');
    const out = {
      logs: (await api(owner, 'GET', `/api/admin/data/logs?sessionId=${sid}`)).status,
      categories: (await api(owner, 'GET', '/api/admin/data/categories')).status,
      views: (await api(owner, 'GET', '/api/admin/data/views')).status,
      viewSave: (await api(owner, 'POST', '/api/admin/data/views', { name: `[E2E] F39 ${RUN}`, filters: {} })).status,
    };
    expect(Object.values(out).every(x => x === 403), JSON.stringify(out));
    return out;
  });

  await step('to-export', '내보내기 "새로 만들기" → 이 이벤트를 고르고 통계 요약 + 입장 · 퇴장 기록만 담는다 (DATA-06)', async () => {
    await owner.goto('/admin/data/exports');
    await owner.locator('a.data-tool-primary', { hasText: '새로 만들기' }).click();
    await owner.waitForURL(u => u.pathname === '/admin/data/exports/new');
    await owner.locator('div.dataset').first().waitFor();
    if ((await owner.locator('#export-event').inputValue()) !== String(sid)) {
      await Promise.all([
        owner.waitForResponse(res => res.url().includes(`/api/admin/data/datasets?sessionId=${sid}`)),
        owner.locator('#export-event').selectOption(String(sid)),
      ]);
      await owner.waitForFunction(() => document.querySelectorAll('div.dataset').length > 0);
    }
    const want = ['통계 요약', '입장 · 퇴장 기록'];
    const heads = owner.locator('div.dataset label.dataset-head');
    for (let i = 0; i < await heads.count(); i++) {
      const head = heads.nth(i);
      const box = head.locator('input');
      if (await box.isDisabled()) continue;
      await box.setChecked(want.includes((await head.locator('b').textContent()).trim()));
    }
    const checked = await owner.locator('div.dataset label.dataset-head:has(input:checked) b').allTextContents();
    expect(checked.includes('통계 요약') && checked.includes('입장 · 퇴장 기록') && checked.length === 2, `checked ${checked}`);
    expect((await owner.locator('#export-event').inputValue()) === String(sid), 'event');
    expect((await owner.locator('input[name=pii]:checked').getAttribute('value')) === 'RAW', 'default pii');
  });

  await step('export-aggregate-ui', '"숫자만"을 고르면 행 단위 dataset이 꺼지고 안내가 나온다 (DATA-07)', async () => {
    await owner.locator('input[name=pii][value=AGGREGATE]').check();
    const adm = owner.locator('div.dataset', { hasText: '입장 · 퇴장 기록' });
    expect(await adm.locator('label.dataset-head input').isDisabled(), 'not disabled');
    expect(/숫자만 담을 땐 행 단위 기록은 빠져요/.test(await adm.textContent()), 'no hint');
    await owner.locator('input[name=pii][value=MASKED]').check();
    expect(!(await adm.locator('label.dataset-head input').isDisabled()), 'still disabled');
  });

  await step('export-api-bad', '(−) 서버 검증: 숫자만+행 단위, 원본+요청 내용 없음, 기간 2일, 횟수 0, dataset 없음 → 400 (DATA-07)', async () => {
    const base = { sessionId: sid, recipientName: ORG, recipientEmail: RCPT, days: 7, maxDownloads: 3, requireCode: true };
    const cases = {
      aggregateRows: [{ ...base, pii: 'AGGREGATE', datasets: [{ key: 'ADMISSION', columns: ['at'] }] }, /'숫자만'으로는/],
      rawNoNote: [{ ...base, pii: 'RAW', datasets: [{ key: 'SUMMARY', columns: [] }] }, /요청 내용을 적어 주세요/],
      days: [{ ...base, pii: 'AGGREGATE', days: 2, datasets: [{ key: 'SUMMARY', columns: [] }] }, /1, 7, 14, 30일/],
      max: [{ ...base, pii: 'AGGREGATE', maxDownloads: 0, datasets: [{ key: 'SUMMARY', columns: [] }] }, /내려받기 횟수를 확인해 주세요/],
      none: [{ ...base, pii: 'AGGREGATE', datasets: [] }, /하나 이상 골라 주세요/],
      email: [{ ...base, recipientEmail: 'not-an-email', pii: 'AGGREGATE', datasets: [{ key: 'SUMMARY', columns: [] }] }, /이메일/],
    };
    const bad = [];
    for (const [k, [body, re]] of Object.entries(cases)) {
      const r = await api(owner, 'POST', '/api/admin/data/exports', body);
      if (r.status !== 400 || !re.test(r.body.error)) bad.push(`${k}: ${r.status} ${r.body.error}`);
    }
    expect(!bad.length, bad.join('; '));
  });

  await step('export-create', '가린 정보(MASKED)·3회·확인 코드로 내보내기를 만든다 → 목록의 "링크를 만들었어요" (DATA-07, DATA-08)', async () => {
    await owner.fill('#export-org', ORG);
    await owner.fill('#export-mail', RCPT);
    await owner.locator('#export-max').selectOption({ label: '3회' });
    await owner.fill('#export-note', `[E2E] F39 ${RUN} 점검용`);
    await owner.locator('button.export-submit').click();
    await owner.waitForURL(u => u.pathname === '/admin/data/exports' && u.searchParams.has('created'), { timeout: 30000 });
    exportId = new URL(owner.url()).searchParams.get('created');
    remember('f39.exportId', exportId, 'a');
    await waitText(owner, '#export-created', /링크를 만들었어요 · /);
    const url = await owner.locator('#export-created-url').inputValue();
    expect(url.startsWith(`${BASE}/x/`), url.slice(0, 40));
    token = url.split('/x/')[1];
    expect(token.length === 32, 'token length');
    const row = owner.locator('table.export-table tbody tr', { hasText: ORG });
    expect(/가린 정보/.test(await row.textContent()) && /0 \/ 3/.test(await row.textContent()), await row.textContent());
    expect(/열림 · \d+일 남음/.test(await row.locator('span.pill').textContent()), 'pill');
  });

  await step('export-send', '"…로 보내기" → 안내 문구, 받은 메일에 같은 /x/ 링크 (DATA-08)', async () => {
    const before = mailCount();
    await owner.locator('button.export-send').click();
    await waitText(owner, 'p.notice-text', new RegExp(`로 링크를 보냈어요`));
    const m = await waitMail(RCPT, { after: before, subject: /요청하신 데이터가 준비되었어요/ });
    expect(m.subject.includes(`[${EVENT}]`), `subject ${m.subject}`);
    expect(m.links.some(l => l === `${BASE}/x/${token}`), `links ${m.links.length}`);
  });

  // The recipient: no account, a phone, the link from the mail.
  const rCtx = await context('recipient', { mobile: true });
  // What the recipient's browser sends to the client log (the log itself is developer-only).
  const beacons = [];
  // sendBeacon's Blob body is not visible on the request, so the page hands each body over too.
  await rCtx.exposeFunction('__e2eBeacon', body => beacons.push(String(body)));
  await rCtx.addInitScript(() => {
    const send = navigator.sendBeacon?.bind(navigator);
    if (send) navigator.sendBeacon = (url, data) => {
      if (String(url).endsWith('/api/log/client')) (data instanceof Blob ? data.text() : Promise.resolve(String(data ?? ''))).then(t => window.__e2eBeacon(t));
      return send(url, data);
    };
    const get = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (String(input).endsWith('/api/log/client') && init?.body) window.__e2eBeacon(String(init.body));
      return get(input, init);
    };
  });
  const r = await rCtx.newPage();

  await step('x-locked', '받는 사람: 잠긴 화면(받는 곳, 이벤트 이름, 가린 이메일), 로고만 있는 헤더 (DATA-09)', async () => {
    setPage(r);
    await r.goto(`/x/${token}`);
    await r.locator('button.inbox-primary', { hasText: '코드 받기' }).waitFor();
    expect((await r.locator('span.inbox-to').textContent()) === `${ORG} 앞`, 'inbox-to');
    expect((await r.locator('section.inbox h1').innerText()).includes('데이터가 도착했어요') && (await r.locator('section.inbox h1').innerText()).includes(EVENT), 'h1');
    expect(/\*/.test(await r.locator('.inbox-card p').textContent()), 'email not masked');
    expect(!(await r.locator('.inbox-card p').textContent()).includes(RCPT), 'full email shown');
    expect(await r.locator('header.header-plain').count() === 1 && await r.locator('footer.footer').count() === 0, 'chrome');
    const info = await api(r, 'GET', `/api/x/${token}`);
    expect(info.status === 200 && Array.isArray(info.body.files) && info.body.files.length === 0, 'files leak while locked');
    const early = await r.request.get(`/api/x/${token}/zip`);
    expect(early.status() === 403, `zip before code ${early.status()}`);
  });

  let code;
  await step('x-code', '"코드 받기" → 안내 문구, 메일로 6자리 코드 (DATA-09)', async () => {
    const before = mailCount();
    await r.locator('button.inbox-primary', { hasText: '코드 받기' }).click();
    await waitText(r, 'form.inbox-card p[role=status]', /코드를 보냈어요/);
    const m = await waitMail(RCPT, { after: before, subject: /데이터 링크 확인 코드/ });
    code = (m.text.match(/인증번호:\s*(\d{6})/) || [])[1];
    expect(code, 'no code in mail');
  });

  await step('x-resend-429', '(−) 바로 "코드 다시 받기"는 429 문구 (DATA-09)', async () => {
    await r.locator('button.inbox-plain', { hasText: '코드 다시 받기' }).click();
    await waitText(r, 'form.inbox-card p.error-text', /잠시 후에 다시 요청해 주세요/);
  });

  await step('x-wrong', '(−) 틀린 코드는 "인증번호가 일치하지 않아요." (DATA-09)', async () => {
    const wrong = String((Number(code) + 1) % 1000000).padStart(6, '0');
    expect(await r.locator('form.inbox-card button[type=submit]').isDisabled(), 'submit enabled before 6 digits');
    await r.fill('#recipient-code', wrong);
    await r.locator('form.inbox-card button[type=submit]').click();
    await waitText(r, 'form.inbox-card p.error-text', /인증번호가 일치하지 않아요/);
  });

  let files;
  await step('x-open', '맞는 코드 → 파일 목록, "3회 남음", zip 단추 (DATA-09)', async () => {
    await r.fill('#recipient-code', code);
    await r.locator('form.inbox-card button[type=submit]').click();
    await r.locator('ul.inbox-files li').first().waitFor();
    files = await r.locator('ul.inbox-files li b').allTextContents();
    expect(files.includes('입장_퇴장기록.csv') && files.filter(f => f.startsWith('요약_')).length === 4, `files ${files}`);
    expect(/내려받기 3회 남음/.test(await r.locator('.inbox-head p').textContent()), await r.locator('.inbox-head p').textContent());
    expect(await r.locator('a.inbox-primary', { hasText: '모두 받기 (zip)' }).count() === 1, 'zip button');
  });

  await step('x-csv', 'CSV 하나 내려받기: 한글 파일 이름, UTF-8 BOM, 가린 이메일 (DATA-09)', async () => {
    const [dl] = await Promise.all([r.waitForEvent('download'), r.locator('a.inbox-download[aria-label="입장_퇴장기록.csv 내려받기"]').click()]);
    expect(dl.suggestedFilename() === '입장_퇴장기록.csv', dl.suggestedFilename());
    const buf = readFileSync(await dl.path());
    expect(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf, 'no BOM');
    const text = buf.toString('utf8');
    expect(!text.includes(HOLDER), 'holder email not masked in MASKED export');
    return { lines: text.trim().split('\n').length };
  });

  await step('x-zip', 'zip 내려받기: "{이벤트명}_데이터.zip", PK 헤더 → 남은 횟수 1 (DATA-09)', async () => {
    const [dl] = await Promise.all([r.waitForEvent('download'), r.locator('a.inbox-primary', { hasText: '모두 받기 (zip)' }).click()]);
    // The server makes the event name file-safe (ExportService.safe): spaces become underscores.
    expect(dl.suggestedFilename() === `${EVENT.replace(/\s+/g, '_')}_데이터.zip`, dl.suggestedFilename());
    const buf = readFileSync(await dl.path());
    expect(buf[0] === 0x50 && buf[1] === 0x4b, 'not a zip');
    await waitText(r, '.inbox-head p', /내려받기 1회 남음/, 10000);
  });

  await step('x-used-up', '마지막 1회를 쓰면 "이 링크는 열 수 없어요"와 410 문구 (DATA-09)', async () => {
    const [dl] = await Promise.all([r.waitForEvent('download'), r.locator('a.inbox-download').first().click()]);
    await dl.path();
    await r.locator('section.inbox h1', { hasText: GONE }).waitFor({ timeout: 10000 });
    expect(/내려받기 횟수를 모두 썼어요/.test(await r.locator('section.inbox').textContent()), 'used-up text');
    const again = await r.request.get(`/api/x/${token}/zip`);
    expect(again.status() === 410, `zip after used up ${again.status()}`);
  });

  await step('owner-history', 'owner 목록: "횟수 다 씀", 3 / 3, 기록에 열어 봄·코드 보냄·거절·코드 확인·내려받음 (DATA-08)', async () => {
    setPage(owner);
    await owner.goto('/admin/data/exports');
    const row = owner.locator('table.export-table tbody tr', { hasText: ORG }).first();
    await row.waitFor();
    expect((await row.locator('span.pill').textContent()) === '횟수 다 씀', await row.locator('span.pill').textContent());
    expect(/3 \/ 3/.test(await row.textContent()), 'downloads');
    await row.locator(`button[aria-label="${ORG} 내보내기 관리"]`).click();
    const items = await owner.locator('div.row-menu [role=menuitem]').allTextContents();
    expect(items.join('|') === '기록', `menu for used-up export: ${items}`);
    await owner.locator('div.row-menu [role=menuitem]', { hasText: '기록' }).click();
    await owner.locator('tr.export-history ul.access-list li').first().waitFor();
    const log = (await owner.locator('tr.export-history ul.access-list li b').allTextContents()).join('|');
    const want = ['열어 봄', '코드 보냄', '거절', '코드 확인', '내려받음 · 입장_퇴장기록.csv', '내려받음 · '];
    const missing = want.filter(w => !log.includes(w));
    expect(!missing.length, `missing ${missing} in ${log}`);
  });

  await step('export2', '숫자만(AGGREGATE)·확인 코드 없이·횟수 제한 없음 내보내기를 API로 만든다 (DATA-07)', async () => {
    const c = await api(owner, 'POST', '/api/admin/data/exports', { sessionId: sid, pii: 'AGGREGATE', datasets: [{ key: 'SUMMARY', columns: [] }],
      recipientName: ORG2, recipientEmail: RCPT2, days: 1, maxDownloads: null, requireCode: false });
    expect(c.status === 200 || c.status === 201, `${c.status} ${JSON.stringify(c.body).slice(0, 200)}`);
    export2 = c.body.id; token2 = c.body.url.split('/x/')[1];
    remember('f39.export2Id', export2, 'a');
  });

  await step('x2-open', '받는 사람이 코드 없이 바로 요약 파일 4개를 본다 (DATA-09)', async () => {
    setPage(r);
    await r.goto(`/x/${token2}`);
    await r.locator('ul.inbox-files li').first().waitFor();
    expect(await r.locator('ul.inbox-files li').count() === 4, 'file count');
    expect(/내려받기 횟수 제한 없음/.test(await r.locator('.inbox-head p').textContent()), 'unlimited text');
  });

  await step('close', 'owner가 행 메뉴 "닫기" → 확인 → 안내, "닫음 · 파일 지움" (DATA-08)', async () => {
    setPage(owner);
    await owner.goto('/admin/data/exports');
    await owner.locator(`button[aria-label="${ORG2} 내보내기 관리"]`).click();
    await owner.locator('div.row-menu [role=menuitem].row-menu-danger', { hasText: '닫기' }).click();
    const dlg = owner.locator('div.modal[role=alertdialog]');
    expect((await dlg.locator('#confirm-title').textContent()) === '이 링크를 닫을까요?', 'dialog');
    await dlg.locator('button.btn-danger', { hasText: '닫기' }).click();
    await waitText(owner, 'p.notice-text', /보낸 링크를 닫았어요. 파일도 지웠어요/);
    const row = owner.locator('table.export-table tbody tr', { hasText: ORG2 }).first();
    await waitText(owner, `table.export-table tbody tr:has-text("${ORG2}") span.pill`, /닫음 · 파일 지움/);
    expect(!(await row.textContent()).includes('/x/'), 'url still shown');
  });

  await step('x2-closed', '(−) 닫은 링크는 받는 사람에게 404 공통 문구 (DATA-09)', async () => {
    setPage(r);
    await r.reload();
    await r.locator('section.inbox h1', { hasText: GONE }).waitFor();
    expect(/기간이 지났거나 닫혔어요/.test(await r.locator('section.inbox').textContent()), 'text');
    expect((await r.request.get(`/api/x/${token2}`)).status() === 404, 'status');
  });

  await step('x-forged', '(−) 위조 토큰(19자, 65자, 임의 32자)은 모두 같은 404 문구 (DATA-09)', async () => {
    const msgs = new Set(); const st = [];
    for (const t of ['a'.repeat(19), 'b'.repeat(65), randomBytes(24).toString('base64url')]) {
      const res = await r.request.get(`/api/x/${t}`);
      st.push(res.status()); msgs.add((await res.json()).error);
    }
    expect(st.every(s => s === 404) && msgs.size === 1 && [...msgs][0].startsWith('이 링크는 열 수 없어요'), `${st} ${[...msgs]}`);
  });

  await step('tracker', '받는 사람 화면이 클라이언트 로그로 보내는 내용에 /x/ 토큰 원문이 없다 (DATA-10)', async () => {
    setPage(r);
    await pause(1500);
    const leaked = beacons.filter(b => b.includes(token) || b.includes(token2));
    expect(beacons.length > 0, 'no client log beacon from the recipient page');
    expect(beacons.some(b => b.includes('/x/:token')), `no /x/:token view in ${beacons.slice(0, 3)}`);
    expect(!leaked.length, `token in ${leaked.length} beacon(s)`);
    setPage(owner);
    return { beacons: beacons.length };
  });

  await step('mail-tab', '메일 발송 탭: 발송 준비됨, 테스트 메일 → 안내 문구와 받은 메일 (ACC-27)', async () => {
    await owner.goto('/admin?tab=mail');
    expect(/발송 준비됨 · 보내는 주소/.test(await owner.locator('p.section-desc').textContent()), 'not configured');
    const to = addr('F39', 'mailtest');
    const before = mailCount();
    await owner.fill('div.catalog-add input[type=email]', to);
    await owner.press('div.catalog-add input[type=email]', 'Enter');
    await waitText(owner, 'p.notice-text', new RegExp('주소로 테스트 메일을 보냈어요'));
    const m = await waitMail(to, { after: before, subject: /메일 설정 테스트/ });
    expect(m.subject === '[패스링크] 메일 설정 테스트', m.subject);
  });
});
