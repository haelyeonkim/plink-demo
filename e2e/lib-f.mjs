// Helpers used only by group F flows (coupons, booths, companions, in-venue features).
// Every id used here comes from what the flow itself created and stored with keep();
// nothing picks "the first event" or types an id in.
import { setMoment } from './lib.mjs';
import {
  context, signIn, api, expect, remember, state, mailFor, RUN, mails,
  authenticator, fakeCamera, pause, shot,
} from './lib.mjs';

export const G = 'f';
export { RUN };
/** A run-unique address in the local mailbox for a flow and role. */
export const addr = (flow, role) => mailFor(`${flow.toLowerCase()}-${RUN}-${role}`);
/** The name every thing a flow makes starts with. */
export const title = (flow, what = '') => `[E2E] ${flow} ${RUN}${what ? ' ' + what : ''}`;
export const keep = (flow, key, value) => { remember(`${flow}.${key}`, value, G); return value; };
export const kept = (flow, key) => state(G)[`${flow}.${key}`];

/** 'YYYY-MM-DDTHH:mm' in Seoul time, for a datetime-local input in a Seoul-zoned page. */
export function kstLocal(ms) { return new Date(ms + 9 * 3600e3).toISOString().slice(0, 16); }

// ---------- mail ----------
/**
 * The newest mail to an address sent at or after `since` (ms epoch), by its Date header.
 * Not by position in the mailbox: other runs may truncate the mailbox while we wait.
 */
export async function mailTo(to, { since = 0, subject, timeout = 45000, not = [] } = {}) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const hit = mails().filter(m => m.to.toLowerCase().includes(to.toLowerCase())
      && (!subject || subject.test(m.subject)) && Date.parse(m.date) >= since - 3000
      && !not.includes(m.text)).pop();
    if (hit) return hit;
    await pause(1000);
  }
  throw new Error(`no mail to ${to}${subject ? ' ' + subject : ''} within ${timeout}ms`);
}

// ---------- contexts ----------
/** Records every live-channel frame the page receives, as parsed JSON with a receive time. */
export function recordFrames(page) {
  page._frames = [];
  page.on('websocket', ws => ws.on('framereceived', f => {
    try { page._frames.push({ ...JSON.parse(f.payload), _at: Date.now() }); } catch { /* not JSON */ }
  }));
  return page._frames;
}
/** Waits for a live frame of a type received after `since` (ms epoch); returns it. */
export async function waitFrame(page, type, { since = 0, timeout = 20000, where = () => true } = {}) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const hit = (page._frames || []).find(f => f.type === type && f._at >= since && where(f));
    if (hit) return hit;
    await pause(150);
  }
  throw new Error(`no ${type} frame within ${timeout}ms`);
}

/** The organiser's console in a desktop context, signed in. */
export async function consoleCtx(tag = 'console', who = 'org') {
  const ctx = await context(tag);
  const page = await ctx.newPage();
  recordFrames(page);
  page.on('dialog', d => d.accept().catch(() => {}));
  await signIn(page, who, '/tickets/login');
  return { ctx, page };
}

/** A phone context with its own virtual authenticator (and a fake camera when asked). */
export async function phone(tag, { camera = false, allow = [] } = {}) {
  const ctx = await context(tag, { mobile: true, allow });
  if (camera) await fakeCamera(ctx);
  const page = await ctx.newPage();
  recordFrames(page);
  page.on('dialog', d => d.accept().catch(() => {}));
  const auth = await authenticator(page);
  return { ctx, page, auth };
}

/** A tablet-size terminal context with a fake camera; the face lane starts off. */
export async function tablet(tag, { face = 'off', allow = [] } = {}) {
  const ctx = await context(tag, { allow });
  await fakeCamera(ctx);
  if (face === 'off') await ctx.addInitScript(() => { try { localStorage.setItem('plink.gate.face', 'off'); } catch {} });
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1180, height: 820 });
  recordFrames(page);
  page.on('dialog', d => d.accept().catch(() => {}));
  return { ctx, page };
}

// ---------- events and tickets ----------
/**
 * Makes an event through the create form, then marks it a test event. Its id comes from
 * the create response and is stored at once. Starts in 30 minutes, no door time, no days,
 * so entry is open now and the event never ends.
 */
export async function createTestEvent(page, flow, { venue = 'E2E 홀' } = {}) {
  const name = title(flow);
  await page.goto('/tickets/sessions/new');
  await page.fill('#name', name);
  await page.fill('#venue', venue);
  await setMoment(page, '#startsAt', kstLocal(Date.now() + 30 * 60e3));
  const [res] = await Promise.all([
    page.waitForResponse(r => /\/api\/admin\/sessions$/.test(r.url()) && r.request().method() === 'POST'),
    page.click('button[type=submit]'),
  ]);
  const body = await res.json();
  expect(res.status() === 201 && body.id && body.name === name, `create ${res.status()} ${JSON.stringify(body).slice(0, 200)}`);
  keep(flow, 'sessionId', body.id);
  keep(flow, 'sessionName', name);
  const r = await api(page, 'PUT', `/api/admin/sessions/${body.id}`, { name, venue, testEvent: 'true' });
  expect(r.status === 200 && r.body.testEvent === true, `testEvent ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  return { id: body.id, name };
}

/** Guards against using an id this flow did not make. */
export function own(flow) {
  const id = kept(flow, 'sessionId');
  expect(id, `no session stored for ${flow}`);
  return id;
}

/** Issues a ticket by the console API (mailed). Returns the issue result. */
export async function issue(page, flow, sid, email, extra = {}) {
  expect(sid === own(flow), 'session id is not this flow\'s');
  const r = await api(page, 'POST', `/api/admin/sessions/${sid}/tickets`, { email, notify: true, ...extra });
  expect(r.status === 201, `issue ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  return r.body;
}

/** The ticket link from the issue mail to an address (sent after `after` mails). */
export async function ticketLinkFromMail(email, { since = 0, subject } = {}) {
  const m = await mailTo(email, { since, subject });
  const link = m.links.find(l => /\/tickets\/\d+\/[A-Za-z0-9_-]{16,64}$/.test(l));
  expect(link, `no ticket link in mail "${m.subject}"`);
  return { mail: m, link };
}

/** Opens a ticket link on a phone and claims it with a new passkey. */
export async function claim(page, link) {
  try { await claimInner(page, link); }
  catch (e) { await shot(page, `claim-${page.context()._tag}`); throw e; }
}
async function claimInner(page, link) {
  await page.goto(link);
  await page.locator('label.claim-agree input[type=checkbox]').check();
  await page.getByRole('button', { name: /이 휴대폰으로 받기|내 패스키로 받기/ }).click();
  await page.getByRole('button', { name: '입장하기' }).or(page.getByRole('button', { name: '퇴장하기' }))
    .first().waitFor({ timeout: 25000 });
}

/** A holder: issue → mail → phone → passkey. Returns { ctx, page, auth, ticket, link, email }. */
export async function holder(cpage, flow, sid, role, opts = {}) {
  const email = addr(flow, role);
  const since = Date.now();
  const ticket = await issue(cpage, flow, sid, email, opts.issue);
  keep(flow, `ticket.${role}`, ticket.ticketId);
  const { link } = await ticketLinkFromMail(email, { since });
  const h = await phone(`${flow}-${role}`, { camera: opts.camera, allow: opts.allow });
  await claim(h.page, link);
  return { ...h, ticket, link, email };
}

/** Console 입장/퇴장 처리 for a ticket this flow issued (test events only). */
export async function staffMove(page, flow, ticketId, direction = 'IN') {
  const mine = Object.entries(state(G)).some(([k, v]) => k.startsWith(`${flow}.ticket.`) && v === ticketId);
  expect(mine, 'ticket id is not this flow\'s');
  const r = await api(page, 'POST', `/api/admin/tickets/${ticketId}/movement`,
    { direction, reason: '콘솔 입장 처리 (테스트)' });
  expect(r.status === 200, `movement ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  return r.body;
}

// ---------- gates, booths ----------
/** Registers a terminal in this flow's event. Returns { gateId, setupUrl, setupCode }. */
export async function createGate(page, flow, sid, body) {
  expect(sid === own(flow), 'session id is not this flow\'s');
  const r = await api(page, 'POST', `/api/admin/sessions/${sid}/gates`, body);
  expect(r.status === 201, `gate ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  keep(flow, `gate.${r.body.gateId}`, true);
  return r.body;
}

/** The gate rows of this flow's event. */
export async function gatesOf(page, flow, sid) {
  expect(sid === own(flow), 'session id is not this flow\'s');
  const r = await api(page, 'GET', `/api/admin/sessions/${sid}/gates`);
  expect(r.status === 200, `gates ${r.status}`);
  return r.body;
}

/** Connects a tablet page to a terminal through its setup link and code. */
export async function connect(page, setupUrl, setupCode) {
  await page.goto(setupUrl);
  await page.fill('#setup-code', setupCode);
  await page.getByRole('button', { name: '이 단말 연결하기' }).click();
  await page.waitForURL(u => u.pathname === '/tickets/gate', { timeout: 15000 });
  await page.locator('section.gate-screen').waitFor({ timeout: 15000 });
}

/** Makes a booth through the API. Returns { boothId, gateId }. */
export async function createBooth(page, flow, sid, name, note) {
  expect(sid === own(flow), 'session id is not this flow\'s');
  const r = await api(page, 'POST', `/api/admin/sessions/${sid}/booths`, { name, note });
  expect(r.status === 201, `booth ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  keep(flow, `booth.${r.body.boothId}`, true);
  keep(flow, `gate.${r.body.gateId}`, true);
  return r.body;
}

/**
 * End of a flow: every terminal of this flow's event loses its token; admission gates
 * are deleted, and booths (taking their terminals, coupons and managers) when asked.
 */
export async function cleanup(page, flow, { deleteBooths = true } = {}) {
  const sid = kept(flow, 'sessionId');
  if (!sid) return 'nothing to clean';
  const done = [];
  const gates = await gatesOf(page, flow, sid).catch(() => []);
  for (const g of gates) {
    const r = await api(page, 'POST', `/api/admin/gates/${encodeURIComponent(g.gateId)}/token`);
    done.push(`${g.role === 'BOOTH' ? 'terminal' : 'gate'} token ${r.status}`);
    if (g.role !== 'BOOTH') {
      const d = await api(page, 'DELETE', `/api/admin/gates/${encodeURIComponent(g.gateId)}`);
      done.push(`gate delete ${d.status}`);
    }
  }
  if (deleteBooths) {
    const b = await api(page, 'GET', `/api/admin/sessions/${sid}/booths`);
    for (const booth of (b.body?.booths || b.body || [])) {
      if (!booth?.boothId) continue;
      const d = await api(page, 'DELETE', `/api/admin/booths/${booth.boothId}`);
      done.push(`booth delete ${d.status}`);
    }
  }
  const left = await gatesOf(page, flow, sid).catch(() => []);
  expect(!left.some(g => g.role !== 'BOOTH'), 'an admission gate is left');
  return done.join(', ');
}

// ---------- QR between screens ----------
/** The QR the holder's screen shows right now, as a PNG data URL. */
export async function screenQr(page, label = '입장 QR 코드') {
  const canvas = page.locator(`canvas[aria-label="${label}"]`);
  await canvas.waitFor({ timeout: 15000 });
  await pause(300);
  return canvas.evaluate(el => el.toDataURL('image/png'));
}
/** Shows an image (data URL) to a fakeCamera page's camera. */
export async function showImage(page, dataUrl) { await page.evaluate(u => window.__showQr(u), dataUrl); }
export async function blank(page) { await page.evaluate(() => window.__hideQr()); }

/** The admission terminal's verdict overlay text after a scan. */
export async function verdict(page, timeout = 15000) {
  const v = page.locator('.gate-verdict');
  await v.waitFor({ timeout });
  return ((await v.textContent()) || '').replace(/\s+/g, ' ').trim();
}

/** The booth OTP from the newest code mail to an address. */
export async function otpFromMail(email, since) {
  const m = await mailTo(email, { since, subject: /인증번호/ });
  const code = (m.text.match(/인증번호:\s*(\d{6})/) || [])[1];
  expect(code, 'no code in OTP mail');
  return code;
}

/** Text of a locator, whitespace folded. */
export async function text(locator, timeout = 10000) {
  await locator.first().waitFor({ timeout });
  return ((await locator.first().textContent()) || '').replace(/\s+/g, ' ').trim();
}

/** Waits for a toast/notice containing the text anywhere on the page. */
export async function seen(page, re, timeout = 10000) {
  await page.getByText(re).first().waitFor({ timeout });
  return true;
}

/** Clicks the confirm button of the app's ConfirmDialog (role=alertdialog). */
export async function confirmDialog(page, label) {
  await page.locator('[role=alertdialog]').getByRole('button', { name: label, exact: true }).click();
}

/** A PNG (a QR picture, dark on white) on disk, for upload fields. */
export async function pngFile(name, textIn = 'E2E') {
  const QR = (await import('../frontend/node_modules/qrcode/lib/index.js')).default;
  const { DIR } = await import('./lib.mjs');
  const path = `${DIR.media}${name}.png`;
  await QR.toFile(path, textIn, { width: 600, margin: 4 });
  return path;
}

/**
 * A booth manager invited by the console API for one of this flow's booths and signed in on
 * a phone (mail code, then a new passkey). Returns the phone handle plus link and email.
 */
export async function boothManager(con, flow, booth, role = 'mgr') {
  const email = addr(flow, role);
  expect(kept(flow, `booth.${booth.boothId}`), 'booth is not this flow\'s');
  const r = await api(con, 'POST', `/api/admin/booths/${booth.boothId}/managers`, { email, notify: false, gateId: booth.gateId });
  expect(r.status === 201 && r.body.link, `manager ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  const m = await phone(`${flow}-${role}`);
  await m.page.goto(r.body.link);
  const since = Date.now();
  await m.page.fill('#bm-email', email);
  await m.page.getByRole('button', { name: '인증번호 받기' }).click();
  const code = await otpFromMail(email, since);
  await m.page.fill('#bm-code', code);
  await m.page.getByRole('button', { name: '확인' }).click();
  await m.page.getByRole('button', { name: /이 휴대폰에 패스키 등록하기|내 패스키로 확인하기/ }).click();
  await m.page.locator('.bm-kpis').waitFor({ timeout: 20000 });
  return { ...m, email, link: r.body.link };
}
