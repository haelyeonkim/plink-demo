// F24. Gate terminal management from the console's 게이트 tab: adding a gate, the setup QR
// and code, the 5-try code lock (on this flow's own gate), reissuing the setup link, one
// tablet per gate, releasing a tablet, revoking the token, validity, renaming, deleting.
import { flow, launch, api, expect } from '../lib.mjs';
import {
  organiser, call, createEvent, tablet, connectGate, gateIdFor, keep, removeGates, pause,
} from '../lib-e.mjs';

const F = 'F24';

await flow(F, '게이트 단말 관리', async ({ step, setPage }) => {
  await launch();
  const { page: admin } = await organiser('org');
  setPage(admin);
  const c = { label: '[E2E] 정문', id: gateIdFor(F, 'main') };
  const card = () => admin.locator('article.gate-card').filter({ has: admin.locator('h3', { hasText: c.label }) });
  const toast = text => admin.locator('.toast', { hasText: text }).first().waitFor({ timeout: 10000 });
  const menu = async item => {
    await admin.getByRole('button', { name: `${c.label} 관리` }).click();
    await admin.getByRole('menuitem', { name: item, exact: true }).click();
  };
  const confirm = async label => {
    const d = admin.locator('.modal[role=alertdialog]');
    await d.waitFor();
    await d.getByRole('button', { name: label, exact: true }).click();
  };
  const gatesTab = async () => {
    await admin.goto(`/tickets/admin/${c.ev.id}?tab=gates`);
    await admin.locator('details.add-card').waitFor({ timeout: 15000 });
  };
  const row = async () => (await call(admin, 'GET', `/api/admin/sessions/${c.ev.id}/gates`)).find(g => g.gateId === c.id);
  const setupError = async p => ((await p.locator('.access-card .error-text[role=alert]').textContent({ timeout: 10000 })) || '').trim();
  const gateError = async p => ((await p.locator('p.gate-error[role=alert]').textContent({ timeout: 15000 })) || '').trim();
  const submitCode = async (p, code) => {
    await p.locator('#setup-code').fill(code);
    const [res] = await Promise.all([
      p.waitForResponse(r => /\/api\/gates\/setup\//.test(r.url()) && r.request().method() === 'POST'),
      p.getByRole('button', { name: '이 단말 연결하기' }).click(),
    ]);
    return res.status();
  };
  try {
    await step('setup', '테스트 이벤트 만들기', async () => { c.ev = await createEvent(admin, F); return c.ev.id; });

    await step('add-ui', '게이트 탭에서 게이트 추가 → 설정 링크와 6자리 인증번호', async () => {
      await gatesTab();
      const form = admin.locator('details.add-card');
      expect((await form.locator(':scope > summary').textContent()).includes('첫 게이트 추가'), 'summary should say 첫 게이트 추가');
      await admin.locator('#gate-new-label').fill(c.label);
      await admin.locator('#gate-new-zone').fill('메인홀');
      await admin.locator('#gate-new-direction').selectOption('IN');
      await form.locator('details.more-fields summary').click();
      await admin.locator('#gate-new-id').fill(c.id);
      await form.getByRole('button', { name: '게이트 추가', exact: true }).click();
      keep(`${F}.gate.main`, c.id);
      await card().waitFor({ timeout: 10000 });
      const r = await row();
      c.url = r.setupUrl; c.code = r.setupCode;
      expect(c.url.includes('/tickets/gate/') && /^\d{6}$/.test(c.code), `row ${c.url} ${c.code}`);
      await card().waitFor();
      expect((await card().locator('.pill').textContent()).trim() === '입장 전용', 'card direction tag');
      expect((await admin.locator('p.console-summary').textContent()).includes('연결됨 0 · 연결 안 됨 1'), 'summary');
    });

    await step('issued-panel', '첫 게이트를 추가하면 폼 아래에 설정 링크와 인증번호가 보인다', async () => {
      const panel = admin.locator('.issued-link');
      const visible = await panel.isVisible();
      const open = await admin.locator('details.add-card').evaluate(d => d.open);
      expect(visible, `issued-link hidden: the add card collapsed (details open=${open}) once the first gate existed`);
      expect((await panel.textContent()).includes(`${c.id} · 이 링크를 태블릿에서 열고`) && (await panel.textContent()).includes(c.code), 'panel content');
    }, { soft: true });

    await step('code-hidden', '카드의 인증번호는 가려져 있다가 보기로 보인다', async () => {
      const dd = card().locator('dd.setup-code');
      expect((await dd.textContent()).includes('••• •••'), 'code shown by default');
      await dd.getByRole('button', { name: '보기' }).click();
      expect((await dd.textContent()).includes(c.code), 'code not revealed');
    }, { soft: true });

    await step('qr-modal', 'QR로 연결 모달: 제목, QR 이미지, 인증번호, Esc로 닫힘', async () => {
      await card().getByRole('button', { name: 'QR로 연결' }).click();
      const m = admin.locator('.modal.gate-qr[role=dialog]');
      await m.waitFor();
      expect((await m.locator('#gate-qr-title').textContent()).includes(`${c.label} 연결`), 'title');
      expect(await m.locator(`img[alt="${c.label} 설정 링크 QR 코드"]`).count() === 1, 'qr image');
      expect((await m.locator('.gate-qr-pin b').textContent()).trim() === c.code, 'pin differs');
      await admin.keyboard.press('Escape');
      await m.waitFor({ state: 'detached', timeout: 5000 });
    }, { soft: true });

    c.t1 = await tablet('tablet1'); c.t2 = await tablet('tablet2');
    const t1 = () => c.t1.page, t2 = () => c.t2.page;

    await step('code-lock', '(−) 틀린 인증번호 5번은 403, 6번째는 맞는 번호여도 429 잠김', async () => {
      await t1().goto(c.url);
      await t1().locator('#setup-code').waitFor();
      const wrong = c.code === '000000' ? '111111' : '000000';
      const statuses = [];
      for (let i = 0; i < 5; i++) statuses.push(await submitCode(t1(), wrong));
      const msg5 = await setupError(t1());
      expect(statuses.every(s => s === 403) && msg5 === '인증번호가 일치하지 않아요.', `${statuses} ${msg5}`);
      const sixth = await submitCode(t1(), c.code);
      const msg6 = await setupError(t1());
      expect(sixth === 429 && msg6 === '인증 시도가 많아 잠겼어요. 관리 화면에서 설정 링크를 새로 발급해 주세요.', `${sixth} ${msg6}`);
      return { statuses, sixth };
    }, { soft: true });

    await step('reissue', '설정 링크 재발급 → 새 링크와 번호, 옛 링크는 열 수 없음', async () => {
      await menu('설정 링크 재발급');
      await toast(`${c.id}의 설정 링크를 새로 발급했어요.`);
      const r = await row();
      expect(r.setupUrl && r.setupUrl !== c.url && /^\d{6}$/.test(r.setupCode), 'no new link');
      c.oldUrl = c.url; c.url = r.setupUrl; c.code = r.setupCode;
      await t1().goto(c.oldUrl);
      await t1().locator('h2', { hasText: '설정 링크를 열 수 없어요' }).waitFor({ timeout: 10000 });
      expect(await setupError(t1()) === '설정 링크를 찾을 수 없거나 기한이 지났어요.', await setupError(t1()));
    });

    await step('connect', '새 링크로 태블릿 1 연결 → 콘솔 카드 연결됨·최근 시각, 요약과 메뉴 배지 1/1', async () => {
      await connectGate(t1(), c.url, c.code);
      await gatesTab();
      await card().locator('.gate-status.on', { hasText: '연결됨' }).waitFor({ timeout: 10000 });
      const status = (await card().locator('.gate-status').textContent()).trim();
      expect(/단말 [0-9a-f]{8}… · 최근 \d{2}:\d{2}/.test(status), status);
      expect((await admin.locator('p.console-summary').textContent()).includes('연결됨 1 · 연결 안 됨 0'), 'summary');
      expect(await admin.locator('nav.event-nav [aria-label="게이트 1곳 중 1곳 연결"], nav.event-nav :text("1/1")').count() > 0, 'nav badge');
      return status;
    });

    await step('second-tablet', '(−) 태블릿 2가 같은 링크로 연결 → 경고와 409 다른 단말에서 사용 중', async () => {
      await t2().goto(c.url);
      await t2().locator('.warn-text', { hasText: '이미 다른 단말이 연결되어 있어요.' }).waitFor({ timeout: 10000 });
      const s = await submitCode(t2(), c.code);
      const msg = await setupError(t2());
      expect(s === 409 && msg === '이 게이트는 다른 단말에서 사용 중이에요. 관리 화면에서 연결을 해제한 뒤 다시 시도해 주세요.', `${s} ${msg}`);
    }, { soft: true });

    await step('release-ui', '메뉴 › 단말 연결 해제 → 확인 문구 · 토스트 · 카드 연결 안 됨', async () => {
      await menu('단말 연결 해제');
      const d = admin.locator('.modal[role=alertdialog]');
      await d.waitFor();
      c.releaseText = (await d.locator('.modal-message').textContent()).trim();
      await confirm('연결 해제');
      await toast(`${c.id}의 단말 연결을 해제했어요.`);
      expect((await row()).boundDevice === null, 'still bound');
      return c.releaseText;
    });

    await step('release-old-tablet', '(−) 해제한 태블릿은 "더 이상 스캔하지 못합니다"(확인 문구) — 다시 열어도 연결되지 않아야 함', async () => {
      await t1().reload();
      await Promise.race([
        t1().locator('footer.gate-controls').waitFor({ timeout: 15000 }),
        t1().locator('.gate-setup .setup-card').waitFor({ timeout: 15000 }),
      ]);
      await pause(1000);
      const scanner = await t1().locator('footer.gate-controls').count();
      const bound = (await row()).boundDevice;
      expect(!scanner && bound === null, `released tablet is back: scanner=${scanner > 0}, boundDevice=${bound}`);
    }, { soft: true });

    // E-3 fix (#83): releasing swaps the gate's token, so the released tablet is cut off
    // (단말 인증에 실패했어요) and only the setup link + code binds a tablet again.
    await step('handover', '해제 후 태블릿 2가 설정 링크와 인증번호로 연결하고, 태블릿 1은 단말 인증에 실패했어요', async () => {
      if ((await row()).boundDevice) await call(admin, 'POST', `/api/admin/gates/${c.id}/release`);
      await connectGate(t2(), c.url, c.code);
      const bound = (await row()).boundDevice;
      expect(bound, 'tablet 2 not bound');
      await t1().reload();
      const msg = await gateError(t1());
      expect(msg === '단말 인증에 실패했어요.', msg);
      expect(await t1().locator('footer.gate-controls').count() === 0, 'tablet 1 still shows the scanner');
      expect((await row()).boundDevice === bound, 'tablet 1 took the gate back');
      return { boundDevice: bound };
    });

    await step('rotate', '(−) 토큰 폐기 → 태블릿 2는 단말 인증에 실패했어요, 다시 확인도 같음', async () => {
      await gatesTab();
      await menu('토큰 폐기');
      await confirm('토큰 폐기');
      await toast(`${c.id} 토큰을 새로 발급했어요. 단말은 설정 링크로 다시 연결해야 합니다.`);
      await t2().reload();
      expect(await gateError(t2()) === '단말 인증에 실패했어요.', await gateError(t2()));
      await t2().getByRole('button', { name: '다시 확인' }).click();
      await t2().waitForLoadState('load');
      expect(await gateError(t2()) === '단말 인증에 실패했어요.', 'after 다시 확인');
    });

    await step('validity', '유효기간 없애기 → 기한 없음, 연장 → 날짜까지, 음수 일수는 400', async () => {
      await gatesTab();
      await menu('유효기간 없애기');
      await toast(`${c.id}의 유효기간을 없앴어요.`);
      await card().locator('.gate-facts dd', { hasText: '기한 없음' }).waitFor({ timeout: 10000 });
      expect((await row()).tokenExpiresAt === null, 'tokenExpiresAt not null');
      await menu('유효기간 연장');
      await toast('연장했어요. 단말은 그대로 쓰면 됩니다.');
      await card().locator('.gate-facts dd', { hasText: '까지' }).waitFor({ timeout: 10000 });
      const bad = await api(admin, 'POST', `/api/admin/gates/${c.id}/renew?days=-1`);
      expect(bad.status === 400 && bad.body.error === '유효기간은 0일 이상이어야 해요.', JSON.stringify(bad));
      return { tokenExpiresAt: (await row()).tokenExpiresAt };
    }, { soft: true });

    await step('rename', '이름 바꾸기 → 토스트, 카드 제목', async () => {
      await menu('이름 바꾸기');
      await admin.locator('#gate-name-input').fill('[E2E] 정문 2');
      await admin.getByRole('button', { name: '저장', exact: true }).click();
      await toast('이름을 바꿨어요 · [E2E] 정문 2');
      c.label = '[E2E] 정문 2';
      await card().waitFor({ timeout: 10000 });
    }, { soft: true });

    await step('delete-ui', '게이트 삭제 → 토스트, 태블릿 1은 등록되지 않은 단말이에요', async () => {
      await gatesTab();
      await menu('게이트 삭제');
      await confirm('삭제');
      await toast(`게이트를 삭제했어요 · ${c.label}`);
      keep(`${F}.gate.main`, null);
      expect(!(await row()), 'gate still listed');
      await t1().reload();
      expect(await gateError(t1()) === '등록되지 않은 단말이에요.', await gateError(t1()));
    });
  } finally {
    await step('cleanup', '남은 게이트 삭제', async () => ({ gates: await removeGates(admin, F) }), { soft: true });
  }
});
