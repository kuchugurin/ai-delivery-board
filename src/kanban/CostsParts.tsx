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

/** The "i" in the corner of a tile. What it says opens to the left of it: the tile may stand at the right edge. */
export const Info = ({ title, info }: { readonly title: string; readonly info: CtbFieldInfoText }) => (
  <CtbFieldInfo label={title} placement="bottom end" {...(typeof info === 'string' ? { meaning: info } : { parts: info })} />
);
