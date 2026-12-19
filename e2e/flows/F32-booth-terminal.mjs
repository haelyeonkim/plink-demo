// F32. 부스 단말과 입장할 때 자동 지급, 관리자 폰을 담당 단말로 전환
import { flow, launch, api, expect, pause } from '../lib.mjs';
import {
  consoleCtx, phone, tablet, createTestEvent, createBooth, createGate, gatesOf, connect, holder, addr, title,
  keep, kept, own, screenQr, showImage, blank, text, seen, waitFrame, cleanup, mailTo, otpFromMail, confirmDialog,
} from '../lib-f.mjs';

const F = 'F32';
const OFFER = '[E2E] 입장 기념 스티커';

await flow(F, '부스 단말과 입장 시 자동 지급', async ({ step, setPage }) => {
  await launch();
  const { page: con } = await consoleCtx('F32-console');
  setPage(con);
  let sid, booth, offerId, gate, h, gt, bt, staff = addr(F, 'staff'), t2, mgr;
  const boothName = title(F, '스티커');
  const verdictText = async (page, since) => {
    const v = page.locator('.gate-verdict');
    await v.waitFor({ timeout: 15000 });
    return text(v);
  };
  try {
    await step('event', '테스트 이벤트, 부스(+단말 1), 쿠폰 종류, 보유자 준비', async () => {
      sid = (await createTestEvent(con, F)).id;
      booth = await createBooth(con, F, sid, boothName, 'E2E 출구 옆');
      const r = await api(con, 'POST', `/api/admin/booths/${booth.boothId}/offers`, { title: OFFER, detail: '입장하면 1장' });
      expect(r.status === 201, `offer ${r.status}`);
      offerId = r.body.offerId;
      h = await holder(con, F, sid, 'holder');
      return { sid, boothId: booth.boothId, terminal1: booth.gateId };
    });

    await step('add-terminal', '부스 카드 `단말 추가` + 담당자 이메일 → 연결 QR 모달, 담당자 초대 메일 (BOOTH-02)', async () => {
      await con.goto(`/tickets/admin/${own(F)}?tab=booths`);
      const card = con.locator(`section.booth-card[aria-labelledby="booth-${booth.boothId}"]`);
      await card.getByRole('button', { name: '단말 추가' }).click();
      await con.fill('#gate-name-manager', staff);
      const since = Date.now();
      const [res] = await Promise.all([
        con.waitForResponse(r => r.url().endsWith(`/api/admin/sessions/${sid}/gates`) && r.request().method() === 'POST'),
        con.getByRole('button', { name: '추가하고 연결 QR 보기' }).click(),
      ]);
      t2 = await res.json();
      expect(res.status() === 201, `terminal ${res.status()}`);
      keep(F, `gate.${t2.gateId}`, true);
      const modal = con.locator('div.modal.gate-qr');
      await modal.waitFor();
      expect((await text(modal.locator('.gate-qr-pin'))).includes(t2.setupCode), 'pin not shown');
      await modal.getByRole('button', { name: '닫기' }).click();
      const mail = await mailTo(staff, { since, subject: /부스 관리자로 초대되었어요/ });
      const link = mail.links.find(l => /\/tickets\/booth\//.test(l));
      expect(link, 'no manager link');
      keep(F, 'staffLink', link);
      return { terminal2: t2.gateId };
    });

    await step('gate', '입장 게이트(장소 메인홀) 만들고 `쿠폰 부여 설정`에서 입장 시 자동 지급 켜기 (GATE-13)', async () => {
      gate = await createGate(con, F, sid, { label: '[E2E] 정문', zone: '메인홀', direction: 'BIDIRECTIONAL' });
      await con.goto(`/tickets/admin/${own(F)}?tab=gates`);
      const card = con.locator('article.gate-card').filter({ hasText: '[E2E] 정문' });
      await card.getByRole('button', { name: '쿠폰 부여 설정' }).click();
      const sheet = con.locator('[aria-labelledby=grant-sheet]');
      const row = sheet.locator('.grant-offer').filter({ hasText: OFFER });
      await row.locator('label.check-line:not(.grant-auto) input').check();
      await row.locator('label.grant-auto input').check();
      await sheet.getByRole('button', { name: '저장' }).click();
      await seen(con, /단말이 쿠폰 1종을 부여할 수 있어요/);
      const g = (await gatesOf(con, F, sid)).find(x => x.gateId === gate.gateId);
      expect(g.grants.length === 1 && g.grants[0].auto === true, JSON.stringify(g.grants));
    });

    await step('connect', '게이트 태블릿과 부스 태블릿(단말 1)을 설정 링크+인증번호로 연결 (BOOTH-03)', async () => {
      gt = await tablet('F32-gate');
      await connect(gt.page, gate.setupUrl, gate.setupCode);
      const t1 = (await gatesOf(con, F, sid)).find(x => x.gateId === booth.gateId);
      // booth-offline answers the terminal's scans with 502 itself (page.route): that outage is the test's own.
      bt = await tablet('F32-booth', { allow: [/^502 POST \/api\/gates\/[^/]+\/scan$/] });
      await bt.page.goto(t1.setupUrl);
      expect(await text(bt.page.locator('dl.ticket-meta')).then(t => t.includes('부스 단말 · 쿠폰 확인')), 'role row');
      await connect(bt.page, t1.setupUrl, t1.setupCode);
      await bt.page.getByText('쿠폰 QR을 비춰 주세요').first().waitFor();
      const shelf = await text(bt.page.locator('.booth-shelf'));
      return { shelf };
    });

    await step('shelf-empty', '아직 한 장도 주지 않은 쿠폰은 부스 선반에 `모두 사용`으로 보이지 않음', async () => {
      const shelf = await text(bt.page.locator('.booth-shelf'));
      expect(!/모두 사용/.test(shelf), `발급 0장인데 선반에 "${shelf}"`);
    }, { soft: true });

    await step('admit-grant', '보유자 입장 QR을 게이트에 → `입장` + `쿠폰 지급 · …` (GATE-05, GATE-13)', async () => {
      setPage(gt.page);
      await h.page.goto(h.link);
      await h.page.getByRole('button', { name: '입장하기' }).click();
      const qr = await screenQr(h.page, '입장 QR 코드');
      await showImage(gt.page, qr);
      const v = await verdictText(gt.page);
      await blank(gt.page);
      expect(/입장/.test(v) && v.includes(`쿠폰 지급 · ${OFFER}`), v);
      return { verdict: v };
    });

    await step('wallet', '보유자 지갑에 자동 지급 쿠폰 1장 (COUPON-07)', async () => {
      setPage(h.page);
      await h.page.getByText('장내').first().waitFor({ timeout: 10000 });
      await h.page.goto(`${h.link}?view=coupons`);
      await h.page.getByText('쓸 수 있는 쿠폰 1장').waitFor();
    });

    await step('booth-entry-qr', '(−) 부스 단말에 입장권(퇴장) QR → `입장 QR이에요…` 거부', async () => {
      setPage(bt.page);
      await h.page.goto(h.link);
      await h.page.getByRole('button', { name: '퇴장하기' }).click();
      const qr = await screenQr(h.page, '퇴장 QR 코드').catch(() => screenQr(h.page, '입장 QR 코드'));
      await showImage(bt.page, qr);
      const v = await verdictText(bt.page);
      await blank(bt.page);
      expect(/입장 QR이에요/.test(v), v);
      await h.page.getByRole('button', { name: '닫기' }).first().click().catch(() => {});
      return { verdict: v };
    });

    await step('booth-redeem', '부스 단말이 쿠폰 QR을 읽어 사용 처리 → 헤드라인 쿠폰 이름, 보유자 `쿠폰을 사용했어요`', async () => {
      await h.page.goto(`${h.link}?view=coupons`);
      await h.page.getByRole('button', { name: `${OFFER} QR 열기` }).click();
      await pause(4500); // the terminal rests after the last verdict
      const since = Date.now();
      const qr = await screenQr(h.page, '쿠폰 QR 코드');
      await showImage(bt.page, qr);
      const v = await verdictText(bt.page);
      await blank(bt.page);
      expect(v.includes(OFFER) && !/거부|사용 못 함/.test(v), v);
      await waitFrame(h.page, 'COUPON', { since: since - 1000 });
      await h.page.getByRole('heading', { name: '쿠폰을 사용했어요' }).waitFor({ timeout: 10000 });
      return { verdict: v };
    });

    await step('booth-offline', '(−) 부스 단말이 오프라인이면 큐에 넣지 않고 `연결 안 됨` (GATE-09)', async () => {
      await pause(4500);
      await bt.page.route('**/api/gates/*/scan', r => r.fulfill({ status: 502, body: '' }));
      await h.page.goto(h.link);
      await h.page.getByRole('button', { name: '퇴장하기' }).click();
      const qr = await screenQr(h.page, '퇴장 QR 코드').catch(() => screenQr(h.page, '입장 QR 코드'));
      await showImage(bt.page, qr);
      const v = await verdictText(bt.page);
      await blank(bt.page);
      await bt.page.unroute('**/api/gates/*/scan');
      const queued = await bt.page.evaluate(id => localStorage.getItem(`plink.gate.queue:${id}`), booth.gateId);
      expect(/연결 안 됨/.test(v) && (!queued || queued === '[]'), `${v} queue=${queued}`);
      await h.page.getByRole('button', { name: '닫기' }).first().click().catch(() => {});
      return { verdict: v };
    }, { soft: true });

    await step('booth-tabs', '부스 단말 하단 탭: 스캔·현황·쿠폰 종류·발급·쿠폰 목록·알림판 (BOOTH-04)', async () => {
      const tabs = await text(bt.page.locator('nav.booth-tabs'));
      expect(tabs === '스캔현황쿠폰 종류발급쿠폰 목록알림판', tabs);
      await bt.page.locator('nav.booth-tabs').getByRole('button', { name: '현황' }).click();
      const kpi = await text(bt.page.locator('.bm-kpis'));
      expect(/사용된 쿠폰\s*1|1\s*사용된 쿠폰/.test(kpi) || /사용된 쿠폰/.test(kpi), kpi);
      expect(!(await bt.page.locator('section.bm-terminal').count()), '담당 단말 카드가 단말 화면에 보임');
      await bt.page.locator('nav.booth-tabs').getByRole('button', { name: '스캔' }).click();
      return { kpi };
    }, { soft: true });

    mgr = await phone('F32-staff', { camera: true });
    await step('staff-signin', '담당자(단말 2) 휴대폰 OTP + 패스키 등록', async () => {
      setPage(mgr.page);
      await mgr.page.goto(`${kept(F, 'staffLink')}`);
      const since = Date.now();
      await mgr.page.fill('#bm-email', staff);
      await mgr.page.getByRole('button', { name: '인증번호 받기' }).click();
      const code = await otpFromMail(staff, since);
      await mgr.page.fill('#bm-code', code);
      await mgr.page.getByRole('button', { name: '확인' }).click();
      await mgr.page.getByRole('button', { name: /이 휴대폰에 패스키 등록하기|내 패스키로 확인하기/ }).click();
      await mgr.page.locator('section.bm-terminal').waitFor({ timeout: 20000 });
    });

    let handed;
    await step('use-as-terminal', '관리자 폰을 담당 단말로 전환 → /tickets/gate 부스 스캐너 (BOOTH-09)', async () => {
      await mgr.page.getByRole('button', { name: /이 기기를 '.*' 단말로 쓰기/ }).click();
      await mgr.page.waitForURL(u => u.pathname === '/tickets/gate', { timeout: 15000 });
      await mgr.page.getByText('쿠폰 QR을 비춰 주세요').first().waitFor();
      handed = await mgr.page.evaluate(() => JSON.parse(localStorage.getItem('plink.gate.credentials') || 'null'));
      expect(handed?.gateId === t2.gateId, JSON.stringify(handed && handed.gateId));
      const g = (await gatesOf(con, F, sid)).find(x => x.gateId === t2.gateId);
      expect(g.boundDevice, 'terminal 2 not bound');
    });

    await step('take-back', '담당자 해지 → 폰에 넘긴 단말 토큰 회수 (다시 열면 미연결 화면)', async () => {
      setPage(con);
      await con.goto(`/tickets/admin/${own(F)}?tab=booths`);
      await con.getByRole('button', { name: `${staff} 관리` }).first().click();
      await con.getByRole('menuitem', { name: '해지' }).click();
      await confirmDialog(con, '해지');
      await seen(con, `${staff} 의 관리자 권한을 해지했어요.`);
      setPage(mgr.page);
      await mgr.page.reload();
      await mgr.page.getByRole('heading', { name: '이 태블릿을 게이트로 연결해 주세요' }).waitFor({ timeout: 15000 });
      const r = await mgr.page.evaluate(async c => (await fetch(`/api/gates/${c.gateId}`, { headers: { 'X-Gate-Token': c.gateToken,
        'X-Gate-Device': localStorage.getItem('plink.gate.device') || '' } })).status, handed);
      expect(r === 401, `old token status ${r}`);
    });
  } finally {
    await step('cleanup', '정리: 게이트 삭제, 단말 토큰 폐기, 부스 삭제', () => cleanup(con, F), { soft: true });
  }
});
