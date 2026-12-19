// F05 링크: 다른 기기 차단, 동기화된 패스키, 기존 패스키로 받기, 동시 등록 경합.
import { flow, launch, expect } from '../lib.mjs';
import { admin, phone, e2eName, addr, keep, claim, reopen, outcome, makeLink, issue, call, pathOf,
  prepareClaim, finishClaim } from '../lib-b.mjs';

const F = 'F05';
await flow(F, '링크: 다른 기기 차단과 기존 패스키', async ({ step, setPage }) => {
  await launch();
  const { page } = await admin('org');
  setPage(page);
  const target = `https://example.com/?e2e=${F}`;
  const email = addr(F, 'a');
  let l1, l2, l3, l4, r1, r2, r3, r4, creds;

  await step('setup', '링크 4개와 수신자를 API로 준비(메일 없음)', async () => {
    l1 = await makeLink(page, { title: e2eName(F, '기기'), originalUrl: target });
    l2 = await makeLink(page, { title: e2eName(F, '두번째'), originalUrl: target });
    l3 = await makeLink(page, { title: e2eName(F, '경합'), originalUrl: target });
    l4 = await makeLink(page, { title: e2eName(F, '취소'), originalUrl: target });
    r1 = await issue(page, l1.id, email);
    r2 = await issue(page, l2.id, email);
    r3 = await issue(page, l3.id, addr(F, 'race'));
    r4 = await issue(page, l4.id, addr(F, 'cancel'));
    keep('F05.linkIds', [l1.id, l2.id, l3.id, l4.id]);
    return { links: [l1.id, l2.id, l3.id, l4.id] };
  });

  const A = await phone('A');
  await step('link19-claim', '휴대폰 A가 새 패스키로 받기 → 원본 링크 열기(새 탭, noopener)', async () => {
    setPage(A.page);
    await A.page.goto(pathOf(r1.url));
    expect((await claim(A.page)) === 'url', 'not opened');
    const a = A.page.getByRole('link', { name: '원본 링크 열기' });
    expect((await a.getAttribute('href')) === target, await a.getAttribute('href'));
    expect((await a.getAttribute('target')) === '_blank' && /noopener/.test(await a.getAttribute('rel')), 'target/rel');
    creds = await A.auth.credentials();
    expect(creds.length === 1, `credentials on A: ${creds.length}`);
  });

  const B = await phone('B');
  await step('link16-otherdevice', '(−) 다른 휴대폰 B(패스키 없음)에서 열면 다른 기기 안내, 열리지 않음', async () => {
    setPage(B.page);
    await B.page.goto(pathOf(r1.url));
    await B.page.locator('p.passkey-status', { hasText: '수신이 확정된 링크예요' }).waitFor();
    const result = await reopen(B.page);
    expect(result.startsWith('error:') && /이 링크에 등록된 패스키가 이 기기에 없어요/.test(result), result);
  });

  await step('link15-existing', '같은 사람이 두 번째 링크를 "내 패스키로 받기"로 받는다', async () => {
    setPage(A.page);
    await A.page.goto(pathOf(r2.url));
    const primary = A.page.locator('.claim-consent .btn-primary');
    await primary.waitFor();
    expect((await primary.innerText()) === '내 패스키로 받기', await primary.innerText());
    expect((await A.page.locator('.claim-other').innerText()) === '처음이에요 · 새로 만들기', 'other');
    expect((await claim(A.page)) === 'url', 'second link did not open');
    expect((await A.auth.credentials()).length === 1, 'a second passkey was made');
  });

  const C = await phone('C');
  await step('link16-synced', '같은 패스키를 옮긴 "동기화 기기" C에서는 열린다', async () => {
    setPage(C.page);
    // Copied now, after A's last use: a copy behind A's sign counter would look like a clone.
    creds = await A.auth.credentials();
    const c = creds[0];
    await C.auth.cdp.send('WebAuthn.addCredential', { authenticatorId: C.auth.authenticatorId, credential: {
      credentialId: c.credentialId, isResidentCredential: true, rpId: c.rpId, privateKey: c.privateKey,
      userHandle: c.userHandle, signCount: c.signCount } });
    await C.page.goto(pathOf(r1.url));
    expect((await reopen(C.page)) === 'url', 'synced device did not open');
    // From here on only C uses this passkey (A's counter is now behind the server's).
  });

  await step('link15-console', '콘솔: 두 링크 모두 등록 완료', async () => {
    setPage(page);
    for (const l of [l1, l2]) {
      const d = await call(page, 'GET', `/api/links/${l.id}`);
      expect(d.recipients[0].claimed === true, `link ${l.id} not claimed`);
    }
  });

  const D = await phone('D');
  const E = await phone('E');
  await step('link14-race', '(−) 두 휴대폰이 같은 새 주소를 동시에 등록 → 두 번째는 409', async () => {
    await D.page.goto(pathOf(r3.url));
    await E.page.goto(pathOf(r3.url));
    expect((await prepareClaim(D.page, r3.url)) === 'register', 'D mode');
    expect((await prepareClaim(E.page, r3.url)) === 'register', 'E mode');
    const first = await finishClaim(D.page);
    const second = await finishClaim(E.page);
    expect(first.status === 200, `first ${first.status} ${JSON.stringify(first.body)}`);
    expect(second.status === 409 && second.body?.error === '이미 다른 수신자가 확정한 링크예요.',
      `second ${second.status} ${JSON.stringify(second.body)}`);
  });

  const X = await phone('X');
  await step('link14-cancel', '(−) 기기에서 패스키 만들기를 거부하면 안내 문구, 등록되지 않음', async () => {
    setPage(X.page);
    await X.auth.cdp.send('WebAuthn.setUserVerified', { authenticatorId: X.auth.authenticatorId, isUserVerified: false });
    await X.page.goto(pathOf(r4.url));
    const result = await claim(X.page);
    expect(result.startsWith('error:') && /패스키를 만들지 못했어요/.test(result), result);
    setPage(page);
    const d = await call(page, 'GET', `/api/links/${l4.id}`);
    expect(d.recipients[0].claimed === false, 'claimed despite refusal');
  }, { soft: true });
});
