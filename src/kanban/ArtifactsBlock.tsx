// Artifacts of a card: what the gates to Build and Release will ask for, what is already written, and whom to ask for the rest.
import { CtbFieldInfo } from '../design-system';
import { ARTIFACTS, STAGES } from '../domain/board';
import type { ArtifactState, Card } from '../domain/board';
import { isAccepted } from '../domain/economics';
import type { BoardMeta } from '../api/client';
import { t } from '../i18n';
import { AskAgent } from './AskAgent';
import { useKanban } from './KanbanProvider';
import styles from './Kanban.module.css';
import trust from './Trust.module.css';

const stateWord = (s: ArtifactState) =>
  s === 'ok' ? t('ready', 'готово') : s === 'draft' ? t('draft', 'черновик') : t('missing', 'нет');

const why = () => [
  { term: t('Why', 'Зачем'), text: t('You see what was decided, what can go wrong and what was checked without reading the code.', 'Видно, что решили, что может пойти не так и что проверили. Код читать не нужно.') },
  { term: t('Who writes', 'Кто пишет'), text: t('Your agent. You read and say whether you agree.', 'Ваш агент. Вы читаете и говорите, согласны ли.') },
  { term: t('What it costs', 'Сколько стоит'), text: t('The board does not call AI. The agent spends as usual: with the model of its chat, by your subscription or API.', 'Сама доска ИИ не вызывает. Агент тратит как обычно: моделью своего чата, по вашей подписке или API.') },
];

const stageAt = (id: string) => STAGES.findIndex((s) => s.id === id);

export function ArtifactsBlock({ card, artifacts }: { readonly card: Card; readonly artifacts: BoardMeta['artifacts'][string] }) {
  const { tenant } = useKanban();
  const ready = artifacts.filter((a) => a.state === 'ok').length;
  const url = (file: string) => `/api/tenants/${encodeURIComponent(tenant)}/file?path=${encodeURIComponent(`${card.docs}${file}`)}`;
  const known = (file: string) => ARTIFACTS.find((x) => x.file === file);
  // Before Build nobody can write what was checked, so the request names only what the next gate asks for.
  const open = isAccepted(card.stage) ? [] : artifacts.filter((a) => a.state !== 'ok');
  const beforeBuild = open.filter((a) => known(a.file)?.before === 'build');
  const next = stageAt(card.stage) < stageAt('build') ? beforeBuild : open;
  const names = next.map((a) => a.file).join(', ');
  return (
    <section className={styles.criteriaBlock} aria-label={t('Artifacts', 'Артефакты')} data-complete={ready === artifacts.length ? '' : undefined} data-kanban-artifacts="">
      <h3 className={styles.criteriaHead}>
        <span className={styles.criteriaHeadMain}>
          {t('Artifacts', 'Артефакты')} <CtbFieldInfo label={t('What the artifacts are for', 'Для чего артефакты')} parts={why()} placement="bottom start" />
        </span>
        <span className={styles.criteriaCount}>{t(`${ready} of ${artifacts.length}`, `${ready} из ${artifacts.length}`)}</span>
      </h3>
      <ul className={trust.artifacts}>
        {artifacts.map((a) => {
          const title = known(a.file)?.title ?? a.file;
          return (
            <li key={a.file} className={trust.artifact}>
              {a.state === 'missing' ? (
                <span>{title}</span>
              ) : (
                <a href={url(a.file)} target="_blank" rel="noopener noreferrer">
                  {title}
                </a>
              )}
              <span className={trust.state} data-state={a.state}>
                {stateWord(a.state)}
              </span>
            </li>
          );
        })}
      </ul>
      {next.length ? (
        <AskAgent
          lead={t('Paste this into the chat of the agent that works on this project:', 'Вставьте в чат агента, который работает над этим проектом:')}
          words={t(
            `Prepare the documents of card ${card.id} on the board, project ${tenant}: ${names}. Write only what is true, and ask me what you do not know.`,
            `Подготовь документы карточки ${card.id} на доске, проект ${tenant}: ${names}. Пиши только то, что есть на самом деле, а чего не знаешь, спроси у меня.`,
          )}
        />
      ) : null}
    </section>
  );
}
