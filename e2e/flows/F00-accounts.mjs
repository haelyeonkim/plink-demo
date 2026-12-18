// The test accounts sign in, and each sees only what its permissions allow.
import { flow, launch, context, signIn, api, expect } from '../lib.mjs';

await flow('F00', '테스트 계정 로그인과 권한', async ({ step, setPage }) => {
  await launch();
  for (const [who, links, tickets, owner] of [['org', true, true, false], ['linkonly', true, false, false], ['owner', true, true, true]]) {
    const ctx = await context(who);
    const page = await ctx.newPage(); setPage(page);
    await step(`${who}-login`, `${who} 계정 로그인`, () => signIn(page, who));
    await step(`${who}-perm`, `${who} 권한 (links=${links}, tickets=${tickets}, owner=${owner})`, async () => {
      const u = (await api(page, 'GET', '/api/auth/session')).body.user;
      expect(u, 'not signed in');
      expect(u.canLinks === links && u.canTickets === tickets && u.canAccounts === owner, JSON.stringify(u));
    });
    await ctx.close();
  }
});
