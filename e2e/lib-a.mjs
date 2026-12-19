// Helpers used only by group A flows (accounts, public pages, admin data).
import { randomBytes } from 'node:crypto';
import { api, expect, mailFor, RUN } from './lib.mjs';

/** A throwaway password, kept in memory only and never printed. */
export const freshPassword = () => 'E2e-' + randomBytes(12).toString('base64url');

/** A run-unique address in the local mailbox for a flow and role. */
export const addr = (flow, role) => mailFor(`${flow.toLowerCase()}-${RUN}-${role}`);

/** Signs in through a login form with explicit credentials (for accounts a flow made). */
export async function signInWith(page, email, password, path = '/links/login') {
  await page.goto(path);
  await page.fill('#login-email', email);
  await page.fill('#login-password', password);
  await page.click('button[type=submit]');
  await page.waitForURL(u => !/\/login/.test(u.pathname), { timeout: 15000 });
}

/** Fills and submits a login form without waiting for navigation; returns the /api/auth/login status. */
export async function tryLogin(page, email, password, path = '/links/login') {
  if (!/\/login/.test(new URL(page.url() === 'about:blank' ? 'http://x/' : page.url()).pathname)) await page.goto(path);
  await page.fill('#login-email', email);
  await page.fill('#login-password', password);
  const [res] = await Promise.all([
    page.waitForResponse(r => r.url().endsWith('/api/auth/login') && r.request().method() === 'POST'),
    page.click('button[type=submit]'),
  ]);
  return res.status();
}

/** The account row (id, email, …) for an address, read as the signed-in owner. */
export async function accountByEmail(page, email) {
  const r = await api(page, 'GET', '/api/accounts');
  expect(r.status === 200, `GET /api/accounts ${r.status}`);
  return r.body.find(a => a.email === email.toLowerCase());
}

/** The session user of a page (or null). */
export async function sessionUser(page) {
  return (await api(page, 'GET', '/api/auth/session')).body.user;
}

/** Text of the first match, trimmed; '' if none within the timeout. */
export async function textOf(page, selector, timeout = 5000) {
  const l = page.locator(selector).first();
  await l.waitFor({ timeout }).catch(() => {});
  return ((await l.textContent().catch(() => '')) || '').trim();
}

/** Waits until the locator's text matches, then returns it. */
export async function waitText(page, selector, re, timeout = 10000) {
  const l = page.locator(selector).filter({ hasText: re }).first();
  await l.waitFor({ timeout });
  return ((await l.textContent()) || '').trim();
}

/** The admin list row (li) for an account email on /admin. */
export const accountRow = (page, email) => page.locator('ul.entity-list > li').filter({ hasText: email.toLowerCase() });

export const NO_ACCESS = /권한이 없어요/;
export { RUN };

// ---------- throwaway accounts (made and deleted by a flow, as the owner test account) ----------
import { state, remember } from './lib.mjs';
// RUN is digits (month-day-hour-minute[-second]) plus up to two random base-36 characters.
const OWN = flowKey => new RegExp(`^taijun\\+${flowKey.toLowerCase()}-[0-9]+[0-9a-z]*-[a-z]+@localhost\\.localdomain$`);

/** Creates a throwaway account (owner page) and records it so it is deleted even after a crash. */
export async function makeAccount(ownerPage, flowKey, role, perms = { canLinks: true, canTickets: false }) {
  const email = addr(flowKey, role), password = freshPassword();
  expect(OWN(flowKey).test(email), `unexpected throwaway address ${email}`);
  const key = `${flowKey.toLowerCase()}.leftover`;
  remember(key, [...new Set([...(state('a')[key] || []), email])], 'a');
  const r = await api(ownerPage, 'POST', '/api/accounts', { email, password, displayName: `[E2E] ${flowKey} ${RUN} ${role}`, owner: false, ...perms });
  expect(r.status === 201, `create account ${r.status} ${JSON.stringify(r.body)}`);
  return { id: r.body.id, email, password };
}

/** Deletes every recorded throwaway account of the flow that still exists (only its own addresses). */
export async function dropAccounts(ownerPage, flowKey) {
  const key = `${flowKey.toLowerCase()}.leftover`;
  const left = state('a')[key] || [];
  if (!left.length) return [];
  const rows = (await api(ownerPage, 'GET', '/api/accounts')).body;
  const gone = [];
  for (const email of left) {
    const row = rows.find(r => r.email === email);
    if (row && OWN(flowKey).test(email)) { await api(ownerPage, 'DELETE', `/api/accounts/${row.id}`); gone.push(email); }
  }
  remember(key, [], 'a');
  return gone;
}
