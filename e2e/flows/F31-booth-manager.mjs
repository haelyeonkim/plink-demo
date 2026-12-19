// F31. 부스 관리자: 초대 메일 → OTP → 패스키 → 쿠폰 종류·발급 → 보유자 쿠폰 QR → 사용 처리 → 링크 재발급 → 해지
import { flow, launch, api, expect, pause } from '../lib.mjs';
import {
  consoleCtx, phone, createTestEvent, holder, addr, title, keep, kept, own, otpFromMail, screenQr,
  showImage, blank, text, seen, waitFrame, cleanup, mailTo,
} from '../lib-f.mjs';

const F = 'F31';
await flow(F, '부스 관리자: 초대→OTP→패스키→쿠폰→사용→해지', async ({ step, setPage }) => {
  await launch();
  const { page: con } = await consoleCtx('F31-console');
  setPage(con);
  let sid, boothName = title(F, '커피'), boothId, mgrEmail = addr(F, 'mgr'), invited, offerTitle = '[E2E] 웰컴 커피';
  let h, m, coupon;
  try {
    await step('event', '테스트 이벤트 만들기', async () => { sid = (await createTestEvent(con, F)).id; return { sid }; });
    await step('holder', '보유자 입장권 발급·메일·휴대폰 패스키 등록', async () => {
      h = await holder(con, F, sid, 'holder');
      return { ticket: h.ticket.ticketRef };
    });

    await step('booth', '콘솔 부스 탭에서 부스 만들기 (BOOTH-01)', async () => {
      await con.goto(`/tickets/admin/${own(F)}?tab=booths`);
      await con.fill('details.add-card input[name=name]', boothName);
      await con.fill('details.add-card input[name=note]', 'E2E 로비');
      const [res] = await Promise.all([
        con.waitForResponse(r => r.url().endsWith(`/api/admin/sessions/${sid}/booths`) && r.request().method() === 'POST'),
        con.click('details.add-card button[type=submit]'),
      ]);
      const body = await res.json();
      expect(res.status() === 201, `booth ${res.status()}`);
      boothId = keep(F, `booth.${body.boothId}`, true) && body.boothId;
      keep(F, `gate.${body.gateId}`, true);
      await seen(con, `${boothName} 부스를 만들었어요.`);
      await con.locator(`section.booth-card[aria-labelledby="booth-${boothId}"]`).waitFor();
      return { boothId, terminal: body.gateId };
    });

    await step('invite', '단말 관리자 초대 → 링크 1회 표시 + 초대 메일 (BOOTH-05)', async () => {
      const card = con.locator(`section.booth-card[aria-labelledby="booth-${boothId}"]`);
      const before = Date.now();
      await card.locator('button.tm-invite').first().click();
      const dlg = con.locator('form.tm-dialog[aria-labelledby=tm-invite-title]');
      await dlg.locator('#tm-invite-email').fill(mgrEmail);
      await dlg.getByRole('button', { name: '초대' }).click();
      const shown = await text(dlg.locator('.booth-manager-link code'));
      const mail = await mailTo(mgrEmail, { since: before, subject: /부스 관리자로 초대되었어요/ });
      invited = mail.links.find(l => /\/tickets\/booth\//.test(l));
      expect(invited && invited === shown, `mail link ${invited} vs shown ${shown}`);
      expect(mail.subject === `[${kept(F, 'sessionName')}] ${boothName} 부스 관리자로 초대되었어요`, mail.subject);
      await dlg.getByRole('button', { name: '닫기' }).click();
      keep(F, 'managerLink', invited);
    });

    m = await phone('F31-mgr', { camera: true });
    await step('otp-wrong-email', '(−) 초대받지 않은 이메일로 인증번호 요청 → 거부', async () => {
      setPage(m.page);
      await m.page.goto(invited);
      await m.page.locator('#bm-email').waitFor();
      await m.page.fill('#bm-email', addr(F, 'nobody'));
      await m.page.getByRole('button', { name: '인증번호 받기' }).click();
      await seen(m.page, '초대받은 이메일이 아니에요.');
    }, { soft: true });

    let otpSentAt = 0, firstCount = 0;
    await step('otp-send', '초대받은 이메일로 인증번호 받기 → 메일 도착', async () => {
      firstCount = Date.now();
      await m.page.fill('#bm-email', mgrEmail);
      await m.page.getByRole('button', { name: '인증번호 받기' }).click();
      otpSentAt = Date.now();
      await seen(m.page, '인증번호를 보냈어요. 메일함을 확인해 주세요.');
      await m.page.locator('#bm-code').waitFor();
    });
    await step('otp-429', '(−) 60초 안에 다시 요청 → 429 잠시 후에', async () => {
      const token = invited.split('/tickets/booth/')[1];
      const r = await api(m.page, 'POST', `/api/booth/${token}/otp`, { email: mgrEmail });
      expect(r.status === 429 && /잠시 후에 다시 요청해 주세요/.test(r.body.error || ''), `${r.status} ${JSON.stringify(r.body)}`);
      return { afterMs: Date.now() - otpSentAt };
    }, { soft: true });

    let code;
    await step('otp-wrong', '(−) 틀린 인증번호 → 인증번호가 일치하지 않아요', async () => {
      code = await otpFromMail(mgrEmail, firstCount);
      const wrong = code === '000000' ? '111111' : '000000';
      await m.page.fill('#bm-code', wrong);
      await m.page.getByRole('button', { name: '확인' }).click();
      await seen(m.page, '인증번호가 일치하지 않아요.');
    }, { soft: true });

    await step('otp-ok', '맞는 인증번호 → 패스키 단계', async () => {
      code = code || await otpFromMail(mgrEmail, firstCount);
      await m.page.fill('#bm-code', code);
      await m.page.getByRole('button', { name: '확인' }).click();
      await m.page.getByRole('button', { name: /이 휴대폰에 패스키 등록하기|내 패스키로 확인하기/ }).waitFor();
    });

    await step('passkey', '패스키 등록 → 부스 콘솔(현황) 열림 (BOOTH-06, BOOTH-08)', async () => {
      await m.page.getByRole('button', { name: /이 휴대폰에 패스키 등록하기|내 패스키로 확인하기/ }).click();
      await m.page.locator('.bm-kpis').waitFor({ timeout: 20000 });
      await seen(m.page, '로그인했어요.');
      const creds = await m.auth.credentials();
      expect(creds.length === 1, `credentials ${creds.length}`);
      const kpi = await text(m.page.locator('.bm-kpis'));
      expect(/입장권/.test(kpi) && /사용된 쿠폰/.test(kpi), kpi);
      return { kpi };
    });

    await step('offer', '쿠폰 종류 탭에서 쿠폰 만들기 (BOOTH-10)', async () => {
      await m.page.locator('nav.booth-tabs').getByRole('button', { name: '쿠폰 종류' }).click();
      await m.page.fill('#bm-offer-title', offerTitle);
      await m.page.fill('#bm-offer-detail', '아메리카노 한 잔');
      await m.page.getByRole('button', { name: '만들기' }).click();
      await seen(m.page, `${offerTitle} 쿠폰을 만들었어요`);
    });

    await step('issue', '발급 탭에서 전체 입장권에 1장 발급 (BOOTH-11)', async () => {
      await m.page.locator('nav.booth-tabs').getByRole('button', { name: '발급' }).click();
      await m.page.selectOption('#bm-issue-offer', { label: offerTitle }).catch(async () => {
        const opts = await m.page.locator('#bm-issue-offer option').allTextContents();
        const hit = opts.find(o => o.includes(offerTitle));
        expect(hit, `offer not in ${opts}`);
        await m.page.selectOption('#bm-issue-offer', { label: hit });
      });
      await m.page.locator('input[name=bm-target]').first().check();
      const submit = m.page.locator('button.bm-submit');
      expect(/입장권 1장에 발급하기/.test(await submit.textContent()), await submit.textContent());
      await submit.click();
      await m.page.locator('[role=alertdialog]').getByRole('button', { name: '발급' }).click();
      await seen(m.page, /쿠폰을 입장권 1장에 모두 1장 발급했어요/);
    });

    let qr;
    await step('wallet', '보유자 ?view=coupons 지갑에 쿠폰이 보이고 QR이 열림 (COUPON-07)', async () => {
      setPage(h.page);
      await h.page.goto(`${h.link}?view=coupons`);
      await h.page.getByText('쓸 수 있는 쿠폰 1장').waitFor();
      await h.page.getByRole('button', { name: `${offerTitle} QR 열기` }).click();
      qr = await screenQr(h.page, '쿠폰 QR 코드');
      const head = await text(h.page.locator('div.code-panel.coupon-code'));
      expect(head.includes(boothName) && head.includes(offerTitle), head);
    });

    await step('scan-redeem', '관리자 스캔 탭(가짜 카메라)으로 사용 처리 → 판정에 쿠폰 이름 (BOOTH-12)', async () => {
      setPage(m.page);
      await m.page.locator('nav.booth-tabs').getByRole('button', { name: '스캔' }).click();
      await m.page.locator('video[aria-label="카메라 화면"]').waitFor();
      const since = Date.now();
      qr = await screenQr(h.page, '쿠폰 QR 코드'); // the newest rotation
      await showImage(m.page, qr);
      const v = await text(m.page.locator('.gate-verdict'), 15000);
      expect(v.includes(offerTitle), v);
      keep(F, 'redeemedAt', since);
      return { verdict: v };
    });

    await step('holder-used', '보유자 화면에 `쿠폰을 사용했어요` (WS COUPON)', async () => {
      await waitFrame(h.page, 'COUPON', { since: kept(F, 'redeemedAt') - 1000 });
      await h.page.getByRole('heading', { name: '쿠폰을 사용했어요' }).waitFor({ timeout: 10000 });
    });

    await step('rescan', '(−) 같은 쿠폰 QR을 다시 스캔 → 거부', async () => {
      await blank(m.page);
      await pause(3600); // the reader ignores the same text for 3 s while it stays in view
      await showImage(m.page, qr);
      const v = await text(m.page.locator('.gate-verdict'), 15000);
      await blank(m.page);
      expect(/사용 못 함|이미 사용/.test(v) && !/^\s*$/.test(v), v);
      return { verdict: v };
    });

    await step('mgr-list', '관리자 쿠폰 목록 탭에 사용함 1 (BOOTH-13)', async () => {
      await m.page.locator('nav.booth-tabs').getByRole('button', { name: '쿠폰 목록' }).click();
      const bar = m.page.locator('[role=tablist][aria-label="쿠폰 상태"]');
      await bar.getByRole('tab', { name: /사용함 \d/ }).waitFor({ timeout: 10000 });
      const tabs = await text(bar);
      expect(/사용함\s*1/.test(tabs), tabs);
      return { tabs };
    }, { soft: true });

    await step('console-list', '콘솔 쿠폰 발급 내역에 사용함 (COUPON-04)', async () => {
      setPage(con);
      await con.goto(`/tickets/admin/${own(F)}?tab=coupons`);
      await con.locator('[role=tablist][aria-label="쿠폰 보기"]').getByRole('tab', { name: /발급 내역/ }).click();
      const row = con.locator('table tr').filter({ hasText: offerTitle }).first();
      const t = await text(row);
      expect(/사용함/.test(t), t);
      return { row: t.slice(0, 120) };
    }, { soft: true });

    let newLink;
    await step('reissue', '콘솔 `링크 다시 보내기` → 새 링크 메일 (항상 메일)', async () => {
      await con.goto(`/tickets/admin/${own(F)}?tab=booths`);
      const before = Date.now();
      await con.getByRole('button', { name: `${mgrEmail} 관리` }).first().click();
      await con.getByRole('menuitem', { name: '링크 다시 보내기' }).click();
      // F-1 fix (#82): the dialog says the new link starts again at the mail code.
      const said = (await text(con.locator('[role=alertdialog]'))).replace(/\s+/g, ' ');
      expect(said.includes('새 링크를 메일로 보내요. 지금까지 쓰던 링크는 더 이상 열리지 않아요. 새 링크에서는 메일 인증번호를 한 번 더 받은 뒤, 쓰던 패스키로 확인하거나 새 휴대폰이면 패스키를 새로 등록해요.'), `dialog: ${said.slice(0, 200)}`);
      await con.locator('[role=alertdialog]').getByRole('button', { name: '새 링크 보내기' }).click();
      const mail = await mailTo(mgrEmail, { since: before, subject: /부스 관리자 링크/ });
      newLink = mail.links.find(l => /\/tickets\/booth\//.test(l));
      expect(newLink && newLink !== invited, `new ${newLink}`);
      keep(F, 'managerLink2', newLink);
    });

    await step('old-link', '(−) 예전 링크 → 링크를 열 수 없어요 (404)', async () => {
      setPage(m.page);
      await m.page.goto(invited);
      await m.page.getByRole('heading', { name: '링크를 열 수 없어요' }).waitFor();
    }, { soft: true });

    await step('signin-promise', '새 링크는 콘솔 안내대로 메일 인증번호부터 다시 받는다 (F-1 수정 확인)', async () => {
      await m.page.goto(newLink);
      const login = m.page.getByRole('button', { name: '패스키로 로그인' });
      const email = m.page.locator('#bm-email');
      await login.or(email).first().waitFor();
      expect(await email.isVisible() && !(await login.isVisible()), '새 링크가 메일 인증번호 없이 패스키 로그인을 보여 줌 (콘솔 확인창 문구와 다름)');
    }, { soft: true });

    await step('signin', '새 링크에서 다시 로그인 → 콘솔 (BOOTH-07, 기존 패스키 사용)', async () => {
      if (await m.page.locator('#bm-email').isVisible()) {
        // The link was reset to INVITED: the mailbox is proved again, then the passkey made earlier answers.
        await m.page.waitForTimeout(Math.max(0, 61000 - (Date.now() - firstCount)));
        const since = Date.now();
        await m.page.fill('#bm-email', mgrEmail);
        await m.page.getByRole('button', { name: '인증번호 받기' }).click();
        const c = await otpFromMail(mgrEmail, since);
        await m.page.fill('#bm-code', c);
        await m.page.getByRole('button', { name: '확인' }).click();
        await m.page.getByRole('button', { name: '내 패스키로 확인하기' }).click();
      } else {
        await m.page.getByRole('button', { name: '패스키로 로그인' }).click();
      }
      await m.page.locator('.bm-kpis').waitFor({ timeout: 20000 });
      const creds = await m.auth.credentials();
      expect(creds.length === 1, `credentials ${creds.length} (기존 패스키로 확인해야 함)`);
    });

    await step('revoke', '콘솔에서 관리자 해지 (BOOTH-05)', async () => {
      setPage(con);
      await con.goto(`/tickets/admin/${own(F)}?tab=booths`);
      await con.getByRole('button', { name: `${mgrEmail} 관리` }).first().click();
      await con.getByRole('menuitem', { name: '해지' }).click();
      // F-2 fix (#82): the open screen closes on the manager's next tap or return, not at once.
      const said = (await text(con.locator('[role=alertdialog]'))).replace(/\s+/g, ' ');
      expect(said.includes('열려 있던 화면은 다음에 무언가를 누르거나 다시 열 때 닫혀요.'), `dialog: ${said.slice(0, 200)}`);
      await con.locator('[role=alertdialog]').getByRole('button', { name: '해지' }).click();
      await seen(con, `${mgrEmail} 의 관리자 권한을 해지했어요.`);
    });

    await step('revoke-open', '해지 확인창 문구대로 열린 관리자 화면은 다음 탭 이동 때 닫힌다 (BoothConsole: 탭을 바꾸면 부스를 다시 확인)', async () => {
      setPage(m.page);
      const gone = m.page.getByRole('heading', { name: '관리자 권한이 해지됐어요' });
      const tabs = m.page.locator('nav.booth-tabs');
      await tabs.waitFor({ timeout: 10000 });
      // Any tab other than the one in view: a tap on the current one changes nothing.
      const other = tabs.locator('button:not([aria-current=page])').first();
      const label = (await other.innerText()).trim();
      await other.click();
      await gone.waitFor({ timeout: 10000 });
      return { tapped: label };
    }, { soft: true });

    await step('revoke-next', '(−) 해지 뒤 `관리자 권한이 해지됐어요`, 링크 410', async () => {
      if (!await m.page.getByRole('heading', { name: '관리자 권한이 해지됐어요' }).isVisible()) {
        await m.page.locator('nav.booth-tabs').getByRole('button', { name: '쿠폰 목록' }).click();
      }
      await m.page.getByRole('heading', { name: '관리자 권한이 해지됐어요' }).waitFor({ timeout: 15000 });
      const r = await api(m.page, 'GET', `/api/booth/${newLink.split('/tickets/booth/')[1]}`);
      expect(r.status === 410, `GET link ${r.status}`);
    });
  } finally {
    await step('cleanup', '정리: 단말 토큰 폐기, 부스 삭제', () => cleanup(con, F), { soft: true });
  }
});
