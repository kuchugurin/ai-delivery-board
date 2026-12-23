// CtbFieldInfo - the shared `(i)` field-explanation affordance, and the ONE canonical field-help pattern. It
// renders Foundation's CtbFieldHelp - a calm muted `(i)` trigger that opens the light, elevated popover
// (RAC-portaled, collision-flipped, Escape / outside-click dismissed, focus returned to the trigger). There is
// NO dark tooltip and no product-specific popover. This wrapper only SHAPES content: a compact two-part note
// (what the field MEANS + what it GIVES the decision) OR arbitrary rich `children` (structured field metadata) -
// both render inside the exact SAME light popover shell.

import type { ReactNode } from 'react';
import type { Placement } from 'react-aria-components';
import { CtbFieldHelp } from '../CtbFieldHelp';
import styles from './CtbFieldInfo.module.css';

/** One point of an explanation: what it is about, in a word or two, and what to know about it. */
export interface CtbFieldInfoPart {
  readonly term: string;
  readonly text: string;
}
/** One thought is a string; several are parts, so that nobody has to read them as one block. */
export type CtbFieldInfoText = string | readonly CtbFieldInfoPart[];

export interface CtbFieldInfoProps {
  /** Field name - the popover heading and the trigger's accessible name. */
  label: string;
  /** Compact part 1 - what the field means. */
  meaning?: ReactNode;
  /** Several points, each under its own word, in place of `meaning`. */
  parts?: readonly CtbFieldInfoPart[];
  /** Compact part 2 - what it gives the tool / management decision. */
  value?: ReactNode;
  /** Rich structured content, rendered in the SAME popover shell; when given it replaces meaning/value. */
  children?: ReactNode;
  /** Popover placement relative to the trigger (defaults to CtbFieldHelp's "bottom end"). */
  placement?: Placement;
  className?: string;
}

export function CtbFieldInfo({ label, meaning, parts, value, children, placement, className }: CtbFieldInfoProps) {
  return (
    <CtbFieldHelp
      label={label}
      placement={placement}
      className={parts ? [styles.wide, className].filter(Boolean).join(' ') : className}
      triggerData={{ 'data-ctb-field-info': '' }}
      // Tab goes from field to field; from the keyboard the explanation opens with F1 in the field (withFieldInfo).
      excludeFromTabOrder
    >
      {children ?? <FieldInfoBody label={label} meaning={meaning} parts={parts} value={value} />}
    </CtbFieldHelp>
  );
}

// Canonical composition of the compact two-part note. The popover HEADING already states the field label, so
// the body must never repeat it - nor repeat an earlier line. Any string paragraph whose text merely echoes the
// heading (or a line already shown) is dropped, so a surface that has no distinct "meaning" for a field
// collapses cleanly to "heading + explanation" instead of "heading + heading + explanation". Rich `children`
// bypass this entirely (see CtbFieldInfo), so genuinely different structured content is always preserved.
function FieldInfoBody({ label, meaning, parts, value }: Pick<CtbFieldInfoProps, 'label' | 'meaning' | 'parts' | 'value'>) {
  const seen = new Set([label.trim()]);
  const keep = (node: ReactNode) => {
    if (node == null || node === false) return false;
    if (typeof node !== 'string') return true; // a rich node can never be a bare title echo
    const text = node.trim();
    if (text === '' || seen.has(text)) return false;
    seen.add(text);
    return true;
  };
  const showMeaning = keep(meaning);
  const showValue = keep(value);
  return (
    <div className={styles.body} data-ctb="field-info-body">
      <p className={styles.heading}>{label}</p>
      {showMeaning ? <p className={styles.meaning}>{meaning}</p> : null}
      {parts ? (
        <dl className={styles.parts}>
          {parts.map((p) => (
            <div key={p.term}>
              <dt>{p.term}</dt>
              <dd>{p.text}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {showValue ? <p className={styles.value}>{value}</p> : null}
    </div>
  );
}
