import { useEffect } from 'react';

interface RemoteNavOptions {
  onBack?: () => void;
  onHome?: () => void;
  onPauseToggle?: () => void;
  disableArrows?: boolean;
}

/**
 * 2D geometric spatial focus navigation for USB/Bluetooth TV remotes and D-Pads.
 * Supports ArrowUp/Down/Left/Right, Enter/Select, Escape/Backspace (Back), and Home.
 */
export function useRemoteNav(options: RemoteNavOptions): void {
  useEffect(() => {
    const getFocusables = (): HTMLElement[] => {
      const nodes = Array.from(
        document.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [data-nav="true"]:not([aria-disabled="true"]), input:not([disabled]), select:not([disabled])'
        )
      );
      return nodes.filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && el.offsetParent !== null;
      });
    };

    const moveSpatial = (dir: 'up' | 'down' | 'left' | 'right') => {
      const list = getFocusables();
      if (list.length === 0) return;

      const active = document.activeElement as HTMLElement | null;
      if (!active || !list.includes(active)) {
        list[0].focus();
        return;
      }

      const cur = active.getBoundingClientRect();
      const cx = cur.left + cur.width / 2;
      const cy = cur.top + cur.height / 2;

      let best: HTMLElement | null = null;
      let bestScore = Number.POSITIVE_INFINITY;

      for (const el of list) {
        if (el === active) continue;
        const r = el.getBoundingClientRect();
        const ex = r.left + r.width / 2;
        const ey = r.top + r.height / 2;
        const dx = ex - cx;
        const dy = ey - cy;

        const valid =
          (dir === 'right' && dx > 12) ||
          (dir === 'left' && dx < -12) ||
          (dir === 'down' && dy > 12) ||
          (dir === 'up' && dy < -12);
        if (!valid) continue;

        const primary = dir === 'left' || dir === 'right' ? Math.abs(dx) : Math.abs(dy);
        const secondary = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);
        const score = primary + secondary * 2.4;
        if (score < bestScore) {
          bestScore = score;
          best = el;
        }
      }

      if (best) {
        best.focus();
        best.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isTextInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (!options.disableArrows) {
        if (e.key === 'ArrowUp' && !isTextInput) {
          e.preventDefault();
          moveSpatial('up');
          return;
        }
        if (e.key === 'ArrowDown' && !isTextInput) {
          e.preventDefault();
          moveSpatial('down');
          return;
        }
        if (e.key === 'ArrowLeft' && !isTextInput) {
          e.preventDefault();
          moveSpatial('left');
          return;
        }
        if (e.key === 'ArrowRight' && !isTextInput) {
          e.preventDefault();
          moveSpatial('right');
          return;
        }
      }

      if ((e.key === 'Escape' || e.key === 'Backspace' || e.key === 'BrowserBack') && !isTextInput) {
        e.preventDefault();
        options.onBack?.();
      } else if (e.key === 'Home' || (e.key.toLowerCase() === 'h' && !isTextInput)) {
        e.preventDefault();
        options.onHome?.();
      } else if (e.key === 'MediaPlayPause' || (e.key.toLowerCase() === 'p' && !isTextInput)) {
        e.preventDefault();
        options.onPauseToggle?.();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [options.onBack, options.onHome, options.onPauseToggle, options.disableArrows]);
}
