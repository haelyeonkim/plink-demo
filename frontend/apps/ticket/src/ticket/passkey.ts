import { mutate } from '@shared/auth';
import { ticketBase } from './api';
import type { Grant } from './codes';

// WebAuthn wire values are base64url; the browser wants ArrayBuffers.
function decode(value: string): ArrayBuffer {
  const raw = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0)).buffer;
}
function encode(value: ArrayBuffer): string {
  let raw = '';
  new Uint8Array(value).forEach(b => { raw += String.fromCharCode(b); });
  return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function read(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    // The status rides along so a caller can tell a refusal from a fault without
    // reading the message.
    throw Object.assign(new Error(data.error || '요청을 처리하지 못했어요. 다시 시도해 주세요.'),
      { status: response.status });
  }
  return data;
}

/** The HTTP status a failed request ended in, where there was one. */
function statusOf(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : undefined;
}

export function supportsPasskeys(): boolean {
  return window.isSecureContext && typeof PublicKeyCredential !== 'undefined' && !!navigator.credentials;
}

/**
 * Where the ceremony has got to, for a screen that wants to show it.
 *
 * <p>These are the three things that actually happen, in order: the server hands out a
 * challenge, the device proves who holds the key, and the server checks the signature.
 * A screen that narrates them is describing the real work rather than stalling politely.
 */
export type CeremonyStage = 'preparing' | 'signing' | 'verifying';

/**
 * Set when a code was refused with a position on it. The phone hands back a reading up to
 * a minute old, so a holder told they were too far who walks up and tries again within
 * that minute sent the same old place and was refused again until the page was reloaded.
 */
let freshFixNext = false;

/**
 * The server turned a code away where the phone said it was (a 403 with a position
 * sent): the next reading is taken afresh rather than from the phone's cache. Only the
 * retry pays for that; the first try keeps the quick cached reading.
 */
export function positionRefused(): void {
  freshFixNext = true;
}

/**
 * Coarse position, used only to bind a presentation to the venue. It never blocks: a
 * refusal or a slow fix simply leaves the reading out. What the server makes of that
 * depends on the event: ADVISE records it as unknown, ENFORCE opens no code without a
 * usable position and says to turn location on and try again near the venue.
 */
export async function coarsePosition(): Promise<Record<string, string>> {
  if (!navigator.geolocation) return {};
  const maximumAge = freshFixNext ? 0 : 60_000;
  freshFixNext = false;
  // The browser has not asked yet: its prompt is on screen while this waits, and a
  // holder who takes more than a few seconds to answer it should not be refused for that.
  const asking = await navigator.permissions?.query({ name: 'geolocation' })
    .then(status => status.state === 'prompt').catch(() => false);
  return new Promise(resolve => {
    const done = (value: Record<string, string>) => resolve(value);
    const timer = window.setTimeout(() => done({}), asking ? 20_000 : 4000);
    navigator.geolocation.getCurrentPosition(
      position => {
        window.clearTimeout(timer);
        done({
          lat: String(position.coords.latitude),
          lon: String(position.coords.longitude),
          accuracy: String(position.coords.accuracy),
        });
      },
      () => { window.clearTimeout(timer); done({}); },
      { enableHighAccuracy: false, timeout: 3500, maximumAge },
    );
  });
}

/**
 * Runs the ceremony for a ticket. With no passkey yet this registers one and binds the
 * ticket; afterwards it authenticates, and what the server does with that assertion
 * depends on the intent - open a presentation grant, or only prove the ticket is theirs.
 */
export async function runCeremony(
  sessionId: string, token: string,
  options_: {
    direction?: 'IN' | 'OUT'; intent?: 'PRESENT' | 'VIEW';
    /** For an unclaimed ticket: make a new passkey, or answer one the visitor already has. */
    choice?: 'new' | 'existing';
    /**
     * Told where the ceremony has got to. A callback that returns a promise is waited
     * for, so a screen narrating the steps can hold the authenticator back until the
     * step that says "your device is about to ask you" is the one on screen.
     */
    onStage?: (stage: CeremonyStage) => void | Promise<void>;
    /** The event checks where a code is opened: ask the phone for its position. */
    geoCheck?: boolean;
  } = {},
): Promise<
  | { mode: 'register'; claimed: true }
  | { mode: 'authenticate'; intent: 'PRESENT'; grant: Grant }
  | { mode: 'authenticate'; intent: 'CLAIM'; claimed: true }
  | { mode: 'authenticate'; intent: 'VIEW' }
> {
  const base = ticketBase(sessionId, token);
  const stage = async (step: CeremonyStage) => { await options_.onStage?.(step); };
  await stage('preparing');
  // Only opening a code asks where the phone is, and only for an event that checks it.
  // Proving the ticket is yours (VIEW) does not, and neither does registering it: a claim
  // carries no intent, and asking for the position there would put a location prompt -
  // and up to four seconds of waiting for it - in front of the passkey for nothing,
  // since the server checks the place only where a code is opened (PRESENT).
  const opensCode = options_.intent === 'PRESENT' || options_.direction !== undefined;
  const position = options_.geoCheck && opensCode ? await coarsePosition() : {};
  const { geoCheck: _asked, ...sent } = options_;
  let ceremony: CeremonyResult;
  try {
    ceremony = await passkeyCeremony(base, { ...sent, ...position }, stage);
  } catch (err) {
    // Turned away where it was, or for want of a position: the retry reads afresh.
    if (options_.geoCheck && opensCode && statusOf(err) === 403) positionRefused();
    throw err;
  }
  const { mode, intent, result } = ceremony;
  if (mode === 'register') {
    return { mode: 'register', claimed: true };
  }
  if (intent === 'VIEW') return { mode: 'authenticate', intent: 'VIEW' };
  if (intent === 'CLAIM') {
    // A person who already has a passkey attaches a new ticket by proving it, so a
    // claim can finish through an assertion rather than a registration.
    return { mode: 'authenticate', intent: 'CLAIM', claimed: true };
  }
  return { mode: 'authenticate', intent: 'PRESENT', grant: result as unknown as Grant };
}

/** What a passkey ceremony came to: which of the two it was, and the server's answer. */
export interface CeremonyResult {
  mode: 'register' | 'authenticate';
  intent?: string;
  result: Record<string, unknown>;
}

/**
 * One passkey ceremony against {@code base}: a challenge from {@code base}/passkey/options,
 * the device registering or signing, and the credential handed to {@code base}/passkey/finish.
 * The server decides which of the two it is, so a ticket and a booth manager's link share
 * this and differ only in what they ask for and what they do with the answer.
 */
export async function passkeyCeremony(
  base: string, body: Record<string, unknown>,
  stage: (step: CeremonyStage) => Promise<void> = async () => {},
): Promise<CeremonyResult> {
  const { mode, intent, options } = await read(await mutate(`${base}/passkey/options`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }));
  const publicKey = options.publicKey;
  publicKey.challenge = decode(publicKey.challenge);

  let credential: PublicKeyCredential | null;
  // The prompt belongs to this step, not to the one before it: the screen says the
  // device is about to ask, and then the device asks.
  await stage('signing');
  if (mode === 'register') {
    publicKey.user.id = decode(publicKey.user.id);
    publicKey.excludeCredentials = (publicKey.excludeCredentials || [])
      .map((c: { id: string }) => ({ ...c, id: decode(c.id) }));
    credential = await navigator.credentials.create({ publicKey }) as PublicKeyCredential | null;
  } else {
    publicKey.allowCredentials = (publicKey.allowCredentials || [])
      .map((c: { id: string }) => ({ ...c, id: decode(c.id) }));
    credential = await navigator.credentials.get({ publicKey }) as PublicKeyCredential | null;
  }
  if (!credential) throw new Error('인증이 취소되었어요. 준비되면 다시 눌러 주세요.');

  let payload;
  if (mode === 'register') {
    const r = credential.response as AuthenticatorAttestationResponse;
    payload = {
      clientDataJSON: encode(r.clientDataJSON),
      attestationObject: encode(r.attestationObject),
      transports: typeof r.getTransports === 'function' ? r.getTransports() : [],
    };
  } else {
    const r = credential.response as AuthenticatorAssertionResponse;
    payload = {
      clientDataJSON: encode(r.clientDataJSON),
      authenticatorData: encode(r.authenticatorData),
      signature: encode(r.signature),
      userHandle: r.userHandle ? encode(r.userHandle) : null,
    };
  }
  await stage('verifying');
  const result = await read(await mutate(`${base}/passkey/finish`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: credential.id, rawId: encode(credential.rawId), type: credential.type,
      response: payload, clientExtensionResults: credential.getClientExtensionResults(),
    }),
  }));
  return { mode, intent, result };
}

export function passkeyError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'AbortError') {
      return '인증이 취소되었어요. 다시 시도해 주세요.';
    }
    if (error.name === 'NotSupportedError') {
      return '이 브라우저에서는 패스키를 사용할 수 없어요. 최신 Safari 또는 Chrome에서 열어 주세요.';
    }
    if (error.name === 'InvalidStateError') {
      return '이 기기에 이미 패스링크 패스키가 있어요. "내 패스키로 받기"로 다시 시도해 주세요.';
    }
    return '이 환경에서는 패스키를 사용할 수 없어요. 링크를 기본 브라우저에서 열어 주세요.';
  }
  return error instanceof Error ? error.message : '인증을 확인하지 못했어요. 다시 시도해 주세요.';
}
