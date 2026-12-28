// The right side of the page "Waiting for you", whatever is in it: a title, what is read, and the answer under it.
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { CtbButton } from '../../design-system';
import { t } from '../../i18n';
import { useSettle } from '../settle';
import card_ from '../Kanban.module.css';
import styles from './Queue.module.css';

/** What is read scrolls, and the answer stands under it: on a phone it is under the thumb. */
export function Frame({ title, footer, children }: { readonly title?: string; readonly footer?: ReactNode; readonly children: ReactNode }) {
  // The card takes the place of the words "reading the card", and the focus that stood there goes over to it.
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) (body.current?.querySelector<HTMLElement>('[data-queue-title]') ?? body.current)?.focus({ preventScroll: true });
  }, []);
  const settle = useSettle();
  return (
    <>
      <div ref={body} className={styles.paneBody} tabIndex={-1} data-queue-title={title === undefined ? '' : undefined} {...settle}>
        {title === undefined ? null : (
          <h2 className={card_.viewTitle} tabIndex={-1} data-queue-title="">
            {title}
          </h2>
        )}
        {children}
      </div>
      {footer ? (
        <footer className={styles.paneFoot} {...settle}>
          {footer}
        </footer>
      ) : null}
    </>
  );
}

export const Next = ({ onNext }: { readonly onNext: () => void }) => (
  <CtbButton variant="secondary" size="sm" onPress={onNext} data-queue-next="">
    {t('Next', 'Дальше')}
  </CtbButton>
);
