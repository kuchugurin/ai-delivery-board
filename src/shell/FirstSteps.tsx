// From an empty board to the first card in three steps: the folder of the project, the command that tells the agents about the board, the first words to an
// agent. It is seen which step waits for the person. The folder is offered, but the person says yes to it; the other two close by themselves, when the
// board sees that it is done.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CtbButton, CtbCheckbox, CtbErrorState, CtbIcon, CtbRadioGroup } from '../design-system';
import type { TenantsPayload } from '../api/client';
import { t } from '../i18n';
import { useCopy } from '../kanban/AskAgent';
import { pluralCards } from './plural';
import { callerWords, dayWords, everyAgent, filesOf, firstWords, isForMe, isOver, isTold, offered, restWords, statesOf, toldWords } from './steps';
import type { StepState } from './steps';
import { useFirstSteps, useFolders } from './useFirstSteps';
import styles from './FirstSteps.module.css';

/** Words to take along, and the button that copies them. `what`: its name for those who hear the page, where several of them stand. */
function Take({ text, what, code, main }: { readonly text: string; readonly what: string; readonly code?: boolean; /** This is what the person has to do now. */ readonly main: boolean }) {
  const { copied, copy } = useCopy(text);
  return (
    <>
      <div className={styles.take}>
        <span className={code === true ? styles.code : styles.words}>{text}</span>
        <CtbButton variant={main ? 'primary' : 'secondary'} size="sm" onPress={copy} aria-label={copied === 'yes' ? undefined : what} data-first-copy="">
          <CtbIcon name={copied === 'yes' ? 'check' : 'copy'} size="sm" />
          {copied === 'yes' ? t('Copied', 'Скопировано') : t('Copy', 'Скопировать')}
        </CtbButton>
        <span className={styles.unseen} role="status">
          {copied === 'yes' ? t('Copied', 'Скопировано') : ''}
        </span>
      </div>
      {copied === 'failed' ? (
        <p className={styles.trouble} role="alert">
          {t('Not copied: select the text and copy it by hand.', 'Не скопировалось: выделите текст и скопируйте сами.')}
        </p>
      ) : null}
    </>
  );
}

function Step({ n, state, title, beside, children }: { readonly n: number; readonly state: StepState; readonly title: ReactNode; readonly beside?: ReactNode; readonly children?: ReactNode }) {
  return (
    <li className={styles.step} data-state={state} aria-current={state === 'waits' ? 'step' : undefined}>
      <span className={styles.number} aria-hidden="true">
        {state === 'done' ? <CtbIcon name="check" size="sm" /> : n}
      </span>
      <div className={styles.stepBody}>
        <div className={styles.stepHead}>
          <div className={styles.stepSaid}>
            <h2>{title}</h2>
            {beside}
          </div>
          {state === 'waits' ? <span className={styles.waits}>{t('Your turn', 'Ждёт вас')}</span> : null}
        </div>
        {children}
      </div>
    </li>
  );
}

function Unfold({ open, onToggle, children }: { readonly open: boolean; readonly onToggle: () => void; readonly children: ReactNode }) {
  return (
    <button type="button" className={styles.unfold} aria-expanded={open} onClick={onToggle}>
      {children}
      <CtbIcon name={open ? 'chevron-up' : 'chevron-down'} size="sm" />
    </button>
  );
}

/** "Only for me", as the person has left it for each folder. It outlives the page, which is built anew in another language. */
let ticked: ReadonlyMap<string, boolean> = new Map();

export interface FirstStepsProps {
  readonly data: TenantsPayload;
  /** The project of the board that is open; `null`: none is. */
  readonly project: string | null;
  /** The person has asked for the steps from this board, to connect an agent: so many cards had ever been made on it then. `null`: nobody has asked. */
  readonly since: number | null;
  /** `false`: the session is over and the page is covered. Nothing is asked until the person has signed in again. */
  readonly signedIn: boolean;
  /** This folder is the project. */
  readonly onChoose: (name: string) => Promise<void>;
  readonly onEmptyBoard: (name: string) => void;
  /** There is work on the board now, or a new card since the steps were asked for. */
  readonly onBegun: () => void;
  /** A folder that was here is not there any more. */
  readonly onGone: () => void;
}

export function FirstSteps({ data, project, since, signedIn, onChoose, onEmptyBoard, onBegun, onGone }: FirstStepsProps) {
  const { folders, error, again } = useFolders(signedIn);
  const [picked, setPicked] = useState<string | null>(null);
  /** The person has gone back to the first step. */
  const [changing, setChanging] = useState(false);
  const [all, setAll] = useState(false);
  const [elsewhere, setElsewhere] = useState(false);
  const [files, setFiles] = useState(false);
  const [local, setLocal] = useState(ticked);
  /** The command is shown once more: it has left somebody out. */
  const [anew, setAnew] = useState(false);
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const { first, rest } = offered(folders?.folders ?? [], new Map(data.tenants.map((x) => [x.name, x.cards])));
  const isThere = (n: string | null): n is string => n !== null && (folders === null || folders.folders.some((f) => f.name === n));
  /** What was offered stays offered, also when there is fresh work elsewhere by now: the button must not change under the finger. */
  const offer = useRef<string | null>(null);
  if (folders !== null && !isThere(offer.current)) offer.current = first[0]?.name ?? null;
  const name = [picked, project, offer.current].find(isThere) ?? null;
  const { facts, trouble: silence } = useFirstSteps(name, signedIn, () => {
    again();
    onGone();
  });
  // Another project was chosen, here or in the header: what was picked before is about the one that was left.
  useEffect(() => {
    setPicked(null);
    setChanging(false);
    setAnew(false);
  }, [project]);
  // Its folder may have been made since the folders were read.
  const isUnknown = project !== null && !isThere(project);
  useEffect(() => {
    if (isUnknown) again();
  }, [again, isUnknown, project]);
  const chosen = project !== null && project === name && !changing;
  const states = statesOf(chosen, facts);
  const at = states.indexOf('waits');

  const choose = async (folder: string): Promise<boolean> => {
    setBusy(true);
    setTrouble(null);
    try {
      await onChoose(folder);
      setPicked(null);
      setChanging(false);
      return true;
    } catch (e) {
      setTrouble(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const openEmpty = () => {
    // Back to where they come from, whatever folder they have looked at here.
    if (since !== null && project !== null) return onEmptyBoard(project);
    if (name === null) return;
    if (chosen) onEmptyBoard(name);
    else void choose(name).then((done) => (done ? onEmptyBoard(name) : undefined));
  };

  // The command was run for the folder that was only offered, or an agent has come there or begun to work: that is a choice too. Whoever is choosing anew
  // is not interrupted by the agent that works where they come from.
  const before = useRef<{ readonly name: string; readonly told: boolean; readonly begun: boolean; readonly called: string | null } | null>(null);
  useEffect(() => {
    if (facts === null || name === null) return;
    const was = before.current;
    const now = { name, told: isTold(facts), begun: facts.begun, called: facts.caller?.at ?? null };
    before.current = now;
    if (chosen && isOver(facts, since)) onBegun();
    else if (!chosen && !busy && was !== null && was.name === name && ((!was.told && now.told) || (!was.begun && now.begun) || (!changing && was.called !== now.called && now.called !== null))) void choose(name);
  }, [facts, chosen]); // eslint-disable-line react-hooks/exhaustive-deps

  // A step that closes takes the pressed button with it: the keyboard goes on from what waits now.
  const step = useRef(at);
  useEffect(() => {
    if (step.current === at) return;
    step.current = at;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    const next = root.current?.querySelector<HTMLElement>('[aria-current="step"] [data-first-copy], [aria-current="step"] input:checked');
    (next ?? root.current?.querySelector('h1'))?.focus();
  }, [at]);

  if (folders === null) {
    return error === null ? null : (
      <div className={styles.center}>
        <CtbErrorState title={t('The folders could not be read', 'Папки не прочитались')} description={error} action={<CtbButton onPress={again}>{t('Try again', 'Повторить')}</CtbButton>} />
      </div>
    );
  }

  const folder = folders.folders.find((f) => f.name === name);
  // A folder of the rest that is chosen stays in sight when the rest is folded away.
  const folded = rest.filter((f) => f.name !== name);
  const cards = (of: string): number => data.tenants.find((x) => x.name === of)?.cards ?? 0;
  const row = (f: (typeof first)[number]) => ({ value: f.name, label: f.name, meta: cards(f.name) > 0 ? pluralCards(cards(f.name)) : dayWords(f.changed) });
  const mine = name !== null && isForMe(local, name, facts);
  const path = `${data.projects_root.replace(/[\\/]$/, '')}${data.projects_root.includes('\\') ? '\\' : '/'}${name}`;

  const title = at === -1 ? t('The project is connected', 'Проект подключён') : data.tenants.some((x) => x.begun) ? t('Connect the project', 'Подключите проект') : t('Connect your first project', 'Подключите первый проект');
  const third = facts?.caller ? callerWords(facts.caller) : null;
  const { title: settings, without } = toldWords(facts ?? { told: [], caller: null });
  const saidBy = [
    chosen ? t(`Folder ${name}`, `Папка ${name}`) : t('Choose a folder', 'Выберите папку'),
    states[1] === 'done' ? settings : t('Open a second terminal and run this command', 'Откройте второй терминал и выполните команду'),
    third === null ? t(`Start the agent in the folder ${name} and tell it`, `Запустите агента в папке ${name} и скажите ему`) : states[2] === 'waits' ? t(`${third}. Tell it`, `${third}. Скажите ему`) : third,
  ];

  return (
    <div className={styles.page} ref={root} data-first-steps={at === -1 ? 'done' : at + 1}>
      <div className={styles.column}>
        <h1 tabIndex={-1}>{title}</h1>
        <p className={styles.unseen} role="status">
          {at === -1 ? title : at === 2 && third !== null ? saidBy[2] : `${t('Your turn', 'Ждёт вас')}: ${saidBy[at]}`}
        </p>
        {silence === null ? null : (
          <p className={styles.silence} role="alert">
            <CtbIcon name="alert-triangle" size="sm" />
            <span>{t(`The board cannot be read again, so this page may be out of date. ${silence}`, `Доска не перечитывается, и на странице может быть старое. ${silence}`)}</span>
          </p>
        )}
        <ol className={styles.steps}>
          <Step
            n={1}
            state={states[0]}
            title={saidBy[0]}
            beside={
              states[0] === 'done' ? (
                at === -1 ? null : (
                  <button type="button" className={`${styles.link} ${styles.end}`} onClick={() => setChanging(true)} data-first-change="">
                    {t('Change', 'Изменить')}
                  </button>
                )
              ) : (
                <>
                  <span className={styles.code}>{data.projects_root}</span>
                  <button type="button" className={styles.link} aria-expanded={elsewhere} onClick={() => setElsewhere(!elsewhere)} data-first-elsewhere="">
                    {t('Another folder', 'Другая папка')}
                  </button>
                </>
              )
            }
          >
            {states[0] === 'done' ? null : (
              <>
                {elsewhere || folders.folders.length === 0 ? (
                  <div className={styles.elsewhere}>
                    <p>
                      {folders.folders.length === 0 ? `${t('There are no folders here. Make one for your project, and it appears in this place.', 'Здесь нет папок. Создайте папку проекта, и она появится на этом месте.')} ` : ''}
                      {folders.elsewhere === null
                        ? t('A board started from its code takes the folders next to its own. Another place is set by the variable KANBAN_PROJECTS_ROOT.', 'Доска, запущенная из кода, берёт папки рядом со своей. Другое место задаёт переменная KANBAN_PROJECTS_ROOT.')
                        : t('Your projects are in another place? Stop the board (Ctrl+C in its terminal) and start it like this, with your folder at the end. The board will remember it.', 'Проекты лежат в другом месте? Остановите доску (Ctrl+C в её терминале) и запустите так, со своей папкой в конце. Доска её запомнит.')}
                    </p>
                    {folders.elsewhere === null ? null : <Take text={folders.elsewhere} what={t('Copy the command that starts the board', 'Скопировать команду запуска доски')} code main={false} />}
                  </div>
                ) : null}
                {name === null ? null : (
                  <>
                    <div className={styles.folders}>
                      <CtbRadioGroup label={t('Folder of the project', 'Папка проекта')} labelHidden variant="list" items={[...first, ...rest.filter((f) => all || f.name === name)].map(row)} value={name} onChange={setPicked} />
                    </div>
                    {folded.length === 0 ? null : (
                      <Unfold open={all} onToggle={() => setAll(!all)}>
                        {all ? t('Fewer folders', 'Меньше папок') : restWords(folded)}
                      </Unfold>
                    )}
                    <div>
                      <CtbButton variant="primary" size="sm" isLoading={busy} onPress={() => void choose(name)} data-first-choose="">
                        {t(`Choose ${name}`, `Выбрать ${name}`)}
                      </CtbButton>
                    </div>
                  </>
                )}
                {trouble === null ? null : (
                  <p className={styles.trouble} role="alert">
                    {trouble}
                  </p>
                )}
              </>
            )}
          </Step>
          {folder === undefined ? null : (
            <>
              <Step n={2} state={states[1]} title={saidBy[1]}>
                {states[1] !== 'done' || without === null ? null : (
                  <p className={styles.quiet}>
                    {without}{' '}
                    <button type="button" className={styles.link} aria-expanded={anew} onClick={() => setAnew(!anew)} data-first-anew="">
                      {t('Show the command', 'Показать команду')}
                    </button>
                  </p>
                )}
                {states[1] === 'done' && !(anew && without !== null) ? null : (
                  <>
                    <Take key={`${folder.connect}:${mine}`} text={`${folder.connect}${mine ? ' --local' : ''}`} what={t('Copy the command', 'Скопировать команду')} code main={states[1] === 'waits'} />
                    <div className={styles.beside}>
                      <p>
                        {t(`It adds settings for ${everyAgent()} to the folder ${name}.`, `Добавит в папку ${name} настройки для ${everyAgent()}.`)}
                        {mine ? t(' Nothing changes in git.', ' В git ничего не изменится.') : ''}
                      </p>
                      <Unfold open={files} onToggle={() => setFiles(!files)}>
                        {t('Which files change', 'Какие файлы изменятся')}
                      </Unfold>
                    </div>
                    {files ? (
                      <>
                        <dl className={styles.files}>
                          {filesOf(facts, mine).map(([file, what]) => (
                            <div key={file}>
                              <dt>{file}</dt>
                              <dd>{what}</dd>
                            </div>
                          ))}
                        </dl>
                        {facts?.git === false ? null : (
                          <CtbCheckbox isSelected={mine} onChange={(on) => setLocal((ticked = new Map(ticked).set(folder.name, on)))}>
                            {t('Only for me: nothing changes in git', 'Только для себя: в git ничего не изменится')}
                          </CtbCheckbox>
                        )}
                      </>
                    ) : null}
                  </>
                )}
              </Step>
              <Step n={3} state={states[2]} title={saidBy[2]} beside={states[2] === 'waits' && third === null ? <span className={styles.code}>{path}</span> : null}>
                {states[2] === 'done' ? (
                  <p className={styles.quiet}>{t('The board opens when it proposes the first task.', 'Когда он предложит первую задачу, откроется доска.')}</p>
                ) : (
                  <>
                    <Take text={firstWords()} what={t('Copy the words for the agent', 'Скопировать слова для агента')} main={states[2] === 'waits'} />
                    {third !== null ? null : (
                      <p className={styles.quiet}>{t('If the agent is already running, start it again. When it asks whether to trust the board, kanban, say yes.', 'Если агент уже открыт, запустите его заново. На вопрос, доверять ли доске kanban, ответьте "да".')}</p>
                    )}
                  </>
                )}
              </Step>
            </>
          )}
        </ol>
        {since === null && (name === null || facts?.begun === true) ? null : (
          <div>
            <button type="button" className={styles.skip} disabled={busy} onClick={openEmpty} data-first-empty="">
              {since !== null ? t('Back to the board', 'Вернуться на доску') : t('Open the empty board', 'Открыть пустую доску')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
