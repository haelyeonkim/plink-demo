// Group C (invitations) helpers. See e2e/README.md and e2e/lib.mjs.
import { context, authenticator, api, mails, expect, mailFor, RUN, pause, fakeCamera, setMoment, pickMoment } from './lib.mjs';

/** RUN to the second: two runs of a flow in the same minute must not share titles or addresses. */
export const CRUN = process.env.E2E_RUN || new Date().toISOString().slice(5, 19).replace(/[-T:]/g, '');
/** A run-unique, lowercase mail address (the server lowercases guest emails). */
export const addr = (flow, role) => mailFor(`${flow.toLowerCase()}-${CRUN}-${role}`);

/** A Date as a datetime-local value on the Seoul clock (contexts run in Asia/Seoul). */
export function kst(date) {
  return new Date(date.getTime() + 9 * 3600e3).toISOString().slice(0, 16);
}
/**
 * Asserts the date picker refuses a moment (its day or its time slot is disabled), the way
 * a person would find out: by trying to pick it. Closes the calendar again either way.
 */
export async function pickerRefuses(page, sel, date) {
  let refused = '';
  try { await pickMoment(page, sel, kst(date)); }
  catch (e) { if (/is not selectable/.test(e.message)) refused = e.message; else throw e; }
  const open = async () => (await page.locator(sel).getAttribute('aria-expanded')) === 'true';
  if (await open()) await page.keyboard.press('Escape');
  if (await open()) await page.locator(sel).click();
  expect(refused, `the calendar let ${kst(date)} be picked`);
  return refused.replace('date picker: ', '');
}
/** n minutes from now, as a Date. */
export const inMinutes = n => new Date(Date.now() + n * 60e3);
/** Tomorrow+days at the given Seoul hour, as a Date. */
export function daysAhead(days, hour = 19) {
  const k = new Date(Date.now() + 9 * 3600e3);
  return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() + days, hour - 9, 0, 0));
}

/** Text with whitespace collapsed. */
export const squash = s => (s || '').replace(/\s+/g, ' ').trim();

// ---------- organiser ----------

/**
 * Fills /links/invites/new and saves. Returns the saved invitation (POST response body).
 * Fields left undefined are not touched.
 */
export async function createInvitation(page, f) {
  await page.goto('/links/invites/new');
  await page.waitForSelector('#invite-title');
  await fillInvitation(page, f);
  const [res] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/api/links/invitations') && r.request().method() === 'POST'),
    page.click('form.form-card button[type=submit]'),
  ]);
  const body = await res.json();
  expect(res.status() === 201, `create invitation ${res.status()} ${JSON.stringify(body)}`);
  await page.waitForURL(u => u.pathname === '/links/invites' && u.searchParams.get('open') === String(body.id));
  return body;
}

export async function fillInvitation(page, f) {
  if (f.title !== undefined) await page.fill('#invite-title', f.title);
  if (f.startsAt !== undefined) await setMoment(page, '#invite-starts', f.startsAt ? kst(f.startsAt) : '');
  if (f.duration !== undefined) await page.fill('#invite-duration', f.duration);
  if (f.place !== undefined) await page.fill('#invite-place', f.place);
  if (f.fee !== undefined) await page.fill('#invite-fee', f.fee);
  if (f.admission !== undefined) {
    const label = { null: '정하지 않음', FIRST_COME: '선착순', LOTTERY: '추첨' }[String(f.admission)];
    await page.locator('.segmented label', { hasText: label }).click();
  }
  if (f.capacity !== undefined) await page.fill('#invite-capacity', String(f.capacity));
  if (f.message !== undefined) await page.fill('#invite-message', f.message);
  for (const i of f.presets || []) await page.locator('label.invite-notice').nth(i).locator('input').check();
  for (const line of f.custom || []) {
    await page.click('.invite-notice-add');
    await page.locator('.invite-notice-custom input').last().fill(line);
  }
  if (f.replyBy !== undefined) await setMoment(page, '#invite-reply-by', f.replyBy ? kst(f.replyBy) : '');
  if (f.linkId !== undefined) await page.selectOption('#invite-material', f.linkId ? String(f.linkId) : '');
  if (f.contact !== undefined) await page.fill('#invite-contact', f.contact);
}

/**
 * Saves the flow's own invitation the way the edit form does (PUT /api/links/invitations/{id}
 * with every field), changing only what patch gives: for exact times the calendar's
 * 30-minute slots cannot hold. Returns the PUT response.
 */
export async function saveInvitationApi(page, id, patch) {
  const got = await api(page, 'GET', `/api/links/invitations/${id}`);
  expect(got.status === 200, `GET invitation ${got.status}`);
  const d = got.body.invitation;
  const body = { eventTitle: d.eventTitle, place: d.place, message: d.message, startsAt: d.startsAt, replyBy: d.replyBy,
    duration: d.duration, fee: d.fee, contact: d.contact, admission: d.admission, capacity: d.capacity, notices: d.notices,
    linkId: d.linkId, notifyGuests: false, ...patch };
  const r = await api(page, 'PUT', `/api/links/invitations/${id}`, body);
  expect(r.status === 200, `PUT invitation ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  return r.body;
}

/** Opens the invitation's detail panel on /links/invites and waits for it to load. */
export async function openInvite(page, id) {
  await page.goto(`/links/invites?open=${id}`);
  const li = page.locator('li.openable.is-open');
  await li.locator('.invite-detail .invite-add').waitFor({ timeout: 15000 });
  return li;
}

/** The list row (button) of the invitation open on the page (openInvite / just saved). */
export const inviteRow = page => page.locator('li.openable.is-open button.invite-row');

/** Adds one guest through the detail panel. Returns the POST response body. */
export async function addGuestUI(page, li, email, { notify = true, label } = {}) {
  await li.locator('input[aria-label="받는 분 이메일"]').fill(email);
  if (label) await li.locator('input[aria-label="메모"]').fill(label);
  const box = li.locator('form.invite-add-one input[type=checkbox]');
  if ((await box.isChecked()) !== notify) await box.click();
  const [res] = await Promise.all([
    page.waitForResponse(r => /\/api\/links\/invitations\/\d+\/guests$/.test(r.url()) && r.request().method() === 'POST'),
    li.locator('form.invite-add-one button[type=submit]').click(),
  ]);
  const body = await res.json();
  expect(res.status() === 201, `add guest ${res.status()} ${JSON.stringify(body)}`);
  await li.locator('.issued-link code').waitFor();
  return body;
}

/** The guest table row for an email, and its cells by meaning. */
export function guestRow(li, email) {
  const tr = li.locator('table.console-table tbody tr', { has: li.page().locator('td.strong', { hasText: email }) });
  return {
    tr,
    answer: () => tr.locator('td').nth(1).innerText(),
    answeredAt: () => tr.locator('td').nth(2).innerText(),
    opened: () => tr.locator('td').nth(3).innerText(),
    ticket: () => tr.locator('td').nth(4).innerText(),
    button: name => tr.locator('td.row-actions button', { hasText: name }),
    /** Waits until the ticket / answer cell reads exactly this. */
    waitTicket: text => tr.locator('td').nth(4).filter({ hasText: new RegExp(`^\\s*${text}\\s*$`) }).waitFor({ timeout: 10000 }),
    waitAnswer: text => tr.locator('td').nth(1).filter({ hasText: new RegExp(`^\\s*${text}\\s*$`) }).waitFor({ timeout: 10000 }),
  };
}

/** The invitation detail as the API returns it ({invitation, guests}). */
export async function inviteDetail(page, id) {
  const r = await api(page, 'GET', `/api/links/invitations/${id}`);
  expect(r.status === 200, `detail ${r.status}`);
  return r.body;
}

/** The list summary row for an invitation id. */
export async function inviteSummary(page, id) {
  const r = await api(page, 'GET', '/api/links/invitations');
  return r.body.find(x => x.id === id);
}

// ---------- guest / holder (phone) ----------

/** A phone: its own context, page and virtual authenticator. */
export async function phone(tag) {
  const ctx = await context(tag, { mobile: true });
  const page = await ctx.newPage();
  const auth = await authenticator(page);
  return { ctx, page, auth };
}

/** Opens a guest address and, if it asks, claims it with this phone's passkey. Returns the card. */
export async function claimInvite(page, url) {
  await page.goto(url);
  await page.locator('.invitation-card, .passkey-card, .access-card').first().waitFor({ timeout: 15000 });
  if (await page.locator('.invitation-card').count()) return page.locator('.invitation-card');
  await page.locator('.claim-agree input[type=checkbox]').check();
  await page.locator('.claim-consent button.btn-primary').click();
  await page.locator('.invitation-card #invitation-title').waitFor({ timeout: 20000 });
  return page.locator('.invitation-card');
}

/** Presses an answer on the opened invitation and waits for the status line to change. */
export async function rsvp(page, answer /* 'ATTENDING' | 'DECLINED' */) {
  const label = answer === 'ATTENDING' ? '참석할게요' : '이번엔 어려워요';
  const [res] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/rsvp') && r.request().method() === 'POST'),
    page.locator('.invitation-answers button', { hasText: label }).click(),
  ]);
  const body = await res.json().catch(() => ({}));
  expect(res.status() === 200, `rsvp ${res.status()} ${JSON.stringify(body)}`);
  await page.locator(`.invitation-answers button[aria-pressed=true]`, { hasText: label }).waitFor();
  return body;
}

export const status = page => page.locator('p.invitation-status').innerText();

/** The guest API base for an /i/... address. */
export function guestApi(url) {
  const p = new URL(url).pathname.replace(/^\/i\//, '');
  return `/api/links/i/${p}`;
}

/** Opens a ticket link and registers it with this phone's passkey; waits for the entry button. */
export async function claimTicket(page, url) {
  if (url) await page.goto(url);
  await page.locator('.claim-consent, button:has-text("입장하기"), .ticket-card').first().waitFor({ timeout: 20000 });
  if (await page.locator('.claim-consent').count()) {
    await page.locator('.claim-agree input[type=checkbox]').check();
    await page.locator('.claim-consent button.btn-primary').click();
  }
  await page.locator('button', { hasText: /^입장하기$/ }).waitFor({ timeout: 30000 });
}

// ---------- mail ----------

/** The first link in a mail matching a pattern. */
export const linkIn = (mail, re) => mail.links.find(l => re.test(l));

/*
 * Mail is matched by recipient, and "new" means a Message-ID that was not in the mailbox at
 * the mark: six groups share the mailbox and it has been emptied mid-run, so neither an
 * index nor a whole-second Date header is a safe place to start reading.
 */
/** A mark to read mail from: the ids of every message there now. */
export const mark = () => ({ ids: new Set(mails().map(m => m.id)) });
const since = (m, from) => !from || !from.ids || !from.ids.has(m.id);
/** Mail to the address with a matching subject, dated at or after the mark. */
export function mailsTo(to, { from, subject } = {}) {
  return mails().filter(m => m.to.toLowerCase().includes(to.toLowerCase()) && since(m, from) && (!subject || subject.test(m.subject)));
}
/** Waits for the newest such mail. */
export async function waitMail(to, { from, subject, timeout = 30000 } = {}) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const hit = mailsTo(to, { from, subject }).pop();
    if (hit) return hit;
    await pause(1000);
  }
  throw new Error(`no mail to ${to}${subject ? ' ' + subject : ''} within ${timeout}ms`);
}
/** Asserts that no mail matching to/subject arrives from the mark within ms. */
export async function noMail(to, { from, subject, ms = 6000 } = {}) {
  await pause(ms);
  const hit = mailsTo(to, { from, subject });
  expect(hit.length === 0, `unexpected mail to ${to}: ${hit.map(m => m.subject).join(' / ')}`);
}

// ---------- ticket events and gates (only ones this flow made) ----------

/**
 * Makes a ticket event through /tickets/sessions/new, then marks it a test event.
 * Returns the created session (POST response) — its id is the only one the flow may use.
 */
export async function createTestEvent(page, { name, venue, startsAt }) {
  await page.goto('/tickets/sessions/new');
  await page.fill('#name', name);
  if (venue) await page.fill('#venue', venue);
  await setMoment(page, '#startsAt', kst(startsAt));
  const [res] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/api/admin/sessions') && r.request().method() === 'POST'),
    page.click('form.form-card button[type=submit]'),
  ]);
  const body = await res.json();
  expect(res.status() === 201 && body.id, `create event ${res.status()} ${JSON.stringify(body)}`);
  expect(body.name === name, `created event name ${body.name}`);
  const put = await api(page, 'PUT', `/api/admin/sessions/${body.id}`, { name, venue: venue || '', testEvent: 'true' });
  expect(put.status === 200 && put.body.testEvent === true, `mark test ${put.status} ${JSON.stringify(put.body).slice(0, 200)}`);
  return put.body;
}

/** Registers an admission gate on the flow's own event. */
export async function createGate(page, sessionId, label) {
  const r = await api(page, 'POST', `/api/admin/sessions/${sessionId}/gates`, { label, zone: '[E2E] 메인홀', direction: 'BIDIRECTIONAL', role: 'ADMISSION' });
  expect(r.status === 201 && r.body.gateId, `create gate ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  return r.body; // { gateId, setupUrl, setupCode, ... }
}

/** A tablet with a fake camera, enrolled as the gate through its setup link and code. */
export async function gateTablet(tag, setupUrl, setupCode) {
  const ctx = await context(tag);
  await fakeCamera(ctx);
  const page = await ctx.newPage();
  await page.goto(setupUrl);
  await page.fill('#setup-code', String(setupCode));
  await page.click('button:has-text("이 단말 연결하기")');
  await page.waitForURL(u => u.pathname === '/tickets/gate', { timeout: 15000 });
  await page.locator('.gate-screen .gate-result').waitFor({ timeout: 15000 });
  return { ctx, page };
}

/**
 * Holder opens the entry QR; the gate tablet is shown exactly that canvas. Returns the
 * gate's verdict headline.
 */
export async function scanEntry(holder, gate) {
  await holder.locator('button', { hasText: /^입장하기$/ }).click();
  const canvas = holder.locator('canvas.code-canvas');
  await canvas.waitFor({ timeout: 15000 });
  await pause(500);
  const data = await canvas.evaluate(c => c.toDataURL('image/png'));
  await gate.evaluate(u => window.__showQr(u), data);
  const head = gate.locator('.gate-verdict .verdict-headline');
  await head.waitFor({ timeout: 15000 });
  const text = await head.innerText();
  await gate.evaluate(() => window.__hideQr());
  return text;
}
