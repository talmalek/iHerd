export interface MagneticOptions {
  strength?: number;
  maxOffset?: number;
}

/**
 * Attach a subtle pointer-following magnetic pull to a button.
 * Uses CSS `translate` so it composes cleanly with `:hover`/`:active` `transform`
 * and keyframe animations without interfering with layout.
 */
export function attachMagneticButton(
  el: HTMLElement,
  opts: MagneticOptions = {},
): void {
  if (el.dataset.magneticBound === '1') return;
  el.dataset.magneticBound = '1';
  el.classList.add('is-magnetic');

  const finePointer = window.matchMedia('(pointer: fine)').matches;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!finePointer || reducedMotion) return;

  const strength = opts.strength ?? 0.28;
  const maxOffset = opts.maxOffset ?? 10;

  const reset = (): void => {
    el.classList.remove('is-magnet-active');
    el.style.translate = '';
  };

  el.addEventListener('pointermove', (e: PointerEvent) => {
    if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    if ((el as HTMLButtonElement).disabled) {
      reset();
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const rawX = (e.clientX - cx) * strength;
    const rawY = (e.clientY - cy) * strength;
    const dx = Math.max(-maxOffset, Math.min(maxOffset, rawX));
    const dy = Math.max(-maxOffset, Math.min(maxOffset, rawY));

    el.classList.add('is-magnet-active');
    el.style.translate = `${dx.toFixed(1)}px ${dy.toFixed(1)}px`;
  });

  el.addEventListener('pointerleave', reset);
  el.addEventListener('pointercancel', reset);
  el.addEventListener('blur', reset);
}

/**
 * Measure a trigger and its menu against the viewport, flip placement axes
 * if needed, and set `--menu-origin` so the menu opens from the corner
 * touching the trigger.
 */
export function positionOriginAwareMenu(
  trigger: HTMLElement,
  menu: HTMLElement,
): void {
  const rect = trigger.getBoundingClientRect();
  const menuW = menu.offsetWidth || 215;
  const menuH = menu.offsetHeight || 220;
  const margin = 10;
  const gap = 8;

  const spaceBelow = window.innerHeight - rect.bottom - margin;
  const spaceAbove = rect.top - margin;
  const placeTop = spaceBelow < menuH + gap && spaceAbove > spaceBelow;

  const spaceRight = window.innerWidth - rect.left - margin;
  const spaceLeft = rect.right - margin;
  const alignEnd = spaceRight < menuW && spaceLeft > spaceRight;

  const vertical = placeTop ? 'top' : 'bottom';
  const horizontal = alignEnd ? 'end' : 'start';
  menu.dataset.placement = `${vertical}-${horizontal}`;

  const originY = placeTop ? 'bottom' : 'top';
  const originX = alignEnd ? 'right' : 'left';
  menu.style.setProperty('--menu-origin', `${originY} ${originX}`);
}
