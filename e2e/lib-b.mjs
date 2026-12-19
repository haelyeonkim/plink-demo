// Helpers for group B (link tool: links, recipients, contents, artwork requests).
// Every id used against stage comes from what these flows created (state('b')).
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { context, signIn, authenticator, api, mailFor, mails, RUN, DIR, expect, pause, remember, state } from './lib.mjs';

export const G = 'b';
export const bState = () => state(G);
export const keep = (key, value) => remember(key, value, G);

/** RUN has minute precision; two runs in one minute would share names and mail addresses. */
export const BRUN = RUN + Math.random().toString(36).slice(2, 4);
/** A run-unique name that starts with [E2E] (link titles must stay within 50 chars). */
export const e2eName = (flow, what = '') => `[E2E] ${flow} ${BRUN}${what ? ' ' + what : ''}`;
/** A mailbox address for this flow, run and role. */
export const addr = (flow, role) => mailFor(`${flow}-${BRUN}-${role}`.toLowerCase());

/** Whitespace removed: lib's header decoder leaves spaces between RFC 2047 encoded-words. */
export const squash = s => String(s).replace(/\s+/g, '');
/**
 * Like waitMail, but the subject test ignores whitespace (subjectHas is plain text). Matches by
 * the run-unique address only, never by mailbox position: the mailbox can be emptied mid-run.
 */
export async function mailTo(to, { timeout = 30000, subjectHas } = {}) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const hit = mails().filter(m => m.to.includes(to) && (!subjectHas || squash(m.subject).includes(squash(subjectHas)))).pop();
    if (hit) return hit;
    await pause(1000);
  }
  throw new Error(`no mail to ${to}${subjectHas ? ` (${subjectHas})` : ''} within ${timeout}ms`);
}
/** Every mail to the (run-unique) address. */
export const mailsTo = to => mails().filter(m => m.to.includes(to));

/** A signed-in admin on a desktop context. */
export async function admin(who = 'org') {
  const ctx = await context(who);
  const page = await ctx.newPage();
  await signIn(page, who);
  return { ctx, page };
}

/** A recipient's phone: its own mobile context and its own virtual authenticator. */
export async function phone(tag) {
  const ctx = await context(tag, { mobile: true });
  const page = await ctx.newPage();
  const auth = await authenticator(page);
  return { ctx, page, auth };
}

/** Calls the API and throws unless the status is the expected one (default: any 2xx). */
export async function call(page, method, path, body, want) {
  const r = await api(page, method, path, body);
  const ok = want === undefined ? r.status >= 200 && r.status < 300 : r.status === want;
  if (!ok) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  return r.body;
}

/** The recipient code (last path segment) of an issued address. */
export const codeOf = url => new URL(url).pathname.split('/').pop();
export const pathOf = url => new URL(url).pathname;

/** Ticks the consent box and presses the primary claim button; waits for the outcome. */
export async function claim(page, { password, button } = {}) {
  await page.locator('.claim-consent').waitFor({ timeout: 15000 });
  if (password !== undefined) await page.fill('#link-password', password);
  await page.locator('.claim-agree input').check();
  if (button) await page.getByRole('button', { name: button, exact: true }).click();
  else await page.locator('.claim-consent .btn-primary').click();
  return outcome(page);
}

/** Opens a claimed link with its passkey and waits for the outcome. */
export async function reopen(page, { password } = {}) {
  await page.getByRole('button', { name: '내 패스키로 링크 열기' }).waitFor({ timeout: 15000 });
  if (password !== undefined) await page.fill('#link-password', password);
  await page.getByRole('button', { name: '내 패스키로 링크 열기' }).click();
  return outcome(page);
}

/** 'content' | 'url' | 'error:<message>' once the ceremony has finished. */
export async function outcome(page, timeout = 60000) {
  const content = page.locator('article.content-view');
  const done = page.getByRole('heading', { name: '패스키 확인이 완료됐어요' });
  const error = page.locator('.access-card .error-text[role=alert]');
  await content.or(done).or(error).first().waitFor({ timeout });
  if (await content.isVisible()) return 'content';
  if (await done.isVisible()) return 'url';
  return 'error:' + (await error.first().innerText());
}

/** Waits until the locator's text matches, re-reading until the timeout. */
export async function waitText(locator, re, timeout = 15000) {
  const end = Date.now() + timeout;
  let last = '';
  while (Date.now() < end) {
    last = await locator.innerText().catch(() => '');
    if (re.test(last)) return last;
    await pause(300);
  }
  throw new Error(`text ${re} not seen; last: ${last.slice(0, 200)}`);
}

/** The visible notice/error after a console action. */
export async function notice(page, re, timeout = 15000) {
  const loc = page.locator('[role=status], [role=alert]').filter({ hasText: re }).first();
  await loc.waitFor({ timeout });
  return (await loc.innerText()).slice(0, 120);
}

/** The anonymous passkey options call, from the recipient's page (same session). */
export async function options(page, url, password = '', choice) {
  const p = pathOf(url).replace(/^\/s\//, '/api/links/s/');
  return api(page, 'POST', `${p}/passkey/options`, { password, choice });
}

/**
 * Splits a claim ceremony in two so two phones can race to /finish: prepare() asks for
 * options and makes the credential; finish() sends it. Runs the page's own fetches.
 */
export async function prepareClaim(page, url) {
  const base = pathOf(url).replace(/^\/s\//, '/api/links/s/') + '/passkey';
  return page.evaluate(async base => {
    const s = await (await fetch('/api/auth/session')).json();
    const headers = { 'Content-Type': 'application/json' };
    if (s.csrfHeader) headers[s.csrfHeader] = s.csrfToken;
    const res = await fetch(`${base}/options`, { method: 'POST', headers, body: JSON.stringify({ password: '', choice: 'new' }) });
    const { mode, options } = await res.json();
    const dec = v => Uint8Array.from(atob(v.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)).buffer;
    const enc = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const pk = options.publicKey;
    pk.challenge = dec(pk.challenge); pk.user.id = dec(pk.user.id);
    pk.excludeCredentials = (pk.excludeCredentials || []).map(c => ({ ...c, id: dec(c.id) }));
    const cred = await navigator.credentials.create({ publicKey: pk });
    const r = cred.response;
    window.__finish = { base, headers, body: JSON.stringify({ id: cred.id, rawId: enc(cred.rawId), type: cred.type,
      response: { clientDataJSON: enc(r.clientDataJSON), attestationObject: enc(r.attestationObject), transports: r.getTransports() },
      clientExtensionResults: cred.getClientExtensionResults() }) };
    return mode;
  }, base);
}
export async function finishClaim(page) {
  return page.evaluate(async () => {
    const f = window.__finish;
    const res = await fetch(`${f.base}/finish`, { method: 'POST', headers: f.headers, body: f.body });
    let body; try { body = await res.json(); } catch { body = null; }
    return { status: res.status, body };
  });
}

// ---------- local fixtures (e2e/.media) ----------
/** A small solid-colour PNG or JPEG made with ffmpeg. */
export function image(name, { w = 64, h = 48, color = 'teal' } = {}) {
  const path = `${DIR.media}${name}`;
  if (!existsSync(path)) {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=${color}:s=${w}x${h}`,
      '-frames:v', '1', path]);
  }
  return path;
}

/** A minimal text PDF (Helvetica), one page per entry of pages (each a list of lines). */
export function pdf(name, pages) {
  const esc = s => s.replace(/[\\()]/g, m => '\\' + m);
  const objs = [];
  const kids = [];
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push(null); // pages, filled below
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  for (const lines of pages) {
    const text = lines.length
      ? `BT /F1 12 Tf 18 TL 50 750 Td ${lines.map(l => `(${esc(l)}) Tj T*`).join(' ')} ET` : '';
    objs.push(`<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`);
    const contentNo = objs.length;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentNo} 0 R >>`);
    kids.push(`${objs.length} 0 R`);
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const path = `${DIR.media}${name}`;
  writeFileSync(path, out);
  return path;
}

/** A plain file with the given text (to dress up as something else). */
export function textFile(name, text) {
  const path = `${DIR.media}${name}`;
  writeFileSync(path, text);
  return path;
}

/** Content and link set-up through the API, for flows whose subject is something else. */
export async function makeContent(page, title, artworks = [{ title: 'E2E 작품', artist: 'E2E 작가' }], intro = 'E2E 테스트용 콘텐츠') {
  const body = { intro, columns: '2', artworks: artworks.map(a => ({ image: '', year: '', medium: '', width: '', height: '',
    depth: '', unit: 'cm', description: '', price: '', priceMode: 'hidden', ...a })) };
  return call(page, 'POST', '/api/contents', { title, body, sourceType: 'MANUAL', sourceRef: null });
}
export async function makeLink(page, fields) {
  return call(page, 'POST', '/api/links', fields);
}
export async function issue(page, linkId, email, { notify = false, label = '' } = {}) {
  return call(page, 'POST', `/api/links/${linkId}/recipients`, { email, label, notify });
}
export { expect, pause, RUN };

/**
 * A date picker's shown moment ('2026. 12. 22 (화) 오후 6:47', what pickerValue returns for a
 * field with no form name) or a 'YYYY-MM-DDTHH:mm' value, as epoch ms in Korean time; NaN if neither.
 */
export function pickedMs(text) {
  const iso = String(text).match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/);
  if (iso) return Date.parse(iso[1] + ':00+09:00');
  const m = String(text).match(/(\d{4})\. (\d{1,2})\. (\d{1,2}) \([^)]\) (오전|오후) (\d{1,2}):(\d{2})/);
  if (!m) return NaN;
  const hour = Number(m[5]) % 12 + (m[4] === '오후' ? 12 : 0);
  const p = n => String(n).padStart(2, '0');
  return Date.parse(`${m[1]}-${p(m[2])}-${p(m[3])}T${p(hour)}:${m[6]}:00+09:00`);
}
