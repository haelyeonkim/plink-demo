// F22. Multi-day schedule and passes: three days from today (KST), a pass that admits
// today and one for tomorrow only, edited in the console's 일정 section. The holder's
// day strip and the gate both follow the schedule; closing today or moving today's
// opening later refuses entry, while leaving is always allowed.
import { flow, launch, api, expect, pickDay, pickerValue } from '../lib.mjs';
import {
  organiser, call, createEvent, issueTicket, phone, claim, openQr, closeQr, mint, addGate, tablet,
  connectGate, scan, scanHolder, removeGates, kst, kstDate, holderView,
} from '../lib-e.mjs';

const F = 'F22';
const hhmm = minutes => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

await flow(F, '여러 날 일정과 입장권 종류', async ({ step, setPage }) => {
  await launch();
  const { page: admin } = await organiser('org');
  setPage(admin);
  const c = {};
  const now = kst();
  const nowMin = now.hour * 60 + now.minute;
  const today = kstDate(0), tomorrow = kstDate(1), after = kstDate(2);
  const sched = () => admin.locator('#settings-schedule');
  const row = i => sched().locator('table.schedule-table tbody tr').nth(i);
  const saveDays = async () => {
    await sched().getByRole('button', { name: '일정 저장' }).click();
    await admin.getByText('일정을 저장했어요. 입장권과 게이트에 바로 반영돼요.').first().waitFor({ timeout: 10000 });
  };
  const sid = () => c.ev.id;
  const getSchedule = () => call(admin, 'GET', `/api/admin/sessions/${sid()}/schedule`);
  const denied = (v, re) => expect(v.headline === '거부' && re.test(v.detail), `got ${v.headline} · ${v.detail}`);
  const present = async (holder, t, dir) => {
    const [, , s, k] = new URL(t.url).pathname.split('/');
    const r = await api(holder.page, 'POST', `/api/tickets/${s}/${k}/present`, { direction: dir });
    expect(r.status === 200, `present ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  try {
    await step('setup', '테스트 이벤트와 겸용 게이트', async () => {
      c.ev = await createEvent(admin, F);
      c.gate = await addGate(admin, F, sid(), 'bi');
      return { today, nowKst: now.hhmm };
    });

    await step('days-ui', '콘솔 일정: 여러 날 진행하기 → 오늘부터 3일, 오늘은 이미 열림(마감 23:59) → 일정 저장', async () => {
      await admin.goto(`/tickets/admin/${sid()}?tab=settings`);
      await sched().getByRole('button', { name: '여러 날 진행하기' }).click();
      // Start and end are the site's calendar (ScheduleSettings: DateField #schedule-first /
      // #schedule-last, first ≤ last). The end goes first so the start's max already allows today.
      await pickDay(admin, '#schedule-last', after);
      await pickDay(admin, '#schedule-first', today);
      expect((await pickerValue(admin, '#schedule-first')).includes(`${Number(today.slice(5, 7))}. ${Number(today.slice(8))} (`), 'first day not shown');
      await sched().locator('.schedule-span', { hasText: '3일 · 운영 3일' }).waitFor({ timeout: 5000 });
      await row(0).locator('input[type=time]').nth(0).fill(hhmm(Math.max(0, nowMin - 60)));
      await row(0).locator('input[type=time]').nth(1).fill('23:59');
      await saveDays();
      const s = await getSchedule();
      expect(s.days.length === 3 && s.days[0].date === today && s.days[2].date === after, JSON.stringify(s.days).slice(0, 300));
      return s.days.map(d => `${d.date} ${d.opensAt ?? ''}-${d.closesAt ?? ''}`);
    });

    await step('pass-add-empty', '종류 추가로 만든 종류는 전 일정(days=null)으로 시작한다 (E-1 수정 확인)', async () => {
      await sched().getByRole('button', { name: '종류 추가' }).click();
      await sched().locator('.pass-row').first().waitFor({ timeout: 10000 });
      const s = await getSchedule();
      c.p1 = s.passes[0];
      const summary = (await sched().locator('.pass-row').first().locator('.pass-summary').textContent()).trim();
      c.emptyPass = { days: c.p1.days, summary };
      expect(c.p1.days === null, `new pass admits no day: days=${JSON.stringify(c.p1.days)}, "${summary}"`);
    }, { soft: true });

    await step('passes-ui', '종류 두 개: "오늘권"(오늘·내일)과 "내일만"(내일) 저장', async () => {
      if (!c.p1) {
        await sched().getByRole('button', { name: '종류 추가' }).click();
        await sched().locator('.pass-row').first().waitFor();
      }
      const editPass = async (i, name, chips) => {
        const r = sched().locator('.pass-row').nth(i);
        await r.locator('input[aria-label="입장권 종류 이름"]').fill(name);
        const group = r.locator('.chip-row');
        if (await group.getByRole('button', { name: '전 일정' }).getAttribute('aria-pressed') === 'true') {
          await group.getByRole('button', { name: '전 일정' }).click();
        }
        for (const d of chips) {
          const [, m, dd] = d.split('-').map(Number);
          await group.locator('button', { hasText: `${m}.${dd} (` }).click();
        }
        await r.getByRole('button', { name: '저장' }).click();
        await admin.getByText(`'${name}'을(를) 저장했어요.`).first().waitFor({ timeout: 10000 });
      };
      await editPass(0, '오늘권', [today, tomorrow]);
      await sched().getByRole('button', { name: '종류 추가' }).click();
      await sched().locator('.pass-row').nth(1).waitFor();
      await editPass(1, '내일만', [tomorrow]);
      const s = await getSchedule();
      c.today = s.passes.find(p => p.name === '오늘권');
      c.tomorrow = s.passes.find(p => p.name === '내일만');
      expect(JSON.stringify(c.today?.days) === JSON.stringify([today, tomorrow]) && JSON.stringify(c.tomorrow?.days) === JSON.stringify([tomorrow]),
        JSON.stringify(s.passes));
    });

    await step('issue', '종류별로 발급하고 휴대폰에서 등록', async () => {
      c.tA = await issueTicket(admin, F, sid(), 'today', { pass: c.today.id });
      c.tB = await issueTicket(admin, F, sid(), 'tomorrow', { pass: c.tomorrow.id });
      c.A = await phone('today'); c.B = await phone('tomorrow');
      await claim(c.A.page, c.tA.url); await claim(c.B.page, c.tB.url);
      c.tab = await tablet('gate');
      await connectGate(c.tab.page, c.gate.setupUrl, c.gate.setupCode);
    });

    await step('strip-today', '"오늘권" 보유자: 입장 가능일 표시에 종류 이름과 오늘, 입장하기 활성', async () => {
      const p = c.A.page;
      const strip = p.locator('section.ticket-days-strip');
      expect((await strip.locator('.ticket-pass').textContent()).trim() === '오늘권', 'pass name');
      expect(await strip.locator('li').count() === 3, 'three days');
      await strip.locator('li.is-today[aria-current=date]', { hasText: '오늘' }).waitFor({ timeout: 5000 });
      expect(await strip.locator('li').nth(2).locator('small').first().textContent() === '입장 불가', 'day 3 should read 입장 불가');
      expect(await p.getByRole('button', { name: '입장하기', exact: true }).isEnabled(), '입장하기 disabled');
    }, { soft: true });

    const nextDay = (() => { const [, m, d] = tomorrow.split('-').map(Number); return `${m}.${d} (`; })();
    await step('strip-tomorrow', '(−) "내일만" 보유자: 오늘 · 입장 불가, 다음 입장일 안내, 입장하기 비활성', async () => {
      const p = c.B.page;
      await p.locator('section.ticket-days-strip li.is-today-off', { hasText: '오늘 · 입장 불가' }).waitFor({ timeout: 5000 });
      const msg = (await p.locator('p.ticket-not-today').textContent()).trim();
      expect(msg.startsWith(`오늘은 이 입장권으로 입장할 수 없어요. 내일만 · 다음 입장일은 ${nextDay}`), msg);
      expect(await p.getByRole('button', { name: '입장하기', exact: true }).isDisabled(), '입장하기 enabled');
      return msg;
    }, { soft: true });

    await step('enter-today', '"오늘권"은 게이트에서 입장', async () => {
      const g = await openQr(c.A.page, 'IN'); expect(g.status === 200, `present ${g.status}`);
      const v = await scanHolder(c.tab.page, c.A.page);
      expect(v.headline === '입장', `got ${v.headline} · ${v.detail}`);
    });

    await step('deny-tomorrow', '(−) "내일만"의 입장 코드는 게이트가 거부 (다음 입장일 안내)', async () => {
      const v = await scan(c.tab.page, mint(await present(c.B, c.tB, 'IN')));
      denied(v, new RegExp(`^오늘은 이 입장권으로 입장할 수 없어요\\. 내일만 · 다음 입장일은 ${nextDay.replace(/[.(]/g, '\\$&')}`));
    }, { soft: true });

    await step('close-today-ui', '콘솔에서 오늘을 휴관으로 바꿔 저장', async () => {
      await admin.reload();
      await row(0).locator('label.console-switch input').uncheck();
      await row(0).locator('label.console-switch', { hasText: '휴관' }).waitFor();
      await saveDays();
      const s = await getSchedule();
      expect(s.days[0].closed === true, JSON.stringify(s.days[0]));
    });

    await step('exit-closed', '휴관이어도 퇴장은 된다', async () => {
      await c.A.page.reload();
      const g = await openQr(c.A.page, 'OUT'); expect(g.status === 200, `present ${g.status}`);
      const v = await scanHolder(c.tab.page, c.A.page);
      expect(v.headline === '퇴장', `got ${v.headline} · ${v.detail}`);
    });

    await step('deny-closed', '(−) 휴관일 재입장: 화면은 입장하기 비활성, 게이트는 거부', async () => {
      await c.A.page.reload();
      await c.A.page.locator('h2 .pill', { hasText: '장외' }).waitFor({ timeout: 10000 });
      const msg = (await c.A.page.locator('p.ticket-not-today').textContent({ timeout: 5000 })).trim();
      expect(/^오늘은 이 입장권으로 입장할 수 없어요\. 오늘권 · 다음 입장일은/.test(msg), msg);
      expect(await c.A.page.getByRole('button', { name: '입장하기', exact: true }).isDisabled(), '입장하기 enabled');
      const v = await scan(c.tab.page, mint(await present(c.A, c.tA, 'IN')));
      denied(v, /^오늘은 이 입장권으로 입장할 수 없어요\. 오늘권 · 다음 입장일은/);
      return msg;
    }, { soft: true });

    const later = hhmm(Math.min(23 * 60 + 30, nowMin + 120));
    await step('opens-later', `(−) 오늘을 다시 운영하되 입장 시작을 ${later}로 → 입장 시작 전이에요`, async () => {
      await admin.reload();
      await row(0).locator('label.console-switch input').check();
      await row(0).locator('input[type=time]').nth(0).fill(later);
      await saveDays();
      await c.A.page.reload();
      const msg = (await c.A.page.locator('p.ticket-not-today').textContent({ timeout: 5000 })).trim();
      expect(msg === `입장 시작 전이에요. 오늘은 ${later}부터 입장할 수 있어요.`, msg);
      const v = await scan(c.tab.page, mint(await present(c.A, c.tA, 'IN')));
      denied(v, new RegExp(`^입장 시작 전이에요\\. 오늘은 ${later}부터 입장할 수 있어요\\.`));
    }, { soft: true });

    await step('pass-delete-guard', '(−) 발급된 종류는 지울 수 없다 (버튼 비활성, API 409)', async () => {
      await admin.reload();
      const r = sched().locator('.pass-row').nth(0);
      expect(await r.getByRole('button', { name: '삭제' }).isDisabled(), '삭제 enabled');
      const res = await api(admin, 'DELETE', `/api/admin/sessions/${sid()}/schedule/passes/${c.today.id}`);
      expect(res.status === 409 && /이 종류로 발급된 입장권이 1장 있어서 지울 수 없어요/.test(res.body.error), `${res.status} ${JSON.stringify(res.body)}`);
    }, { soft: true });
  } finally {
    await step('cleanup', '이 흐름의 게이트 삭제', async () => ({ gates: await removeGates(admin, F) }), { soft: true });
  }
});
