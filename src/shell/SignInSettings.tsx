// How the human signs in: this device, a password, or both. The code from the terminal always stays, for the first time and for
// the day when the rest is lost.
import { useEffect, useRef, useState } from 'react';
import { CtbButton, CtbDialog, CtbIcon, CtbTextField } from '../design-system';
import { api } from '../api/client';
import type { SignInWays } from '../api/client';
import { canUseDevice, deviceAddress, newDevice } from '../api/device';
import { locale, t } from '../i18n';
import styles from './Shell.module.css';

interface Props {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onSignOut: () => void;
}

const NO_WAYS: SignInWays = { password: false, devices: [] };

/** Made anew each time it opens (a key in App), so a typed password and an old error do not stay in it. */
export function SignInSettings({ isOpen, onClose, onSignOut }: Props) {
  const [ways, setWays] = useState<SignInWays>(NO_WAYS);
  // Another tab may have changed the ways, so they are asked for each time the window opens.
  useEffect(() => {
    if (isOpen) api.signInWays().then(setWays, () => undefined);
  }, [isOpen]);
  const [password, setPassword] = useState('');
  const [typing, setTyping] = useState(false);
  const [error, setError] = useState<{ at: 'device' | 'password'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  /** What has just been switched on. The window stays: the second way may be wanted too. */
  const [done, setDone] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null);
  // The button that was pressed may be gone after the change, and the focus with it: then Escape would not close the window.
  useEffect(() => {
    if (!busy && document.activeElement === document.body) body.current?.querySelector('button')?.focus();
  }, [busy, typing, ways]);

  const reset = () => {
    setPassword('');
    setTyping(false);
    setError(null);
  };
  const run = async (at: 'device' | 'password', change: () => Promise<SignInWays | null>, said: string | null = null) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const next = await change();
      if (next === null) return;
      setWays(next);
      reset();
      setDone(said);
    } catch (e) {
      setError({ at, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };
  const addDevice = () =>
    run('device', async () => {
      const device = await newDevice((await api.signInChallenge()).challenge, ways.devices.map((d) => d.id));
      return device === null ? null : await api.addDevice(device);
    }, t('Done. Next time press Sign in and use your PIN, finger or face.', 'Готово. В следующий раз нажмите «Войти» и подтвердите ПИН-кодом, пальцем или лицом.'));
  const savePassword = () => run('password', () => api.setPassword(password), t('Done. Next time you can sign in with the password.', 'Готово. В следующий раз можно войти по паролю.'));
  const day = (iso: string) => new Date(iso).toLocaleDateString(locale());

  return (
    <CtbDialog
      isOpen={isOpen}
      onOpenChange={(next) => {
        if (next) return;
        reset();
        onClose();
      }}
      title={t('How to sign in', 'Как входить')}
      description={t('Choose one or both, so that you need not look for the code. The code from the terminal always works too.', 'Выберите один способ или оба, чтобы не искать код. Код из терминала тоже работает всегда.')}
      footer={
        <>
          <CtbButton variant="quiet" onPress={onSignOut} data-kanban-sign-out="">
            {t('Sign out', 'Выйти')}
          </CtbButton>
          <CtbButton
            variant="primary"
            onPress={() => {
              reset();
              onClose();
            }}
            data-kanban-sign-in-done=""
          >
            {ways.password || ways.devices.length > 0 ? t('Done', 'Готово') : t('Later', 'Позже')}
          </CtbButton>
        </>
      }
    >
      <div className={styles.signInWays} ref={body}>
        {done === null ? null : (
          <p className={styles.signInDone} role="status">
            <CtbIcon name="check-circle" size="sm" />
            {done}
          </p>
        )}
        <section className={styles.signInWay} data-kanban-way="device">
          <h3>{t('PIN, finger or face', 'ПИН, палец или лицо')}</h3>
          <p className={styles.signInNote}>
            {ways.devices.length > 0
              ? t('One record is a whole computer: any finger, face or PIN it knows. Add another record only for another device, such as a security key.', 'Одна запись — это целый компьютер: любой палец, лицо и ПИН, которые он знает. Вторая нужна только для другого устройства, например ключа безопасности.')
              : t('Windows Hello, Touch ID or a security key. An agent cannot do it for you.', 'Windows Hello, Touch ID или ключ безопасности. Агент этого за вас не сделает.')}
          </p>
          {ways.devices.map((d) => (
            <div key={d.id} className={styles.signInRow}>
              <span>{t(`Device, added ${day(d.added_at)}`, `Устройство, добавлено ${day(d.added_at)}`)}</span>
              <CtbButton variant="quiet" size="sm" isDisabled={busy} onPress={() => void run('device', () => api.dropDevice(d.id))}>
                {t('Remove', 'Убрать')}
              </CtbButton>
            </div>
          ))}
          {canUseDevice() ? (
            <CtbButton variant="secondary" size="sm" isDisabled={busy} onPress={() => void addDevice()} data-kanban-add-device="">
              {ways.devices.length > 0 ? t('Add another device', 'Добавить другое устройство') : t('Switch on', 'Включить')}
            </CtbButton>
          ) : (
            <p className={styles.signInNote}>
              {t('Works at', 'Работает по адресу')} <a href={deviceAddress()}>{deviceAddress()}</a>
            </p>
          )}
          {error?.at === 'device' ? <p className={styles.signInError}>{error.text}</p> : null}
        </section>
        <section className={styles.signInWay} data-kanban-way="password">
          <h3>{t('Password', 'Пароль')}</h3>
          <p className={styles.signInNote}>{t('Do not tell it to agents and do not keep it in files: whoever knows it signs in as you.', 'Не говорите его агентам и не храните в файлах: кто его знает, войдёт как вы.')}</p>
          {typing ? (
            <form
              className={styles.signIn}
              onSubmit={(e) => {
                e.preventDefault();
                void savePassword();
              }}
            >
              <CtbTextField
                label={t('New password', 'Новый пароль')}
                type="password"
                autoComplete="new-password"
                description={t('10 characters or more', 'Не короче 10 знаков')}
                value={password}
                onChange={(v) => {
                  setPassword(v);
                  setError(null);
                }}
                isInvalid={error?.at === 'password'}
                errorMessage={error?.at === 'password' ? error.text : undefined}
              />
              <div className={styles.signInRow}>
                <CtbButton variant="primary" size="sm" isDisabled={password === ''} isLoading={busy} onPress={() => void savePassword()} data-kanban-save-password="">
                  {t('Save', 'Сохранить')}
                </CtbButton>
                <CtbButton variant="quiet" size="sm" onPress={reset}>
                  {t('Cancel', 'Отмена')}
                </CtbButton>
              </div>
            </form>
          ) : (
            <div className={styles.signInRow}>
              <CtbButton variant="secondary" size="sm" isDisabled={busy} onPress={() => setTyping(true)} data-kanban-set-password="">
                {ways.password ? t('Change', 'Сменить') : t('Switch on', 'Включить')}
              </CtbButton>
              {ways.password ? (
                <CtbButton variant="quiet" size="sm" isDisabled={busy} onPress={() => void run('password', () => api.dropPassword())}>
                  {t('Remove', 'Убрать')}
                </CtbButton>
              ) : null}
            </div>
          )}
        </section>
      </div>
    </CtbDialog>
  );
}
