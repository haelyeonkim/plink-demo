// F37. 알림판(운영 글, 조회수), 부스 글 승인·반려, 행사장 탭(섹션 추가·순서·공개·삭제, 지도·장소·타임테이블·안내문·링크)
import { flow, launch, api, expect, pause, pickDay, pickerValue } from '../lib.mjs';
import {
  consoleCtx, createTestEvent, createBooth, holder, boothManager, own, staffMove, text, seen, waitFrame, cleanup,
  pngFile, RUN,
} from '../lib-f.mjs';

const F = 'F37';

await flow(F, '알림판·부스 글 승인·행사장 탭', async ({ step, setPage }) => {
  await launch();
  const { page: con } = await consoleCtx('F37-console');
  setPage(con);
  let sid, a, booth, mgr, photo;
  const OP = `[E2E] ${RUN} 운영 글`, BOOTH_AD = `[E2E] ${RUN} 부스 할인`;
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const holderAds = async () => (await api(a.page, 'GET', `/api/tickets/${a.link.split('/tickets/')[1]}/community/ads`)).body;
  const adsHas = async title => JSON.stringify(await holderAds()).includes(title);
  const adRow = title => con.locator('table tr').filter({ hasText: title }).first();

  try {
    await step('setup', '테스트 이벤트, 보유자 A(입장), 부스와 부스 관리자(OTP+패스키)', async () => {
      sid = (await createTestEvent(con, F)).id;
      a = await holder(con, F, sid, 'a');
      await a.ctx.addInitScript(() => {
        window.__geo = 0;
        const g = navigator.geolocation;
        if (g) {
          const wrap = fn => (...args) => { window.__geo++; return fn.apply(g, args); };
          g.getCurrentPosition = wrap(g.getCurrentPosition); g.watchPosition = wrap(g.watchPosition);
        }
      });
      await staffMove(con, F, a.ticket.ticketId, 'IN');
      booth = await createBooth(con, F, sid, `[E2E] ${RUN} 굿즈샵`, 'E2E 1층');
      mgr = await boothManager(con, F, booth);
      photo = await pngFile(`F37-${RUN}`, 'E2E photo');
      return { sid };
    });

    await step('op-post', '콘솔 운영 글(사진 포함) 올리기 → 보유자 알림판에 WS ADS로 나타남 (LIVE-02, LIVE-01)', async () => {
      await a.page.goto(`${a.link}?view=ads`);
      await a.page.locator('.ad-board').waitFor();
      await con.goto(`/tickets/admin/${own(F)}?tab=ads`);
      await con.getByRole('button', { name: '운영 글 쓰기' }).click();
      const form = con.locator('form.ad-form');
      await form.locator('input[name=title]').fill(OP);
      await form.locator('textarea[name=body]').fill('E2E 운영 글 본문입니다.');
      await form.locator('input[type=file]').setInputFiles(photo);
      await form.getByText('사진 빼기').waitFor({ timeout: 20000 });
      const since = Date.now();
      await form.getByRole('button', { name: '올리기' }).click();
      await seen(con, /올렸어요|게시/);
      await waitFrame(a.page, 'ADS', { since });
      await a.page.locator('ul.ad-list').getByText(OP).waitFor({ timeout: 10000 });
      const thumb = await a.page.locator('ul.ad-list li').filter({ hasText: OP }).locator('img.ad-thumb').count();
      expect(thumb === 1, 'no thumbnail');
    });

    await step('views', '보유자가 글을 열면 조회 1, 다시 열어도 1 (중복 제외)', async () => {
      setPage(a.page);
      await a.page.locator('ul.ad-list li').filter({ hasText: OP }).locator('button').first().click();
      const meta1 = await text(a.page.locator('article.ad-detail p.ad-meta'));
      await a.page.locator('button.ad-back').click();
      await a.page.locator('ul.ad-list li').filter({ hasText: OP }).locator('button').first().click();
      const meta2 = await text(a.page.locator('article.ad-detail p.ad-meta'));
      expect(/조회 1$/.test(meta1) && /조회 1$/.test(meta2), `${meta1} / ${meta2}`);
      setPage(con);
      await con.reload();
      const row = await text(adRow(OP));
      return { meta: meta2, row: row.slice(0, 100) };
    });

    await step('booth-post', '부스 관리자 `알림판` 탭에서 할인 글 승인 요청 → 콘솔 `승인 대기 1건` (BOOTH-14, LIVE-03)', async () => {
      setPage(mgr.page);
      await mgr.page.locator('nav.booth-tabs').getByRole('button', { name: '알림판' }).click();
      await mgr.page.locator('[role=radiogroup][aria-label=분류]').getByRole('radio', { name: '할인·혜택' }).click();
      await mgr.page.fill('#bb-title', BOOTH_AD);
      await mgr.page.fill('#bb-body', '굿즈 10% 할인 (E2E)');
      await mgr.page.getByRole('button', { name: '승인 요청' }).click();
      await mgr.page.getByText('승인 대기').first().waitFor();
      setPage(con);
      await con.goto(`/tickets/admin/${own(F)}?tab=ads`);
      await con.locator('nav.event-nav').getByLabel(/승인 대기 1건/).first().waitFor({ timeout: 10000 })
        .catch(async () => { expect(/승인 대기\s*1/.test(await text(con.locator('#ad-review-title'))), 'no pending badge'); });
      expect(!(await adsHas(BOOTH_AD)), 'pending post visible to holder');
    });

    await step('reject', '(−) 반려(사유 포함) → 보유자에게 안 보이고 관리자에게 반려 사유', async () => {
      const item = con.locator('section.ad-review li, section.ad-review article, section.ad-review div').filter({ hasText: BOOTH_AD }).last();
      await con.locator('section.ad-review').getByRole('button', { name: '반려', exact: true }).first().click();
      await con.locator('section.ad-review input[id^=reject-]').fill('E2E 반려 사유: 문구 수정');
      await con.locator('section.ad-review').getByRole('button', { name: '반려하기' }).click();
      await seen(con, /반려/);
      expect(!(await adsHas(BOOTH_AD)), 'rejected post visible to holder');
      await mgr.page.reload();
      await mgr.page.locator('nav.booth-tabs').getByRole('button', { name: '알림판' }).click();
      await mgr.page.getByText(/반려 사유: E2E 반려 사유/).first().waitFor({ timeout: 10000 });
      return { item: await item.count() };
    });

    await step('approve', '관리자가 고쳐서 다시 요청 → 콘솔 승인 → 보유자 알림판에 보임 (WS ADS)', async () => {
      setPage(mgr.page);
      await mgr.page.locator('li, article').filter({ hasText: BOOTH_AD }).getByRole('button', { name: '고치기' }).first().click();
      await mgr.page.fill('#bb-body', '굿즈 10% 할인 (E2E, 수정)');
      await mgr.page.getByRole('button', { name: '고쳐서 다시 요청' }).click();
      await mgr.page.getByText('승인 대기').first().waitFor();
      setPage(con);
      await con.goto(`/tickets/admin/${own(F)}?tab=ads`);
      await a.page.goto(`${a.link}?view=ads`);
      const since = Date.now();
      await con.locator('section.ad-review').getByRole('button', { name: '승인', exact: true }).first().click();
      await seen(con, `'${BOOTH_AD}' 글을 승인했어요. 관람객 알림판에 게시돼요.`);
      await waitFrame(a.page, 'ADS', { since });
      await a.page.locator('ul.ad-list').getByText(BOOTH_AD).waitFor({ timeout: 10000 });
    });

    await step('hide-delete', '운영 글 내리기 → 보유자에게 사라짐, 삭제(확인창) → 콘솔 목록에서 사라짐', async () => {
      await adRow(OP).getByRole('button', { name: '내리기' }).click();
      await seen(con, '알림판에서 내렸어요.');
      expect(!(await adsHas(OP)), 'hidden post still visible');
      await adRow(OP).getByRole('button', { name: '삭제' }).click();
      await adRow(OP).waitFor({ state: 'detached', timeout: 10000 });
    });

    // ---- 행사장 ----
    const venueRows = () => con.locator('table tbody tr');
    const addSection = async (label, name) => {
      await con.goto(`/tickets/admin/${own(F)}?tab=venue`);
      await con.getByRole('button', { name: '섹션 추가' }).click();
      await con.locator('section[aria-label="추가할 섹션 종류"]').getByRole('button', { name: new RegExp(`^${label}`) }).click();
      const editor = con.locator('form.venue-editor');
      await editor.waitFor();
      await editor.getByLabel('섹션 이름').fill(name);
      return editor;
    };
    const save = async (editor, name) => {
      await editor.getByRole('button', { name: '저장', exact: true }).click();
      await seen(con, `'${name}' 섹션을 저장했어요.`);
    };
    const S = { text: '[E2E] 안내문', link: '[E2E] 링크', time: '[E2E] 타임테이블', map: '[E2E] 지도', places: '[E2E] 장소 목록', gone: '[E2E] 지울 안내' };

    await step('venue-text-link', '안내문·링크 섹션 추가 (VENUE-01, VENUE-02)', async () => {
      let ed = await addSection('안내문', S.text);
      await ed.getByLabel('내용').fill('E2E 안내: 물품 보관소는 1층에 있어요.');
      await save(ed, S.text);
      ed = await addSection('링크', S.link);
      await ed.getByLabel('주소').fill('https://example.com/e2e');
      await save(ed, S.link);
      ed = await addSection('안내문', S.gone);
      await ed.getByLabel('내용').fill('지울 섹션');
      await save(ed, S.gone);
    });

    await step('venue-timetable', '타임테이블: 오늘 날짜, 10:00–11:00·14:00–15:00 일정 (VENUE-05)', async () => {
      const ed = await addSection('타임테이블', S.time);
      await ed.getByRole('button', { name: '날짜 추가' }).click();
      // The day is the site's calendar (ConsoleVenue: DateField ariaLabel "날짜", no id of its own).
      const dayField = 'form.venue-editor .venue-day-row button.dp-trigger-main[aria-label^="날짜"]';
      await pickDay(con, dayField, today);
      const shown = await pickerValue(con, dayField);
      expect(shown.includes(`${Number(today.slice(5, 7))}. ${Number(today.slice(8))} (`), `day shown as "${shown}"`);
      for (const [start, end, name] of [['10:00', '11:00', 'E2E 아침 공연'], ['14:00', '15:00', 'E2E 오후 공연']]) {
        await ed.getByRole('button', { name: '일정 추가' }).click();
        const row = ed.locator('table.venue-items-table tbody tr').last();
        await row.locator('input[aria-label="시작"]').fill(start);
        await row.locator('input[aria-label="끝"]').fill(end);
        await row.locator('input[aria-label="일정 이름"]').fill(name);
      }
      await save(ed, S.time);
    });

    await step('venue-map', '지도: 층 이름과 도면 이미지 업로드 (VENUE-03)', async () => {
      const ed = await addSection('지도', S.map);
      if (await ed.getByRole('button', { name: '+ 층 추가' }).isVisible() && !(await ed.getByLabel('층 이름').count())) {
        await ed.getByRole('button', { name: '+ 층 추가' }).click();
      }
      await ed.getByLabel('층 이름').fill('1층');
      await ed.locator('label.btn-tiny input[type=file]').setInputFiles(photo);
      await ed.getByRole('button', { name: '도면 이미지 빼기' }).waitFor({ timeout: 20000 });
      await save(ed, S.map);
    }, { soft: true });

    await step('venue-places', '장소 목록: 지도 연결, 표시(태그), 장소 2곳, 핀 찍기 (VENUE-04)', async () => {
      const ed = await addSection('장소 목록', S.places);
      const mapOpt = await ed.locator('select').first().locator('option').filter({ hasText: S.map }).count();
      if (mapOpt) await ed.locator('select').first().selectOption({ label: S.map });
      const tags = ed.getByLabel('관람객이 거를 수 있는 표시');
      await tags.fill('장애인용, 기저귀 교환대');
      await tags.blur();
      for (const [name, tag] of [['E2E 화장실', '장애인용'], ['E2E 수유실', '기저귀 교환대']]) {
        await ed.getByRole('button', { name: '장소 추가' }).click();
        const row = ed.locator('.venue-place-row').last();
        await row.locator('input[aria-label="장소 이름"]').fill(name);
        await row.locator('input[aria-label="위치 설명"]').fill('E2E 1층 안쪽');
        await row.getByRole('checkbox', { name: tag }).check();
        const plan = ed.locator('button.venue-pin-plan');
        if (mapOpt && await plan.isEnabled().catch(() => false)) {
          const box = await plan.boundingBox();
          await con.mouse.click(box.x + box.width * (name.includes('화장실') ? 0.3 : 0.7), box.y + box.height * 0.5);
        }
      }
      await save(ed, S.places);
      return { linkedMap: !!mapOpt };
    });

    await step('venue-order', '공개 켜기(새 섹션은 숨김), 순서 바꾸기, 하나 숨김 유지, 하나 삭제 (VENUE-01)', async () => {
      await con.goto(`/tickets/admin/${own(F)}?tab=venue`);
      await venueRows().filter({ hasText: S.places }).waitFor();
      const log = [];
      for (const name of [S.text, S.link, S.time, S.map, S.places]) {
        const row = venueRows().filter({ has: con.locator('td.wrap b', { hasText: name }) });
        log.push(`${name}:${await row.count()}:${await text(row.locator('label.venue-visible')).catch(() => '?')}`);
        if (!(await row.count())) continue;
        const sw = row.locator('label.venue-visible');
        if ((await text(sw)) !== '공개') {
          // A controlled switch: one click, then wait for the saved state to come back.
          await sw.locator('input').click();
          await seen(con, `'${name}'을(를) 공개했어요.`);
          await sw.filter({ hasText: /^\s*공개\s*$/ }).waitFor({ timeout: 10000 });
        }
      }
      await con.getByRole('button', { name: `${S.text} 아래로` }).click();
      await pause(800);
      await venueRows().filter({ hasText: S.gone }).getByRole('button', { name: '삭제' }).click();
      await venueRows().filter({ hasText: S.gone }).waitFor({ state: 'detached', timeout: 10000 });
      const titles = (await venueRows().locator('td.wrap b').allTextContents());
      const summary = await text(con.locator('p.console-summary').first());
      expect(/공개 5 · 전체 5/.test(summary) && titles[0] === S.link && titles[1] === S.text, `${summary} ${titles} ${log}`);
      return { order: titles, summary };
    });

    await step('holder-venue', '보유자 ?view=venue: 공개 섹션 목록, 숨긴 섹션 없음(−), 링크는 새 창 (VENUE-06)', async () => {
      setPage(a.page);
      await a.page.goto(`${a.link}?view=venue`);
      const nav = a.page.locator('nav.venue-list');
      await nav.waitFor({ timeout: 10000 });
      const t = await text(nav);
      expect(t.includes(S.text) && t.includes(S.time), t);
      expect(!t.includes(S.gone), 'deleted section shown');
      const link = nav.locator('a').filter({ hasText: S.link });
      expect(await link.getAttribute('target') === '_blank', 'link not new tab');
      return { list: t.slice(0, 200) };
    });

    await step('holder-hidden', '(−) 콘솔에서 숨긴 섹션은 보유자에게 사라짐 (WS VENUE)', async () => {
      setPage(con);
      const since = Date.now();
      await venueRows().filter({ hasText: S.link }).locator('label.venue-visible input').click();
      await seen(con, `'${S.link}'을(를) 숨겼어요.`);
      await waitFrame(a.page, 'VENUE', { since });
      await a.page.locator('nav.venue-list').getByText(S.link).waitFor({ state: 'detached', timeout: 10000 });
    });

    await step('holder-section', '`&section=`으로 장소 목록 상세, 태그 거르기, `지도` 버튼이 `&pin=`으로 이동', async () => {
      setPage(a.page);
      const r = await api(a.page, 'GET', `/api/tickets/${a.link.split('/tickets/')[1]}/venue`);
      const sections = r.body.sections || r.body;
      const places = sections.find(s => s.title === S.places);
      expect(places, 'places section not served');
      await a.page.goto(`${a.link}?view=venue&section=${places.id}`);
      await a.page.locator('article.venue-place').first().waitFor();
      const n = await a.page.locator('article.venue-place').count();
      await a.page.locator('[aria-label="거르기"]').getByRole('button', { name: /장애인용/ }).click();
      const m = await a.page.locator('article.venue-place').count();
      expect(n === 2 && m === 1, `places ${n} → ${m}`);
      const go = a.page.locator('article.venue-place').first().getByRole('button', { name: '지도' });
      if (await go.count()) {
        await go.click();
        await a.page.waitForURL(u => /pin=/.test(u.search), { timeout: 5000 });
        await a.page.locator('button.venue-pin[aria-pressed=true]').waitFor({ timeout: 5000 });
      }
      return { url: a.page.url().split('?')[1] };
    }, { soft: true });

    await step('timetable-now', '`지금 진행 중`: 브라우저 시계를 오늘 10:30(KST)으로 고정하면 아침 공연 (page.clock)', async () => {
      const p = await a.ctx.newPage();
      setPage(p);
      await p.clock.setFixedTime(new Date(`${today}T10:30:00+09:00`));
      await p.goto(`${a.link}?view=venue`);
      const now = p.locator('button.venue-now');
      await now.waitFor({ timeout: 10000 });
      const t = await text(now);
      await p.close();
      expect(/지금 진행 중/.test(t) && t.includes('E2E 아침 공연'), t);
      return { now: t };
    });

    await step('no-geo', '행사장·알림판·채팅 탭에서는 위치를 요청하지 않음', async () => {
      setPage(a.page);
      let calls = 0;
      for (const view of ['venue', 'ads', 'chat']) {
        await a.page.goto(`${a.link}?view=${view}`);
        await pause(1200);
        calls += await a.page.evaluate(() => window.__geo ?? -1);
      }
      expect(calls === 0, `geolocation calls ${calls}`);
    });
  } finally {
    setPage(con);
    await step('cleanup', '정리: 단말 토큰 폐기, 부스 삭제', () => cleanup(con, F), { soft: true });
  }
});
