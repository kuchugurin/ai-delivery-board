// Small parts shared by the views of the Costs tab.
import { CtbFieldInfo } from '../design-system';
import type { CtbFieldInfoText } from '../design-system';
import styles from './Economics.module.css';

/** A length next to its number: the eye compares lengths faster than digits. */
export const Bar = ({ value, max }: { readonly value: number; readonly max: number }) => (
  <span className={styles.track} aria-hidden="true">
    {value > 0 ? <span className={styles.length} style={{ inlineSize: max > 0 ? `${(value / max) * 100}%` : 0 }} /> : null}
  </span>
);

/** The "i" after a title. It opens to the right of it: the titles stand at the left edge. */
export const Info = ({ title, info }: { readonly title: string; readonly info: CtbFieldInfoText }) => (
  <CtbFieldInfo label={title} placement="bottom start" {...(typeof info === 'string' ? { meaning: info } : { parts: info })} />
);
