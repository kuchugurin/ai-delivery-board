// What a person reads when Windows Hello, Touch ID or a key does not do it.
import { afterEach, expect, it, vi } from 'vitest';
import { newDevice } from '../src/api/device';

const failWith = (name: string) => vi.stubGlobal('navigator', { credentials: { create: () => Promise.reject(new DOMException('For programmers', name)) } });
afterEach(() => vi.unstubAllGlobals());

it('explains that the computer is already added', async () => {
  failWith('InvalidStateError');
  await expect(newDevice('AAAA', [])).rejects.toThrow(/already added, with all its fingerprints, face and PIN/);
});
it('takes a closed window for an answer', async () => {
  failWith('NotAllowedError');
  await expect(newDevice('AAAA', [])).resolves.toBeNull();
});
it('does not hide any other failure', async () => {
  failWith('SecurityError');
  await expect(newDevice('AAAA', [])).rejects.toThrow('For programmers');
});
