// F03. The public pages, signed out, at 1440px and on a Pixel 7: redirects, head tags,
// noindex, titles, brand, header/footer, overflow, the walkthrough and old addresses.
import { flow, launch, context, expect, BASE } from '../lib.mjs';
import { randomBytes } from 'node:crypto';

const PAGES = [
  // path, tab title, data-brand, logo alt
  ['/ticketmain', '패스링크 티켓 | 받은 사람만 입장하는 입장권', 'ticket', '패스링크 티켓'],
  ['/linkmain', '패스링크 프라이빗 | 받은 사람만 여는 링크', 'link', '패스링크 프라이빗'],
  ['/linkguide', '가이드 | 패스링크 프라이빗', 'link', '패스링크 프라이빗'],
  ['/ticketguide', '가이드 | 패스링크 티켓', 'ticket', '패스링크 티켓'],
  ['/login', '패스링크', 'site', '패스링크'],
  ['/links/login', '로그인 | 패스링크 프라이빗', 'link', '패스링크 프라이빗'],
  ['/tickets/login', '로그인 | 패스링크 티켓', null, '패스링크 티켓'],
];

/** Console errors and 4xx/5xx responses on one page while fn runs. */
async function watching(page, fn) {
  const seen = [];
  const onConsole = m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) seen.push('console ' + m.text().slice(0, 120)); };
  const onError = e => seen.push('pageerror ' + e.message.slice(0, 120));
  const onResponse = r => { if (r.status() >= 400 && r.url().startsWith(BASE)) seen.push(`${r.status()} ${r.url().replace(BASE, '')}`); };
  page.on('console', onConsole); page.on('pageerror', onError); page.on('response', onResponse);
  try { await fn(); } finally { page.off('console', onConsole); page.off('pageerror', onError); page.off('response', onResponse); }
  return seen;
}

const overflow = page => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

await flow('F03', '공개 페이지 둘러보기(데스크톱과 휴대폰)', async ({ step, setPage }) => {
  await launch();
  const desk = await context('desktop');
  const req = desk.request;

  await step('root-302', '`/`는 302로 /ticketmain, 쿼리는 그대로 (FRONT-01)', async () => {
    const a = await req.get('/', { maxRedirects: 0 });
    const b = await req.get('/?utm=x', { maxRedirects: 0 });
    expect(a.status() === 302 && a.headers().location === '/ticketmain', `${a.status()} ${a.headers().location}`);
    expect(b.status() === 302 && b.headers().location === '/ticketmain?utm=x', `${b.status()} ${b.headers().location}`);
    expect(/no-cache/.test(a.headers()['cache-control'] || ''), 'cache-control');
  });

  await step('og-head', '/ticketmain, /linkmain HTML에 title·description·og 태그 (FRONT-02)', async () => {
    const bad = [];
    for (const [path, title] of PAGES.slice(0, 2)) {
      const html = await (await req.get(path)).text();
      if (!html.includes(`<meta property="og:title" content="${title}" />`)) bad.push(`${path} og:title`);
      if (!html.includes(`<title>${title}</title>`)) bad.push(`${path} title`);
      if (!/<meta property="og:locale" content="ko_KR" \/>/.test(html)) bad.push(`${path} og:locale`);
      if (!/<meta name="description" content="[^"]{20,}" \/>/.test(html)) bad.push(`${path} description`);
    }
    const q = await (await req.get('/linkmain/?a=1')).text();
    if (!q.includes('og:title')) bad.push('/linkmain/?a=1 no og');
    expect(!bad.length, bad.join(', '));
  });

  await step('noindex', 'X-Robots-Tag: 공개 4쪽에는 없고 콘솔·로그인·API·/x/에는 noindex (FRONT-02)', async () => {
    const out = {};
    for (const p of ['/linkmain', '/ticketmain', '/linkguide', '/ticketguide', '/links', '/tickets', '/login', '/admin', '/api/auth/session', '/x/abc'])
      out[p] = (await req.get(p, { maxRedirects: 0 })).headers()['x-robots-tag'] || '';
    const bad = Object.entries(out).filter(([p, v]) => (['/linkmain', '/ticketmain', '/linkguide', '/ticketguide'].includes(p) ? v !== '' : v !== 'noindex'));
    expect(!bad.length, JSON.stringify(Object.fromEntries(bad)));
  });

  for (const [label, mobile] of [['desktop', false], ['mobile', true]]) {
    const ctx = mobile ? await context('mobile', { mobile: true }) : desk;
    const page = await ctx.newPage(); setPage(page);
    const tag = mobile ? 'm' : 'd';

    for (const [path, title, brand, alt] of PAGES) {
      await step(`${tag}-page-${path.slice(1).replace(/\//g, '-')}`, `[${label}] ${path}: 탭 제목, 브랜드, 로고, Footer, 가로 넘침 0, 오류 0 (ACC-10~12)`, async () => {
        const issues = await watching(page, async () => {
          await page.goto(path);
          await page.locator('header.header').waitFor();
          await page.waitForLoadState('networkidle').catch(() => {});
        });
        const got = await page.evaluate(() => ({ title: document.title, brand: document.documentElement.dataset.brand || null,
          alt: document.querySelector('header .logo img')?.getAttribute('alt'),
          footer: document.querySelector('footer.footer p')?.textContent, copy: document.querySelector('footer.footer small')?.textContent }));
        const bad = [];
        if (got.title !== title) bad.push(`title "${got.title}"`);
        if (brand && got.brand !== brand) bad.push(`brand ${got.brand}`);
        if (got.alt !== alt) bad.push(`logo ${got.alt}`);
        const footer = alt === '패스링크 티켓' ? '입장권은 받은 사람의 기기에만 묶여요.' : 'Private by design. Priority by choice.';
        if (got.footer !== footer) bad.push(`footer "${got.footer}"`);
        if (!/© 2026 Passlink/.test(got.copy || '')) bad.push('copyright');
        const over = await overflow(page);
        if (over > 1) bad.push(`overflow ${over}px`);
        if (issues.length) bad.push(...issues);
        expect(!bad.length, bad.join('; '));
      }, { soft: true });
    }

    await step(`${tag}-guest-menu`, `[${label}] 로그인 전 메뉴는 가이드만, "로그인" 링크는 브랜드 로그인으로 (ACC-10)`, async () => {
      await page.goto('/linkmain');
      if (mobile) {
        expect(!(await page.locator('header nav').isVisible()), 'desktop nav visible on mobile');
        const toggle = page.locator('button.menu-toggle');
        expect((await toggle.getAttribute('aria-label')) === '메뉴 열기', 'toggle label');
        await toggle.click();
        await page.locator('#mobile-menu').waitFor();
        expect((await toggle.getAttribute('aria-label')) === '메뉴 닫기' && (await toggle.getAttribute('aria-expanded')) === 'true', 'toggle state');
        const links = await page.locator('#mobile-menu nav a').allTextContents();
        expect(links.join('|') === '가이드', `mobile links ${links}`);
        await page.keyboard.press('Escape');
        await page.locator('#mobile-menu').waitFor({ state: 'detached' });
        expect(await page.evaluate(() => document.activeElement?.classList.contains('menu-toggle')), 'focus not back on toggle');
      } else {
        const links = await page.locator('header nav a').allTextContents();
        expect(links.join('|') === '가이드', `links ${links}`);
        expect((await page.locator('header nav a').getAttribute('href')) === '/linkguide', 'guide href');
      }
      const login = page.locator('header a.login');
      expect((await login.getAttribute('href')) === '/links/login' && (await login.textContent()) === '로그인', 'login link');
    });

    await step(`${tag}-ticketmain`, `[${label}] /ticketmain: 제목, 기능 둘러보기 스크롤, 기능 탭, FAQ (FRONT-03)`, async () => {
      await page.goto('/ticketmain');
      expect((await page.locator('h1').first().innerText()).replace(/\s+/g, ' ') === '입구는 가볍게. 행사는 든든하게.', 'h1');
      await page.locator('button.front-ghost', { hasText: '기능 둘러보기' }).click();
      await page.waitForFunction(() => { const r = document.getElementById('features')?.getBoundingClientRect(); return r && r.top < window.innerHeight && r.bottom > 0; }, null, { timeout: 5000 });
      const tab = page.locator('#features .ft2-tablist button[aria-expanded]').nth(1);
      await tab.click();
      expect((await tab.getAttribute('aria-expanded')) === 'true', 'tab not opened');
      const region = page.locator(`#${(await tab.getAttribute('aria-controls')).replace(/:/g, '\\:')}`);
      expect(await region.getAttribute('role') === 'region', 'no region');
      const faq = page.locator('#faq-title ~ * details, section:has(#faq-title) details');
      const n = await faq.count();
      expect(n === 7, `faq count ${n}`);
      await faq.first().locator('summary').click();
      expect(await faq.first().evaluate(d => d.open), 'faq did not open');
      await faq.first().locator('summary').click();
      expect(!(await faq.first().evaluate(d => d.open)), 'faq did not close');
    }, { soft: true });

    await step(`${tag}-ticketmain-start`, `[${label}] /ticketmain "시작하기" → /tickets/login?next=%2Ftickets (FRONT-07)`, async () => {
      await page.goto('/ticketmain');
      await page.locator('a.front-start').first().click();
      await page.waitForURL(u => u.pathname === '/tickets/login', { timeout: 15000 });
      expect(new URL(page.url()).search === '?next=%2Ftickets', page.url());
      expect((await page.locator('h1').textContent()) === '입장권 운영자 로그인', 'login title');
    });

    await step(`${tag}-linkmain`, `[${label}] /linkmain: 제목, 기능 둘러보기 없음, FAQ 3개, 시작하기 → /links/login (FRONT-04, FRONT-07)`, async () => {
      await page.goto('/linkmain');
      expect((await page.locator('h1').first().innerText()).replace(/\s+/g, ' ') === '보내기는 가볍게. 열기는 받은 사람만.', 'h1');
      expect(await page.locator('button.front-ghost').count() === 0, 'ghost button on linkmain');
      expect(await page.locator('section:has(#faq-title) details').count() === 3, 'faq count');
      await page.locator('a.front-start').first().click();
      await page.waitForURL(u => u.pathname === '/links/login', { timeout: 10000 });
      expect(new URL(page.url()).search === '?next=%2Flinks', page.url());
    });

    await step(`${tag}-home-link`, `[${label}] 로그인 화면 "홈으로 돌아가기": /links/login → /linkmain, /login → /ticketmain (FRONT-07)`, async () => {
      await page.goto('/links/login');
      await page.locator('a.login-home').click();
      await page.waitForURL(u => u.pathname === '/linkmain');
      await page.goto('/login');
      await page.locator('a.login-home').click();
      await page.waitForURL(u => u.pathname === '/ticketmain');
      await page.locator('#login-privacy-title').waitFor({ state: 'detached', timeout: 5000 });
    }, { soft: true });

    for (const tool of ['link', 'ticket']) {
      await step(`${tag}-walk-${tool}`, `[${label}] /${tool}guide Walkthrough 4단계 → 잠김 → 처음부터 다시 (FRONT-05, FRONT-06)`, async () => {
        await page.goto(`/${tool}guide`);
        const h2 = tool === 'link' ? '보호 링크 가이드' : '입장권 가이드';
        await page.getByRole('heading', { name: h2 }).waitFor();
        const walk = page.locator('section.front-walk');
        expect(await walk.locator('button.walk-prev').isDisabled(), 'prev enabled on step 1');
        expect((await walk.locator('.walk-preview small').textContent()) === new URL(BASE).host, 'host in preview');
        for (let i = 0; i < 3; i++) await walk.locator('button.walk-next').click();
        expect(/^4 \/ 4/.test(await walk.locator('.walk-of').textContent()), 'not at step 4');
        expect(await walk.locator('.walk-device.friend').count() === 1, 'no friend device');
        const locked = tool === 'link' ? '열 수 없는 링크예요' : '다른 사람의 입장권이에요';
        expect((await walk.locator('.walk-locked b').textContent()) === locked, 'locked text');
        expect(/처음부터 다시/.test(await walk.locator('button.walk-next').textContent()), 'restart label');
        expect(await walk.locator('ol.walk-steps button.done').count() === 3, 'done steps');
        // The console log is a toggle on phones only; on a desktop it is always open (pointer-events: none).
        if (mobile) {
          await walk.locator('button.walk-console-head').click();
          expect((await walk.locator('button.walk-console-head').getAttribute('aria-expanded')) === 'true', 'console toggle');
        }
        expect(await walk.locator('ol.walk-log li').count() === 3 && await walk.locator('p.walk-owner').isVisible(), 'console log');
        await walk.locator('button.walk-next').click();
        expect(/^1 \/ 4/.test(await walk.locator('.walk-of').textContent()), 'not back at step 1');
        expect((await walk.locator('ol.walk-steps li').first().locator('button').getAttribute('aria-current')) === 'step', 'aria-current');
        const faq = await page.locator('details').count();
        expect(faq === (tool === 'link' ? 6 : 7), `faq ${faq}`);
      }, { soft: true });
    }

    await step(`${tag}-hash`, `[${label}] /ticketmain#guide → /ticketguide, #trust → 해시 없는 주소로 바꾸고 그 섹션으로 스크롤 (FRONT-03)`, async () => {
      await page.goto('/ticketmain#guide');
      await page.waitForURL(u => u.pathname === '/ticketguide', { timeout: 10000 });
      await page.goto('/ticketmain#trust');
      await page.waitForURL(u => u.pathname === '/ticketmain' && !u.hash, { timeout: 10000 });
      await page.waitForFunction(() => { const r = document.getElementById('trust')?.getBoundingClientRect(); return r && r.top < window.innerHeight && r.bottom > 0; }, null, { timeout: 5000 });
    }, { soft: true });

    await step(`${tag}-standalone`, `[${label}] /x/<임의>, /s/<임의>는 로고만 있는 헤더, 메뉴·Footer 없음 (FRONT-08, DATA-09)`, async () => {
      const bad = [];
      for (const p of [`/x/${randomBytes(24).toString('base64url')}`, `/s/e2e${randomBytes(4).toString('hex')}`]) {
        await page.goto(p);
        await page.locator('header.header-plain').waitFor();
        await page.waitForLoadState('networkidle').catch(() => {});
        if (await page.locator('header nav, button.menu-toggle, a.login').count()) bad.push(`${p}: nav`);
        if (await page.locator('footer.footer').count()) bad.push(`${p}: footer`);
        if ((await overflow(page)) > 1) bad.push(`${p}: overflow`);
        if (p.startsWith('/x/') && !(await page.locator('h1', { hasText: '이 링크는 열 수 없어요' }).count())) bad.push('/x gone text');
      }
      expect(!bad.length, bad.join('; '));
    });

    await step(`${tag}-unknown`, `[${label}] (−) 모르는 경로 /no-such-page 는 404 안내를 보여 줘야 한다 (FRONT-09)`, async () => {
      await page.goto('/no-such-page');
      await page.locator('header.header').waitFor();
      const text = (await page.locator('main').innerText()).trim();
      expect(text.length > 0, 'main is empty: no 404 page');
    }, { soft: true });

    await step(`${tag}-privacy`, `[${label}] (−) /privacy 에 개인정보처리방침이 열려야 한다 (FRONT-09)`, async () => {
      await page.goto('/privacy');
      await page.locator('header.header').waitFor();
      expect(await page.getByRole('heading', { name: '개인정보처리방침' }).count() > 0, 'no privacy page (Privacy.tsx has no route)');
    }, { soft: true });

    if (mobile) await ctx.close();
  }

  const page = await desk.newPage(); setPage(page);
  await step('legacy', '옛 주소들이 새 주소로 바뀐다 (로그아웃 상태라 next로 확인) (FRONT-10)', async () => {
    const cases = [
      ['/guide', '/ticketguide', null],
      ['/accounts', '/login', '/admin'],
      ['/links/admin', '/links/login', '/links'],
      ['/links/admin/0', '/links/login', '/links/0'],
      ['/contents', '/links/login', '/links/contents'],
      ['/contents/new', '/links/login', '/links/contents/new'],
      ['/contents/0/edit?from=e2e', '/links/login', '/links/contents/0/edit?from=e2e'],
      ['/content/create', '/links/login', '/links/contents/new'],
      ['/create', '/links/login', '/links/new'],
      ['/manage', '/links/login', '/links'],
      ['/manage/0', '/links/login', '/links/0?tab=issue'],
      ['/stats', '/links/login', '/links'],
      ['/tickets/admin', '/tickets/login', '/tickets'],
    ];
    const bad = [];
    for (const [from, path, next] of cases) {
      await page.goto(from);
      try { await page.waitForURL(u => u.pathname === path, { timeout: 8000 }); }
      catch { bad.push(`${from} → ${page.url().replace(BASE, '')}`); continue; }
      const got = new URL(page.url()).searchParams.get('next');
      if (next !== null && got !== next) bad.push(`${from} → next=${got}`);
    }
    expect(!bad.length, bad.join('; '));
  });
});
