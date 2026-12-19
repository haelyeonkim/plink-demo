// F38. 얼굴 입장 (stage: 얼굴 서비스가 내려가 있어 실패 경로만)
// The gate's face lane writes an attempt row every ~2 s, so it stays on for at most ~10 s.
import { flow, launch, api, expect, pause } from '../lib.mjs';
import {
  consoleCtx, tablet, createTestEvent, createGate, connect, holder, own, staffMove, screenQr, showImage, blank,
  text, seen, cleanup, pngFile, RUN,
} from '../lib-f.mjs';

const F = 'F38';

await flow(F, '얼굴 입장(실패 경로만)', async ({ step, setPage }) => {
  await launch();
  const { page: con } = await consoleCtx('F38-console');
  setPage(con);
  let sid, a, gate, gt;
  const tokenPath = () => `/api/tickets/${a.link.split('/tickets/')[1]}`;
  const facePanel = async () => {
    await a.page.goto(a.link);
    const toggle = a.page.getByRole('button', { name: '입장권 관리' });
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    await a.page.getByRole('heading', { name: '얼굴 입장 (선택)' }).waitFor({ timeout: 10000 });
  };
  const policy = body => api(con, 'PUT', `/api/admin/sessions/${own(F)}/policy`, body);

  try {
    await step('setup', '테스트 이벤트와 보유자 A(휴대폰 등록, 가짜 카메라)', async () => {
      sid = (await createTestEvent(con, F)).id;
      // Stage has no face service: the enrol 503 is the answer this flow checks (enrol-503).
      a = await holder(con, F, sid, 'a', { camera: true, allow: [/^503 POST \/api\/tickets\/[^ ]+\/face\/enroll$/] });
      return { sid };
    });

    await step('enable', '콘솔 이벤트 설정에서 `얼굴 입장 사용` 켜기(필수 아님) (FACE-05)', async () => {
      await con.goto(`/tickets/admin/${own(F)}?tab=settings&sec=face`);
      await con.locator('input[name=faceEnabled]').check();
      await con.locator('div.save-bar').getByRole('button', { name: '변경 사항 저장' }).click();
      await con.locator('div.save-bar').waitFor({ state: 'detached', timeout: 10000 });
      const s = (await api(con, 'GET', '/api/admin/sessions')).body.find(x => x.id === sid);
      expect(s.faceEnabled === true && s.faceRequired === false, JSON.stringify({ e: s.faceEnabled, r: s.faceRequired }));
    });

    await step('consent', '보유자 `입장권 관리`의 얼굴 입장: 동의 → `동의를 기록했어요` (FACE-01, FACE-02)', async () => {
      setPage(a.page);
      await facePanel();
      await a.page.getByRole('button', { name: '위 내용에 동의하고 진행' }).click();
      await a.page.getByText('동의를 기록했어요. 이제 얼굴을 등록할 수 있어요.').waitFor();
    });

    await step('enrol-503', '(−) 셀피 촬영 후 등록 → `얼굴 인식 서비스를 사용할 수 없어요…` (503) (FACE-03)', async () => {
      const face = await pngFile(`F38-${RUN}-face`, 'E2E face stand-in');
      const { readFileSync } = await import('node:fs');
      await showImage(a.page, `data:image/png;base64,${readFileSync(face).toString('base64')}`);
      await a.page.getByRole('button', { name: '카메라 열기' }).click();
      await a.page.locator('video.camera-preview').waitFor();
      await pause(800);
      const [res] = await Promise.all([
        a.page.waitForResponse(r => /\/face\/enroll$/.test(r.url())),
        a.page.getByRole('button', { name: '촬영하고 등록' }).click(),
      ]);
      expect(res.status() === 503, `enroll ${res.status()}`);
      const err = await text(a.page.locator('p.error-text[role=alert]'));
      expect(/얼굴 인식 서비스를 사용할 수 없어요/.test(err), err);
      return { error: err };
    });

    await step('withdraw', '동의 철회(화면에 철회 버튼이 없어 API) → 동의 없음 상태로 돌아감 (FACE-04)', async () => {
      const hasButton = await a.page.getByRole('button', { name: /동의 철회|얼굴 정보 삭제/ }).count();
      const r = await api(a.page, 'POST', `${tokenPath()}/face/withdraw`);
      expect(r.status === 200 && r.body.withdrawn === true, `${r.status} ${JSON.stringify(r.body)}`);
      const st = await api(a.page, 'GET', `${tokenPath()}/face`);
      expect(st.body.consented === false && st.body.enrolled === false, JSON.stringify(st.body));
      return { withdrawButtonOnScreen: hasButton > 0 };
    });

    await step('inside', '(−) 장내에 있으면 등록 거부: 화면 안내 + API 409', async () => {
      await staffMove(con, F, a.ticket.ticketId, 'IN');
      await facePanel();
      await a.page.getByText('지금은 장내에 있어 얼굴을 등록할 수 없어요.', { exact: false }).waitFor({ timeout: 10000 });
      const r = await api(a.page, 'POST', `${tokenPath()}/face/enroll`, { frames: ['data:image/jpeg;base64,AAAA'] });
      expect(r.status === 409 && /장내에 있는 동안에는 얼굴을 등록할 수 없어요/.test(r.body.error || ''), `${r.status} ${JSON.stringify(r.body)}`);
      await staffMove(con, F, a.ticket.ticketId, 'OUT');
    });

    await step('gate-connect', '얼굴 레인을 끈 채로 게이트 태블릿 연결', async () => {
      gate = await createGate(con, F, sid, { label: '[E2E] 얼굴 게이트', zone: 'E2E 로비', direction: 'BIDIRECTIONAL' });
      // The gate's /face 503s are the F-6 behaviour face-lane checks (three, then the lane goes off).
      gt = await tablet('F38-gate', { face: 'off', allow: [/^503 POST \/api\/gates\/[^/]+\/face$/] });
      await connect(gt.page, gate.setupUrl, gate.setupCode);
      await gt.page.getByRole('button', { name: '얼굴 인식 켜기' }).waitFor();
    });

    const faceCalls = [];
    await step('face-lane', '얼굴 레인을 켬: 서비스 장애(503) 3번 뒤 스스로 꺼지고 안내 (GATE-10, FACE-06, F-6 수정 확인)', async () => {
      setPage(gt.page);
      gt.page.on('response', r => { if (/\/api\/gates\/[^/]+\/face$/.test(r.url())) faceCalls.push(r.status()); });
      const on = Date.now();
      await gt.page.getByRole('button', { name: '얼굴 인식 켜기' }).click();
      // One look every 2 s (and 1.2 s rest after each), so the third failure lands within ~10 s.
      const warned = await gt.page.locator('p.gate-error').filter({ hasText: '얼굴 인식 서비스에 연결하지 못해 잠시 껐어요.' })
        .waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
      const seconds = Math.round((Date.now() - on) / 100) / 10;
      // Switched off by itself: the button reads 켜기 again without the test touching it.
      const selfOff = await gt.page.getByRole('button', { name: '얼굴 인식 켜기' }).isVisible();
      const off = gt.page.getByRole('button', { name: '얼굴 인식 끄기' });
      if (await off.isVisible()) await off.click();
      expect(warned, `얼굴 레인 ${seconds}초: /face 응답 ${JSON.stringify(faceCalls)} — 화면에 안내 없음`);
      expect(selfOff, `얼굴 레인이 켜진 채 (/face 응답 ${JSON.stringify(faceCalls)})`);
      expect(faceCalls.length === 3 && faceCalls.every(x => x === 503), `/face 응답 ${JSON.stringify(faceCalls)} (503 세 번이어야 함)`);
      return { seconds, statuses: [...faceCalls] };
    }, { soft: true });

    await step('face-lane-off', '얼굴 레인을 껐고 더 이상 /face 요청이 없음 (시도 기록 중단)', async () => {
      const off = gt.page.getByRole('button', { name: '얼굴 인식 끄기' });
      if (await off.isVisible()) await off.click();
      await gt.page.getByRole('button', { name: '얼굴 인식 켜기' }).waitFor();
      await pause(2500); // a request already on its way may still land
      const n = faceCalls.length;
      await pause(4500);
      expect(faceCalls.length === n, `face calls kept coming: ${n} → ${faceCalls.length}`);
      return { calls: n };
    });

    await step('face-only', '(−) 얼굴 전용 이벤트에 QR → `이 이벤트는 얼굴 인식으로만 입장할 수 있어요.`', async () => {
      const r = await policy({ faceEnabled: true, faceRequired: true });
      expect(r.status === 200 && r.body.faceRequired === true, `policy ${r.status}`);
      setPage(a.page);
      await a.page.goto(a.link);
      await a.page.getByRole('button', { name: '입장하기' }).click();
      const qr = await screenQr(a.page, '입장 QR 코드');
      await showImage(gt.page, qr);
      const v = gt.page.locator('.gate-verdict');
      await v.waitFor({ timeout: 15000 });
      const t = await text(v);
      await blank(gt.page);
      expect(/이 이벤트는 얼굴 인식으로만 입장할 수 있어요/.test(t), t);
      return { verdict: t };
    });
  } finally {
    setPage(con);
    await step('cleanup', '정리: 얼굴 입장 끄기, 게이트 토큰 폐기·삭제', async () => {
      await gt?.page.close().catch(() => {});
      const r = await policy({ faceEnabled: false, faceRequired: false, reentryRequiresFace: false });
      return `face off ${r.status}; ${await cleanup(con, F)}`;
    }, { soft: true });
  }
});
