// Shared helpers for the stage browser tests. See e2e/README.md.
import { chromium, devices } from '../frontend/node_modules/playwright/index.mjs';
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { setTimeout as pause } from 'node:timers/promises';
export { pause, devices };

export const BASE = process.env.E2E_BASE || 'https://passlink-stage.ddak.app';
const here = new URL('.', import.meta.url).pathname;
export const DIR = { state: here + '.state/', shots: here + '.shots/', media: here + '.media/', results: here + 'results/' };
for (const d of Object.values(DIR)) mkdirSync(d, { recursive: true });
export const MAILBOX = '/var/mail/taijun';
export const BACKEND_LOG = here + '../.stage/logs/backend.log';

/** Test accounts (e2e/tools/E2eAccounts.java). Passwords are read here and never printed. */
export function account(name) {
  return { email: `taijun+e2e-${name}@localhost.localdomain`,
    password: readFileSync(`${homedir()}/.config/passlink/e2e-${name}.pass`, 'utf8').trim() };
}
/** A mail address that lands in the local mailbox; tag makes it unique. */
export const mailFor = tag => `taijun+${tag}@localhost.localdomain`;
/** A run-unique suffix, so repeated runs never collide. */
// Month-day-hour-minute-second plus two random letters: two runs in the same minute must not share addresses.
export const RUN = process.env.E2E_RUN || new Date().toISOString().slice(5, 19).replace(/[-T:]/g, '') + Math.random().toString(36).slice(2, 4);

// ---------- shared state between flows (ids, tokens) ----------
// One file per group (e2e/.state/<group>.json), so groups running at the same time never
// overwrite each other. Ids of stage data must come from here, never be typed in.
export function state(group = 'state') {
  const f = `${DIR.state}${group}.json`;
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {};
}
export function remember(key, value, group = 'state') {
  const s = state(group); s[key] = value; writeFileSync(`${DIR.state}${group}.json`, JSON.stringify(s, null, 2));
}

// ---------- browser ----------
let browser;
export async function launch({ video } = {}) {
  const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--lang=ko-KR'];
  if (video) args.push(`--use-file-for-fake-video-capture=${video}`);
  browser = await chromium.launch({ headless: process.env.E2E_HEADLESS === '1', args });
  return browser;
}
export async function closeBrowser() { await browser?.close(); browser = undefined; }

/** A context that records console errors, page errors and 4xx/5xx responses into problems. */
export async function context(tag, { mobile = false, allow = [], video } = {}) {
  const b = video ? await chromium.launch({ headless: process.env.E2E_HEADLESS === '1', args: ['--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`, '--lang=ko-KR'] }) : browser;
  const opts = mobile ? { ...devices['Pixel 7'], locale: 'ko-KR', timezoneId: 'Asia/Seoul' }
    : { viewport: { width: 1440, height: 900 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul' };
  const ctx = await b.newContext({ baseURL: BASE, acceptDownloads: true, permissions: ['camera', 'clipboard-read', 'clipboard-write'], ...opts });
  ctx._tag = tag; ctx._own = video ? b : null;
  ctx.on('page', p => watch(p, tag, allow));
  return ctx;
}
export async function closeContext(ctx) { await ctx.close(); await ctx._own?.close(); }

export const problems = [];
export function watch(page, tag, allow = []) {
  const ok = s => allow.some(a => a.test(s));
  page.on('pageerror', e => { if (!ok(e.message)) problems.push(`[${tag}] pageerror ${e.message.slice(0, 200)}`); });
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/Failed to load resource/.test(t) || ok(t)) return;
    problems.push(`[${tag}] console.error ${t.slice(0, 200)}`);
  });
  page.on('response', r => {
    if (r.status() < 500) return;  // 4xx are often the point of a test; flows assert those themselves
    const s = `${r.status()} ${r.request().method()} ${r.url().replace(BASE, '')}`;
    if (!ok(s)) problems.push(`[${tag}] HTTP ${s}`);
  });
}

export async function shot(page, name) {
  const path = `${DIR.shots}${name}.png`;
  await page.screenshot({ path, fullPage: true }).catch(() => {});
  return path;
}

/** Signs in through the admin form. */
export async function signIn(page, who = 'org', path = '/links/login') {
  const { email, password } = account(who);
  await page.goto(path);
  await page.fill('#login-email', email);
  await page.fill('#login-password', password);
  await page.click('button[type=submit]');
  await page.waitForURL(u => !/\/login/.test(u.pathname), { timeout: 15000 });
}

/** A CDP virtual authenticator on this page; passkeys made on it stay with it. */
export async function authenticator(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true,
    automaticPresenceSimulation: true } });
  return { cdp, authenticatorId,
    credentials: async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials,
    remove: () => cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId }) };
}

/** Calls the API with the page's cookies and CSRF token. */
export async function api(page, method, path, body) {
  return page.evaluate(async ({ method, path, body }) => {
    const s = await (await fetch('/api/auth/session')).json();
    const headers = { 'Content-Type': 'application/json' };
    if (s.csrfHeader) headers[s.csrfHeader] = s.csrfToken;
    const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json };
  }, { method, path, body });
}

// ---------- mail ----------
function decodeQP(s) {
  const bytes = [];
  const t = s.replace(/=\r?\n/g, '');
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '=' && /^[0-9A-F]{2}$/i.test(t.slice(i + 1, i + 3))) { bytes.push(parseInt(t.slice(i + 1, i + 3), 16)); i += 2; }
    else bytes.push(...Buffer.from(t[i]));
  }
  return Buffer.from(bytes).toString('utf8');
}
function decodeHeader(v) {
  // RFC 2047: whitespace between adjacent encoded-words is not part of the text.
  return v.replace(/\?=\s+=\?/g, '?==?').replace(/=\?utf-8\?([BQ])\?([^?]*)\?=/gi, (_, enc, text) => enc.toUpperCase() === 'B'
    ? Buffer.from(text, 'base64').toString('utf8') : decodeQP(text.replace(/_/g, ' ')));
}
/** Decoded text of every body part in a raw message. */
function bodies(raw) {
  const out = [];
  const parts = raw.split(/\r?\n--[^\r\n]+\r?\n/);
  for (const part of parts) {
    const split = part.search(/\r?\n\r?\n/);
    if (split < 0) continue;
    const head = part.slice(0, split), body = part.slice(split).trim();
    if (/content-transfer-encoding:\s*base64/i.test(head)) out.push(Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8'));
    else if (/content-transfer-encoding:\s*quoted-printable/i.test(head)) out.push(decodeQP(body));
    else out.push(body);
  }
  return out.join('\n');
}
/** Messages in the local mailbox, newest last: { to, subject, text, links }. */
export function mails() {
  if (!existsSync(MAILBOX)) return [];
  const all = readFileSync(MAILBOX, 'utf8').split(/\n(?=From [^\n]+\d{4}\n)/);
  return all.filter(m => m.trim()).map(raw => {
    const headEnd = raw.search(/\r?\n\r?\n/);
    const head = raw.slice(0, headEnd).replace(/\r?\n[ \t]+/g, ' ');
    const get = name => decodeHeader((head.match(new RegExp(`^${name}:\\s*(.*)$`, 'mi')) || [])[1] || '');
    const text = bodies(raw);
    const links = [...new Set((text.match(/https?:\/\/[^\s"'<>)]+/g) || []).map(u => u.replace(/&amp;/g, '&')))];
    return { id: get('Message-ID') || head.slice(0, 120), to: get('To'), subject: get('Subject'), date: get('Date'), text, links };
  });
}
// The mailbox can shrink while a flow waits (something outside the tests has emptied it),
// so a position is not a safe "after". mailCount() returns the count as before, and also
// remembers which messages existed then; waitMail({ after }) skips exactly those.
const seenAt = new Map();
export function mailCount() {
  const all = mails();
  seenAt.set(all.length, new Set(all.map(m => m.id)));
  return all.length;
}
/** Waits for a mail to the address (after skip earlier ones) and returns it. */
export async function waitMail(to, { after = 0, timeout = 30000, subject } = {}) {
  const end = Date.now() + timeout;
  const seen = seenAt.get(after);
  while (Date.now() < end) {
    const all = mails();
    const fresh = seen ? all.filter(m => !seen.has(m.id)) : all.slice(all.length >= after ? after : 0);
    const hit = fresh.filter(m => m.to.toLowerCase().includes(to.toLowerCase()) && (!subject || subject.test(m.subject))).pop();
    if (hit) return hit;
    await pause(1000);
  }
  throw new Error(`no mail to ${to} within ${timeout}ms`);
}

// ---------- backend log ----------
export function logOffset() { return existsSync(BACKEND_LOG) ? statSync(BACKEND_LOG).size : 0; }
export function logErrorsSince(offset) {
  const buf = readFileSync(BACKEND_LOG).subarray(offset).toString();
  return buf.split('\n').filter(l => / ERROR /.test(l)).map(l => l.slice(0, 300));
}

// ---------- fake camera ----------
/**
 * Replaces getUserMedia in every page of the context with a canvas stream, so a test can
 * show any QR at any moment with showQr(page, text). The scanner's own jsQR path still runs.
 */
export async function fakeCamera(ctx) {
  await ctx.addInitScript(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 640; canvas.height = 480;
    const g = canvas.getContext('2d');
    const blank = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, 640, 480); };
    blank();
    let img = null;
    setInterval(() => { blank(); if (img) g.drawImage(img, 80, 0, 480, 480); }, 50);
    window.__showQr = url => new Promise(res => { const i = new Image(); i.onload = () => { img = i; res(true); }; i.src = url; });
    window.__hideQr = () => { img = null; };
    const fake = async () => canvas.captureStream(30);
    if (navigator.mediaDevices) {
      navigator.mediaDevices.getUserMedia = fake;
      navigator.mediaDevices.enumerateDevices = async () => [{ kind: 'videoinput', deviceId: 'fake', label: 'fake', groupId: 'f' }];
    }
  });
}
/** Shows a QR code for the text on a fakeCamera page (dark modules on white). */
export async function showQr(page, text) {
  const QR = (await import('../frontend/node_modules/qrcode/lib/index.js')).default;
  const url = await QR.toDataURL(text, { width: 480, margin: 4 });
  await page.evaluate(u => window.__showQr(u), url);
}
export async function hideQr(page) { await page.evaluate(() => window.__hideQr()); }

/** A y4m clip showing a QR code for the text, for Chrome's fake camera. */
export async function qrClip(name, text) {
  const QR = (await import('../frontend/node_modules/qrcode/lib/index.js')).default;
  const png = `${DIR.media}${name}.png`, y4m = `${DIR.media}${name}.y4m`;
  await QR.toFile(png, text, { width: 480, margin: 4 });
  const { execFileSync } = await import('node:child_process');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-loop', '1', '-i', png, '-vf', 'pad=640:480:(ow-iw)/2:(oh-ih)/2:white,format=yuv420p',
    '-t', '3', '-r', '10', y4m]);
  return y4m;
}

// ---------- steps and results ----------
/**
 * Runs a flow: each step(id, title, fn) is timed and recorded; a failing step is
 * screenshotted and, unless soft, stops the flow. Results go to e2e/results/<flow>.json.
 */
export async function flow(id, title, body) {
  const result = { id, title, run: RUN, base: BASE, started: new Date().toISOString(), steps: [], problems: [] };
  const offset = logOffset();
  let current;
  const step = async (sid, what, fn, { soft = false } = {}) => {
    const s = { id: sid, title: what, status: 'pass', ms: 0 };
    const t0 = Date.now();
    try { s.note = (await fn()) ?? undefined; }
    catch (e) {
      s.status = 'fail'; s.error = String(e?.message || e).split('\n').slice(0, 4).join(' | ').slice(0, 600);
      if (current) s.shot = await shot(current, `${id}-${sid}`);
      if (!soft) { s.ms = Date.now() - t0; result.steps.push(s); throw Object.assign(new Error('stop'), { stop: true }); }
    }
    s.ms = Date.now() - t0;
    result.steps.push(s);
    console.log(`${s.status === 'pass' ? '  ✓' : '  ✗'} ${sid} ${what}${s.error ? ' — ' + s.error : ''}${s.note ? ' — ' + JSON.stringify(s.note) : ''}`);
  };
  const setPage = p => { current = p; };
  console.log(`== ${id} ${title}`);
  try { await body({ step, setPage }); }
  catch (e) { if (!e.stop) result.steps.push({ id: 'crash', title: '흐름 중단', status: 'fail', error: String(e?.stack || e).slice(0, 800) }); }
  finally { await closeBrowser(); }
  result.problems = [...problems, ...logErrorsSince(offset).map(l => '[backend] ' + l)];
  result.finished = new Date().toISOString();
  result.status = result.steps.some(s => s.status === 'fail') ? 'fail' : result.problems.length ? 'warn' : 'pass';
  writeFileSync(`${DIR.results}${id}.json`, JSON.stringify(result, null, 2));
  console.log(`== ${id}: ${result.status} (${result.steps.filter(s => s.status === 'pass').length}/${result.steps.length} steps, ${result.problems.length} problems)`);
  for (const p of result.problems) console.log('  ! ' + p);
  return result;
}

/** Throws with the message unless cond holds. */
export function expect(cond, message) { if (!cond) throw new Error(message); }

// ---------- the site's own date pickers (frontend/shared/src/components/DatePicker.tsx) ----------
// Since d850d16 every date field is a button that opens a calendar; times come in 30-minute
// slots. These helpers pick through that popover like a person would.
const DP_WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const dpLabel = key => { const [y, m, d] = key.split('-').map(Number); const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); return `${y}. ${m}. ${d} (${DP_WEEK[w]})`; };
/** A moment as the picker's 'YYYY-MM-DDTHH:mm' in Korean time. */
export const kstMoment = ms => new Date(ms + 9 * 3600e3).toISOString().slice(0, 16);
/** Rounds a 'YYYY-MM-DDTHH:mm' up to the picker's next 30-minute slot. */
export function toSlot(moment, step = 30) {
  const ms = Date.parse(moment + ':00+09:00');
  return kstMoment(Math.ceil(ms / (step * 60e3)) * step * 60e3);
}
async function dpOpen(page, sel) {
  const trigger = page.locator(sel);
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
  return page.locator('.dp-popover').last();
}
async function dpDay(page, pop, day) {
  const want = pop.locator(`[data-day="${day}"]`);
  for (let i = 0; i < 36 && !(await want.count()); i++) {
    const shown = await pop.locator('[data-day]').first().getAttribute('data-day');
    await pop.getByRole('button', { name: shown && shown.slice(0, 7) > day.slice(0, 7) ? '이전 달' : '다음 달' }).first().click();
  }
  if (await want.isDisabled()) throw new Error(`date picker: ${dpLabel(day)} is not selectable`);
  await want.click();
}
/** Picks a day ('YYYY-MM-DD') in a DateField. */
export async function pickDay(page, sel, day) {
  const pop = await dpOpen(page, sel);
  await dpDay(page, pop, day);
  await pop.waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
}
/**
 * Picks a moment in a DateTimeField. Times off the 30-minute grid are rounded up to the
 * next slot unless exact is set (then it throws). Returns the value picked.
 */
export async function pickMoment(page, sel, moment, { exact = false } = {}) {
  const value = exact ? moment : toSlot(moment);
  const pop = await dpOpen(page, sel);
  await dpDay(page, pop, value.slice(0, 10));
  const slot = pop.locator(`[data-time="${value.slice(11, 16)}"]`);
  if (!(await slot.count())) throw new Error(`date picker: no ${value.slice(11, 16)} slot`);
  if (await slot.isDisabled()) throw new Error(`date picker: ${value} is not selectable`);
  await slot.click();
  await pop.locator('.dp-done').click();
  return value;
}
/** Clears a date field with its ✕ button, if it has a value. */
export async function clearPicker(page, sel) {
  const clear = page.locator(sel).locator('xpath=ancestor::div[contains(@class,"dp-field")][1]').locator('.dp-clear');
  if (await clear.count()) await clear.first().click();
}
/** The value a date field holds ('' when empty). */
export async function pickerValue(page, sel) {
  const field = page.locator(sel).locator('xpath=ancestor::div[contains(@class,"dp-field")][1]');
  const proxy = field.locator('input.dp-proxy');
  if (await proxy.count()) return proxy.first().inputValue();
  return (await field.locator('.dp-value').count()) ? field.locator('.dp-value').first().innerText() : '';
}
/** pickMoment, or clears the field when the value is empty. Drop-in for the old page.fill on a datetime input. */
export async function setMoment(page, sel, value, opts) {
  if (!value) return clearPicker(page, sel);
  return pickMoment(page, sel, value, opts);
}
