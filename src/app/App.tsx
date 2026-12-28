// The app: folders of the projects root are tenants, each with its own board in its own file. The chosen project lives in the
// address (?project=...), so a link to a board can be opened and shared; the last choice is remembered.
import { useCallback, useEffect, useRef, useState } from 'react';
import { CtbButton, CtbDialog, CtbErrorState, CtbIcon, CtbIconButton, CtbLoadingState, I18nProvider, applyTheme, nextTheme } from '../design-system';
import type { ThemeName } from '../design-system';
import { api } from '../api/client';
import type { TenantsPayload } from '../api/client';
import { locale, t } from '../i18n';
import type { Lang } from '../i18n';
import { KanbanProvider } from '../kanban/KanbanProvider';
import { CardPanel } from '../kanban/CardPanel';
import { KanbanWorkspace } from '../kanban/KanbanWorkspace';
import { PRODUCT } from '../product';
import { ContextRow } from '../shell/ContextRow';
import { FirstSteps } from '../shell/FirstSteps';
import { isTold } from '../shell/steps';
import { Guide } from '../shell/Guide';
import { LangButton } from '../shell/LangButton';
import { ProjectListEditor } from '../shell/ProjectListEditor';
import { ShelfButtons } from '../shell/ShelfButtons';
import { SignInForm } from '../shell/SignInForm';
import { SignInSettings } from '../shell/SignInSettings';
import { TenantPicker } from '../shell/TenantPicker';
import { firstProject } from './firstProject';
import { rememberTheme, storedTheme } from '../shell/theme';
import { useSession } from '../shell/useSession';
import styles from '../shell/Shell.module.css';

const LAST_TENANT_KEY = 'kanban-last-project';

function tenantFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get('project');
}

/**
 * The card from the address (`?project=...&card=K-...`, a link from another project's record). Reading is pure: in
 * StrictMode the initial value is computed twice, and a read that also clears would give the second call an empty address.
 * An effect (`dropCardFromUrl`) clears it, so that a page refresh does not open the card again.
 */
function readCardFromUrl(): { readonly project: string | null; readonly card: string } | null {
  const params = new URLSearchParams(window.location.search);
  const card = params.get('card');
  return card === null ? null : { project: params.get('project'), card };
}

function dropCardFromUrl(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('card')) return;
  url.searchParams.delete('card');
  window.history.replaceState(window.history.state, '', url);
}

function lastTenant(): string | null {
  try {
    return localStorage.getItem(LAST_TENANT_KEY);
  } catch {
    return null;
  }
}

function rememberTenant(name: string): void {
  const url = new URL(window.location.href);
  url.searchParams.set('project', name);
  window.history.replaceState(window.history.state, '', url);
  try {
    localStorage.setItem(LAST_TENANT_KEY, name);
  } catch {
    /* a convenience, not data */
  }
}

function forgetTenant(): void {
  const url = new URL(window.location.href);
  url.searchParams.delete('project');
  window.history.replaceState(window.history.state, '', url);
}

/** No card has been made there, and no agent has been told of the board. */
const isUntouched = (name: string): Promise<boolean> =>
  api.firstSteps(name).then(
    ({ first_steps: steps }) => !steps.begun && !isTold(steps),
    () => false,
  );

const listedNames = (data: TenantsPayload) => data.tenants.filter((x) => x.listed).map((x) => x.name);

/** What the person has done with the first steps. It outlives the page, which is built anew in another language. */
const DONE: {
  /** Projects whose empty board they want to see: there the steps are put aside. */
  aside: ReadonlySet<string>;
  /** The folder that came into the list by the first steps. When another one is taken instead and nothing has been done in it, it goes out again. */
  chosen: string | null;
  /** The board from which they have asked for the steps, to connect an agent, and how many cards had ever been made on it then. */
  asked: { readonly name: string; readonly made: number } | null;
} = { aside: new Set(), chosen: null, asked: null };

export function App({ onLang }: { readonly onLang: (lang: Lang) => void }) {
  const regionRef = useRef<HTMLDivElement>(null);
  const { state: session, signedIn, signOut } = useSession();
  const [signInSettings, setSignInSettings] = useState(false);
  const [theme, setTheme] = useState<ThemeName>(storedTheme);
  const [tenants, setTenants] = useState<TenantsPayload | null>(null);
  const [tenantsError, setTenantsError] = useState<string | null>(null);
  const [tenant, setTenant] = useState<string | null>(null);
  const [cardFromUrl, setCardFromUrl] = useState(readCardFromUrl);
  useEffect(dropCardFromUrl, []);
  /** Whose timeline was opened from the scale of all the projects, and at which milestone. */
  const [timelineOf, setTimelineOf] = useState<{ readonly project: string; readonly milestone: string } | null>(null);
  const [aside, setAside] = useState(DONE.aside);
  useEffect(() => void (DONE.aside = aside), [aside]);
  const [asked, setAsked] = useState(DONE.asked);
  useEffect(() => void (DONE.asked = asked), [asked]);

  const loadTenants = useCallback(() => {
    api.tenants().then(
      (data) => {
        setTenants(data);
        setTenantsError(null);
        setTenant((current) => {
          // The open project and one from a link are fine outside the list; only a listed project opens by itself.
          const names = data.tenants.map((x) => x.name);
          const listed = listedNames(data);
          const last = lastTenant();
          return (
            [current, tenantFromUrl()].find((n): n is string => n !== null && names.includes(n)) ??
            (last !== null && listed.includes(last) ? last : firstProject(data))
          );
        });
      },
      (e: unknown) => setTenantsError(e instanceof Error ? e.message : String(e)),
    );
  }, []);

  // List edits go one by one, so the answer to an early check does not land over a later one.
  const listQueue = useRef<Promise<unknown>>(Promise.resolve());
  const edited = useRef<{ data: TenantsPayload | null; removed: Set<string> }>({ data: null, removed: new Set() });
  const changeListed = useCallback((name: string, listed: boolean): Promise<void> => {
    const run = listQueue.current.then(async () => {
      const data = await api.setListed(name, listed);
      setTenants(data);
      edited.current.data = data;
      if (listed) edited.current.removed.delete(name);
      else edited.current.removed.add(name);
    });
    listQueue.current = run.catch(() => undefined);
    return run;
  }, []);
  const [editing, setEditing] = useState(false);
  const openList = useCallback(() => {
    setEditing(true);
    loadTenants();
  }, [loadTenants]);
  // The open project was removed: the first of the rest opens. Only once the list is closed, because changing the project
  // rebuilds the page and the popover would vanish in the middle of an edit.
  const settleList = useCallback(() => {
    setEditing(false);
    void listQueue.current.then(() => {
      const { data, removed } = edited.current;
      if (data === null) return;
      setTenant((current) => (current !== null && !removed.has(current) ? current : firstProject(data)));
    });
  }, []);

  const chooseFolder = useCallback(
    async (name: string) => {
      const [before, isNew] = [DONE.chosen, tenants?.tenants.find((x) => x.name === name)?.listed !== true];
      if (isNew) await changeListed(name, true);
      setTenant(name);
      if (before === name) return;
      DONE.chosen = isNew ? name : null;
      if (before !== null && (await isUntouched(before))) await changeListed(before, false);
    },
    [changeListed, tenants],
  );

  useEffect(() => {
    if (session === 'in') loadTenants();
  }, [loadTenants, session]);
  useEffect(() => {
    if (tenant !== null) rememberTenant(tenant);
    else if (tenants !== null) forgetTenant();
    // The page that is built anew, in another language, has no project for a moment.
    if (tenant !== null) setAsked((was) => (was?.name === tenant ? was : null));
    // Moved to another project: the card from the address has done its job and does not open on return.
    if (tenant !== null && cardFromUrl !== null && tenant !== cardFromUrl.project) setCardFromUrl(null);
    if (tenant !== null && timelineOf !== null && tenant !== timelineOf.project) setTimelineOf(null);
  }, [tenant, tenants, cardFromUrl, timelineOf]);

  const openCard = useCallback((project: string, card: string) => {
    setCardFromUrl({ project, card });
    setTenant(project);
  }, []);

  const openTimeline = useCallback((project: string, milestone: string) => {
    setTimelineOf({ project, milestone });
    setTenant(project);
  }, []);

  const opened = tenants?.tenants.find((x) => x.name === tenant);
  const isFirst = tenants !== null && (opened === undefined || (!opened.broken && (asked?.name === opened.name || (!opened.begun && !aside.has(opened.name)))));
  /** On the way to the first card there is nothing to choose from yet. While the list is being edited it stays, whatever is left in it. */
  const hasChoice = tenants !== null && (editing || !isFirst || tenants.tenants.some((x) => x.begun || (x.listed && x.name !== tenant)));

  // The steps give way to the board and the board to the steps, and the pressed button goes with them: the keyboard, and whoever hears the page, begin anew.
  const main = useRef<HTMLElement>(null);
  const shown = tenants === null ? null : isFirst;
  const before = useRef(shown);
  useEffect(() => {
    const was = before.current;
    before.current = shown;
    if (was === null || was === shown) return;
    if (document.activeElement === null || document.activeElement === document.body) main.current?.focus({ preventScroll: true });
  }, [shown]);

  const openBoard = (name: string) => {
    setAside(new Set(aside).add(name));
    setAsked(null);
  };
  /** The card is there: the board opens. The project may have been opened by its address, past the list. */
  const begun = () => {
    setAsked(null);
    if (opened?.listed === false) void changeListed(opened.name, true).catch(loadTenants);
    else loadTenants();
  };
  const connect = useCallback((made: number) => setAsked(tenant === null ? null : { name: tenant, made }), [tenant]);

  const toggleTheme = () => {
    const next = nextTheme(theme);
    applyTheme(next);
    rememberTheme(next);
    setTheme(next);
  };

  const header = (
    <ContextRow
      fullscreenTargetRef={regionRef}
      left={
        <>
          <span className={styles.brand} title={t(`version ${__KANBAN_VERSION__}`, `версия ${__KANBAN_VERSION__}`)}>
            <CtbIcon name="board" size="sm" />
            <span className={styles.brandName}>{PRODUCT}</span>
          </span>
          {tenants && hasChoice ? (
            <>
              <span className={styles.crumbSep} aria-hidden="true">
                /
              </span>
              {/* A project opened by a link is shown even if it is not in the list. */}
              <TenantPicker tenants={tenants.tenants.filter((x) => x.listed || x.name === tenant)} selected={tenant} onSelect={setTenant} />
              <ProjectListEditor tenants={tenants.tenants} root={tenants.projects_root} onOpen={openList} onChange={changeListed} onClose={settleList} />
            </>
          ) : null}
        </>
      }
      right={
        <>
          <ShelfButtons />
          <Guide />
          {session === 'in' ? (
            <CtbIconButton icon="user" label={t('You are signed in. Settings and sign out', 'Вы вошли. Настройки входа и выход')} onPress={() => setSignInSettings(true)} data-kanban-signed-in="" />
          ) : null}
          <LangButton onLang={onLang} />
          <CtbIconButton
            icon={theme === 'light' ? 'moon' : 'sun'}
            label={theme === 'light' ? t('Dark theme', 'Тёмная тема') : t('Light theme', 'Светлая тема')}
            onPress={toggleTheme}
          />
        </>
      }
    />
  );

  const form = (
    <SignInForm
      onSignedIn={(token, first) => {
        signedIn(token);
        if (first) setSignInSettings(true);
      }}
    />
  );

  let body;
  if (session === 'checking') {
    body = null;
  } else if (session === 'out') {
    body = (
      <div className={styles.center}>
        <section className={styles.signInPage} data-kanban-sign-in-page="">
          <h1>{t('Sign in', 'Вход')}</h1>
          {form}
        </section>
      </div>
    );
  } else if (tenantsError !== null && tenants === null) {
    body = (
      <div className={styles.center}>
        <CtbErrorState
          title={t('The project list did not load', 'Список проектов не загрузился')}
          description={tenantsError}
          action={
            <CtbButton variant="secondary" onPress={loadTenants}>
              {t('Try again', 'Повторить')}
            </CtbButton>
          }
        />
      </div>
    );
  } else if (tenants === null) {
    body = (
      <div className={styles.center}>
        <CtbLoadingState label={t('Looking for projects…', 'Ищу проекты…')} />
      </div>
    );
  } else if (isFirst) {
    body = (
      <FirstSteps
        data={tenants}
        project={tenant}
        signedIn={session === 'in'}
        onChoose={chooseFolder}
        since={asked !== null && asked.name === tenant ? asked.made : null}
        onEmptyBoard={openBoard}
        onBegun={begun}
        onGone={loadTenants}
      />
    );
  } else {
    body = <KanbanWorkspace />;
  }

  const shell = (
    <div className={styles.shell} ref={regionRef} data-locked={session === 'locked' ? '' : undefined}>
      {header}
      <main ref={main} className={styles.workspace} tabIndex={-1} aria-label={isFirst ? t('First steps', 'Первые шаги') : tenant === null ? undefined : t(`Board of ${tenant}`, `Доска ${tenant}`)}>
        {body}
      </main>
      {/* The window layer catches no pointer itself, only its windows do: the board below keeps working. */}
      {tenants !== null && !isFirst ? (
        <div className={styles.windows}>
          <CardPanel />
        </div>
      ) : null}
    </div>
  );

  return (
    <I18nProvider locale={locale()}>
      {tenant === null || isFirst ? (
        shell
      ) : (
        <KanbanProvider
          key={tenant}
          tenant={tenant}
          projects={tenants?.tenants.map((x) => x.name) ?? []}
          signedIn={session === 'in'}
          initialCard={cardFromUrl !== null && cardFromUrl.project === tenant ? cardFromUrl.card : null}
          initialMilestone={timelineOf !== null && timelineOf.project === tenant ? timelineOf.milestone : null}
          onChanged={loadTenants}
          onOpenTimeline={(tenants?.tenants.filter((x) => x.listed && x.has_board).length ?? 0) > 1 ? openTimeline : undefined}
          onOpenCard={openCard}
          onConnect={connect}
        >
          {shell}
        </KanbanProvider>
      )}
      {session === 'in' ? <SignInSettings key={String(signInSettings)} isOpen={signInSettings} onClose={() => setSignInSettings(false)} onSignOut={() => {
        setSignInSettings(false);
        signOut();
      }} /> : null}
      {/* Mounted after the other dialogs, so it lies over them. */}
      {session === 'locked' ? (
        <CtbDialog isOpen cover title={t('Sign in', 'Вход')}>
          {form}
        </CtbDialog>
      ) : null}
    </I18nProvider>
  );
}
