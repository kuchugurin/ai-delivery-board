// CtbFullscreenAction - CANDIDATE pattern. The single canonical fullscreen control.
// Built on CtbIconButton (canonical geometry) and the canonical CtbIcon boundary. It targets a caller-supplied region
// (the shell's MAIN PRODUCT region, never the navigation rail), toggles via the browser Fullscreen API, switches
// between the enter/exit glyphs, announces state with aria-pressed + a changing accessible name, returns focus to
// itself on exit, and exposes a disabled/unsupported state when the Fullscreen API is unavailable.
// Note: the CtbIcon allowlist provides `fullscreen` (enter) but no dedicated exit glyph; `close` is used as the
// interim exit glyph.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { t } from '../../../i18n';
import { CtbIconButton } from '../../primitives/CtbIconButton';
import styles from './CtbFullscreenAction.module.css';

export interface CtbFullscreenActionProps {
  /** The element to present fullscreen - the shell's main product region (NOT the rail). */
  targetRef: RefObject<HTMLElement | null>;
  /** Accessible name + tooltip while not fullscreen (action = enter). */
  enterLabel?: string;
  /** Accessible name + tooltip while fullscreen (action = exit). */
  exitLabel?: string;
  /** Accessible name + tooltip when the Fullscreen API is unavailable. */
  unsupportedLabel?: string;
  className?: string;
}

function fullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.fullscreenEnabled) && typeof document.exitFullscreen === 'function';
}

export function CtbFullscreenAction({
  targetRef,
  enterLabel = t('Full screen', 'На весь экран'),
  exitLabel = t('Exit full screen', 'Выйти из полноэкранного режима'),
  unsupportedLabel = t('Full screen is not available', 'Полноэкранный режим недоступен'),
  className,
}: CtbFullscreenActionProps) {
  const [supported] = useState(fullscreenSupported);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!supported) return;
    const onChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      // Return focus predictably to the toggle when leaving fullscreen.
      if (!active) wrapRef.current?.querySelector('button')?.focus();
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [supported]);

  const onToggle = useCallback(() => {
    if (!supported) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
      return;
    }
    const el = targetRef.current;
    if (el && typeof el.requestFullscreen === 'function') void el.requestFullscreen();
  }, [supported, targetRef]);

  const cls = [styles.wrap, className].filter(Boolean).join(' ');

  if (!supported) {
    return (
      <span ref={wrapRef} className={cls} data-ctb="fullscreen-action" data-supported="false">
        <CtbIconButton icon="fullscreen" label={unsupportedLabel} isDisabled />
      </span>
    );
  }

  return (
    <span ref={wrapRef} className={cls} data-ctb="fullscreen-action" data-fullscreen={isFullscreen || undefined}>
      <CtbIconButton
        icon={isFullscreen ? 'close' : 'fullscreen'}
        label={isFullscreen ? exitLabel : enterLabel}
        onPress={onToggle}
        aria-pressed={isFullscreen}
      />
    </span>
  );
}
