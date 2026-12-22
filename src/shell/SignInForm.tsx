// Sign-in of the human: before it the page shows no cards, because whoever sits down at the computer can open the address,
// and Release, commit and push are a human's word. The way is the human's choice: SignInSettings.tsx.
import { useEffect, useRef, useState } from 'react';
import { CtbButton, CtbTextField } from '../design-system';
import { api } from '../api/client';
import type { SignInWays } from '../api/client';
import { askDevice, canUseDevice, deviceAddress } from '../api/device';
import { t } from '../i18n';
import { PRODUCT } from '../product';
import styles from './Shell.module.css';

const NO_WAYS: SignInWays = { password: false, devices: [] };

interface Props {
  /** `first`: with the code, and there is no other way yet. This is the moment to offer one. */
  readonly onSignedIn: (token: string, first: boolean) => void;
}

export function SignInForm({ onSignedIn }: Props) {
  const [ways, setWays] = useState<SignInWays | null>(null);
  const [byCode, setByCode] = useState(false);
  const [secret, setSecret] = useState('');
  const [error, setError] = useState<{ at: 'field' | 'device'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    api.signInWays().then(setWays, () => setWays(NO_WAYS));
  }, []);
  // The first thing in the form is what is needed most often: Enter or a few letters, without the mouse.
  const ready = ways !== null;
  useEffect(() => {
    if (ready) form.current?.querySelector<HTMLElement>('button, input')?.focus();
  }, [ready, byCode]);
  if (ways === null) return null;

  const type = (next: string) => {
    setSecret(next);
    setError(null);
  };
  const enter = async (at: 'field' | 'device', proof: () => Promise<Parameters<typeof api.signIn>[0] | null>) => {
    setBusy(true);
    setError(null);
    try {
      const given = await proof();
      if (given === null) return;
      const { token } = await api.signIn(given);
      onSignedIn(token, 'code' in given && !ways.password && ways.devices.length === 0);
    } catch (e) {
      setError({ at, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  const byDevice = ways.devices.length > 0 && canUseDevice();
  const code = byCode || (!byDevice && !ways.password);
  const field = code || ways.password;
  // Enter in an empty field, or pressed twice, would count as a wrong try.
  const submit = async () => {
    if (!busy && secret.trim() !== '') await enter('field', () => Promise.resolve(code ? { code: secret } : { password: secret }));
  };

  return (
    <form
      ref={form}
      className={styles.signIn}
      data-kanban-sign-in=""
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <p className={styles.signInNote}>
        {t('The cards are shown after you sign in.', 'Карточки видны только после входа.')}{' '}
        {code
          ? t('The code tells you apart from an agent. So it is not in the chat with the agent, only in the window where the board runs.', 'По коду доска отличает вас от агента. Поэтому его нет в чате с агентом, он только в окне, где работает доска.')
          : null}
      </p>
      {code ? (
        <ol className={styles.signInSteps}>
          <li>
            {t('Find the window', 'Найдите окно')} <strong>{PRODUCT}</strong>.{' '}
            {t('It is the terminal where the board was started: a window of its own on the taskbar, or the Terminal tab of your IDE.', 'Это терминал, где запустили доску: отдельное окно на панели задач или вкладка "Терминал" в вашей IDE.')}
          </li>
          <li>
            {t('Take the last line', 'Возьмите самую нижнюю строку')} <strong>Sign-in code / код входа</strong>.
          </li>
        </ol>
      ) : null}
      {!code && byDevice ? (
        <CtbButton variant={ways.password ? 'secondary' : 'primary'} isLoading={busy} onPress={() => void enter('device', async () => {
          const device = await askDevice((await api.signInChallenge()).challenge, ways.devices.map((d) => d.id));
          return device === null ? null : { device };
        })} data-kanban-sign-in-device="">
          {t('PIN, finger or face', 'ПИН, палец или лицо')}
        </CtbButton>
      ) : null}
      {error?.at === 'device' ? (
        <p className={styles.signInError} role="alert">
          {error.text}
        </p>
      ) : null}
      {field ? (
        <>
          <CtbTextField
            key={code ? 'code' : 'password'}
            label={code ? t('Code', 'Код') : t('Password', 'Пароль')}
            type={code ? 'text' : 'password'}
            autoComplete={code ? 'one-time-code' : 'current-password'}
            placeholder={code ? 'XXXX-XXXX' : undefined}
            value={secret}
            onChange={type}
            isInvalid={error?.at === 'field'}
            errorMessage={error?.at === 'field' ? error.text : undefined}
          />
          <CtbButton variant="primary" isDisabled={secret.trim() === ''} isLoading={busy} onPress={() => void submit()} data-kanban-sign-in-submit="">
            {t('Sign in', 'Войти')}
          </CtbButton>
        </>
      ) : null}
      {!byDevice && ways.devices.length > 0 ? (
        <p className={styles.signInNote}>
          {t('PIN, finger or face work at', 'ПИН, палец или лицо работают по адресу')} <a href={deviceAddress()}>{deviceAddress()}</a>
        </p>
      ) : null}
      {byDevice || ways.password ? (
        <CtbButton
          variant="quiet"
          size="sm"
          onPress={() => {
            setByCode(!byCode);
            type('');
          }}
          data-kanban-sign-in-other=""
        >
          {code ? t('Back', 'Назад') : t('Use the code from the terminal', 'Войти по коду из терминала')}
        </CtbButton>
      ) : null}
    </form>
  );
}
