// F26. Geo binding: ENFORCE refuses to open an entry code far from the venue and opens it
// near; since the 2026-12-19 decision it also refuses one with no usable position (location
// denied, timed out, or accuracy worse than 500 m) with its own message, and a retry after
// turning location on opens it. Only opening a code asks for the position (not the claim,
// not the chat/board tabs); ADVISE only notes the distance, and lets an unknown position by.
// The geo policy is set by API (there is no screen for it) on this flow's own event only.
import { flow, launch, api, expect } from '../lib.mjs';
import {
  organiser, call, createEvent, issueTicket, phone, claim, openQr, closeQr, holderView, pause,
} from '../lib-e.mjs';

const F = 'F26';
const VENUE = { latitude: 37.5663, longitude: 126.9779 };            // Seoul City Hall
const NEAR = { latitude: 37.5668, longitude: 126.9781, accuracy: 20 };  // ~60 m away
const FAR = { latitude: 35.1796, longitude: 129.0756, accuracy: 20 };   // Busan
const TOO_FAR = '공연장 근처에서만 입장 코드를 열 수 있어요.';
const NO_POSITION = '위치를 확인하지 못해 입장 코드를 열 수 없어요. 브라우저의 위치 권한을 켜고 공연장 근처에서 다시 시도해 주세요.';

await flow(F, '위치 바인딩(geo ENFORCE)', async ({ step, setPage }) => {
  await launch();
  const { page: admin } = await organiser('org');
  setPage(admin);
  const c = {};
  const geoCalls = p => p.evaluate(() => window.__geoCalls || 0);

  await step('setup', '테스트 이벤트에 API로 geoMode=ENFORCE·좌표·반경 300m 설정', async () => {
    c.ev = await createEvent(admin, F);
    const s = await call(admin, 'PUT', `/api/admin/sessions/${c.ev.id}/policy`, {
      geoMode: 'ENFORCE', venueLat: VENUE.latitude, venueLon: VENUE.longitude, geoRadiusMeters: 300 });
    expect(s.geoMode === 'ENFORCE' && s.geoRadiusMeters === 300, `policy ${JSON.stringify(s).slice(0, 200)}`);
  });

  await step('bad-policy', '(−) 잘못된 위치 정책 값은 400', async () => {
    const a = await api(admin, 'PUT', `/api/admin/sessions/${c.ev.id}/policy`, { geoMode: 'STRICT' });
    const b = await api(admin, 'PUT', `/api/admin/sessions/${c.ev.id}/policy`, { venueLat: 91 });
    expect(a.status === 400 && /OFF, ADVISE, ENFORCE/.test(a.body.error), `mode ${a.status} ${JSON.stringify(a.body)}`);
    expect(b.status === 400 && /좌표 범위/.test(b.body.error), `lat ${b.status} ${JSON.stringify(b.body)}`);
  }, { soft: true });

  await step('claim', '등록할 때는 위치를 묻지 않는다', async () => {
    c.t = await issueTicket(admin, F, c.ev.id, 'h1');
    c.h = await phone('h1', { geo: FAR });
    await c.h.ctx.addInitScript(() => {
      window.__geoCalls = 0;
      const g = navigator.geolocation;
      if (!g) return;
      for (const name of ['getCurrentPosition', 'watchPosition']) {
        const orig = g[name].bind(g);
        g[name] = (...a) => { window.__geoCalls++; return orig(...a); };
      }
    });
    await claim(c.h.page, c.t.url);
    expect(await geoCalls(c.h.page) === 0, `geolocation asked ${await geoCalls(c.h.page)} times during claim`);
    expect((await holderView(c.h.page)).event?.geoCheck === true, 'event.geoCheck should be true');
  });
  const h = () => c.h.page;

  await step('far', '(−) 반경 밖에서 입장하기 → 403 공연장 근처에서만 입장 코드를 열 수 있어요', async () => {
    const before = await geoCalls(h());
    const r = await openQr(h(), 'IN');
    expect(r.status === 403 && r.error === '공연장 근처에서만 입장 코드를 열 수 있어요.', `${r.status} ${r.error}`);
    await h().locator('.error-text[role=alert]', { hasText: '공연장 근처에서만 입장 코드를 열 수 있어요.' }).waitFor({ timeout: 5000 });
    expect(await h().locator('canvas.code-canvas').count() === 0, 'a QR is on screen');
    expect(await geoCalls(h()) > before, 'position was not asked when opening the code');
  }, { soft: true });

  await step('near-retry', '반경 밖에서 거부된 뒤 가까이 와서 바로 다시 누르면 열린다 (새 위치를 읽어야 함)', async () => {
    await c.h.ctx.setGeolocation(NEAR);
    const r = await openQr(h(), 'IN');
    expect(r.status === 200, `${r.status} ${r.error} — the position from before was reused`);
    await closeQr(h());
  }, { soft: true });

  await step('near', '반경 안에서는 QR이 열린다 (새로 불러온 화면)', async () => {
    await c.h.ctx.setGeolocation(NEAR);
    await h().reload(); await h().locator('h2 .pill').first().waitFor();
    const r = await openQr(h(), 'IN');
    expect(r.status === 200 && !r.locationNote, `${r.status} ${r.error || r.locationNote}`);
    await closeQr(h());
  });

  await step('inaccurate', '(−) 정확도 2km인 위치는 판정할 수 없어 ENFORCE에서 거부: 403 + 위치 권한 안내(반경 밖 문구와 다름)', async () => {
    await c.h.ctx.setGeolocation({ ...NEAR, accuracy: 2000 });
    await h().reload(); await h().locator('h2 .pill').first().waitFor();
    const r = await openQr(h(), 'IN');
    expect(r.status === 403 && r.error === NO_POSITION, `${r.status} ${r.error || r.locationNote}`);
    await h().locator('.error-text[role=alert]', { hasText: NO_POSITION }).waitFor({ timeout: 5000 });
    expect(await h().locator('canvas.code-canvas').count() === 0, 'a QR is on screen');
  }, { soft: true });

  await step('inaccurate-retry', '정확한 위치가 잡힌 뒤 새로 고치지 않고 다시 누르면 열린다', async () => {
    await c.h.ctx.setGeolocation(NEAR);
    const r = await openQr(h(), 'IN');
    expect(r.status === 200 && !r.locationNote, `${r.status} ${r.error || r.locationNote}`);
    await closeQr(h());
  }, { soft: true });

  await step('denied', '(−) 위치 권한을 거부하면 위치 없이 요청되고 ENFORCE에서 거부: 403 + "위치 권한을 켜고 … 다시 시도해 주세요."', async () => {
    await c.h.ctx.clearPermissions();
    await c.h.ctx.setGeolocation(NEAR);
    await h().reload(); await h().locator('h2 .pill').first().waitFor();
    const t0 = Date.now();
    const r = await openQr(h(), 'IN');
    const ms = Date.now() - t0;
    expect(r.status === 403 && r.error === NO_POSITION, `${r.status} ${r.error || r.locationNote}`);
    expect(r.error !== TOO_FAR, 'denied reads as too far');
    await h().locator('.error-text[role=alert]', { hasText: NO_POSITION }).waitFor({ timeout: 5000 });
    expect(await h().locator('canvas.code-canvas').count() === 0, 'a QR is on screen');
    expect(await h().getByRole('button', { name: '입장하기', exact: true }).isEnabled(), 'no way to retry');
    return { ms };
  }, { soft: true });

  await step('denied-retry', '위치 권한을 켜고 새로 고치지 않고 다시 누르면 열린다', async () => {
    await c.h.ctx.grantPermissions(['geolocation']);
    await c.h.ctx.setGeolocation(NEAR);
    const r = await openQr(h(), 'IN');
    expect(r.status === 200 && !r.locationNote, `${r.status} ${r.error || r.locationNote}`);
    await closeQr(h());
  }, { soft: true });

  await step('tabs-no-geo', '채팅·알림판 탭은 위치를 묻지 않는다 (콘솔 입장 처리로 장내)', async () => {
    await c.h.ctx.grantPermissions(['geolocation']);
    await call(admin, 'POST', `/api/admin/tickets/${c.t.ticketId}/movement`, { direction: 'IN', reason: '[E2E] F26 탭 확인' });
    await h().reload();
    await h().locator('h2 .pill', { hasText: '장내' }).waitFor({ timeout: 15000 });
    const before = await geoCalls(h());
    for (const tab of ['채팅', '알림판', '입장권']) {
      await h().locator('nav.ticket-tabs button', { hasText: tab }).click();
      await pause(1500);
    }
    const venue = await h().locator('nav.ticket-tabs button', { hasText: '행사장' }).count();
    const after = await geoCalls(h());
    expect(after === before, `geolocation asked ${after - before} times on the tabs`);
    return { venueTab: venue > 0 };
  }, { soft: true });

  await step('advise', 'ADVISE로 바꾸면 반경 밖에서도 퇴장 QR이 열리고 반경 밖으로 기록', async () => {
    await call(admin, 'PUT', `/api/admin/sessions/${c.ev.id}/policy`, { geoMode: 'ADVISE' });
    await c.h.ctx.setGeolocation(FAR);
    await h().reload();
    const r = await openQr(h(), 'OUT');
    expect(r.status === 200 && r.locationNote === '공연장 반경 밖', `${r.status} ${r.error || r.locationNote}`);
    await closeQr(h());
  }, { soft: true });

  await step('advise-unknown', 'ADVISE에서는 위치를 판정할 수 없어도(정확도 2km·권한 거부) 열리고 그 사유만 기록', async () => {
    await c.h.ctx.setGeolocation({ ...FAR, accuracy: 2000 });
    await h().reload(); await h().locator('h2 .pill').first().waitFor();
    const a = await openQr(h(), 'OUT');
    expect(a.status === 200 && a.locationNote === '위치 정확도 부족', `inaccurate ${a.status} ${a.error || a.locationNote}`);
    await closeQr(h());
    await c.h.ctx.clearPermissions();
    await h().reload(); await h().locator('h2 .pill').first().waitFor();
    const b = await openQr(h(), 'OUT');
    expect(b.status === 200 && b.locationNote === '위치 정보 없음', `denied ${b.status} ${b.error || b.locationNote}`);
    await closeQr(h());
    await c.h.ctx.grantPermissions(['geolocation']);
  }, { soft: true });

  await step('off', 'OFF로 바꾸면 위치를 묻지 않는다', async () => {
    await call(admin, 'PUT', `/api/admin/sessions/${c.ev.id}/policy`, { geoMode: 'OFF' });
    await h().reload();
    await h().locator('h2 .pill').first().waitFor();
    expect((await holderView(h())).event?.geoCheck === false, 'geoCheck still true');
    const before = await geoCalls(h());
    const r = await openQr(h(), 'OUT');
    expect(r.status === 200, `${r.status} ${r.error}`);
    expect(await geoCalls(h()) === before, 'position asked with geo OFF');
    await closeQr(h());
  }, { soft: true });
});
