// Helpers for group D (core ticket flows): event, issue, claim, gate, scan.
// Every stage id used here comes from what a group-D flow created and stored with
// remember(key, value, 'd'); nothing is typed in or picked from a list.
import { createHmac, randomInt } from 'node:crypto';
import { setMoment } from './lib.mjs';
import {
  context, signIn, api, authenticator, waitMail, mailCount, mailFor, fakeCamera, pause, expect, remember, state, RUN,
} from './lib.mjs';

export const GROUP = 'd';

/**
 * page.waitForResponse that never becomes an unhandled rejection: when a step fails before
 * awaiting it, the browser closes under it and Node would otherwise crash the whole flow.
 */
export function watchResp(page, pred, opts) {
  const p = page.waitForResponse(pred, opts);
  p.catch(() => {});
  return p;
}
export const S = () => state(GROUP);
export const keep = (key, value) => remember(key, value, GROUP);

/** Mail address for this flow, run and role. */
// Two runs in the same minute share RUN; the tag keeps their addresses apart.
export const TAG = Math.random().toString(36).slice(2, 5);
export const addr = (flow, role) => mailFor(`${flow.toLowerCase()}-${RUN}-${role}${TAG}`);
/**
 * lib.mjs decodes each RFC 2047 word on its own and keeps the folding space between them,
 * so a Korean subject comes back with stray spaces. Compare subjects without whitespace.
 */
export const flat = s => String(s ?? '').replace(/\s+/g, '');
export const TICKET_LINK = /https:\/\/[^\s/]+\/tickets\/(\d+)\/([A-Za-z0-9_-]{16,64})/;

/** "YYYY-MM-DDTHH:mm" in Seoul time, minutes from now, for a datetime-local input. */
export function kstLocal(minutesFromNow = 0) {
  const d = new Date(Date.now() + minutesFromNow * 60000 + 9 * 3600000);
  return d.toISOString().slice(0, 16);
}

/** A signed-in admin context (desktop). */
export async function admin(who = 'org', tag = who) {
  const ctx = await context(tag);
  const page = await ctx.newPage();
  await signIn(page, who, '/tickets/login');
  return { ctx, page };
}

/** The KPI number under a label on the console. */
export async function kpi(page, label) {
  const box = page.locator('.kpi', { has: page.locator('.kpi-label', { hasText: new RegExp(`^${label}$`) }) }).first();
  return (await box.locator('.kpi-num').textContent({ timeout: 10000 })).trim();
}

/** Watches console/holder WebSocket frames; returns the list of message types seen. */
export function wsTypes(page) {
  const seen = [];
  page.on('websocket', ws => ws.on('framereceived', f => {
    try { const t = JSON.parse(f.payload)?.type; if (t) seen.push(t); } catch { /* not JSON */ }
  }));
  return seen;
}

// ---------- event ----------
/**
 * Creates an event through the form, turns on 테스트 이벤트 in its settings and returns its id.
 * The id comes from the create response, never from the event list.
 */
export async function createEvent(page, name, { venue = '[E2E] 테스트홀', startsIn = 60 } = {}) {
  await page.goto('/tickets/sessions/new');
  await page.fill('#name', name);
  await page.fill('#venue', venue);
  await setMoment(page, '#startsAt', kstLocal(startsIn));
  const created = watchResp(page, r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/admin/sessions');
  await page.click('button[type=submit]:has-text("이벤트 만들기")');
  const res = await created;
  expect(res.status() === 201, `create ${res.status()}`);
  const body = await res.json();
  expect(body.id && body.name === name, `create body ${JSON.stringify(body).slice(0, 200)}`);
  await page.waitForURL(u => u.pathname === '/tickets');
  return body.id;
}

/** Opens an event's settings and saves 테스트 이벤트 on, with optional policy changes in the same save. */
export async function makeTestEvent(page, id, { reentryMode, reentryMax } = {}) {
  await page.goto(`/tickets/admin/${id}?tab=settings&sec=event`);
  const box = page.locator('#settings-details input[name=testEvent]');
  await box.waitFor();
  if (!(await box.isChecked())) await box.check();
  if (reentryMode) await page.selectOption('#policy-mode', reentryMode);
  if (reentryMax !== undefined) await page.fill('#policy-max', String(reentryMax));
  const saved = watchResp(page, r => r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/admin/sessions/${id}`);
  const policy = reentryMode || reentryMax !== undefined
    ? watchResp(page, r => r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/admin/sessions/${id}/policy`)
    : null;
  await page.click('.save-bar button:has-text("변경 사항 저장")');
  const dialog = page.locator('[role=alertdialog]', { hasText: '테스트 이벤트로 바꿀까요?' });
  if (await dialog.isVisible({ timeout: 5000 }).catch(() => false)) await dialog.locator('button:has-text("테스트 이벤트로 저장")').click();
  const res = await saved;
  expect(res.ok(), `save details ${res.status()}`);
  const body = await res.json();
  expect(body.testEvent === true, 'testEvent not on');
  if (policy) { const p = await policy; expect(p.ok(), `save policy ${p.status()}`); return { ...body, ...(await p.json()) }; }
  return body;
}

/** The flow's own event, made once and reused on reruns (only if a group-D flow made it). */
export async function ensureEvent(page, key, name, opts = {}) {
  const known = S()[key];
  if (known) {
    const r = await api(page, 'GET', `/api/admin/sessions`);
    const mine = Array.isArray(r.body) && r.body.find(s => s.id === known && s.name.startsWith('[E2E]'));
    if (mine) return known;
  }
  const id = await createEvent(page, name, opts);
  keep(key, id);
  await makeTestEvent(page, id, opts);
  return id;
}

// ---------- issue ----------
/** Issues one ticket through the console form (mail on) and returns { ticketId, ticketRef, url } from the response. */
export async function issueOne(page, sessionId, email, { price, fields = {} } = {}) {
  await page.goto(`/tickets/admin/${sessionId}?tab=issue`);
  await page.fill('#ticket-to', email);
  for (const [label, value] of Object.entries(fields)) {
    const el = page.locator(`[name="field:${label}"]`);
    if (await el.evaluate(e => e.tagName) === 'SELECT') await el.selectOption(value); else await el.fill(value);
  }
  if (price !== undefined) await page.fill('#ticket-price', String(price));
  const issued = watchResp(page, r => r.request().method() === 'POST'
    && new URL(r.url()).pathname === `/api/admin/sessions/${sessionId}/tickets`);
  await page.click('#issue-panel-single button[type=submit]');
  const res = await issued;
  const body = await res.json().catch(() => ({}));
  expect(res.status() === 201, `issue ${res.status()} ${JSON.stringify(body).slice(0, 200)}`);
  await page.locator('#issue-done-title').waitFor({ timeout: 10000 });
  return body;
}

/** Waits for the ticket mail to an address and returns { mail, link, sessionId, token }. */
export async function ticketMail(to, { after = 0, subject } = {}) {
  const mail = await waitMail(to, { after, subject, timeout: 45000 });
  const link = mail.links.find(l => TICKET_LINK.test(l));
  expect(link, `no ticket link in mail "${mail.subject}"`);
  const [, sid, token] = link.match(TICKET_LINK);
  return { mail, link: new URL(link).pathname, sessionId: sid, token };
}

// ---------- holder ----------
/** A holder phone: its own Pixel context, page and virtual platform authenticator. */
export async function holder(tag, opts = {}) {
  const ctx = await context(tag, { mobile: true, ...opts });
  const page = await ctx.newPage();
  const auth = await authenticator(page);
  return { ctx, page, auth };
}

/** Opens the ticket link, ticks the consent and claims with a new passkey. */
export async function claim(page, link) {
  await page.goto(link);
  await page.locator('label.claim-agree input[type=checkbox]').check({ timeout: 15000 });
  // An address that already has a passkey is offered "내 패스키로 받기" first; a new phone makes a new one.
  const fresh = page.getByRole('button', { name: '이 휴대폰으로 받기' });
  if (await fresh.isVisible().catch(() => false)) await fresh.click();
  else await page.getByRole('button', { name: '처음이에요 · 새로 만들기' }).click();
  await page.locator('.notice-text', { hasText: '입장권을 등록했어요.' }).waitFor({ timeout: 20000 });
  await page.locator('h2 .pill', { hasText: /장외|장내/ }).waitFor({ timeout: 10000 });
}

/** The holder's presence pill text. */
export async function pill(page) { return (await page.locator('h2 .pill').textContent({ timeout: 10000 })).trim(); }

/**
 * Opens the entry/exit QR on the holder page (the real button) and returns the image the
 * phone draws, as a data URL, plus the grant from /present.
 */
export async function openCode(page, button = /입장하기|퇴장하기/) {
  const presented = watchResp(page, r => r.request().method() === 'POST' && /\/present$/.test(new URL(r.url()).pathname), { timeout: 20000 });
  await page.getByRole('button', { name: button }).click();
  const res = await presented;
  const t0 = Date.now();
  const grant = await res.json();
  expect(res.ok(), `present ${res.status()} ${JSON.stringify(grant).slice(0, 200)}`);
  grant._skew = Date.parse(grant.serverTime) - t0;
  const canvas = page.locator('canvas.code-canvas');
  await canvas.waitFor({ timeout: 10000 });
  await pause(400);
  const image = await canvas.evaluate(c => c.toDataURL('image/png'));
  return { grant, image };
}

/** The holder's current code image again (the code rotates every 10 s). */
export async function codeImage(page) {
  return page.locator('canvas.code-canvas').evaluate(c => c.toDataURL('image/png'));
}

/** Asks for a grant straight from the API on the holder page (no UI), e.g. an entry code while inside. */
export async function presentApi(page, sessionId, token, direction) {
  const t0 = Date.now();
  const r = await api(page, 'POST', `/api/tickets/${sessionId}/${token}/present`, { direction });
  if (r.status !== 200) return { status: r.status, error: r.body?.error };
  return { status: 200, grant: { ...r.body, _skew: Date.parse(r.body.serverTime) - t0 } };
}

const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
/** Signs a code from a grant the way the phone does (ticket/codes.ts). Overrides make broken codes. */
export function mint(grant, { counter, seconds, mac } = {}) {
  const now = Date.now() + (grant._skew || 0);
  const elapsed = now - Date.parse(grant.serverTime);
  const ctr = counter ?? Math.max(1, Math.floor(elapsed / (grant.periodSeconds * 1000)) + 1);
  const time = (seconds ?? Math.floor(now / 1000)).toString(36).toUpperCase();
  const nonce = Array.from({ length: 12 }, () => ALNUM[randomInt(ALNUM.length)]).join('');
  const sig = mac ?? createHmac('sha256', grant.secret).update(`${grant.grantId}|${ctr}|${time}|${nonce}`).digest('hex').slice(0, 32).toUpperCase();
  return [grant.prefix, grant.grantId, ctr, time, nonce, sig].join('.');
}

// ---------- gate ----------
/** Adds a gate on the console's gate tab and returns { gateId, setupUrl, setupCode }. */
export async function addGate(page, sessionId, { label, zone = 'E2E홀', direction = 'BIDIRECTIONAL' } = {}) {
  await page.goto(`/tickets/admin/${sessionId}?tab=gates`);
  const form = page.locator('form', { has: page.locator('#gate-new-zone') });
  const add = page.locator('details.add-card');
  await add.waitFor();
  await pause(800); // the gates load after the card; it opens by itself when there are none
  if (!(await add.evaluate(d => d.open))) await add.locator('summary').click();
  if (label) await page.fill('#gate-new-label', label);
  await page.fill('#gate-new-zone', zone);
  await page.selectOption('#gate-new-direction', direction);
  const made = watchResp(page, r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/admin/sessions/${sessionId}/gates`);
  await form.locator('button[type=submit]').click();
  const res = await made;
  const body = await res.json();
  expect(res.ok() && body.gateId && body.setupUrl && /^\d{6}$/.test(body.setupCode), `gate ${res.status()}`);
  await page.locator('article.gate-card', { hasText: label || body.gateId }).waitFor({ timeout: 10000 });
  return body;
}

/** A gate tablet: its own context with the fake camera, the face lane off and a tablet viewport. */
export async function gateTablet(tag = 'gate', { allow = [] } = {}) {
  const ctx = await context(tag, { allow });
  await fakeCamera(ctx);
  await ctx.addInitScript(() => { try { localStorage.setItem('plink.gate.face', 'off'); } catch { /* */ } });
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1180, height: 820 });
  return { ctx, page };
}

/** Connects the tablet with the setup link and code; ends on /tickets/gate reading. */
export async function connectGate(page, setupUrl, code) {
  await page.goto(new URL(setupUrl).pathname);
  await page.fill('#setup-code', code);
  await page.click('button:has-text("이 단말 연결하기")');
  await page.waitForURL(u => u.pathname === '/tickets/gate', { timeout: 15000 });
  await page.locator('.gate-live', { hasText: '읽는 중' }).waitFor({ timeout: 15000 });
}

let lastScan = 0;
/**
 * Shows a QR (a data URL image, or code text) to the gate camera and returns the server
 * answer and the verdict on screen: { status, body, headline, detail }.
 */
export async function scan(gatePage, what, { timeout = 15000 } = {}) {
  // The scanner rests after a verdict (3.5-4.2 s) and ignores the same text for 3 s.
  const wait = lastScan + 4800 - Date.now();
  await gatePage.evaluate(() => window.__hideQr());
  if (wait > 0) await pause(wait);
  const answered = watchResp(gatePage, r => r.request().method() === 'POST'
    && /\/api\/gates\/[^/]+\/scan$/.test(new URL(r.url()).pathname), { timeout });
  if (what.startsWith('data:')) await gatePage.evaluate(u => window.__showQr(u), what);
  else {
    const QR = (await import('../frontend/node_modules/qrcode/lib/index.js')).default;
    const url = await QR.toDataURL(what, { width: 480, margin: 4 });
    await gatePage.evaluate(u => window.__showQr(u), url);
  }
  let res;
  try { res = await answered; } finally { await gatePage.evaluate(() => window.__hideQr()); lastScan = Date.now(); }
  const body = await res.json().catch(() => ({}));
  const verdict = gatePage.locator('.gate-verdict');
  await verdict.waitFor({ timeout: 5000 }).catch(() => {});
  const headline = (await verdict.locator('.verdict-headline').textContent().catch(() => ''))?.trim();
  const detail = (await verdict.locator('.verdict-detail').textContent().catch(() => ''))?.trim();
  return { status: res.status(), body, headline, detail };
}

/** Revokes a gate's token and deletes it, through the API (cleanup that must not depend on the UI). */
export async function dropGate(page, gateId) {
  const a = await api(page, 'POST', `/api/admin/gates/${encodeURIComponent(gateId)}/token`);
  const b = await api(page, 'DELETE', `/api/admin/gates/${encodeURIComponent(gateId)}`);
  return [a.status, b.status];
}

/** Deletes an event through the API (only for events a group-D flow created and stored). */
export async function dropEvent(page, sessionId) {
  return (await api(page, 'DELETE', `/api/admin/sessions/${sessionId}?force=true`)).status;
}

export { mailCount };

/** Opens one of the flow's own tickets in the console list (searched by its ref) and returns the detail panel. */
export async function openDetail(page, sessionId, ref) {
  await page.goto(`/tickets/admin/${sessionId}?tab=tickets`);
  await page.fill('input[type=search][placeholder="참조·좌석·등급·이메일·휴대폰으로 찾기"]', ref);
  const button = page.locator('button.ticket-ref', { hasText: ref });
  await button.waitFor({ timeout: 10000 });
  await button.click();
  const detail = page.locator('aside.ticket-detail');
  await detail.waitFor({ timeout: 10000 });
  return detail;
}

/** Issues without mail through the API on the flow's own event; returns the response body (url included). */
export async function issueApi(page, sessionId, body) {
  const r = await api(page, 'POST', `/api/admin/sessions/${sessionId}/tickets`, { notify: false, ...body });
  expect(r.status === 201, `issue ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  return r.body;
}

/** Adds one value to a catalogue (등급/좌석/추가 항목) on the settings › 발급 항목 section and waits for the save. */
export async function addCatalogValue(page, placeholder, value) {
  const input = page.getByPlaceholder(placeholder);
  const saved = watchResp(page, r => ['POST', 'PUT'].includes(r.request().method()) && /\/fields/.test(new URL(r.url()).pathname));
  await input.fill(value);
  await input.press('Enter');
  const r = await saved;
  expect(r.ok(), `field save ${r.status()}`);
}
