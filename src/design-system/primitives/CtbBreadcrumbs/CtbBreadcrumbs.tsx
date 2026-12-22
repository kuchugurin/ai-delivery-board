// CtbBreadcrumbs - CANDIDATE primitive. React Aria boundary.
// A compact breadcrumb trail wrapped in a <nav> landmark. The last item is the
// current page (RAC sets aria-current="page") and is never a link. When the trail
// exceeds maxItems, the middle collapses into a non-interactive ellipsis item.

import {
  Breadcrumbs as AriaBreadcrumbs,
  Breadcrumb as AriaBreadcrumb,
  Link as AriaLink,
} from 'react-aria-components';
import type { Key } from 'react-aria-components';
import { t } from '../../../i18n';
import { CtbIcon } from '../../primitives/CtbIcon';
import styles from './CtbBreadcrumbs.module.css';

export interface CtbBreadcrumbItem {
  id: string;
  label: string;
  href?: string;
}

export interface CtbBreadcrumbsProps {
  items: CtbBreadcrumbItem[];
  onAction?: (id: string) => void;
  ariaLabel?: string;
  maxItems?: number;
  className?: string;
}

const ELLIPSIS_ID = '__ctb-breadcrumbs-ellipsis__';

function collapse(items: CtbBreadcrumbItem[], maxItems?: number): CtbBreadcrumbItem[] {
  if (maxItems == null || items.length <= maxItems || maxItems < 2) return items;
  // Keep the first item and the (maxItems - 1) trailing items, with an ellipsis
  // standing in for the collapsed middle. The ellipsis carries no href.
  const tailCount = maxItems - 1;
  const head = items[0];
  const tail = items.slice(items.length - tailCount);
  return [head, { id: ELLIPSIS_ID, label: '…' }, ...tail];
}

export function CtbBreadcrumbs({
  items,
  onAction,
  ariaLabel = t('Breadcrumbs', 'Хлебные крошки'),
  maxItems,
  className,
}: CtbBreadcrumbsProps) {
  const visible = collapse(items, maxItems);
  const lastIndex = visible.length - 1;

  return (
    <nav
      aria-label={ariaLabel}
      data-ctb="breadcrumbs"
      className={[styles.nav, className].filter(Boolean).join(' ')}
    >
      <AriaBreadcrumbs
        className={styles.list}
        items={visible}
        onAction={(key: Key) => {
          if (key === ELLIPSIS_ID) return;
          onAction?.(String(key));
        }}
      >
        {(item: CtbBreadcrumbItem) => {
          const index = visible.indexOf(item);
          const isCurrent = index === lastIndex;
          const isEllipsis = item.id === ELLIPSIS_ID;
          const isLink = !isCurrent && !isEllipsis;
          return (
            <AriaBreadcrumb id={item.id} className={styles.crumb}>
              {isLink ? (
                <AriaLink href={item.href} className={styles.link}>
                  {item.label}
                </AriaLink>
              ) : (
                <span
                  className={isEllipsis ? styles.ellipsis : styles.current}
                  aria-hidden={isEllipsis || undefined}
                  aria-current={isCurrent ? 'page' : undefined}
                >
                  {item.label}
                </span>
              )}
              {!isCurrent ? (
                <CtbIcon name="chevron-right" size="sm" className={styles.separator} />
              ) : null}
            </AriaBreadcrumb>
          );
        }}
      </AriaBreadcrumbs>
    </nav>
  );
}
