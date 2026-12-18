type Box = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;
const GAP = 8;

/** Start in the bottom right. At each possible right edge, climb only as far as needed
 * to clear the controls. On short phones it can be closer to sit beside them. */
export function mireOffset(area: Box, width: number, height: number, obstacles: Box[]) {
  let best = { x: 0, y: 0 };
  let cost = Infinity;
  const mid = (area.left + area.right) / 2;
  const boxes = obstacles.filter(b => b.right > b.left && b.bottom > b.top).sort((a, b) => b.bottom - a.bottom);
  for (const right of [area.right, ...boxes.map(b => b.left - GAP)]) {
    const left = right - width;
    if (left < area.left || right > area.right) continue;
    let bottom = area.bottom;
    for (const b of boxes) {
      if (left >= b.right + GAP || right <= b.left - GAP || bottom - height >= b.bottom + GAP) continue;
      bottom = Math.min(bottom, b.top - GAP);
    }
    if (bottom - height < area.top) continue;
    const x = right - area.right, y = bottom - area.bottom;
    const score = -x - 1.35 * y + (left < mid ? area.right - area.left : 0);
    if (score < cost) {
      best = { x, y };
      cost = score;
      if (!cost) break;
    }
  }
  return best;
}

const blockers = [
  '.tc-btn', '.tc-panel', '.ws-chip', '.spd', '.hud-health', '.hud-ammo', '.hud-armor',
  '.hud-cash', '.hud-wanted', '.hud-cross', '.snd', '.harbor-radio', '.care-buttons',
  '.care-hud', '.zs', '.zb', '.zb-upgrade', '.zt', '.power-hud', '.player-chat', '.ac-wpn',
].join(',');

/** Only the short-lived Mire warning needs the corner. Restore the original alert
 * immediately when a higher priority attack takes its place. */
export function placeMireNotice(notice: HTMLElement): () => void {
  const original = notice.style.cssText;
  const touch = !!document.querySelector('.tc-layer');
  notice.style.cssText += `inset:auto calc(env(safe-area-inset-right) + 18px) calc(env(safe-area-inset-bottom) + 20px) auto;
    transform:none;box-sizing:border-box;text-wrap:balance;max-width:${touch ? 116 : 230}px;
    padding:5px 9px;border-radius:5px;font-size:${touch ? 12 : 13}px;line-height:1.25;z-index:9`;

  // Layout changes only. offsetLeft/Top exclude the translation from the previous placement.
  const controls = Array.from(document.querySelectorAll(blockers));
  const observer = new ResizeObserver(() => {
    const { offsetLeft, offsetTop, offsetWidth: width, offsetHeight: height } = notice;
    const area = { left: 8, top: 8, right: offsetLeft + width, bottom: offsetTop + height };
    const { x, y } = mireOffset(area, width, height, controls.map(el => el.getBoundingClientRect()));
    notice.style.transform = `translate(${x}px,${y}px)`;
  });
  observer.observe(document.documentElement);
  observer.observe(notice);
  for (const el of controls) observer.observe(el);
  return () => {
    observer.disconnect();
    notice.style.cssText = original;
  };
}
