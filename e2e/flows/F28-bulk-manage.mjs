// F28. 발급 항목, CSV 일괄 발급, 메일 보내기, 다시 보내기, 링크 보기, 목록 필터·검색, 입장권 삭제, 이벤트 삭제
import { flow, launch, expect, mailCount, pause, RUN, api } from '../lib.mjs';
import {
  admin, createEvent, makeTestEvent, issueApi, ticketMail, openDetail, keep, addr, flat, holder,
  watchResp, S, dropEvent,
} from '../lib-d.mjs';

const F = 'F28';
await flow(F, '일괄 발급·다시 보내기·링크 보기·삭제·발급 항목', async ({ step, setPage }) => {
  await launch();
  const name = `[E2E] ${F} ${RUN}`;
  const who = { a: addr(F, 'a'), b: addr(F, 'b'), c: addr(F, 'c'), d: addr(F, 'd'), e: addr(F, 'e') };
  let org, sessionId, bulk, mailA, mailB, deleted = false;

  const addValue = async (placeholder, value) => {
    const input = org.page.getByPlaceholder(placeholder);
    const saved = watchResp(org.page, r => ['POST', 'PUT'].includes(r.request().method()) && /\/fields/.test(new URL(r.url()).pathname));
    await input.fill(value);
    await input.press('Enter');
    const r = await saved;
    expect(r.ok(), `field save ${r.status()}`);
  };

  try {
    await step('setup', '흐름 전용 이벤트 생성 + 테스트 이벤트 (TIX-03, TIX-05)', async () => {
      org = await admin('org'); setPage(org.page);
      // A run that stopped early leaves its event; it is this flow's own, so it goes now.
      const left = S()[`${F}.event`];
      if (left) {
        const all = (await api(org.page, 'GET', '/api/admin/sessions')).body;
        const mine = Array.isArray(all) && all.find(x => x.id === left && x.name.startsWith(`[E2E] ${F} `));
        if (mine) console.log('  removed earlier F28 event', left, await dropEvent(org.page, left));
      }
      sessionId = await createEvent(org.page, name);
      keep(`${F}.event`, sessionId);
      await makeTestEvent(org.page, sessionId);
      return { sessionId };
    });
    await step('fields', '발급 항목: 등급(VIP, 일반)·좌석(A-1, A-2) 값 목록과 추가 항목 `구역` (TIX-10)', async () => {
      await org.page.goto(`/tickets/admin/${sessionId}?tab=settings&sec=fields`);
      await org.page.locator('#settings-fields').waitFor();
      for (const v of ['VIP', '일반']) await addValue('예: VIP · 입력하고 추가', v);
      for (const v of ['A-1', 'A-2']) await addValue('예: A-12 · 입력하고 추가', v);
      await org.page.fill('#field-label', '구역');
      const made = watchResp(org.page, r => r.request().method() === 'POST' && /\/fields$/.test(new URL(r.url()).pathname));
      await org.page.getByRole('button', { name: '항목 추가', exact: true }).click();
      expect((await made).status() === 201, 'custom field');
      await org.page.locator('text=항목을 추가했어요. 발급 화면에서 바로 쓸 수 있습니다.').waitFor({ timeout: 5000 });
    });
    await step('field-dup', '같은 이름의 항목을 또 추가하면 409 `같은 이름의 항목이 이미 있어요.` (−, TIX-10)', async () => {
      const r = await api(org.page, 'POST', `/api/admin/sessions/${sessionId}/fields`, { label: '구역', kind: 'CUSTOM' });
      expect(r.status === 409 && r.body.error === '같은 이름의 항목이 이미 있어요.', `${r.status} ${JSON.stringify(r.body)}`);
    });
    await step('pre-issue', '미리 한 장 발급(d) — 일괄 명단의 같은 주소를 걸러내는지 보기 위해 (TIX-11)', async () => {
      await issueApi(org.page, sessionId, { email: who.d, tier: '일반' });
    });

    await step('bulk-check', '붙여넣기 명단 확인: 형식 오류·이미 있는 주소·파일 안 중복은 `건너뜀` (−, TIX-12)', async () => {
      await org.page.goto(`/tickets/admin/${sessionId}?tab=issue&mode=bulk`);
      const csv = ['이메일,등급,좌석,구역', `${who.a},VIP,A-1,북`, `${who.b},일반,A-2,남`, 'not-an-email,일반,,',
        `${who.c},일반,Z-99,남`, `${who.d},일반,,`, `${who.e},일반,,`, `${who.e},일반,,`].join('\n');
      await org.page.fill('#issue-bulk-text', csv);
      await org.page.getByRole('button', { name: '다음: 확인하기' }).click();
      const tally = org.page.locator('ul.issue-tally');
      await tally.waitFor({ timeout: 10000 });
      await org.page.waitForTimeout(1500); // the "already issued" check runs after the list is read
      const text = (await tally.textContent()).replace(/\s+/g, ' ');
      expect(/발급 4/.test(text), `tally ${text}`);
      expect(/이메일 형식 확인 1 · 건너뜀/.test(text) && /이미 있는 주소 1 · 건너뜀/.test(text) && /파일 안에서 중복 1 · 건너뜀/.test(text), `tally ${text}`);
      return { tally: text };
    });
    await step('bulk-issue', '`4장 발급하기` → 3장 발급, 목록 밖 좌석 행만 실패(`좌석 목록에 없는 값이에요: Z-99`) (−, TIX-12)', async () => {
      const res = watchResp(org.page, r => r.request().method() === 'POST' && /\/tickets\/bulk$/.test(new URL(r.url()).pathname));
      await org.page.getByRole('button', { name: /장 발급하기$/ }).click();
      bulk = await (await res).json();
      expect(bulk.issued === 3 && bulk.failed === 1, JSON.stringify({ i: bulk.issued, f: bulk.failed }));
      const bad = bulk.results.find(r => !r.ok);
      expect(/목록에 없는 값이에요: Z-99/.test(bad.error), bad.error);
      await org.page.locator('#issue-result-title', { hasText: '3장 발급했어요' }).waitFor();
      const notDone = await org.page.locator('.issue-notdone').textContent();
      expect(/Z-99/.test(notDone) && /형식/.test(notDone), notDone.slice(0, 300));
      for (const r of bulk.results.filter(x => x.ok)) keep(`${F}.ticket.${r.email}`, r.ticketId);
    });
    await step('bulk-mail', '`발급한 3명에게 메일 보내기` → 확인 → `3명에게 메일을 보냈어요`; 메일에 등록 기한 문장 없음 (TIX-12)', async () => {
      const before = mailCount();
      await org.page.getByRole('button', { name: '발급한 3명에게 메일 보내기' }).click();
      await org.page.locator('[role=alertdialog]').getByRole('button', { name: '메일 보내기' }).click();
      await org.page.locator('.issue-mail', { hasText: '3명에게 메일을 보냈어요' }).waitFor({ timeout: 15000 });
      mailA = await ticketMail(who.a, { after: before });
      expect(flat(mailA.mail.subject) === flat(`[${name}] 입장권이 발급되었어요`), mailA.mail.subject);
      expect(!/시간 안에 등록해야/.test(mailA.mail.text), 'bulk mail carries the TTL sentence');
      mailB = await ticketMail(who.b, { after: before });
      await ticketMail(who.e, { after: before });
    });

    const refA = () => bulk.results.find(r => r.email === who.a).ticketRef;
    const idA = () => bulk.results.find(r => r.email === who.a).ticketId;
    await step('list-filter', '발급 현황: 4장, 검색(이메일)·`미등록` 칩·표의 등급·좌석·구역 열 (TIX-14)', async () => {
      await org.page.goto(`/tickets/admin/${sessionId}?tab=tickets`);
      const rows = org.page.locator('table.ticket-list tbody tr');
      await rows.first().waitFor({ timeout: 10000 });
      expect(await rows.count() === 4, `rows ${await rows.count()}`);
      const head = await org.page.locator('table.ticket-list thead').textContent();
      expect(/등급/.test(head) && /좌석/.test(head) && /구역/.test(head), head);
      await org.page.getByRole('tab', { name: /미등록/ }).click();
      await pause(800);
      expect(await rows.count() === 4, 'unclaimed filter');
      await org.page.fill('input[type=search][placeholder="참조·좌석·등급·이메일·휴대폰으로 찾기"]', who.b);
      await org.page.waitForFunction(() => document.querySelectorAll('table.ticket-list tbody tr').length === 1, null, { timeout: 5000 });
      const row = await rows.first().textContent();
      expect(row.includes('A-2') && row.includes('일반') && row.includes('남'), row);
    }, { soft: true });

    await step('resend', '상세 `링크 다시 보내기` → `[…] 입장권 링크를 다시 보내 드려요`, 처음과 같은 링크 (TIX-13)', async () => {
      const before = mailCount();
      const detail = await openDetail(org.page, sessionId, refA());
      await detail.getByRole('button', { name: '링크 다시 보내기' }).click();
      await org.page.getByText(/장에 입장권 링크를 다시 보냈어요/).first().waitFor({ timeout: 10000 });
      const again = await ticketMail(who.a, { after: before });
      expect(flat(again.mail.subject) === flat(`[${name}] 입장권 링크를 다시 보내 드려요`), again.mail.subject);
      expect(again.link === mailA.link, 'link changed on resend');
    });
    await step('show-link', '`링크 보기`는 같은 링크를 보여 주고 아무것도 바꾸지 않음 (TIX-15)', async () => {
      const detail = await openDetail(org.page, sessionId, refA());
      await detail.getByRole('button', { name: '링크 보기' }).click();
      await org.page.getByText('보는 것만으로는 아무것도 바뀌지 않아요').waitFor({ timeout: 5000 });
      const shown = await detail.locator('code').first().textContent();
      expect(new URL(shown.trim()).pathname === mailA.link, `shown ${shown.slice(0, 30)}…`);
      const view = await api(org.page, 'GET', `/api${mailA.link}`);
      expect(view.status === 200 && view.body.claimed === false, `${view.status} claimed=${view.body.claimed}`);
    });
    await step('history', '상세의 `입·퇴장 기록`과 `받는 사람`·`등록 아직 안 함` (TIX-14)', async () => {
      const detail = await openDetail(org.page, sessionId, refA());
      const text = await detail.textContent();
      expect(text.includes(who.a) && /아직 안 함/.test(text) && /입·퇴장 기록/.test(text), text.slice(0, 300));
    }, { soft: true });

    await step('delete-ticket', '상세 `삭제` → 확인 `입장권 삭제` → 알림, 링크 404, 같은 주소로 다시 발급 가능 (TIX-18)', async () => {
      const detail = await openDetail(org.page, sessionId, refA());
      await detail.getByRole('button', { name: /^삭제/ }).click();
      const res = watchResp(org.page, r => r.request().method() === 'DELETE' && new URL(r.url()).pathname === `/api/admin/tickets/${idA()}`);
      await org.page.locator('[role=alertdialog]').getByRole('button', { name: '입장권 삭제' }).click();
      expect((await res).ok(), 'delete failed');
      await org.page.getByText(/입장권을 삭제했어요/).first().waitFor({ timeout: 5000 });
      const gone = await api(org.page, 'GET', `/api${mailA.link}`);
      expect(gone.status === 404, `link ${gone.status}`);
      const again = await issueApi(org.page, sessionId, { email: who.a, tier: 'VIP' });
      expect(again.ticketId, 'reissue to same address');
    });
    await step('seat-taken', '이미 발급된 좌석으로 발급하면 409 `A-2 좌석은 이미 발급되었어요.` (−, TIX-10)', async () => {
      const r = await api(org.page, 'POST', `/api/admin/sessions/${sessionId}/tickets`, { email: addr(F, 'seat'), seat: 'A-2', notify: false });
      expect(r.status === 409 && /A-2 좌석은 이미 발급되었어요/.test(r.body.error), `${r.status} ${JSON.stringify(r.body)}`);
    });

    await step('delete-event', '이벤트 설정 `이 이벤트 삭제` → 이름 입력 → `영구 삭제` → 목록으로, 입장권 링크 404 (TIX-20)', async () => {
      await org.page.goto(`/tickets/admin/${sessionId}?tab=settings&sec=delete`);
      await org.page.getByRole('button', { name: '이 이벤트 삭제' }).click();
      const dialog = org.page.locator('[role=alertdialog]');
      const confirm = dialog.getByRole('button', { name: '영구 삭제' });
      expect(await confirm.isDisabled(), 'delete enabled before typing the name');
      await org.page.fill('#confirm-text', name);
      const res = watchResp(org.page, r => r.request().method() === 'DELETE' && new URL(r.url()).pathname === `/api/admin/sessions/${sessionId}`);
      await confirm.click();
      expect((await res).ok(), 'event delete failed');
      deleted = true;
      await org.page.waitForURL(u => u.pathname === '/tickets', { timeout: 10000 });
      const v = await api(org.page, 'GET', `/api${mailB.link}`);
      expect(v.status === 404 && v.body.error === '입장권을 찾을 수 없어요.', `ticket link after delete ${v.status}`);
      await org.page.getByText('이벤트를 삭제했어요.').first().waitFor({ timeout: 5000 });
    });
  } finally {
    if (org && sessionId && !deleted) console.log('  event left in place (not deleted):', sessionId);
  }
});
