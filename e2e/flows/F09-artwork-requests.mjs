// F09 작품 선택 링크 → 수신자 작품 요청(홀딩·구매 의사) → 인박스 처리(담당/메모, 승인, 판매 확정, 이력) → 수신자 화면 반영.
import { flow, launch, expect, pickDay, pickerValue, setMoment, kstMoment } from '../lib.mjs';
import { admin, phone, e2eName, addr, keep, claim, notice, waitText, call, issue, pathOf, pause } from '../lib-b.mjs';

const F = 'F09';

await flow(F, '작품 선택 링크→작품 요청→인박스', async ({ step, setPage }) => {
  await launch();
  const { page } = await admin('org');
  setPage(page);
  const contentTitle = e2eName(F, '원본');
  const linkTitle = e2eName(F, '작품 선택');
  const artA = e2eName(F, '작품 A'), artB = e2eName(F, '작품 B');
  const emailA = addr(F, 'a'), emailB = addr(F, 'b');
  let contentId, linkId, rA, rB;

  await step('cont04-price', '직접 작성: 금액 표시(USD+환율) 미리보기, 가격 문의 작품 추가', async () => {
    await page.goto('/links/contents/new?source=manual');
    await page.fill('#content-title', contentTitle);
    await page.fill('#art-title-0', artA);
    await page.fill('#art-artist-0', 'E2E 작가');
    await page.selectOption('#art-price-0-mode', 'amount');
    await page.fill('#art-price-0-amount', '5000');
    await page.fill('#art-price-0-rate', '1400');
    await pickDay(page, '#art-price-0-date', '2026-12-01');
    expect((await pickerValue(page, '#art-price-0-date')) === '2026-12-01', 'rate date not picked');
    const price = page.locator('.content-preview article').first().locator('.artwork-price');
    await waitText(price, /USD 5,000/);
    expect(/약 ₩7,000,000 · 2026-12-01 기준/.test(await price.innerText()), await price.innerText());
    await page.getByRole('button', { name: '작품 추가', exact: true }).click();
    await page.fill('#art-title-1', artB);
    await page.fill('#art-artist-1', 'E2E 작가');
    await page.selectOption('#art-price-1-mode', 'inquiry');
    await page.fill('#art-price-1-note', '가격은 문의해 주세요');
    await waitText(page.locator('.content-preview article').nth(1), /가격은 문의해 주세요/);
  });

  await step('cont04-invalid', '(−) 잘못된 금액은 저장 때 서버 사유로 거절된다', async () => {
    // Adding the second artwork folded the first one away.
    await page.locator('[data-artwork-index="0"] button.artwork-summary').click();
    await page.fill('#art-price-0-amount', '12abc');
    await page.getByRole('button', { name: '콘텐츠 저장' }).click();
    await notice(page, /가격·통화와 환율·기준일을 확인해 주세요/);
    expect(/source=manual/.test(page.url()), 'saved anyway');
    await page.fill('#art-price-0-amount', '5000');
  });

  await step('cont03-save', '두 작품 콘텐츠 저장', async () => {
    await page.getByRole('button', { name: '콘텐츠 저장' }).click();
    await page.waitForURL(/\/links\/contents\/\d+\/edit/);
    contentId = Number(page.url().match(/contents\/(\d+)/)[1]);
    keep('F09.contentId', contentId);
    return { contentId };
  });

  await step('link04-create', '작품 선택 링크: 두 작품을 고르고 만들기', async () => {
    await page.goto('/links/new');
    await page.selectOption('#link-target', 'artworks');
    const submit = page.locator('.form-submit button[type=submit]');
    expect(await submit.isDisabled() && /선택 작품 0점으로 링크 만들기/.test(await submit.innerText()), 'zero selection');
    for (const t of [artA, artB]) await page.locator('button.artwork-pick-card', { hasText: t }).click();
    expect(await page.locator('#artwork-picker-label').innerText() === '전달할 작품 (2점 선택)', 'label');
    await page.fill('#title', linkTitle);
    await page.getByRole('button', { name: '선택 작품 2점으로 링크 만들기' }).click();
    await page.waitForURL(/\/links\/\d+\?tab=issue/);
    linkId = Number(page.url().match(/links\/(\d+)/)[1]);
    keep('F09.linkId', linkId);
    return { linkId };
  });

  await step('cont09-hidden', '스냅샷(SELECTION) 콘텐츠는 콘텐츠 목록에 나오지 않는다', async () => {
    const list = await call(page, 'GET', '/api/contents');
    const detail = await call(page, 'GET', `/api/links/${linkId}`);
    expect(!list.some(c => c.id === detail.contentId), 'selection content listed');
    expect(list.some(c => c.id === contentId), 'source content missing');
    keep('F09.selectionContentId', detail.contentId);
  });

  await step('issue', '수신자 A·B 발급(메일 없음)', async () => {
    rA = await issue(page, linkId, emailA);
    rB = await issue(page, linkId, emailB);
    keep('F09.recipients', [rA.id, rB.id]);
  });

  const A = await phone('A');
  const B = await phone('B');
  const fig = (p, t) => p.locator('article.content-view figure', { hasText: t });
  const block = (p, t) => fig(p, t).locator('.artwork-request');
  const act = async (p, t, name, done) => {
    await block(p, t).getByRole('button', { name, exact: true }).click();
    await waitText(block(p, t).locator('[role=status]'), new RegExp(`${done} 처리되었습니다`));
  };

  await step('link20-open', 'A가 받기 → 두 작품, 미판매 배지, 가격, 요청 버튼', async () => {
    setPage(A.page);
    await A.page.goto(pathOf(rA.url));
    expect((await claim(A.page)) === 'content', 'not content');
    expect(await A.page.locator('article.content-view h2').innerText() === linkTitle, 'title');
    expect(/선택하신 작품 2점입니다/.test(await A.page.locator('p.content-intro').innerText()), 'intro');
    const t = await fig(A.page, artA).innerText();
    expect(/미판매/.test(t) && /USD 5,000/.test(t) && /가격은 문의해 주세요/.test(await fig(A.page, artB).innerText()), t);
    await waitText(block(A.page, artA).locator('p.request-status'), /작품에 대한 의사를 전달해 주세요/);
  });

  await step('art01-a', 'A: 관심 있음 → 홀딩 요청(승인 대기)', async () => {
    await act(A.page, artA, '관심 있음', '관심 표시');
    await act(A.page, artA, '홀딩 요청', '홀딩 요청');
    await waitText(block(A.page, artA).locator('p.request-status'), /관심 있음 · 홀딩 승인 대기/);
  });

  await step('art01-b', 'B: 홀딩 요청 + 구매 의사 전달', async () => {
    setPage(B.page);
    await B.page.goto(pathOf(rB.url));
    expect((await claim(B.page)) === 'content', 'not content');
    await act(B.page, artA, '홀딩 요청', '홀딩 요청');
    await act(B.page, artA, '구매 의사 전달', '구매 의사 전달');
    await waitText(block(B.page, artA).locator('p.request-status'), /홀딩 승인 대기 · 구매 의사 있음/);
  });

  const rowOf = email => page.locator('table.admin-artwork-table tbody tr', { hasText: email });
  await step('art02-inbox', '인박스(전달 링크 필터): 집계 홀딩 요청 1·구매의사 1·전체 반응 2, 행 2개', async () => {
    setPage(page);
    await page.goto(`/links/${linkId}`);
    await page.getByRole('link', { name: '작품 요청', exact: true }).click();
    await page.waitForURL(new RegExp(`/links/requests\\?linkId=${linkId}`));
    await rowOf(emailB).waitFor();
    const count = async label => (await page.locator('button.request-count', { hasText: label }).first().innerText()).replace(/\s+/g, ' ');
    expect(/전체 반응 2건/.test(await count('전체 반응')), await count('전체 반응'));
    expect(/홀딩 요청 1건/.test(await count('홀딩 요청')), await count('홀딩 요청'));
    expect(/구매의사 1건/.test(await count('구매의사')), await count('구매의사'));
    expect(await page.locator('table.admin-artwork-table tbody tr').count() === 2, 'rows');
    expect(/^작품 요청 관리 \|/.test(await page.title()), await page.title());
  });

  await step('art02-search', '검색(이메일)과 상태 버튼 필터', async () => {
    await page.fill('input[placeholder="작품명 또는 이메일"]', emailA);
    await waitText(page.locator('table.admin-artwork-table tbody'), new RegExp(emailA.replace(/[+.]/g, '\\$&')));
    await pause(800);
    expect(await page.locator('table.admin-artwork-table tbody tr').count() === 1, 'search rows');
    await page.fill('input[placeholder="작품명 또는 이메일"]', '');
    await page.locator('button.request-count', { hasText: '구매의사' }).click();
    await page.waitForURL(/filter=purchase/);
    await pause(800);
    const rows = await page.locator('table.admin-artwork-table tbody tr').allInnerTexts();
    expect(rows.length === 1 && rows[0].includes(emailB), rows.join(' / '));
    await page.goto(`/links/requests?linkId=${linkId}`);
    await rowOf(emailB).waitFor();
  });

  const panel = page.locator('div.request-panel');
  await step('art04-work', '담당 / 메모: 상담 중·담당자 저장 → 행에 반영', async () => {
    await rowOf(emailB).getByRole('button', { name: '담당 / 메모' }).click();
    await panel.locator('select').first().selectOption('CONTACTING');
    await panel.locator('input[placeholder="담당자 이름"]').fill('E2E 담당');
    await panel.locator('textarea').fill('E2E 내부 메모');
    await panel.getByRole('button', { name: '처리 확인' }).click();
    await waitText(rowOf(emailB), /상담 중[\s\S]*담당자: E2E 담당/);
  });

  await step('art03-approve', 'B 홀딩 승인(종료 시각 2일 뒤) → B 홀딩 확정, A 요청 종료', async () => {
    await rowOf(emailB).getByRole('button', { name: '승인' }).click();
    await setMoment(page, '#request-until', kstMoment(Date.now() + 2 * 86400e3));
    await panel.getByRole('button', { name: '처리 확인' }).click();
    await waitText(rowOf(emailB), /홀딩 확정/);
    await waitText(rowOf(emailA), /요청 종료/);
  });

  await step('art01-stale-error', '(−) A 화면이 늦게 갱신된 상태로 관심 해제 → 서버 사유(상태가 변경되었습니다…)가 보여야 함', async () => {
    setPage(A.page);
    await block(A.page, artA).getByRole('button', { name: '관심 해제' }).click();
    const out = block(A.page, artA).locator('[role=status], [role=alert]').filter({ hasText: /처리되었습니다|상태가|처리할 수 없는/ }).first();
    await out.waitFor();
    const text = await out.innerText();
    if (/처리되었습니다/.test(text)) return { note: 'A의 15초 폴링이 먼저 와서 경합을 재현하지 못함' };
    expect(/상태가 변경되었습니다\. 새로고침 후 다시 시도해 주세요\./.test(text), `shown: ${text}`);
  }, { soft: true });

  await step('art03-a-closed', 'A 화면: 요청 종료 사유, 대기 배지, 홀딩 요청·구매 의사 비활성(20초 안)', async () => {
    await waitText(block(A.page, artA).locator('ul.request-notices'), /다른 분께 홀딩이 확정되어 요청이 종료되었어요/, 25000);
    await waitText(fig(A.page, artA).locator('.artwork-status'), /대기/, 15000);
    expect(await block(A.page, artA).getByRole('button', { name: '홀딩 요청' }).isDisabled(), '홀딩 요청 enabled');
    expect(await block(A.page, artA).getByRole('button', { name: '구매 의사 전달' }).isDisabled(), '구매 의사 enabled');
  });

  await step('art03-sell', '판매 확정 → B 판매 완료', async () => {
    setPage(page);
    await rowOf(emailB).getByRole('button', { name: '판매 확정' }).click();
    expect(/다른 수신자의 대기 요청은 종료됩니다/.test(await panel.innerText()), 'sell notice');
    await panel.getByRole('button', { name: '처리 확인' }).click();
    await waitText(rowOf(emailB), /판매 완료/);
  });

  await step('link20-sold-live', 'A·B 화면: 판매 완료 배지가 새로고침 없이(SSE) 15초 안에 바뀜, B에 판매 취소 요청', async () => {
    await waitText(fig(A.page, artA).locator('.artwork-status'), /판매 완료/, 15000);
    await waitText(fig(B.page, artA).locator('.artwork-status'), /판매 완료/, 15000);
    await block(B.page, artA).getByRole('button', { name: '판매 취소 요청' }).waitFor({ timeout: 20000 });
    expect(await block(A.page, artA).getByRole('button', { name: '구매 의사 전달' }).isDisabled(), 'A can still buy');
    expect(/미판매/.test(await fig(A.page, artB).locator('.artwork-status').innerText()), 'other artwork changed');
  });

  await step('art05-history', '이력 패널: 수신자 이력과 관리자 처리 기록', async () => {
    await rowOf(emailB).getByRole('button', { name: '이력' }).click();
    const h = page.locator('div.request-panel').filter({ hasText: '이력 닫기' });
    await waitText(h.locator('h3').first(), /이력/);
    await waitText(h, /수신자 구매의사 표시 1회 · 철회 0회/);
    await waitText(h.locator('ol.request-history').first(), /판매 확정/);
    const n = await h.locator('ol.request-history').first().locator('li').count();
    expect(n >= 4, `history items ${n}`);
    await waitText(h, /미확인 → 상담 중[\s\S]*담당자: 미지정 → E2E 담당/);
    await h.getByRole('button', { name: '이력 닫기' }).click();
  });

  await step('art01-api-error', '(−) 판매된 작품에 홀딩 요청 API → 409와 서버 사유 본문', async () => {
    setPage(A.page);
    const rows = await call(A.page, 'GET', `/api/links/s/${rA.url.split('/').pop()}/artwork-requests`);
    const row = rows.find(r => r.artworkTitle === artA);
    const r = await A.page.evaluate(async ({ code, artworkId, version }) => {
      const s = await (await fetch('/api/auth/session')).json();
      const res = await fetch(`/api/links/s/${code}/artwork-requests/${artworkId}`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', [s.csrfHeader]: s.csrfToken },
        body: JSON.stringify({ action: 'REQUEST_HOLD', version, key: crypto.randomUUID() }) });
      return { status: res.status, body: await res.json().catch(() => null) };
    }, { code: rA.url.split('/').pop(), artworkId: row.artworkId, version: row.version });
    expect(r.status === 409 && typeof r.body?.error === 'string' && r.body.error.length > 0, JSON.stringify(r));
    return { server: r.body.error };
  });

  await step('cont10-owner', 'owner의 /admin/artworks에서 판매 완료로 보인다(읽기만)', async () => {
    const o = await admin('owner');
    setPage(o.page);
    await o.page.goto(`/admin/artworks?search=${encodeURIComponent(artA)}&status=all&page=0`);
    const sel = o.page.locator(`select[aria-label="${artA} 판매 상태"]`);
    await sel.waitFor();
    expect(await sel.inputValue() === 'sold', await sel.inputValue());
    await o.ctx.close();
  });

  await step('link04-settings', '(−) 작품 선택 링크의 설정 저장 → 설정을 저장했어요가 나와야 함', async () => {
    setPage(page);
    await page.goto(`/links/${linkId}?tab=settings`);
    await page.locator('form.settings-form').waitFor();
    const opts = await page.locator('#settings-content option').allInnerTexts();
    await page.fill('#settings-max', '0');
    await page.getByRole('button', { name: '저장하고 바로 적용' }).click();
    const ok = await page.locator('[role=status]', { hasText: '설정을 저장했어요' }).waitFor({ timeout: 5000 }).then(() => true, () => false);
    const invalid = await page.locator('#settings-content').evaluate(el => !el.checkValidity()).catch(() => null);
    expect(ok, `not saved; #settings-content invalid=${invalid}, options=${opts.join(' / ')}`);
  }, { soft: true });
});
