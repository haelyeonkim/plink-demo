// F27. 모바일 정책(stage = ADVISE)과 인앱 브라우저, 휴대폰이 아닌 인증기
import { flow, launch, expect, context, devices } from '../lib.mjs';
import { admin, ensureEvent, issueApi, holder, claim, pill, addr, watchResp,
} from '../lib-d.mjs';

const F = 'F27';
const KAKAO = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 KAKAOTALK 10.4.5';

await flow(F, '모바일 정책과 인앱 브라우저', async ({ step, setPage }) => {
  await launch();
  const name = `[E2E] ${F} 모바일 정책`;
  let org, sessionId;
  const links = {};
  const ticketView = (page, link) => watchResp(page, r => r.request().method() === 'GET'
    && new URL(r.url()).pathname === `/api${link}`);

  await step('setup', '테스트 이벤트와 입장권 4장(메일 없이) 준비 (TIX-11)', async () => {
    org = await admin('org'); setPage(org.page);
    sessionId = await ensureEvent(org.page, `${F}.event`, name);
    for (const role of ['desktop', 'kakao', 'usb', 'pixel']) {
      const t = await issueApi(org.page, sessionId, { email: addr(F, role) });
      links[role] = new URL(t.url).pathname;
    }
    return { sessionId };
  });

  await step('desktop', '데스크톱 브라우저로 열어도 동작(ADVISE), 응답에 `X-Mobile-Advice: desktop` (TIX-28)', async () => {
    const ctx = await context('desktop'); const page = await ctx.newPage(); setPage(page);
    const res = ticketView(page, links.desktop);
    await page.goto(links.desktop);
    const r = await res;
    expect(r.status() === 200, `status ${r.status()}`);
    const h = r.headers();
    expect(h['x-mobile-advice'] === 'desktop', `x-mobile-advice=${h['x-mobile-advice']}`);
    expect(/Sec-CH-UA-Mobile/i.test(h['accept-ch'] || ''), `accept-ch=${h['accept-ch']}`);
    await page.locator('h3', { hasText: '입장권 등록' }).waitFor({ timeout: 15000 });
    await ctx.close();
  });
  await step('desktop-no-ui', 'ADVISE에서는 데스크톱 화면에 별도 안내가 없음(현재 동작 기록) (TIX-28)', async () => {
    const ctx = await context('desktop2'); const page = await ctx.newPage(); setPage(page);
    await page.goto(links.desktop);
    await page.locator('h3', { hasText: '입장권 등록' }).waitFor({ timeout: 15000 });
    const warn = await page.locator('.warn-text').count();
    expect(warn === 0, `warn-text ${warn}`);
    await ctx.close();
  }, { soft: true });

  await step('pixel-header', '휴대폰(Pixel 7, `Sec-CH-UA-Mobile: ?1`)으로 열면 `X-Mobile-Advice` 없음 (TIX-28)', async () => {
    const h = await holder('pixel'); setPage(h.page);
    await h.ctx.setExtraHTTPHeaders({ 'Sec-CH-UA-Mobile': '?1' });
    const res = ticketView(h.page, links.pixel);
    await h.page.goto(links.pixel);
    const r = await res;
    expect(!r.headers()['x-mobile-advice'], `x-mobile-advice=${r.headers()['x-mobile-advice']}`);
    expect(!r.headers()['x-inapp-browser'], 'x-inapp-browser on Pixel');
    await claim(h.page, links.pixel);
    expect(await pill(h.page) === '장외', 'pill');
    await h.ctx.close();
  });
  await step('pixel-plain', 'Pixel 7 에뮬레이션만(추가 헤더 없음)으로도 휴대폰으로 판정되는지 기록 (TIX-28)', async () => {
    const ctx = await context('pixel-plain', { mobile: true }); const page = await ctx.newPage(); setPage(page);
    const res = ticketView(page, links.pixel);
    await page.goto(links.pixel);
    const r = await res;
    const sent = await r.request().headerValue('sec-ch-ua-mobile');
    await ctx.close();
    expect(!r.headers()['x-mobile-advice'], `x-mobile-advice=${r.headers()['x-mobile-advice']} (sec-ch-ua-mobile sent: ${sent})`);
    return { secChUaMobile: sent };
  }, { soft: true });

  await step('kakao', 'KakaoTalk 인앱 UA로 열면 `X-InApp-Browser` 헤더와 `카카오톡 등 앱 안의 브라우저…` 경고 (−, TIX-28)', async () => {
    const ctx = await context('kakao', { mobile: true }); const page = await ctx.newPage(); setPage(page);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setUserAgentOverride', { userAgent: KAKAO, userAgentMetadata: {
      brands: [{ brand: 'Chromium', version: '120' }], fullVersion: '120.0.0.0', platform: 'Android', platformVersion: '14',
      architecture: '', model: 'Pixel 7', mobile: true } });
    const res = ticketView(page, links.kakao);
    await page.goto(links.kakao);
    const r = await res;
    expect(r.headers()['x-inapp-browser'], `x-inapp-browser missing (${JSON.stringify(r.headers()).slice(0, 200)})`);
    await page.locator('.warn-text', { hasText: '카카오톡 등 앱 안의 브라우저에서는 지문·얼굴 인증을 쓸 수 없어요.' }).waitFor({ timeout: 15000 });
    await page.locator('.warn-text', { hasText: '기본 브라우저로 열기' }).waitFor();
    await ctx.close();
  });

  await step('usb', '휴대폰이 아닌 인증기(transport usb)로 새 등록 → `인증이 취소되었어요…`, 등록되지 않음 (−, TIX-23, TIX-28)', async () => {
    const ctx = await context('usb', { mobile: true }); const page = await ctx.newPage(); setPage(page);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
      protocol: 'ctap2', transport: 'usb', hasResidentKey: true, hasUserVerification: true, isUserVerified: true,
      automaticPresenceSimulation: true } });
    await page.goto(links.usb);
    await page.locator('label.claim-agree input[type=checkbox]').check({ timeout: 15000 });
    const opts = watchResp(page, r => /\/passkey\/options$/.test(new URL(r.url()).pathname));
    await page.getByRole('button', { name: '이 휴대폰으로 받기' }).click();
    const o = await (await opts).json();
    const sel = JSON.stringify(o).match(/"authenticatorAttachment"\s*:\s*"(\w+)"/)?.[1];
    expect(sel === 'platform', `authenticatorAttachment ${sel}`);
    // No platform authenticator: Chrome waits out the ceremony (120 s) and then rejects it.
    const err = page.locator('.error-text[role=alert]');
    await err.waitFor({ timeout: 140000 });
    const text = (await err.textContent()).trim();
    const creds = (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials;
    const view = await page.evaluate(async p => (await fetch(`/api${p}`)).json(), links.usb);
    await ctx.close();
    expect(text === '인증이 취소되었어요. 다시 시도해 주세요.', `error ${text}`);
    expect(creds.length === 0 && view.claimed === false, `creds ${creds.length}, claimed ${view.claimed}`);
  });
});
