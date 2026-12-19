// F36. 장내 채팅과 운영: 입장 전 잠금, 쓰기·답장, 좋아요 인기 고정, 신고 자동 가림, 공지·알림, 제한·차단, 쿨다운, 퇴장 뒤 쓰기
import { flow, launch, api, expect, pause } from '../lib.mjs';
import {
  consoleCtx, createTestEvent, holder, own, staffMove, text, seen, waitFrame, confirmDialog, RUN,
} from '../lib-f.mjs';

const F = 'F36';

await flow(F, '장내 채팅과 운영', async ({ step, setPage }) => {
  await launch();
  const { page: con } = await consoleCtx('F36-console');
  setPage(con);
  let sid, a, b, c;
  const tag = `E2E ${RUN}`;
  const MSG_A = `${tag} 안녕하세요 A`, MSG_R = `${tag} 반가워요 B`, MSG_X = `${tag} 신고될 글`, MSG_C = `${tag} C의 글`;
  const NOTICE = `[E2E] ${RUN} 공지: 테스트 이벤트 안내`;
  const tokenPath = h => `/api/tickets/${h.link.split('/tickets/')[1]}`;
  const openChat = async h => {
    await h.page.goto(`${h.link}?view=chat`);
    await h.page.locator('.chat-room').waitFor();
  };
  const write = async (h, body) => {
    await h.page.fill('#chat-text', body);
    await h.page.locator('button.cr-send').click();
    await h.page.locator('article.cr-line.mine').filter({ hasText: body }).first().waitFor({ timeout: 10000 });
  };
  const line = (h, body) => h.page.locator('article.cr-line').filter({ hasText: body }).first();
  const sheetFor = async (h, body) => {
    await line(h, body).locator('button.cr-bubble').click();
    const sheet = h.page.locator('section.cr-sheet[role=dialog]');
    await sheet.waitFor();
    return sheet;
  };
  const closeSheet = async h => {
    const x = h.page.locator('section.cr-sheet button.cr-sheet-close');
    if (await x.isVisible().catch(() => false)) await x.click();
  };
  const rules = async body => {
    await con.goto(`/tickets/admin/${own(F)}?tab=chat`);
    const form = con.locator('form').filter({ has: con.locator('input[name=cooldownSeconds]') });
    for (const [k, v] of Object.entries(body)) await form.locator(`input[name=${k}]`).fill(String(v));
    await form.getByRole('button', { name: '저장하고 바로 적용' }).click();
    await seen(con, '채팅 규칙을 저장했어요. 바로 적용돼요.');
  };
  const feedRow = body => con.locator('table.chat-feed tr').filter({ hasText: body }).first();

  await step('setup', '테스트 이벤트와 보유자 A·B·C(휴대폰 등록)', async () => {
    sid = (await createTestEvent(con, F)).id;
    a = await holder(con, F, sid, 'a');
    b = await holder(con, F, sid, 'b');
    c = await holder(con, F, sid, 'c');
    return { sid };
  });

  await step('locked', '(−) 입장 전에는 채팅 탭이 `채팅 · 입장 후 이용`으로 잠김, API 403 (TIX-30, COMM-02)', async () => {
    setPage(a.page);
    await a.page.goto(a.link);
    const tab = a.page.locator('nav.ticket-tabs').getByRole('button', { name: '채팅 · 입장 후 이용' });
    expect(await tab.isDisabled(), 'chat tab enabled');
    await a.page.getByText('입장하면 장내 채팅과 알림판이 열려요.').waitFor();
    const r = await api(a.page, 'GET', `${tokenPath(a)}/community/chat?after=0`);
    expect(r.status === 403 && /입장한 뒤에 볼 수 있어요/.test(r.body.error || ''), `${r.status} ${JSON.stringify(r.body)}`);
  });

  await step('rules', '채팅 규칙: 입력 간격 0초, 인기 고정 좋아요 2, 자동 가림 신고 2 (COMM-10)', async () => {
    setPage(con);
    await rules({ cooldownSeconds: 0, hotLikes: 2, reportHide: 2 });
  });

  await step('enter', '콘솔 발급 현황 상세의 `입장 처리`로 A 입장, B·C도 입장 (TIX-19)', async () => {
    await con.goto(`/tickets/admin/${own(F)}?tab=tickets`);
    await con.locator('button.ticket-ref').filter({ hasText: a.ticket.ticketRef }).first().click();
    const detail = con.locator(`aside.ticket-detail[aria-label="${a.ticket.ticketRef} 상세"]`);
    await detail.getByRole('button', { name: '입장 처리' }).click();
    await seen(con, `${a.ticket.ticketRef} 입장 처리했어요.`);
    await staffMove(con, F, b.ticket.ticketId, 'IN');
    await staffMove(con, F, c.ticket.ticketId, 'IN');
  });

  await step('write', 'A가 쓰면 B 화면에 WS CHAT으로 나타남 (COMM-03)', async () => {
    setPage(a.page);
    await openChat(a); await openChat(b); await openChat(c);
    const since = Date.now();
    await write(a, MSG_A);
    await waitFrame(b.page, 'CHAT', { since });
    await line(b, MSG_A).waitFor({ timeout: 10000 });
    const nick = await text(a.page.locator('span.cr-me'));
    return { nickname: nick };
  });

  await step('reply', 'B가 A 글에 답장 → A 화면에 인용과 함께 보임', async () => {
    setPage(b.page);
    const sheet = await sheetFor(b, MSG_A);
    await sheet.getByRole('button', { name: '답장하기' }).click();
    await b.page.locator('.cr-replying').waitFor();
    await write(b, MSG_R);
    await line(a, MSG_R).locator('.cr-quote').filter({ hasText: MSG_A }).waitFor({ timeout: 10000 });
  });

  await step('hot', '좋아요 2개(B·C) → A 글이 인기로 자동 고정 (COMM-04)', async () => {
    for (const h of [b, c]) {
      const sheet = await sheetFor(h, MSG_A);
      await sheet.getByRole('button', { name: /좋아요/ }).click();
      await pause(600);
      await closeSheet(h);
    }
    await waitFrame(a.page, 'CHAT', { since: Date.now() - 5000 });
    await line(a, MSG_A).locator('.cr-hot').waitFor({ timeout: 10000 });
    await a.page.locator('.cr-pin-bar').waitFor();
  });

  await step('own-like', '(−) 내 글에는 좋아요를 누를 수 없음 (400)', async () => {
    const list = await api(a.page, 'GET', `${tokenPath(a)}/community/chat?after=0`);
    const mineMsg = list.body.messages.find(m => m.body === MSG_A);
    const r = await api(a.page, 'POST', `${tokenPath(a)}/community/chat/${mineMsg.id}/like`);
    expect(r.status === 400 && /내 메시지에는 누를 수 없어요/.test(r.body.error || ''), `${r.status} ${JSON.stringify(r.body)}`);
  }, { soft: true });

  await step('report', '신고 2건(B·C) → A의 두 번째 글이 자동으로 가려짐, WS CHAT_HIDE (COMM-05)', async () => {
    setPage(a.page);
    await write(a, MSG_X);
    await line(b, MSG_X).waitFor({ timeout: 10000 });
    await line(c, MSG_X).waitFor({ timeout: 10000 });
    const since = Date.now();
    for (const h of [b, c]) {
      const sheet = await sheetFor(h, MSG_X);
      await sheet.getByRole('button', { name: '신고하기' }).click(); // window.confirm is accepted
      await pause(800);
      await closeSheet(h);
    }
    await waitFrame(b.page, 'CHAT_HIDE', { since });
    await line(b, MSG_X).waitFor({ state: 'detached', timeout: 10000 });
  });

  await step('console-feed', '콘솔 메시지 피드: 가려짐·신고 표시, `다시 보이기`로 되살림, `고정` (COMM-08)', async () => {
    setPage(con);
    await con.goto(`/tickets/admin/${own(F)}?tab=chat`);
    const row = feedRow(MSG_X);
    const st = await text(row);
    expect(/가려짐/.test(st) && st.includes(a.ticket.ticketRef), st);
    const since = Date.now();
    await row.getByRole('button', { name: '다시 보이기' }).click();
    await seen(con, /다시 보|보이게/);
    await waitFrame(b.page, 'CHAT', { since });
    await line(b, MSG_X).waitFor({ timeout: 10000 });
    await feedRow(MSG_R).getByRole('button', { name: '고정' }).click();
    await con.locator('#chat-pinned').locator('xpath=..').getByText(MSG_R).first().waitFor({ timeout: 10000 });
    return { row: st.slice(0, 120) };
  });

  await step('notice', '공지(고정 + 알림판 + 입장권 화면에 알림) → 보유자 ALERT 배너, 알림판 글 (COMM-06, COMM-07)', async () => {
    await a.page.goto(a.link);
    const since = Date.now();
    await con.fill('#chat-notice', NOTICE);
    const checks = con.locator('form').filter({ has: con.locator('#chat-notice') }).locator('.console-checks');
    await checks.getByRole('checkbox', { name: /알림판에도 올리기/ }).check();
    await checks.getByRole('checkbox', { name: /입장권 화면에 알림/ }).check();
    await con.getByRole('button', { name: '공지 보내기' }).click();
    await seen(con, '공지를 보내고 모든 입장권 화면에 알렸어요.');
    await waitFrame(a.page, 'ALERT', { since });
    const alert = await text(a.page.locator('aside.ticket-alert'));
    expect(alert.includes(NOTICE) && /운영팀 알림/.test(alert), alert);
    await a.page.goto(`${a.link}?view=ads`);
    await a.page.getByText(NOTICE).first().waitFor({ timeout: 10000 });
    await a.page.goto(`${a.link}?view=chat`);
    await a.page.locator('.cr-pin-bar').click();
    await a.page.locator('ul.cr-pin-list li.notice').filter({ hasText: NOTICE }).waitFor();
  });

  await step('alert-dismiss', '알림 닫기 → 새로고침해도 다시 안 보임 (로컬)', async () => {
    setPage(a.page);
    await a.page.goto(a.link);
    await a.page.getByRole('button', { name: '알림 닫기' }).click();
    await a.page.reload();
    await a.page.locator('.ticket-card, .access-card').first().waitFor();
    await pause(1500);
    expect(!(await a.page.locator('aside.ticket-alert').isVisible()), 'alert shown again');
  }, { soft: true });

  await step('alert-off', '콘솔에서 공지 알림 내리기', async () => {
    setPage(con);
    await con.goto(`/tickets/admin/${own(F)}?tab=chat`);
    await feedRow(NOTICE).getByRole('button', { name: '알림 내리기' }).click();
    await seen(con, /내렸어요/);
  }, { soft: true });

  await step('mute', 'C를 채팅 제한 → C는 쓰지 못함(문구, API 403), 읽기는 됨 (COMM-09)', async () => {
    setPage(c.page);
    await openChat(c);
    await write(c, MSG_C);
    await con.goto(`/tickets/admin/${own(F)}?tab=chat`);
    await feedRow(MSG_C).getByRole('button', { name: '채팅 제한' }).click();
    await seen(con, /채팅 쓰기를 막았어요/);
    await c.page.reload();
    await c.page.locator('p.cr-blocked').filter({ hasText: '운영팀이 이 입장권의 채팅 쓰기를 막았어요.' }).waitFor({ timeout: 10000 });
    await line(c, MSG_A).waitFor();
    const r = await api(c.page, 'POST', `${tokenPath(c)}/community/chat`, { body: `${tag} 제한 중 글` });
    expect(r.status === 403, `post while muted ${r.status}`);
  });

  await step('ban', 'C를 차단 → B 화면에서 C의 글이 사라지고 C에게 차단 문구 (WS CHAT_HIDE)', async () => {
    setPage(con);
    await feedRow(MSG_C).getByRole('button', { name: '차단' }).click();
    const since = Date.now();
    await confirmDialog(con, '차단');
    await seen(con, /채팅에서 차단했어요/);
    await waitFrame(b.page, 'CHAT_HIDE', { since });
    await line(b, MSG_C).waitFor({ state: 'detached', timeout: 10000 });
    await c.page.reload();
    await c.page.locator('p.cr-blocked.banned').waitFor({ timeout: 10000 });
  });

  await step('rules-copy', '채팅 규칙 문구가 서버 동작과 맞음 (퇴장해도 쓸 수 있으니 "장내에 있을 때만 쓸 수 있어요"가 아니어야 함)', async () => {
    setPage(a.page);
    await openChat(a);
    await a.page.getByRole('button', { name: '채팅 규칙' }).click();
    const t = await text(a.page.locator('ul.cr-rules'));
    expect(!/장내에 있을 때만 쓸 수 있어요/.test(t), `규칙: ${t}`);
  }, { soft: true });

  await step('after-exit', 'A가 퇴장한 뒤에도 쓸 수 있음 (서버 기준, 기대값 주의)', async () => {
    await staffMove(con, F, a.ticket.ticketId, 'OUT');
    await openChat(a);
    await write(a, `${tag} 퇴장 뒤 글`);
  });

  await step('cooldown', '(−) 입력 간격 60초로 바꾸면 바로 다시 쓸 때 429', async () => {
    setPage(con);
    await rules({ cooldownSeconds: 60 });
    setPage(b.page);
    await openChat(b);
    // B wrote less than a minute ago, or writes now; either way the next one is too soon.
    let r = await api(b.page, 'POST', `${tokenPath(b)}/community/chat`, { body: `${tag} 쿨다운 첫 글` });
    if (r.status < 300) r = await api(b.page, 'POST', `${tokenPath(b)}/community/chat`, { body: `${tag} 쿨다운 둘째 글` });
    expect(r.status === 429 && /초 뒤에 보낼 수 있어요/.test(r.body.error || ''), `${r.status} ${JSON.stringify(r.body)}`);
    await b.page.reload();
    await b.page.locator('span.cr-timer[role=timer]').waitFor({ timeout: 10000 });
  });
});
