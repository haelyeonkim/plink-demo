// Helpers used only by group E flows (gate edge cases). See e2e/README.md.
// Every stage id used here comes from what a flow created itself (API responses kept in
// e2e/.state/e.json); nothing is looked up from lists of existing data.
import { createHmac, randomInt } from 'node:crypto';
import {
  api, expect, mailFor, RUN, waitMail, mailCount, context, authenticator, fakeCamera, showQr, hideQr,
  remember, state, pause, signIn, shot,
} from './lib.mjs';

export const GROUP = 'e';
export const keep = (key, value) => remember(key, value, GROUP);
export const kept = key => state(GROUP)[key];

/** A run-unique local mailbox address for a flow and role. */
export const addr = (flow, role) => mailFor(`${flow.toLowerCase()}-${RUN}-${role}`);
/** A title for stage data this flow makes: always starts with [E2E]. */
export const title = (flow, what = '') => `[E2E] ${flow} ${RUN}${what ? ' ' + what : ''}`;
/** A gate id unique to this run (pattern [A-Za-z0-9_-]{1,32}). */
export const gateIdFor = (flow, what) => `e2e-${flow.toLowerCase()}-${RUN}-${what}`.slice(0, 32);

/** KST wall-clock parts of an instant. */
export function kst(date = new Date()) {
  const t = new Date(date.getTime() + 9 * 3600_000);
  const p = n => String(n).padStart(2, '0');
  return { date: `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}`,
    hhmm: `${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`, hour: t.getUTCHours(), minute: t.getUTCMinutes() };
}
/** The KST date n days from today. */
export const kstDate = (days = 0) => kst(new Date(Date.now() + days * 86400_000)).date;

// ---------- organiser ----------

/** A signed-in organiser page (desktop). */
export async function organiser(who = 'org') {
  const ctx = await context(`admin-${who}`);
  const page = await ctx.newPage();
  await signIn(page, who, '/tickets/login');
  return { ctx, page };
}

/** Calls an admin API and insists on the expected status. */
export async function call(page, method, path, body, ok = [200, 201]) {
  const r = await api(page, method, path, body);
  expect(ok.includes(r.status), `${method} ${path} → ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  return r.body;
}

/**
 * Creates a test event for the flow and remembers its id under `${flow}.${key}`.
 * startsAt/gateOpensAt are Dates; the event is switched to 테스트 이벤트 straight away.
 */
export async function createEvent(page, flow, { key = 'session', what = '', startsAt = new Date(Date.now() - 3600_000),
  gateOpensAt = null, venue = '[E2E] 테스트홀' } = {}) {
  const name = title(flow, what);
  const made = await call(page, 'POST', '/api/admin/sessions', {
    name, venue, startsAt: startsAt.toISOString(), gateOpensAt: gateOpensAt ? gateOpensAt.toISOString() : null });
  expect(made.id && made.name === name, `created event ${JSON.stringify(made).slice(0, 200)}`);
  keep(`${flow}.${key}`, made.id);
  const updated = await call(page, 'PUT', `/api/admin/sessions/${made.id}`, {
    name, venue, startsAt: startsAt.toISOString(), gateOpensAt: gateOpensAt ? gateOpensAt.toISOString() : '',
    testEvent: 'true' });
  expect(updated.testEvent === true, `testEvent not set: ${JSON.stringify(updated).slice(0, 200)}`);
  return { id: made.id, name };
}

/** Issues one ticket by mail and returns { ticketId, url, email, mailLink }. */
export async function issueTicket(page, flow, sessionId, role, extra = {}) {
  const email = addr(flow, role);
  const before = mailCount();
  const issued = await call(page, 'POST', `/api/admin/sessions/${sessionId}/tickets`, { email, notify: true, ...extra });
  keep(`${flow}.ticket.${role}`, issued.ticketId);
  // lib.mjs keeps a space between folded encoded words, so the subject is matched without spaces.
  const mail = await waitMail(email, { after: before, subject: /입\s*장\s*권\s*이\s*발\s*급/ });
  const mailLink = mail.links.find(l => /\/tickets\/\d+\/[A-Za-z0-9_-]{16,64}$/.test(l));
  expect(mailLink, `no ticket link in mail to ${email}`);
  expect(mailLink === issued.url, 'mail link differs from issued url');
  return { ticketId: issued.ticketId, url: mailLink, email };
}

// ---------- holder ----------

/** A holder's phone: its own mobile context and virtual authenticator. */
export async function phone(tag, { geo } = {}) {
  const ctx = await context(tag, { mobile: true });
  if (geo) { await ctx.grantPermissions(['geolocation']); await ctx.setGeolocation(geo); }
  const page = await ctx.newPage();
  const auth = await authenticator(page);
  return { ctx, page, auth };
}

/** Opens the mailed link and registers the ticket with a new passkey on this phone. */
export async function claim(page, url) {
  await page.goto(url);
  await page.locator('label.claim-agree input[type=checkbox]').check({ timeout: 15000 });
  await page.locator('.claim-consent button.btn-primary').click();
  try {
    await page.locator('h2 .pill').filter({ hasText: /장외|장내/ }).waitFor({ timeout: 20000 });
  } catch (e) {
    const shown = await page.locator('.error-text, .warn-text').allTextContents().catch(() => []);
    await shot(page, `claim-${page.context()._tag}-${RUN}`);
    throw new Error(`claim did not finish: ${shown.join(' | ') || 'no message'} (${page.url().replace(/[^/]+$/, '…')})`);
  }
}

/** Presence pill text on the holder page ('장내'/'장외'). */
export async function pill(page) {
  return ((await page.locator('h2 .pill').first().textContent({ timeout: 10000 })) || '').trim();
}

/**
 * Presses 입장하기/퇴장하기 and returns the grant the server answered with (secret
 * included), once the QR canvas is on screen.
 */
export async function openQr(page, dir = 'IN') {
  const label = dir === 'IN' ? '입장하기' : '퇴장하기';
  const [res] = await Promise.all([
    page.waitForResponse(r => /\/present$/.test(r.url()) && r.request().method() === 'POST', { timeout: 20000 }),
    page.getByRole('button', { name: label, exact: true }).click(),
  ]);
  const body = await res.json().catch(() => ({}));
  if (!res.ok()) return { status: res.status(), error: body.error };
  await page.locator('canvas.code-canvas').waitFor({ timeout: 10000 });
  return { ...body, status: res.status(), receivedAt: Date.now() };
}

/** Closes an open QR panel, if any. */
export async function closeQr(page) {
  const b = page.locator('.code-panel button.btn-secondary', { hasText: '닫기' });
  if (await b.count()) await b.click().catch(() => {});
}

/**
 * The QR on the holder's screen as an image, taken just after a rotation so the code
 * still has most of its 13 seconds left when the gate reads it.
 */
export async function holderQrImage(page) {
  await page.waitForFunction(() => {
    const t = document.querySelector('.code-panel p.code-timer')?.textContent || '';
    const m = t.match(/(\d+)초 후 갱신/);
    return m && Number(m[1]) >= 7;
  }, null, { timeout: 15000 });
  return page.locator('canvas.code-canvas').evaluate(c => c.toDataURL('image/png'));
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const nonce12 = () => Array.from({ length: 12 }, () => B32[randomInt(32)]).join('');

/**
 * Mints a code for a grant the way the phone does (FE/ticket/codes.ts). Any part can
 * be overridden to make a broken one: counter, time (epoch seconds), nonce, mac,
 * or shift (seconds added to "now").
 */
export function mint(grant, { counter, time, nonce, mac, shift = 0, prefix } = {}) {
  const nowMs = Date.now() + shift * 1000;
  const elapsed = nowMs - Date.parse(grant.serverTime);
  const c = counter ?? Math.max(1, Math.floor(elapsed / (grant.periodSeconds * 1000)) + 1);
  const t = (time ?? Math.floor(nowMs / 1000)).toString(36).toUpperCase();
  const n = nonce ?? nonce12();
  const m = mac ?? createHmac('sha256', Buffer.from(grant.secret, 'utf8'))
    .update(`${grant.grantId}|${c}|${t}|${n}`).digest('hex').slice(0, 32).toUpperCase();
  return [prefix ?? grant.prefix, grant.grantId, c, t, n, m].join('.');
}

// ---------- gates ----------

/** Registers a gate (API) and remembers its id under `${flow}.gate.${what}`. */
export async function addGate(page, flow, sessionId, what, { direction = 'BIDIRECTIONAL', zone = '메인홀', label } = {}) {
  const gateId = gateIdFor(flow, what);
  const made = await call(page, 'POST', `/api/admin/sessions/${sessionId}/gates`, {
    gateId, label: label ?? `[E2E] ${what}`, zone, direction, role: 'ADMISSION' });
  expect(made.gateId === gateId && made.setupUrl && /^\d{6}$/.test(made.setupCode), `gate ${JSON.stringify(made).slice(0, 120)}`);
  keep(`${flow}.gate.${what}`, gateId);
  return made;
}

/** A tablet context with the fake camera, face lane off. */
export async function tablet(tag, { allow = [] } = {}) {
  const ctx = await context(tag, { allow });
  await fakeCamera(ctx);
  await ctx.addInitScript(() => { try { localStorage.setItem('plink.gate.face', 'off'); } catch {} });
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1180, height: 820 });
  return { ctx, page };
}

/** Enrols a tablet page with a setup link and code, and waits for the scanner. */
export async function connectGate(page, setupUrl, setupCode) {
  await page.goto(setupUrl);
  await page.locator('#setup-code').fill(setupCode);
  await page.getByRole('button', { name: '이 단말 연결하기' }).click();
  await page.waitForURL(u => u.pathname === '/tickets/gate', { timeout: 15000 });
  await page.locator('footer.gate-controls').waitFor({ timeout: 15000 });
  // The camera loop needs the fake stream playing before anything can be read.
  await page.waitForFunction(() => (document.querySelector('.gate-viewport video')?.videoWidth || 0) > 0, null, { timeout: 15000 });
}

const handled = page => page.evaluate(() => {
  const m = (document.querySelector('.gate-result .result-count')?.textContent || '').match(/이 단말 (\d+)건/);
  return m ? Number(m[1]) : 0;
});

/**
 * Shows something to the gate camera and returns the verdict it put up:
 * { headline, detail, ledger }. `what` is a code string or { image: dataUrl }.
 */
export async function scan(gate, what, { timeout = 20000 } = {}) {
  const before = await handled(gate);
  if (typeof what === 'string') await showQr(gate, what);
  else await gate.evaluate(u => window.__showQr(u), what.image);
  try {
    await gate.waitForFunction(n => {
      const m = (document.querySelector('.gate-result .result-count')?.textContent || '').match(/이 단말 (\d+)건/);
      return m && Number(m[1]) > n;
    }, before, { timeout });
  } finally { await hideQr(gate).catch(() => {}); }
  const read = async sel => ((await gate.locator(sel).first().textContent().catch(() => '')) || '').trim();
  return { headline: await read('.gate-result strong'), detail: await read('.gate-result .result-detail'),
    ledger: await read('.gate-result .gate-ledger-line') };
}

/** Waits until a gate that just answered is reading again (verdict hold is ≤ 4.2 s). */
export const settle = () => pause(4600);

/** Scans the holder's current on-screen QR at the gate. */
export async function scanHolder(gate, holder) {
  return scan(gate, { image: await holderQrImage(holder) });
}

/** Deletes the gates this flow remembered. Returns how many were removed. */
export async function removeGates(page, flow) {
  const s = state(GROUP);
  let n = 0;
  for (const [k, gateId] of Object.entries(s)) {
    if (!k.startsWith(`${flow}.gate.`) || !gateId) continue;
    const r = await api(page, 'DELETE', `/api/admin/gates/${encodeURIComponent(gateId)}`);
    if (r.status === 200 || r.status === 404) { n++; keep(k, null); }
  }
  return n;
}

/** Ticket view JSON as the holder's browser sees it. */
export async function holderView(page) {
  const [, , sid, token] = new URL(page.url()).pathname.split('/');
  return page.evaluate(async ({ sid, token }) => (await fetch(`/api/tickets/${sid}/${token}`)).json(), { sid, token });
}

export { pause, expect, api, RUN };
