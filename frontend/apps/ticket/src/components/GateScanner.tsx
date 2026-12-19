import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import Toast from '@shared/components/Toast';
import {
  ApiError, gateFaceChallenge, gateFaceScan, gateGrantConfirm, gateGrantScan, gateInfo,
  gateRenew, gateScan, gateSync, unreachable,
} from '../ticket/api';
import { captureFrames } from '../ticket/camera';
import { terminalClient } from '../booth/api';
import BoothConsole, { BoothTabBar, TERMINAL_TABS, type BoothTab } from './booth/BoothConsole';
import GateVerdict, { type Verdict } from './GateVerdict';
import type { SealTone } from './SealMark';
import { clockText } from '../motion';
import { couponVerdict, grantVerdict } from '../ticket/verdicts';

interface GateInfo {
  gateId: string;
  label: string | null;
  zone: string | null;
  direction: 'IN' | 'OUT' | 'BIDIRECTIONAL';
  sessionName: string;
  /** ADMISSION moves people through a door; BOOTH hands something over. */
  role: 'ADMISSION' | 'BOOTH';
  booth: string | null;
  /** What a booth hands out, and how much of it is still waiting to be collected. */
  offers?: { title: string; issued: number; redeemed: number; waiting: number }[];
  /** What this terminal may give in giving mode; empty means the mode is not offered. */
  grants?: { offerId: number; title: string; booth: string | null; auto: boolean }[];
  /** Null for a terminal registered before tokens had an end date. */
  tokenExpiresAt: string | null;
  /** Whether the event admits by face; a terminal at one that does not never looks for faces. */
  faceEnabled?: boolean;
}

/** Days of validity left, or null when this terminal has no end date. */
function daysLeft(gate: GateInfo | null): number | null {
  if (!gate?.tokenExpiresAt) return null;
  return Math.ceil((new Date(gate.tokenExpiresAt).getTime() - Date.now()) / 86400000);
}

/** Close enough to the end that the terminal renews itself rather than waiting. */
const RENEW_WITHIN_DAYS = 5;

/**
 * How long the verdict holds the screen, and so how long the terminal rests.
 *
 * <p>The two are the same number on purpose: while an answer is up, the terminal is not
 * reading. Somebody who has just been let in is still in the picture while they pick
 * their bag up and walk through, and without the pause the face lane would read them
 * again a second later. A refusal holds longest, because it is the one that has to be
 * read before the next person steps up.
 */
function hold(tone: SealTone): number {
  return tone === 'admit' || tone === 'exit' ? 3500 : 4200;
}

const HEADLINES: Record<string, { tone: SealTone; headline: string }> = {
  ADMITTED: { tone: 'admit', headline: '입장' },
  EXITED: { tone: 'exit', headline: '퇴장' },
  DUPLICATE: { tone: 'repeat', headline: '중복 스캔' },
  DENIED: { tone: 'deny', headline: '거부' },
};

/**
 * One row of the counter's choice: a kind of coupon the ticket can use up here, or an
 * offer this terminal can give it.
 */
interface Choice {
  key: string;
  title: string;
  detail: string | null;
  note: string;
  max: number;
  offerId?: number;
}

/**
 * A read that found more than one coupon, waiting for the counter to say what goes
 * over the table. The pick is the server's handle on that read and lapses on its own.
 */
interface Picking {
  /** Only giving asks the counter what: using reads one coupon's own code. */
  kind: 'GRANT';
  pick: string;
  ticket: string;
  choices: Choice[];
  counts: Record<string, number>;
  /** On this tablet's clock: opened time plus the server's window, never its instant. */
  expiresAt: number;
  /** The whole window, fixed when the chooser opens, so the bar drains at one speed. */
  durationMs: number;
}

const STORAGE = 'plink.gate.credentials';
const CAMERA = 'plink.gate.camera';
const FACE_MODE = 'plink.gate.face';
// The offline queue is kept per gate. One shared key let a tablet enrolled as another
// terminal - a booth, say - send the entries the previous gate had queued as its own.
const QUEUE = 'plink.gate.queue';
const queueKey = (gateId: string) => `${QUEUE}:${gateId}`;

interface Queued { code: string; method: string; capturedAt: string }

function readQueue(gateId: string): Queued[] {
  if (!gateId) return [];
  try { return JSON.parse(localStorage.getItem(queueKey(gateId)) || '[]') as Queued[]; }
  catch { return []; }
}

function writeQueue(gateId: string, events: Queued[]) {
  if (!gateId) return;
  try {
    if (events.length === 0) localStorage.removeItem(queueKey(gateId));
    else localStorage.setItem(queueKey(gateId), JSON.stringify(events));
  } catch { /* storage full or blocked: the scan was still answered */ }
}

/**
 * Drops what a tablet kept under the old shared key: nothing says which gate recorded
 * it, so it cannot be replayed as this one's.
 */
function dropUnownedQueue() {
  try { localStorage.removeItem(QUEUE); } catch { /* unreadable storage holds nothing to drop */ }
}

/**
 * Gate terminal. One tablet camera handles both jobs: every frame is offered to the QR
 * decoder, and the same stream will feed face matching. Direction is not asked for here
 * - it comes from the terminal's own registration, which is why a scanned code cannot
 * claim to be an exit.
 */
export default function GateScanner() {
  const [gateId, setGateId] = useState('');
  const [gateToken, setGateToken] = useState('');
  const [gate, setGate] = useState<GateInfo | null>(null);
  const [error, setError] = useState('');
  const faceFailures = useRef(0);
  // Which way the tablet's camera faces. A terminal on a stand usually wants the rear
  // lens; one on a desk wants the front, so the choice is remembered per device.
  const [facing, setFacing] = useState<'user' | 'environment'>(
    () => (localStorage.getItem(CAMERA) === 'environment' ? 'environment' : 'user'));

  // Until when the terminal is deliberately not reading, having just decided something.
  const restUntil = useRef(0);
  const [outcome, setOutcome] = useState<Verdict | null>(null);
  // The standing line keeps the last result; the flash owns the screen for a moment and
  // then gets out of the way, so the camera is never buried under an old verdict.
  const [flash, setFlash] = useState<Verdict | null>(null);
  // A terminal is opened to be used: the camera starts reading as soon as the gate is
  // known, and both ways in are live. Either toggle can still be turned off by staff.
  const [scanning, setScanning] = useState(true);
  const [faceMode, setFaceMode] = useState(
    () => localStorage.getItem(FACE_MODE) !== 'off');
  const [queued, setQueued] = useState(0);
  // What this terminal has handled since it was opened. Staff read it as proof the
  // lane is moving, and it costs nothing to keep.
  const [handled, setHandled] = useState(0);
  // Of those, the ones that ended in something changing hands. A stand counts stock,
  // and a refusal is not a cup of coffee.
  const [handedOut, setHandedOut] = useState(0);
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLCanvasElement>(null);
  const lastCode = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const inFlight = useRef(false);
  const [picking, setPicking] = useState<Picking | null>(null);
  // Giving mode: the next code read gets coupons rather than an entry or a handover.
  // Not remembered across reloads, so a tablet never wakes up quietly handing things out.
  const [giving, setGiving] = useState(false);
  const [givenOut, setGivenOut] = useState(0);
  const modeGeneration = useRef(0);
  const [sending, setSending] = useState(false);
  // A booth terminal is also its booth's console. 스캔 is the camera above; the other
  // tabs are the manager's screens, asked for with this terminal's own token.
  const [tab, setTab] = useState<BoothTab>('scan');
  // Coming back to 스캔 puts the camera back the way staff left it, not always on.
  const scanningBeforeConsole = useRef(true);
  const [notice, setNotice] = useState('');
  const [consoleError, setConsoleError] = useState('');
  const client = useMemo(() => terminalClient(gateId.trim(), gateToken.trim()), [gateId, gateToken]);

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE);
    if (!saved) return;
    try {
      const parsed = JSON.parse(saved) as { gateId: string; gateToken: string };
      setGateId(parsed.gateId);
      setGateToken(parsed.gateToken);
    } catch { localStorage.removeItem(STORAGE); }
  }, []);

  // Stored credentials come from the setup link, so connecting is automatic.
  useEffect(() => {
    if (!gateId || !gateToken || gate) return;
    gateInfo(gateId, gateToken)
      .then(info => setGate(info as GateInfo))
      .catch(err => setError(err instanceof Error ? err.message : '단말을 연결하지 못했어요.'));
  }, [gateId, gateToken, gate]);

  /** Re-reads what the booth still has to hand out, after handing one over. */
  const refreshOffers = useCallback(() => {
    if (!gateId || !gateToken) return;
    gateInfo(gateId, gateToken)
      .then(info => setGate(current => (current
        ? { ...current, offers: (info as GateInfo).offers ?? [], grants: (info as GateInfo).grants ?? [] }
        : current)))
      .catch(() => { /* the counts are a convenience, not the job */ });
  }, [gateId, gateToken]);

  /** Moves this terminal's end date out. The token and the gate binding are untouched. */
  const renew = useCallback(async (quiet: boolean) => {
    try {
      const result = await gateRenew(gateId.trim(), gateToken.trim());
      setGate(current => (current ? { ...current, tokenExpiresAt: result.tokenExpiresAt } : current));
      if (!quiet) setError('');
    } catch (err) {
      // A terminal that cannot renew is still a terminal that scans, right up to the
      // end date. Saying so once is enough; the header carries the countdown.
      if (!quiet) setError(err instanceof Error ? err.message : '유효기간을 갱신하지 못했어요.');
    }
  }, [gateId, gateToken]);

  // A tablet left on a stand for a season should not stop working because nobody in the
  // office noticed a date. While it is still valid and still holds the gate, it renews
  // itself; once it has lapsed only the console can, which is the point of the date.
  const renewedAt = useRef(0);
  useEffect(() => {
    const left = daysLeft(gate);
    if (gate == null || left == null || left > RENEW_WITHIN_DAYS || left <= 0) return;
    // Renewing moves the date, which lands back here. Once in a while is the whole
    // need, and it stops a window shorter than the band from renewing in a loop.
    if (Date.now() - renewedAt.current < 12 * 3600_000) return;
    renewedAt.current = Date.now();
    void renew(true);
  }, [gate, renew]);

  // Every lane ends here, so the screen reacts the same way whether the visitor held up
  // a phone or simply walked past the camera.
  const announce = useCallback((verdict: Omit<Verdict, 'at'>, pieces = 1) => {
    const settled = { ...verdict, at: Date.now() };
    restUntil.current = settled.at + hold(settled.tone);
    setHandled(count => count + 1);
    if (settled.tone === 'admit') setHandedOut(count => count + pieces);
    setOutcome(current => {
      // The same answer about the same person, moments apart: somebody has stayed in
      // front of the camera. The line below keeps the newest time, but taking the whole
      // screen again would say something happened when nothing did.
      const repeat = current !== null && current.headline === settled.headline
        && current.detail === settled.detail && settled.at - current.at < 8000;
      if (!repeat) setFlash(settled);
      return settled;
    });
  }, []);

  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(null), hold(flash.tone));
    return () => window.clearTimeout(timer);
  }, [flash]);

  const ledgerLine = useCallback((kind: string, entryCount?: number) => {
    const where = gate?.label || gate?.gateId || '게이트';
    const round = typeof entryCount === 'number' && entryCount > 0 ? ` · 입장 ${entryCount}회차` : '';
    return `${kind} ${clockText()} · ${where}${round}`;
  }, [gate]);

  /** Sends one read code and puts the answer on screen. Only {@link submit} calls it. */
  const send = useCallback(async (code: string) => {
    inFlight.current = true;
    // An answer that arrives after the operator switched modes belongs to the old mode.
    const generation = modeGeneration.current;
    const choose = (kind: Picking['kind'], result: Record<string, unknown>, choices: Choice[]) => {
      if (generation !== modeGeneration.current) return;
      // The camera stops reading until the counter has said what goes over the table.
      restUntil.current = Number.POSITIVE_INFINITY;
      const ttl = typeof result.ttlMs === 'number' && result.ttlMs > 0 ? result.ttlMs : 90_000;
      setPicking({
        kind,
        pick: String(result.pick),
        ticket: [result.seat, result.ticketRef].filter(Boolean).join(' · '),
        choices,
        // With one thing on offer, one of it is nearly always the answer.
        counts: Object.fromEntries(choices.map(choice => [choice.key,
          choices.length === 1 && choice.max > 0 ? 1 : 0])),
        expiresAt: Date.now() + ttl,
        durationMs: ttl,
      });
    };
    try {
      if (giving) {
        const result = await gateGrantScan(gateId.trim(), gateToken.trim(), code);
        const rows = (result.choices as { offerId: number; title: string; detail: string | null;
          booth: string | null; held: number; max: number }[]) ?? [];
        choose('GRANT', result, rows.map(row => ({
          key: String(row.offerId), offerId: row.offerId, title: row.title, detail: row.detail,
          note: `${row.booth ? `${row.booth} · ` : ''}지금 보유 ${row.held}장`, max: row.max,
        })));
        return;
      }
      const result = await gateScan(gateId.trim(), gateToken.trim(), code);
      if (gate?.role === 'BOOTH') {
        // Each coupon has its own code, so a read is one coupon handed over: nothing to choose.
        const handed = couponVerdict(result);
        announce({ ...handed, ledger: ledgerLine(handed.tone === 'repeat' ? '이미 사용' : '사용됨') },
          typeof result.count === 'number' ? result.count : 1);
        if (handed.tone === 'admit') refreshOffers();
        return;
      }
      const seat = result.seat ? ` · ${result.seat}` : '';
      const verdict = HEADLINES[result.outcome as string] ?? HEADLINES.ADMITTED;
      const granted = (result.granted as string[] | undefined) ?? [];
      announce({
        ...verdict,
        // What the door gave on the way in, so staff can say it out loud.
        ...(granted.length > 0 ? { mark: `쿠폰 지급 · ${granted.join(', ')}` } : {}),
        detail: `${result.ticketRef}${seat}${result.message ? ` · ${result.message}` : ''}`,
        ledger: ledgerLine(verdict.tone === 'deny' ? '거부됨' : '기록됨', result.entryCount),
      });
    } catch (err) {
      // A transport failure is not a refusal: the visitor is in front of us and the
      // read was real, so it is queued and replayed when the network returns. Only an
      // entry can be replayed later; giving or using a coupon needs the counter's choice.
      // A 5xx is the same thing seen through the proxy - the backend restarting or
      // down - and not the server saying no.
      const offline = unreachable(err);
      if (offline && (giving || gate?.role === 'BOOTH')) {
        announce({
          tone: 'deny', headline: '연결 안 됨',
          detail: '서버에 연결되지 않아 쿠폰을 처리하지 못했어요. 연결을 확인하고 다시 비춰 주세요.',
          ledger: ledgerLine('보류 안 함'),
        });
      } else if (offline) {
        const events = [...readQueue(gateId.trim()), { code, method: 'QR', capturedAt: new Date().toISOString() }];
        writeQueue(gateId.trim(), events);
        setQueued(events.length);
        announce({
          tone: 'repeat', headline: '오프라인 기록',
          detail: '연결이 돌아오면 서버와 맞춥니다.',
          ledger: ledgerLine('보류됨'),
        });
      } else {
        announce({
          tone: 'deny', headline: '거부',
          detail: err instanceof Error ? err.message : '확인할 수 없는 코드예요.',
          ledger: ledgerLine('거부됨'),
        });
      }
    } finally {
      // Hold briefly so the operator sees the result before the next read.
      window.setTimeout(() => { inFlight.current = false; }, 1200);
    }
  }, [gateId, gateToken, gate, giving, announce, ledgerLine, refreshOffers]);

  /**
   * Offers a read code to the terminal. A code turned away - an answer still on screen,
   * a read still on its way - is not taken, and the camera loop does not count it as
   * seen, so the next person's code is read as soon as the terminal is free.
   */
  const submit = useCallback((code: string): boolean => {
    if (inFlight.current || Date.now() < restUntil.current) return false;
    void send(code);
    return true;
  }, [send]);

  /** Hands over what the counter chose, or says why it could not. */
  const confirmPick = useCallback(async () => {
    if (!picking || sending) return;
    const chosen = picking.choices
      .map(choice => ({ choice, count: picking.counts[choice.key] ?? 0 }))
      .filter(item => item.count > 0);
    if (chosen.length === 0) return;
    const grant = picking.kind === 'GRANT';
    setSending(true);
    try {
      if (grant) {
        const result = await gateGrantConfirm(gateId.trim(), gateToken.trim(), picking.pick,
          chosen.map(({ choice, count }) => ({ offerId: choice.offerId!, count })));
        // Giving is not handing over stock, so it has its own count.
        announce({ ...grantVerdict(result), ledger: ledgerLine('부여됨') }, 0);
        setGivenOut(count => count + (typeof result.count === 'number' ? result.count : 1));
      }
      refreshOffers();
    } catch (err) {
      if (unreachable(err)) {
        announce({
          tone: 'deny', headline: '연결 안 됨',
          detail: '서버에 연결되지 않아 쿠폰을 처리하지 못했어요. 연결을 확인하고 다시 비춰 주세요.',
          ledger: ledgerLine('보류 안 함'),
        });
        return;
      }
      announce({
        tone: 'deny', headline: grant ? '부여 못 함' : '사용 못 함',
        detail: err instanceof Error ? err.message
          : grant ? '쿠폰을 부여하지 못했어요.' : '쿠폰을 사용 처리하지 못했어요.',
        ledger: ledgerLine('거부됨'),
      });
    } finally {
      setSending(false);
      setPicking(null);
    }
  }, [picking, sending, gateId, gateToken, announce, ledgerLine, refreshOffers]);

  /** Nothing goes over the table; the camera goes back to reading. */
  const cancelPick = useCallback(() => {
    setPicking(null);
    restUntil.current = Date.now() + 800;
  }, []);

  // The server forgets a pick after a while; the screen should not outlive it.
  useEffect(() => {
    // A confirm already on its way decides the outcome; the clock does not overrule it.
    if (!picking || sending) return;
    const timer = window.setTimeout(() => {
      setPicking(null);
      announce({
        tone: 'repeat', headline: '선택 시간 지남',
        detail: '부여한 쿠폰은 없어요. 입장 QR을 다시 비춰 주세요.',
        ledger: ledgerLine('취소됨'),
      });
    }, Math.max(0, picking.expiresAt - Date.now() - 1000));
    return () => window.clearTimeout(timer);
  }, [picking, sending, announce, ledgerLine]);

  // The chooser is a dialog: it takes the focus, and Escape is "nothing goes over".
  const pickOpen = picking?.pick ?? null;
  useEffect(() => {
    if (!pickOpen) return;
    const first = document.querySelector<HTMLButtonElement>('.coupon-pick .stepper button:not(:disabled)');
    first?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') cancelPick(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pickOpen, cancelPick]);

  function setCount(key: string, count: number) {
    setPicking(current => (current ? { ...current, counts: { ...current.counts, [key]: count } } : current));
  }

  // Face runs on the same stream as the QR decoder: the operator never switches modes,
  // and a visitor either holds up a phone or simply walks up.
  useEffect(() => {
    // A stand hands something over against a code the holder chose to show; walking past
    // a camera is not that choice, so a booth terminal reads codes only.
    // Giving mode reads codes only too: a face walking past is not a request for coupons.
    if (!gate || !scanning || !faceMode || gate.faceEnabled === false || gate.role === 'BOOTH' || giving) return;
    let stopped = false;
    const timer = window.setInterval(async () => {
      if (stopped || inFlight.current || Date.now() < restUntil.current) return;
      if (!video.current || video.current.videoWidth === 0) return;
      inFlight.current = true;
      try {
        const { challenge } = await gateFaceChallenge(gateId.trim(), gateToken.trim());
        const frames = await captureFrames(video.current, 2, 120);
        const result = await gateFaceScan(gateId.trim(), gateToken.trim(), frames, challenge);
        const seat = result.seat ? ` · ${result.seat}` : '';
        const verdict = HEADLINES[result.outcome as string] ?? HEADLINES.ADMITTED;
        announce({
          ...verdict,
          // A repeat says why - at a two-way door, that the way out is a QR.
          detail: `얼굴 확인 · ${result.ticketRef}${seat}${result.message ? ` · ${result.message}` : ''}`,
          ledger: ledgerLine('기록됨', result.entryCount),
        });
        faceFailures.current = 0;
      } catch (err) {
        const status = err instanceof ApiError ? err.status : 0;
        const message = err instanceof Error ? err.message : '';
        // An empty lane, or somebody this event has never seen: the camera looks at
        // that all day and it is not a verdict about anybody. The screen stays as it is.
        if (status === 404) { faceFailures.current = 0; return; }
        // A frame the server could not use - too large, or unreadable - is about this
        // capture, not about the service. The next tick takes another one.
        if (status === 400 || status === 413) return;
        if (status === 403) {
          // A face that was seen and refused - a photograph held up, or two holders too
          // alike to tell apart. That one the operator has to see.
          faceFailures.current = 0;
          announce({ tone: 'deny', headline: '거부', detail: message, ledger: ledgerLine('거부됨') });
          return;
        }
        // Anything else is the service rather than the visitor. A face service that is
        // down would otherwise bury the QR lane in red, so it is counted quietly and
        // called out once.
        faceFailures.current += 1;
        if (faceFailures.current >= 3) {
          // Off for now, not for good: this is not the operator's choice, so it is not
          // remembered, and reopening the terminal tries again.
          setFaceMode(false);
          setError('얼굴 인식 서비스에 연결하지 못해 잠시 껐어요. QR은 그대로 동작합니다. '
            + '아래 "얼굴 인식 켜기"로 다시 켤 수 있어요.');
        }
      } finally {
        window.setTimeout(() => { inFlight.current = false; }, 1200);
      }
    }, 2000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [gate, scanning, faceMode, giving, gateId, gateToken, announce, ledgerLine]);

  // The camera must not restart because the gate's counts were refreshed or the mode
  // changed: it reads through a ref to whatever submit is current.
  const submitRef = useRef(submit);
  submitRef.current = submit;
  const connected = gate !== null;
  useEffect(() => {
    if (!connected || !scanning) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;

    async function start() {
      try {
        const opened = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        // Cleaned up while the permission prompt was open: nobody holds this stream, so it
        // has to be closed here or the camera light stays on for good.
        if (stopped || !video.current) { opened.getTracks().forEach(track => track.stop()); return; }
        stream = opened;
        video.current.srcObject = stream;
        await video.current.play();
        if (!stopped) loop();
      } catch {
        // A run that has already been let go (a flip, a stop) failing late is not news,
        // and must not switch off the run that replaced it.
        if (stopped) return;
        setError('카메라를 열 수 없어요. 권한을 허용하고 HTTPS로 접속했는지 확인해 주세요.');
        setScanning(false);
      }
    }

    function loop() {
      if (stopped) return;
      const source = video.current;
      const target = frame.current;
      if (source && target && source.videoWidth > 0) {
        const context = target.getContext('2d', { willReadFrequently: true });
        if (context) {
          target.width = source.videoWidth;
          target.height = source.videoHeight;
          context.drawImage(source, 0, 0, target.width, target.height);
          const pixels = context.getImageData(0, 0, target.width, target.height);
          const found = jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'dontInvert' });
          if (found?.data) {
            // As in useQrReader: only a code the terminal took counts as seen. One turned
            // away while it rests is offered again on the next frame, not three seconds on.
            const now = Date.now();
            const repeat = found.data === lastCode.current.code && now - lastCode.current.at < 3000;
            if (repeat) {
              // Seen again: the window moves on, so a code held up through the rest is
              // one read, not a duplicate the moment the rest ends.
              lastCode.current.at = now;
            } else if (submitRef.current(found.data)) {
              lastCode.current = { code: found.data, at: now };
            }
          }
        }
      }
      raf = window.requestAnimationFrame(loop);
    }

    void start();
    return () => {
      stopped = true;
      window.cancelAnimationFrame(raf);
      stream?.getTracks().forEach(track => track.stop());
    };
  }, [connected, scanning, facing]);

  function flipCamera() {
    setFacing(current => {
      const next = current === 'user' ? 'environment' : 'user';
      localStorage.setItem(CAMERA, next);
      return next;
    });
  }

  // The timer and the 'online' event can both fire at once; one send at a time keeps a
  // scan from being replayed twice.
  const flushing = useRef(false);
  const flush = useCallback(async () => {
    if (flushing.current || !gate) return;
    const id = gateId.trim();
    // A booth admits nobody, and the server refuses entries from one: whatever sits
    // under its key did not come from its own screen.
    if (gate.role === 'BOOTH') { writeQueue(id, []); setQueued(0); return; }
    const events = readQueue(id);
    setQueued(events.length);
    if (events.length === 0) return;
    flushing.current = true;
    try {
      const result = await gateSync(gateId.trim(), gateToken.trim(), events);
      // Only what was sent leaves the queue: a scan queued while this was on its way is
      // appended behind it and waits for the next round.
      const left = readQueue(id).slice(events.length);
      writeQueue(id, left);
      setQueued(left.length);
      if (result.flagged > 0) {
        setError(`오프라인 기록 ${result.flagged}건이 장내 상태와 어긋나 조사 큐로 넘어갔어요.`);
      }
    } catch { /* stay queued until the network is back */ }
    finally { flushing.current = false; }
  }, [gate, gateId, gateToken]);

  useEffect(() => {
    if (!gate) return;
    dropUnownedQueue();
    void flush();
    const timer = window.setInterval(() => { void flush(); }, 15000);
    window.addEventListener('online', flush);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', flush);
    };
  }, [gate, flush]);

  /** Moves between 스캔 and the console. Only 스캔 holds the camera. */
  const goTab = useCallback((next: BoothTab) => {
    if (next === tab) return;
    if (tab === 'scan') {
      scanningBeforeConsole.current = scanning;
      setScanning(false);
      setFlash(null);
    } else if (next === 'scan') {
      setNotice(''); setConsoleError('');
      setScanning(scanningBeforeConsole.current);
      // What the console changed is what the shelf above the camera counts.
      refreshOffers();
    }
    setTab(next);
  }, [tab, scanning, refreshOffers]);

  // The console refused this terminal: the same as any terminal request that does. The
  // gate is asked again from the top, which either reconnects or lands on the setup
  // screen with the server's reason - never the manager's sign-in, which a tablet has not.
  const lostConsole = useCallback((err: ApiError) => {
    setNotice(''); setConsoleError('');
    setTab('scan');
    setScanning(scanningBeforeConsole.current);
    setError(err.message || '단말 인증이 끝났어요. 관리 화면에서 다시 연결해 주세요.');
    setGate(null);
  }, []);

  if (!gate) {
    return (
      <section className="gate-screen gate-setup">
        <div className="setup-card">
          <h2>이 태블릿을 게이트로 연결해 주세요</h2>
          <ol className="setup-steps">
            <li><span>관리 화면에서 <b>설정 링크</b>를 만들어요.</span></li>
            <li><span>그 링크를 이 태블릿에서 열어요.</span></li>
            <li><span>인증번호를 입력하면 연결돼요.</span></li>
          </ol>
          {error && <p className="gate-error" role="alert">{error}</p>}
          <button className="btn-ghost" onClick={() => window.location.reload()}>다시 확인</button>
        </div>
      </section>
    );
  }

  const booth = gate.role === 'BOOTH';
  if (booth && tab !== 'scan') {
    return <>
      <BoothConsole className="gate-console" client={client} tabs={TERMINAL_TABS} tab={tab} onTab={goTab}
        onLost={lostConsole} onNotice={setNotice} onError={setConsoleError} />
      <Toast notice={notice} error={consoleError} onNotice={setNotice} onError={setConsoleError} />
    </>;
  }

  return (
    <section className={`gate-screen${booth ? ' gate-tabbed' : ''} ${flash ? `gate-${flash.tone}` : ''}`}>
      <div className={`gate-result${outcome ? ` verdict-${outcome.tone}` : ''}`}
        role="status" aria-live="polite">
        {outcome ? (
          <>
            <span className="result-dot" aria-hidden="true" />
            <strong>{outcome.headline}</strong>
            <span className="result-detail">{outcome.detail}</span>
            <code className="gate-ledger-line">{outcome.ledger}</code>
          </>
        ) : (
          <>
            <span className="result-dot result-dot-idle" aria-hidden="true" />
            <span className="result-detail">
              {giving ? '쿠폰을 줄 입장 QR을 비춰 주세요'
                : gate.role === 'BOOTH' ? '쿠폰 QR을 비춰 주세요' : '입장권을 비춰 주세요'}
            </span>
            {giving && (
              <span className="booth-shelf">
                {(gate.grants ?? []).map(offer => (
                  <span className="booth-offer" key={offer.offerId}>
                    {offer.title}
                    {offer.booth && <b>{offer.booth}</b>}
                  </span>
                ))}
              </span>
            )}
            {/* What this stand gives, on the stand's own screen: somebody taking over
                the counter reads the tablet instead of asking. */}
            {!giving && gate.role === 'BOOTH' && (gate.offers ?? []).length > 0 && (
              <span className="booth-shelf">
                {(gate.offers ?? []).map(offer => (
                  <span className="booth-offer" key={offer.title}>
                    {offer.title}
                    <b>{offer.issued === 0 ? '아직 지급 전'
                      : offer.waiting > 0 ? `${offer.waiting}장 남음`
                      : offer.redeemed > 0 ? '모두 사용' : '남은 쿠폰 없음'}</b>
                  </span>
                ))}
              </span>
            )}
          </>
        )}
        {handled > 0 && (
          <span className="result-count">
            {[`이 단말 ${handled}건`,
              gate.role === 'BOOTH' ? `사용 ${handedOut}장` : null,
              givenOut > 0 ? `부여 ${givenOut}장` : null].filter(Boolean).join(' · ')}
          </span>
        )}
      </div>

      <div className={`gate-viewport${giving ? ' gate-viewport-giving' : ''}`}>
        {/* Which job the camera is doing has to be visible from the visitor's side too. */}
        {giving && !picking && !flash && <span className="gate-mode-banner">쿠폰 부여 모드</span>}
        <video ref={video} muted playsInline className={facing === 'user' ? 'mirrored' : undefined} />
        <canvas ref={frame} hidden />
        {/* Corners, not a box: the same camera reads a code and a face, so a guide
            shaped like either one would tell the visitor the wrong thing. */}
        <div className="gate-frame" aria-hidden="true" />
        <div className="gate-vignette" aria-hidden="true" />
        {/* A terminal that looks asleep between visitors reads as a terminal that is not
            checking. The sweep runs only while it really is reading. */}
        {scanning && !flash && !picking && <span className="gate-scanline" aria-hidden="true" />}
        {flash && !picking && <GateVerdict key={flash.at} verdict={flash} rest={hold(flash.tone)} />}
        {picking && (() => {
          const total = Object.values(picking.counts).reduce((sum, count) => sum + count, 0);
          const verb = picking.kind === 'GRANT' ? '부여' : '사용';
          return (
            <div className="coupon-pick" role="dialog" aria-modal="true" aria-labelledby="coupon-pick-title">
              <header>
                <strong id="coupon-pick-title">{verb}할 쿠폰</strong>
                <span>{picking.ticket}</span>
                {/* The time the server will hold this read for, draining. */}
                <span className="coupon-pick-clock" aria-hidden="true"
                  style={{ animationDuration: `${picking.durationMs}ms` }} />
              </header>
              <ul>
                {picking.choices.map(choice => {
                  const count = picking.counts[choice.key] ?? 0;
                  return (
                    <li key={choice.key} className={count > 0 ? 'picked' : undefined}>
                      <span className="coupon-pick-name">
                        <b>{choice.title}</b>
                        {choice.detail && <small>{choice.detail}</small>}
                        <small className="coupon-pick-held">{choice.note}</small>
                      </span>
                      <span className="stepper" role="group" aria-label={`${choice.title} 개수`}>
                        <button type="button" onClick={() => setCount(choice.key, count - 1)}
                          disabled={count === 0} aria-label={`${choice.title} 하나 빼기`}>−</button>
                        <output aria-live="polite">{count}</output>
                        <button type="button" onClick={() => setCount(choice.key, count + 1)}
                          disabled={count >= choice.max} aria-label={`${choice.title} 하나 더`}>+</button>
                      </span>
                    </li>
                  );
                })}
              </ul>
              <footer>
                <button type="button" className="btn-ghost" onClick={cancelPick}>{verb} 안 함</button>
                {/* Giving has no natural "all": it would be twenty of everything. */}
                <button type="button" className="btn-primary" disabled={total === 0 || sending}
                  onClick={() => { void confirmPick(); }}>
                  {sending ? '처리 중…' : total === 0 ? '쿠폰을 골라 주세요' : `${total}장 ${verb}`}
                </button>
              </footer>
            </div>
          );
        })()}
        {!scanning && <p className="gate-idle">스캔 시작을 누르면 QR을 인식합니다.{gate.faceEnabled !== false && gate.role !== 'BOOTH' ? ' 얼굴 인식은 따로 켤 수 있어요.' : ''}</p>}
        {/* On the picture rather than in the bar below: it is the picture it changes. */}
        {!picking && <button className="gate-flip" onClick={flipCamera}
          title={`${facing === 'user' ? '전면' : '후면'} 카메라 · 앞뒤 전환`}
          aria-label={`지금 ${facing === 'user' ? '전면' : '후면'} 카메라입니다. 앞뒤 전환`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2.8 8.8a2 2 0 0 1 2-2H7l1.1-1.9h7.8L17 6.8h2.2a2 2 0 0 1 2 2v8.4a2 2 0 0 1-2 2H4.8a2 2 0 0 1-2-2z" />
            {/* A broken ring with a head at each end: the universal swap, big enough to
                read at arm's length. */}
            <path d="M8.4 13.1a3.6 3.6 0 0 1 7.2 0" />
            <path d="M14 11.8l1.6 1.6 1.6-1.6" />
            <path d="M15.6 13.7a3.6 3.6 0 0 1-7.2 0" />
            <path d="M10 15l-1.6-1.6L6.8 15" />
          </svg>
        </button>}
      </div>

      <footer className="gate-controls">
        <span className={`gate-direction ${gate.role === 'BOOTH' ? 'gate-booth'
          : `gate-${gate.direction.toLowerCase()}`}`}>
          {gate.role === 'BOOTH' ? '부스'
            : gate.direction === 'IN' ? '입장' : gate.direction === 'OUT' ? '퇴장' : '입·퇴장'}
        </span>
        <span className="gate-label">
          <b>{gate.role === 'BOOTH' ? gate.booth ?? gate.gateId : gate.label || gate.gateId}</b>
          <small>
            {gate.role === 'BOOTH' ? `${gate.label ?? '부스 단말'} · ${gate.sessionName}` : gate.sessionName}
          </small>
        </span>
        {queued > 0 && <span className="gate-queued">오프라인 대기 {queued}건</span>}
        {/* Only once it is worth an operator's attention: a date months away is noise. */}
        {daysLeft(gate) !== null && daysLeft(gate)! <= RENEW_WITHIN_DAYS && (
          <button className="gate-queued gate-expiry" onClick={() => renew(false)}
            title="유효기간을 연장합니다">
            유효기간 {daysLeft(gate)! > 0 ? `${daysLeft(gate)}일 남음` : '지남'} · 갱신
          </button>
        )}
        <span className={`gate-live${scanning ? '' : ' gate-live-off'}`}>
          {scanning ? '읽는 중' : '멈춤'}
        </span>
        <button className="btn-ghost" onClick={() => setScanning(value => !value)}>
          {scanning ? '스캔 중지' : '스캔 시작'}
        </button>
        {((gate.grants ?? []).length > 0 || giving) && (
          <button className={`btn-ghost${giving ? ' btn-mode-on' : ''}`} aria-pressed={giving} disabled={sending}
            onClick={() => {
              modeGeneration.current += 1;
              setGiving(value => !value); setPicking(null); restUntil.current = 0;
            }}>
            {giving ? '쿠폰 부여 끝내기' : '쿠폰 부여'}
          </button>
        )}
        {gate.role !== 'BOOTH' && gate.faceEnabled !== false && !giving && (
          <button className="btn-ghost" onClick={() => {
            if (!faceMode) { faceFailures.current = 0; setError(''); }
            setFaceMode(value => {
              localStorage.setItem(FACE_MODE, value ? 'off' : 'on');
              return !value;
            });
          }}>
            얼굴 인식 {faceMode ? '끄기' : '켜기'}
          </button>
        )}
      </footer>
      {error && <p className="gate-error" role="alert">{error}</p>}
      {/* The chooser is a dialog waiting on the counter: it is answered, not walked away from. */}
      {booth && <BoothTabBar dark tabs={TERMINAL_TABS} tab="scan" onTab={goTab} disabled={picking !== null || sending} />}
    </section>
  );
}
