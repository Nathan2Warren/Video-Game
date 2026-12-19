import type { GearKind } from '@game/shared';

type Box = (x: number, y: number, z: number, w: number, h: number, d: number, color: number,
  roll?: number, glow?: boolean, pitch?: number) => void;
const rubber = 0x12222b, iron = 0x435562, steel = 0x9eafb3, ivory = 0xe1e1cb;
const amber = 0xe89327, mint = 0x78fcd4, pine = 0x1d6a5e, red = 0xdf4431, pink = 0xff524f;
const sides = [-1, 1];

/** All stations share the existing instanced batches. Level -1 = offline, 0 = empty or idle. */
export function drawUtility(kind: GearKind, level: number, box: Box): void {
  const lit = level >= 0;
  if (kind === 'genset') {
    box(0, .3, 0, .69, .42, .49, rubber);
    box(0, .56, 0, .73, .18, .5, amber);
    box(.18, .66, 0, .11, .04, .11, steel);
    for (const sign of sides) {
      box(sign * .375, .38, 0, .066, .07, .68, iron);
      box(sign * .375, .7, 0, .06, .06, .68, iron);
      for (const end of sides) {
        box(sign * .375, .36, end * .31, .06, .72, .06, iron);
        box(sign * .375, .05, end * .31, .12, .1, .12, rubber);
      }
      box(-.11, .31, sign * .253, .39, .32, .04, iron);
      for (let i = 0; i < 4; i++) box(-.11, .2 + .065 * i, sign * .28, .32, .03, .02, rubber);
      box(.2, .29, sign * .251, .14, .15, .04, level ? mint : red, 0, true);
    }
    return;
  }
  if (kind === 'locker') {
    box(0, .63, 0, .67, 1.21, .4, iron);
    box(0, 1.27, 0, .71, .07, .44, steel);
    for (const side of sides) {
      box(0, .61, side * .205, .58, 1.14, .03, pine);
      for (let i = 0; i < 3; i++) box(0, .94 + .06 * i, side * .23, .32, .029, .02, rubber);
      box(.2, .56, side * .24, .05, .2, .05, steel);
      box(0, .76, side * .23, .23, .061, .02, level ? amber : mint, 0, true);
    }
    return;
  }
  if (kind === 'sensor' || kind === 'camera' || kind === 'alarm' || kind === 'floodlight') {
    const tall = kind === 'floodlight', h = tall ? 1.84 : 1.04;
    box(0, .06, 0, .6, .12, .48, rubber);
    box(0, .18, 0, .34, .16, .3, iron);
    box(0, h / 2, 0, .058, h, .058, steel);
    for (const side of sides) box(.125 * side, .31, 0, .051, .51, .07, amber, .5 * side);
    if (tall) {
      box(0, h, 0, .78, .055, .13, iron);
      for (const side of sides) for (const row of sides) {
        const x = side * .196, y = h + row * .135;
        box(x, y, 0, .36, .23, .15, iron, 0, false, -.28);
        box(x, y - .025, -.083, .315, .18, .025, lit ? 0xfff6d9 : steel, 0, lit, -.28);
      }
    } else if (kind === 'camera') {
      box(0, 1.09, 0, .15, .16, .15, iron);
      box(0, 1.23, 0, .28, .22, .38, ivory, 0, false, -.08);
      box(0, 1.35, -.04, .34, .04, .47, iron);
      box(0, 1.22, -.22, .16, .16, .1, rubber);
      box(0, 1.22, -.275, .09, .09, .02, lit ? mint : iron, Math.PI / 4, lit);
      box(0, 1.23, .2, .1, .055, .03, lit ? mint : red, 0, true);
    } else {
      const alarm = kind === 'alarm';
      box(0, h, 0, .34, .14, .32, iron);
      box(0, h + .16, 0, .29, .2, .27, level > 0 ? pink : lit ? (alarm ? amber : mint) : rubber, 0, lit);
      box(0, h + .27, 0, .32, .04, .3, alarm ? red : steel);
      if (alarm) {
        for (const side of sides) box(0, h - .16, .15 * side, .3, .16, .19, red, 0, false, -.23 * side);
      } else {
        for (const side of sides) box(.15 * side, h + .37, 0, .032, .32, .032, steel, -.6 * side);
      }
    }
    return;
  }

  // A timber bench, a cartridge press, a medical cabinet and a welding station.
  const med = kind === 'medStation', press = kind === 'ammoPress', bench = kind === 'bench';
  const color = med ? ivory : press ? amber : bench ? 0xa8693c : 0x357393;
  for (const side of sides) for (const end of sides) box(side * .32, .37, end * .23, .07, .74, .07, iron);
  box(0, .16, 0, .73, .07, .53, iron);
  box(0, .75, 0, .85, .1, .6, color);
  if (bench) {
    box(0, .92, 0, .48, .065, .075, 0xd69051, -.24);
    box(.2, .865, 0, .095, .09, .3, steel);
    for (const side of sides) box(-.23, .85, side * .19, .29, .1, .07, steel);
    return;
  }
  box(0, .445, 0, .58, .45, .43, color);
  for (const side of sides) for (let i = 0; i < 3; i++) {
    box((i - 1) * .12, .48, side * .224, .08, .065, .02, i < level ? mint : rubber, 0, i < level);
  }
  if (med) {
    box(0, 1, 0, .58, .4, .28, pine);
    for (const side of sides) for (const roll of [0, Math.PI / 2]) {
      box(0, 1, side * .15, .25, .076, .025, ivory, roll, lit);
    }
  } else if (press) {
    box(-.18, .98, 0, .085, .35, .14, iron);
    box(-.1, 1.15, 0, .29, .08, .17, iron);
    box(.01, 1.057, 0, .05, .165, .05, steel);
    box(-.26, 1.14, 0, .33, .035, .065, red, -.51);
    for (let i = 0; i < 3; i++) box(.13 + i * .085, .895, .08, .06, .19, .06, 0xffce6b);
  } else {
    box(-.16, 1, 0, .17, .4, .2, iron);
    box(-.035, 1.18, 0, .45, .092, .11, steel, -.28);
    box(.17, 1.06, 0, .08, .19, .08, amber, -.42);
    box(.21, .95, 0, .048, .064, .05, 0xaeeeff, 0, level > 0);
  }
}
