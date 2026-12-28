// The card record in sections: headings, steps with "what you will see" arrows, marks, lists, and code blocks (the commit
// message) as is.
import { Fragment } from 'react';
import type { MouseEvent } from 'react';
import type { Card } from '../domain/board';
import { points, recordBlocks, recordInline } from '../domain/record';
import type { RecordBlock, RecordInline } from '../domain/record';
import { t } from '../i18n';
import { useKanbanOptional } from './KanbanProvider';
import styles from './Kanban.module.css';

/** The board address with a card open: `?project=…&card=…` opens its panel (App, KanbanProvider). */
export function cardHref(project: string, id: string): string {
  return `/?project=${encodeURIComponent(project)}&card=${encodeURIComponent(id)}`;
}

/** The address of a project file: the board server serves it, and only from the project folder (server/project-file.ts). */
export function fileHref(project: string, path: string): string {
  return `/api/tenants/${encodeURIComponent(project)}/file?path=${encodeURIComponent(path)}`;
}

/** A plain click opens the card in place; with Ctrl, Shift or the middle button the browser opens the address itself. */
const plainClick = (e: MouseEvent) => e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;

function TaskLink({ part }: { readonly part: Extract<RecordInline, { kind: 'task' }> }) {
  const kanban = useKanbanOptional();
  if (kanban === null) return <>{part.text}</>;
  const project = part.project ?? kanban.tenant;
  if (project === kanban.tenant) {
    return (
      <a
        className={styles.recordLink}
        href={cardHref(project, part.id)}
        data-kanban-task-link={part.id}
        onClick={(e) => {
          if (!plainClick(e)) return;
          e.preventDefault();
          kanban.openCardRef(part.id);
        }}
      >
        {part.text}
      </a>
    );
  }
  // No project with this name: the number stays text instead of leading to someone else's board.
  if (!kanban.projects.includes(project)) return <>{part.text}</>;
  return (
    <a className={styles.recordLink} href={cardHref(project, part.id)} target="_blank" rel="noopener noreferrer" data-kanban-task-link={`${project}:${part.id}`}>
      {part.text}
    </a>
  );
}

function FileLink({ part }: { readonly part: Extract<RecordInline, { kind: 'file' }> }) {
  const kanban = useKanbanOptional();
  const code = <code className={styles.recordCode}>{part.text}</code>;
  if (kanban === null) return code;
  return (
    <a className={styles.recordLink} href={fileHref(kanban.tenant, part.path)} target="_blank" rel="noopener noreferrer" data-kanban-file-link={part.path}>
      {code}
    </a>
  );
}

/** A line about the work: short, it is a line; long, it is a list of its facts. */
export function Points({ text }: { readonly text: string }) {
  const all = points(text);
  if (all.length === 1) return <Inline text={text} />;
  return (
    <ul className={styles.points}>
      {all.map((p, i) => (
        <li key={i}>
          <Inline text={p} />
        </li>
      ))}
    </ul>
  );
}

export function Inline({ text }: { readonly text: string }) {
  return (
    <>
      {recordInline(text).map((part, i) =>
        part.kind === 'task' ? (
          <TaskLink key={i} part={part} />
        ) : part.kind === 'file' ? (
          <FileLink key={i} part={part} />
        ) : part.kind === 'strong' ? (
          <strong key={i}>{part.text}</strong>
        ) : part.kind === 'code' ? (
          <code key={i} className={styles.recordCode}>
            {part.text}
          </code>
        ) : part.kind === 'link' ? (
          // A new tab: the board stays where it is. noopener keeps the board's tab out of reach of the opened page;
          // noreferrer keeps the board's address out of its request headers.
          <a key={i} className={styles.recordLink} href={part.text} target="_blank" rel="noopener noreferrer" data-kanban-record-link="">
            {part.text}
          </a>
        ) : (
          <Fragment key={i}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}

/** The board file refers to a text that this database does not have: a board from another computer, or a lost database. */
export function MissingText({ card }: { readonly card: Pick<Card, 'record_ref'> }) {
  if (!card.record_ref) return null;
  const { chars } = card.record_ref;
  return (
    <p className={styles.gateNote}>
      {t(
        `The description of this card (${chars} characters) is not in the database of this board. It is in data/board.db of the board where the card was accepted, and in its copies.`,
        `Описания этой карточки (${chars} знаков) нет в базе этой доски. Оно лежит в data/board.db той доски, где карточку приняли, и в её копиях.`,
      )}
    </p>
  );
}

export const RecordView = ({ text }: { readonly text: string }) => <RecordBlocks blocks={recordBlocks(text)} />;

export function RecordBlocks({ blocks }: { readonly blocks: readonly RecordBlock[] }) {
  return (
    <div className={styles.record} data-kanban-record="">
      {blocks.map((block, i) => {
        if (block.kind === 'heading') {
          return (
            <h3 key={i} className={styles.recordHead}>
              <span className={styles.recordHeadMain}>
                <Inline text={block.text} />
              </span>
              {block.where ? (
                <span className={styles.recordWhere}>
                  {' · '}
                  <Inline text={block.where} />
                </span>
              ) : null}
            </h3>
          );
        }
        if (block.kind === 'code') return <pre key={i} className={styles.recordPre}>{block.text}</pre>;
        if (block.kind === 'paragraph') {
          return (
            <p key={i} className={styles.recordPara}>
              <Inline text={block.text} />
            </p>
          );
        }
        if (block.kind === 'steps') {
          return (
            <ol key={i} className={styles.recordSteps} start={block.start}>
              {block.items.map((step, j) => (
                <li key={j} className={styles.recordStep}>
                  <span aria-hidden className={styles.recordNum}>
                    {block.start + j}
                  </span>
                  <span className={styles.recordStepBody}>
                    <span>
                      <Inline text={step.act} />
                    </span>
                    {step.see.map((see, k) => (
                      <span key={k} className={styles.recordSee}>
                        <span aria-hidden className={styles.recordArrow}>
                          →
                        </span>
                        <span>
                          <Inline text={see} />
                        </span>
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ol>
          );
        }
        if (block.kind === 'checks') {
          return (
            <ul key={i} className={styles.recordChecks}>
              {block.items.map((item, j) => (
                <li key={j} data-done={item.done ? '' : undefined}>
                  <span aria-hidden className={styles.recordMark}>
                    {item.done ? '✓' : '○'}
                  </span>
                  <span>
                    <span className={styles.srOnly}>{item.done ? t('done: ', 'сделано: ') : t('not done: ', 'не сделано: ')}</span>
                    <Inline text={item.text} />
                  </span>
                </li>
              ))}
            </ul>
          );
        }
        return (
          <ul key={i} className={styles.recordList}>
            {block.items.map((item, j) => (
              <li key={j}>
                <Inline text={item} />
              </li>
            ))}
          </ul>
        );
      })}
    </div>
  );
}
