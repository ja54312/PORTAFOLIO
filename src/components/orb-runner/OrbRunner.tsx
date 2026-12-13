'use client';

import { useEffect, useRef } from 'react';
import type { OrbRunnerOptions } from './orbRunner';
import './orb-runner.css';

type Props = OrbRunnerOptions & { className?: string };

/**
 * Embeddable three.js mini-game. three.js is loaded only in the browser, and only
 * when this component mounts, so it adds nothing to the server render or other pages.
 */
export default function OrbRunner({ accent, background, className }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let destroy: (() => void) | undefined;

    import('./orbRunner').then(({ mountGame }) => {
      if (cancelled || !ref.current) return;  // unmounted while loading (e.g. StrictMode)
      destroy = mountGame(ref.current, { accent, background }).destroy;
    });

    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [accent, background]);

  return <div ref={ref} className={className} aria-label="Orb Runner, minijuego" role="application" />;
}
