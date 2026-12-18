import type { PowerKind } from '@game/shared';

export type ObjectiveKind = PowerKind | 'upgrade' | 'drop' | 'aid' | 'ammo' | 'mechanic' | 'ferry' | 'revive' | 'build';

export const OBJECTIVE_COLORS: Record<ObjectiveKind, string> = {
  double: '#ffd05b', infinite: '#65ebff', insta: '#ff727b', max: '#8bff96',
  carpenter: '#ff9a52', adrenaline: '#cf9dff', nuke: '#ddff5c',
  upgrade: '#5ce2ff', drop: '#ffc35b', aid: '#60f7bb', ammo: '#ffda65',
  mechanic: '#ff9e58', ferry: '#55f1ed', revive: '#d598ff', build: '#ffb850',
};

const shade: Record<ObjectiveKind, string> = {
  double: '#f27b19', infinite: '#008acf', insta: '#d30a47', max: '#0fba6a',
  carpenter: '#ee4925', adrenaline: '#8132f9', nuke: '#85c51c',
  upgrade: '#286ef2', drop: '#ee6820', aid: '#06af84', ammo: '#f88c19',
  mechanic: '#ee5323', ferry: '#0588c0', revive: '#9022e7', build: '#ef6217',
};

/** Paint once into the caller's atlas. A dark keyline against sky and a pearl
 * rim against shadows keep each silhouette distinct even on a small HUD badge. */
export function paintEmblem(c: CanvasRenderingContext2D, kind: ObjectiveKind): void {
  c.save();
  c.lineJoin = c.lineCap = 'round';
  const ink = '#151832', pearl = '#f7ffff';
  const glass = kind === 'nuke' ? c.createRadialGradient(0, 0, 0, 0, 0, 100) : c.createLinearGradient(0, -89, 0, 89);
  glass.addColorStop(0, pearl);
  glass.addColorStop(0.24, OBJECTIVE_COLORS[kind]);
  glass.addColorStop(0.43, OBJECTIVE_COLORS[kind]);
  glass.addColorStop(1, shade[kind]);

  type Paint = string | CanvasGradient;
  const line = (path: string, width: number, color: Paint = ink) => {
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke(new Path2D(path));
  };
  const fill = (path: string, color: Paint = ink) => {
    c.fillStyle = color;
    c.fill(new Path2D(path));
  };
  const emblem = (path: string, width = 0, color: Paint = glass) => {
    line(path, width + 20);
    line(path, width + 9, pearl);
    if (width) line(path, width, color);
    else fill(path, color);
  };

  switch (kind) {
    case 'double':
      // Use paths for the multiplier to avoid depending on installed fonts.
      emblem('M-88 -33 Q-82 -64 -47 -64 Q-9 -64 -9 -29 C-9 -4 -31 7 -53 30 H-9 V56 H-86 V34 L-48 -4 Q-36 -16 -36 -27 Q-36 -39 -48 -39 Q-60 -39 -63 -25Z');
      emblem('M20 -27 L80 33 M20 33 L80 -27', 22);
      break;
    case 'infinite':
      emblem('M0 0 C-24 -31 -32 -44 -52 -44 C-97 -44 -97 44 -52 44 C-32 44 -24 31 0 0 S32 -44 52 -44 C97 -44 97 44 52 44 C32 44 24 31 0 0Z', 27);
      line('M-67 -27 Q-49 -46 -28 -21 M40 -31 Q53 -40 67 -27', 5, pearl);
      break;
    case 'insta':
      emblem('M-49 37 Q-79 30 -79 -11 C-79 -111 79 -111 79 -11 Q79 30 49 37 L44 81 H-44Z');
      for (const side of [-1, 1]) {
        c.save();
        c.scale(side, 1);
        fill('M12 -3 L57 -22 Q63 15 36 17 Q15 18 12 -3');
        line('M18 82 V57', 11);
        c.restore();
      }
      fill('M0 14 L13 38 Q0 43 -13 38Z');
      line('M-55 -40 Q-44 -58 -23 -62', 7, pearl);
      break;
    case 'max':
    case 'ammo': {
      const full = kind === 'max';
      if (!full) c.rotate(0.42);
      for (const x of full ? [-55, 55, 0] : [-29, 29]) {
        c.save();
        c.translate(x, full && x ? 7 : 0);
        if (full && x) c.scale(0.93, 0.77);
        emblem('M-19 79 V-24 L-14 -35 Q-14 -66 0 -86 Q14 -66 14 -35 L19 -24 V79Z');
        line('M-17 56 H17 M-16 -24 H16', 8);
        line('M-8 -9 V36', 6, pearl);
        c.restore();
      }
      break;
    }
    case 'carpenter':
      c.rotate(Math.PI / 4);
      emblem('M-13 -29 L-18 90 H18 L13 -29Z');
      line('M-15 41 L14 31 M-15 63 L14 53', 8);
      emblem('M-76 -16 Q-65 -68 -14 -68 H35 V-74 H66 V-19 H35 V-29 H-18 Q-51 -37 -76 -16Z');
      line('M32 -61 V-34', 8);
      line('M-29 -53 H5', 6, pearl);
      break;
    case 'adrenaline':
      emblem('M0 -92 H49 L14 -19 H63 L-35 96 L-15 21 H-66Z');
      line('M-40 6 L3 -66', 8, pearl);
      break;
    case 'nuke':
      for (let i = 0; i < 3; i++) {
        emblem('M-47 -81 A94 94 0 0 1 47 -81 L18 -31 A36 36 0 0 0 -18 -31Z');
        c.rotate(2 * Math.PI / 3);
      }
      emblem('M-15 0 A15 15 0 1 1 15 0 A15 15 0 1 1 -15 0Z');
      break;
    case 'upgrade':
      emblem('M0 -97 L10 -77 L33 -74 L16 -58 L20 -36 L0 -47 L-20 -36 L-16 -58 L-33 -74 L-10 -77Z');
      for (let i = 0; i < 2; i++) {
        emblem('M-70 3 L0 -20 L70 3 V29 L0 8 L-70 29Z');
        c.translate(0, 48);
      }
      break;
    case 'drop':
      emblem('M-78 -12 L-29 41 M78 -12 L29 41 M-28 -17 L-12 41 M28 -17 L12 41', 5);
      emblem('M-90 -15 C-82 -117 82 -117 90 -15 Q60 -39 30 -15 Q0 -39 -30 -15 Q-60 -39 -90 -15Z');
      line('M-30 -19 Q-30 -64 -8 -86 M30 -19 Q30 -64 8 -86', 8);
      emblem('M-47 38 H47 V91 H-47Z');
      line('M-24 41 V89 M24 41 V89', 9);
      line('M-8 57 H8', 7, pearl);
      break;
    case 'aid':
      emblem('M-31 -48 V-79 H31 V-48', 15);
      emblem('M-65 -52 H65 Q82 -52 82 -35 V48 Q82 64 65 64 H-65 Q-82 64 -82 48 V-35 Q-82 -52 -65 -52Z');
      line('M-56 -50 V60 M56 -50 V60', 8);
      line('M-27 5 H27 M0 -22 V32', 31);
      line('M-27 5 H27 M0 -22 V32', 17, pearl);
      break;
    case 'mechanic':
      c.scale(0.95, 0.95);
      emblem('M-78 47 L-6 -19 Q-17 -78 46 -82 L19 -51 L24 -26 L49 -22 L81 -50 Q79 12 19 6 L-46 78 Q-62 93 -78 77 Q-92 61 -78 47Z');
      line('M-60 59 L-59 59', 22);
      line('M-38 36 L8 -9', 7, pearl);
      break;
    case 'ferry':
      emblem('M-14 -42 V53 Q-46 48 -56 26 L-41 25 L-87 -6 L-87 44 L-75 37 Q-56 75 0 91 Q56 75 75 37 L87 44 L87 -6 L41 25 L56 26 Q46 48 14 53 V-42Z');
      emblem('M-43 -22 H43', 13);
      emblem('M-26 -65 A26 26 0 1 1 26 -65 A26 26 0 1 1 -26 -65Z');
      line('M0 -65 H1', 24);
      break;
    case 'revive':
      emblem('M0 -49 C-33 -96 -102 -63 -80 -4 Q-69 24 0 82 Q69 24 80 -4 C102 -63 33 -96 0 -49Z');
      line('M-92 1 H-38 L-25 -16 L-10 26 L12 -35 L25 1 H92', 23);
      line('M-92 1 H-38 L-25 -16 L-10 26 L12 -35 L25 1 H92', 11, pearl);
      break;
    case 'build':
      c.rotate(Math.PI / 4);
      emblem('M-94 -12 L-67 -16 L-50 -8 H22 V-18 H82 Q98 0 82 18 H22 V8 H-50 L-67 16 L-94 12Z');
      line('M21 -16 V16', 8);
      line('M43 0 H74', 6, pearl);
      emblem('M-13 -33 L-17 89 H17 L13 -33Z');
      emblem('M-53 -82 H53 V-36 H-53Z');
      line('M-30 -78 V-41 M30 -78 V-41', 8);
      break;
  }
  c.restore();
}
