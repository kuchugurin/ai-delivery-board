// This device as a way to sign in: Windows Hello, Touch ID or a security key, through the browser's WebAuthn. The server asks
// a question, the device signs it after a PIN, a finger or a face. See server/sign-in.ts.

import { t } from '../i18n';
import { PRODUCT } from '../product';

const HOST = 'localhost';
/** Whose keys these are, and for whom. The device shows both when it asks. */
export interface DeviceSite {
  readonly host: string;
  readonly user?: { readonly id: Uint8Array<ArrayBuffer>; readonly name: string };
  /** The device remembers the person, so they can sign in without typing who they are. */
  readonly remembers?: boolean;
}
const HERE: DeviceSite = { host: HOST };

export interface DeviceAnswer {
  readonly id: string;
  readonly client_data: string;
  readonly authenticator_data: string;
  readonly signature: string;
}
export interface NewDevice {
  readonly id: string;
  readonly client_data: string;
  readonly authenticator_data: string;
  readonly public_key: string;
}

/** Browsers do this for a site with a name, so not for http://127.0.0.1. */
export const canUseDevice = (): boolean => window.location.hostname === HOST && 'PublicKeyCredential' in window;
export const deviceAddress = (): string => `http://${HOST}:${window.location.port}`;

const pack = (b: ArrayBuffer): string => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const unpack = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

/**
 * `null`: the human closed the system window, or it timed out. That is an answer, not an error. The browser's own words are
 * for programmers and always in English, so what can happen to a person is said here.
 */
async function ask(run: () => Promise<Credential | null>): Promise<PublicKeyCredential | null> {
  try {
    return (await run()) as PublicKeyCredential | null;
  } catch (e) {
    if (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError')) return null;
    if (e instanceof DOMException && e.name === 'InvalidStateError') {
      throw new Error(
        t(
          'This computer is already added, with all its fingers, face and PIN. Add one more finger in the settings of the system (Windows: Settings → Accounts → Sign-in options), and the board will know it.',
          'Этот компьютер уже добавлен, сразу со всеми пальцами, лицом и ПИН-кодом. Ещё один палец добавляют в настройках системы (Windows: Параметры → Учётные записи → Варианты входа), и доска его узнает.',
        ),
        { cause: e },
      );
    }
    throw new Error(t(`The browser could not do it: ${(e as Error).message}`, `Браузер не смог этого сделать: ${(e as Error).message}`), { cause: e });
  }
}

export async function newDevice(challenge: string, known: readonly string[], site: DeviceSite = HERE): Promise<NewDevice | null> {
  const made = await ask(() =>
    navigator.credentials.create({
      publicKey: {
        challenge: unpack(challenge),
        rp: { id: site.host, name: PRODUCT },
        user: { id: site.user?.id ?? crypto.getRandomValues(new Uint8Array(16)), name: site.user?.name ?? PRODUCT, displayName: site.user?.name ?? PRODUCT },
        pubKeyCredParams: [-7, -257, -8].map((alg) => ({ type: 'public-key' as const, alg })),
        authenticatorSelection: { userVerification: 'required', residentKey: site.remembers ? 'preferred' : 'discouraged' },
        excludeCredentials: known.map((id) => ({ type: 'public-key' as const, id: unpack(id) })),
        attestation: 'none',
      },
    }),
  );
  if (made === null) return null;
  const r = made.response as AuthenticatorAttestationResponse;
  const key = r.getPublicKey();
  return { id: made.id, client_data: pack(r.clientDataJSON), authenticator_data: pack(r.getAuthenticatorData()), public_key: key === null ? '' : pack(key) };
}

export async function askDevice(challenge: string, known: readonly string[], site: DeviceSite = HERE): Promise<DeviceAnswer | null> {
  const given = await ask(() =>
    navigator.credentials.get({
      publicKey: { challenge: unpack(challenge), rpId: site.host, userVerification: 'required', allowCredentials: known.map((id) => ({ type: 'public-key' as const, id: unpack(id) })) },
    }),
  );
  if (given === null) return null;
  const r = given.response as AuthenticatorAssertionResponse;
  return { id: given.id, client_data: pack(r.clientDataJSON), authenticator_data: pack(r.authenticatorData), signature: pack(r.signature) };
}
