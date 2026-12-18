import type { InfectedStrain } from '@game/shared';
import type { InfectedFit } from './infected-outfits';

export type Mount = keyof InfectedFit;
type Ring = [x: number, y: number, z: number, width: number, depth?: number];
export interface Section {
  strain: InfectedStrain;
  mount: Mount;
  color: number;
  accent: boolean;
  path: Ring[];
  rigid: boolean;
}

/** Authored in centimetres. Sections taper along a centreline, with separate radii for width and depth. */
export function buildForms(wounds = true): Section[] {
  const forms: Section[] = [];
  // Mark only the anatomy or equipment that signals an ability. Both body tiers use these same parts.
  function sculpt(strain: InfectedStrain, accent = false) {
    return (mount: Mount, color: number, path: Ring[], rigid = false) => {
      forms.push({ strain, mount, color, accent, path, rigid });
    };
  }

  // Eyes or sternum at the origin, looking down -Z. Limb +Y runs from joint to joint.
  const sides = [-1, 1] as const;
  // Keep the silhouettes and equipment that identify each specialist. On intact skins their
  // projections read as dull hide and horn, with no open cavities or raw tissue colours.
  const bone = wounds ? 0xcdb78c : 0x797d69, gristle = wounds ? 0xaf8164 : 0x636858;
  const tendon = wounds ? 0xa85b4c : 0x595b4e, marrow = wounds ? 0x742d2f : 0x45493c, clot = wounds ? 0x421d25 : 0x393b35;
  const hide = 0x786555, bruise = 0x553b42, pus = 0xc89857, rot = 0x4a4932;

  // The reeler's jaw has torn loose around the root of a long, doubled-back cord.
  {
    const cut = sculpt('reeler');
    const mark = sculpt('reeler', true);
    cut('chest', bruise, [[-20,3,2,6], [-19,10,4,13], [-15,17,4,12], [-10,22,7,7], [-8,23,8,3]]);
    for (let i = 0; i < 4; i++) {
      const x = -13 - 3*i;
      mark('chest', i % 2 ? tendon : gristle, [[x-1,3,-7,.7], [x-1,11,-11,2], [x,18-i*.6,-8,3], [x+2,27-i*.5,-1,2.7], [x+5,29-i*.5,7,2], [x+6,18,14,.6]]);
    }
    cut('head', clot, [[-3,-5,-8,1.5], [-4,-8,-10,2.8], [-4,-12,-11,3], [-3,-16,-14,2]]);
    mark('head', marrow, [[-3,-10,-10,3], [-5,-17,-17,2.8], [-13,-22,-20,3.2], [-19,-31,-21,3], [-19,-45,-19,2.2], [-15,-52,-21,2]]);
    cut('head', tendon, [[-3,-10,-13,1.2], [-5,-17,-19,.9], [-12,-22,-22,1.2], [-18,-31,-23,.6], [-18,-44,-20,.7], [-15,-52,-22,.4]]);
    mark('head', marrow, [[-18,-48,-20,1.4], [-14,-53,-21,1.8], [-6,-56,-23,1.5], [1,-54,-24,1.1], [6,-48,-25,.9], [5,-43,-27,.1]]);
    cut('head', gristle, [[-7,-7,-9,1], [-8,-15,-15,1.1], [-5,-21,-17,.5], [-4,-25,-18,.1]]);
    cut('chest', hide, [[-14,13,-6,3], [-6,10,-12,4], [3,6,-16,2.4], [12,7,-12,1.5], [16,13,-5,.3]]);
  }

  // Vault has splintered shoulder blades and harpoon-like claws. Hitch has grasping, corkscrewed fingers.
  for (const strain of ['hitch', 'vault'] as const) {
    const cut = sculpt(strain);
    const mark = sculpt(strain, true);
    const vault = strain === 'vault';
    for (const s of sides) {
      const arm = s === 1 ? 'rightForearm' : 'leftForearm';
      if (vault) cut(arm, hide, [[0,5,0,4], [0,12,0,7], [1,20,0,5], [1,27,0,4], [1,33,0,6], [0,38,1,2]]);
      else mark(arm, bruise, [[0,5,0,4], [0,12,0,8], [s*3,20,1,9], [s*3,27,1,7], [1,33,0,7], [0,38,1,2]]);
      for (let i = -1; i <= 1; i++) {
        const x = i * 4;
        const end = (vault ? 51 : 46) - 3 * i * i;
        cut(arm, i ? marrow : tendon, [[x/2,14,-4,1], [x/2,24,-4,1.6], [x,33,-3,2.4], [x*1.5,end-5,-5,1.7], [x*1.7,end,-3,.9]]);
        mark(arm, vault ? bone : gristle, [[x*1.55,end-4,-4,1.5], [x*1.65,end,-3,1.3], [x*1.8,end+4,1,.9], [x*1.6,end+(vault ? 5 : 2),6,.5], [x*1.4,end+(vault ? 4 : -3),10,.1]]);
      }
      cut(arm, gristle, [[-s*2,26,1,2], [-s*7,31,2,2.2], [-s*9,36,5,1.6], [-s*7,40,9,.1]]);
      if (vault) {
        cut('chest', bruise, [[s*11,4,2,5], [s*17,10,4,10], [s*20,15,7,6], [s*22,21,10,2]]);
        for (let i = 0; i < 3; i++) {
          const x = 14 + 6*i;
          const y = 34 - 4*i + 2*s;
          mark('chest', i === 1 ? gristle : bone, [[s*x,10,3,3], [s*x,14,4,4,2], [s*(x+1+i),y-4,9,2.5,1.8], [s*(x+1+i*2),y,16,1.5], [s*(x+i*3),y+1+i,22-2*i,.1]]);
        }
      } else {
        mark('chest', rot, [[s*4,14,3,2], [s*12,16,3,7], [s*20,12,3,9], [s*26,6,3,4]]);
        cut('chest', gristle, [[s*3,12,-5,.5], [s*11,9,-8,1], [s*17,10,-7,1.2], [s*22,13,-1,.5]]);
      }
    }
  }

  // The Boomer's weight hangs well below the chest. The amber sacs grow in uneven groups on the skin.
  {
    const cut = sculpt('boomer');
    const mark = sculpt('boomer', true);
    const skin = 0x87765d, fold = 0x72644e;
    cut('chest', fold, [[0,-75,-8,21,24], [0,-57,-8,55,47], [0,-37,-7,64,55], [0,-15,-6,53,47], [0,6,-3,40,33], [0,17,-1,17,17]]);
    cut('chest', skin, [[0,-79,-29,18,18], [0,-68,-29,47,39], [0,-52,-28,64,49], [0,-36,-27,65,51], [0,-20,-24,47,42], [0,-10,-22,20,21]]);
    cut('chest', fold, [[0,-60,18,20,19], [0,-43,18,49,35], [0,-25,18,51,38], [0,-5,15,42,35], [0,10,12,32,27], [0,20,10,13,11]]);
    cut('head', skin, [[0,-23,2,7], [0,-17,2,19,17], [0,-12,1,15,14], [0,-9,0,12,10], [0,-8,0,8]]);
    for (const s of sides) {
      cut('chest', skin, [[s*17,-30,-19,6], [s*20,-22,-21,20,20], [s*19,-12,-21,23,24], [s*18,1,-17,21,22], [s*15,11,-9,12,14]]);
      cut('chest', fold, [[s*33,-19,0,8], [s*36,-5,0,17,21], [s*32,7,1,18,22], [s*23,15,1,14,16], [s*10,20,1,7]]);
      cut('chest', skin, [[s*35,-61,-4,11], [s*44,-49,-4,18,27], [s*45,-35,-4,19,33], [s*39,-19,-4,16,28], [s*31,-15,-8,10,15]]);
      cut(s > 0 ? 'rightArm' : 'leftArm', skin, [[0,-8,0,10], [0,4,0,21], [0,16,0,22], [0,24,0,19], [0,31,0,13]]);
      cut(s > 0 ? 'rightForearm' : 'leftForearm', fold, [[0,-5,0,11], [0,1,0,17], [0,9,0,16], [0,20,0,11], [0,28,0,6]]);
    }
    for (const [x,y,z,r] of [
      [-30,15,-16,13], [-41,6,-17,9], [-19,11,-23,8],
      [13,-30,-70,14], [29,-37,-65,9], [21,-20,-64,8],
      [-41,-50,-60,10], [-51,-44,-54,7],
      [30,9,33,14], [14,7,40,10],
    ] as const) {
      mark('chest', 0xb95119, [[x,y-r,z,r*.2], [x,y-r*.65,z,r*.78], [x,y,z,r], [x,y+r*.6,z,r*.8], [x,y+r,z,r*.22]]);
      cut('chest', pus, [[x,y,z-r,.5], [x+1,y+r*.3,z-r,r*.16], [x+2,y+r*.7,z-r*.7,.6]]);
    }
  }

  // Bloom is rupturing through one shoulder. Separate rims and dark cores sink into the tumours.
  {
    const cut = sculpt('bloom');
    const mark = sculpt('bloom', true);
    cut('chest', bruise, [[2,-15,-7,6], [7,-5,-9,14], [13,5,-4,18], [15,13,0,19], [18,21,6,14], [21,27,9,5]]);
    cut('chest', marrow, [[-10,-7,-13,3], [-4,1,-14,8], [6,6,-12,10], [15,13,-11,11], [20,19,-7,5]]);
    for (const [x,y,z,r] of [[21,20,-6,8], [9,16,-12,7], [26,8,-7,9], [15,4,-17,7], [4,-4,-19,6], [18,-7,-12,4], [31,19,6,8], [14,29,6,9], [9,9,-17,4], [-5,5,-18,4], [24,27,16,7]] as const) {
      mark('chest', !wounds ? hide : y > 10 ? 0x934644 : 0x753338, [[x-2,y-r,z+2,r*.4], [x,y-r*.4,z,r], [x+1,y+r*.35,z,r*.95], [x,y+r,z+1,r*.3]]);
      if (wounds) cut('chest', r>6 ? clot : pus, [[x,y-r*.45,z-r*.8,r*.25], [x,y,z-r*.9,r*.48,r*.23], [x+1,y+r*.55,z-r*.71,r*.25]]);
    }
    for (const s of sides) cut('chest', tendon, [[s*3,11,-17,1.7], [s*6,4,-19,1.3], [s*9,-3,-18,1.4], [s*7,-12,-16,.5], [s*11,-22,-15,.1]]);
  }

  // Seep's swollen crop sags beneath the jaw, with split skin and long strands of bile.
  {
    const cut = sculpt('seep');
    const mark = sculpt('seep', true);
    cut('chest', rot, [[-12,-20,-11,2], [-13,-13,-11,11], [-14,-4,-9,14], [-16,6,-3,15], [-13,15,1,13], [-8,21,2,5]]);
    mark('chest', 0x797537, [[-12,-17,-18,3], [-13,-12,-19,8], [-12,-4,-16,9], [-11,3,-14,8], [-8,11,-11,4], [-3,16,-6,2]]);
    mark('chest', 0x635f34, [[-22,-5,-6,3], [-23,1,-7,11], [-21,10,-2,13], [-17,18,6,10], [-14,21,14,4]]);
    for (let i = 0; i < 4; i++) {
      const x = -19 + i*4;
      cut('chest', i === 1 ? 0xb4aa54 : hide, [[-6,13,-9,1.4], [x,6,-16,1.2], [x-1,-3,-22,1.5], [x,-9,-26,1], [x+1,-16,-22,.5]]);
    }
    for (const [x,y,z,r] of [[-23,9,-13,4], [-25,4,-15,2], [-19,6,-16,2], [-10,-9,-25,3], [-15,-13,-26,1.8], [-22,14,-10,2]] as const) {
      mark('chest', 0xb4ab52, [[x,y-r,z,r*.4], [x,y,z,r], [x-1,y+r,z+1,r*.4]]);
    }
    for (const s of sides) mark('head', 0x7e803e, [[s*4,-6,-11,1.2], [s*4,-11,-13,1.4], [s*5,-18,-15,.55], [s*4,-22,-17,.3], [s*4,-26-3*s,-17,.65]]);
  }

  // Ram pushes with one outsized, calcified arm. Brute has a deep chest and two exposed muscle groups.
  for (const strain of ['ram','brute'] as const) {
    const cut = sculpt(strain);
    const mark = sculpt(strain, true);
    const ram = strain === 'ram';
    cut('chest', ram ? hide : marrow, [[0,-12,0,9], [0,-4,0,16,14], [0,8,2,20,15], [1,14,4,18,12], [1,18,7,13,9], [1,21,8,4]]);
    // The tapered rib cage joins the pectorals to the waist.
    if (!ram) cut('chest', bruise, [[0,-26,0,11,9], [0,-21,-2,16,13], [0,-13,-3,19,15], [0,-5,-3,23,17], [0,7,0,26,17], [0,15,0,16,12]]);
    for (const s of sides) {
      if (ram && s === -1) continue;
      const upper = s === 1 ? 'rightArm' : 'leftArm';
      const arm = s === 1 ? 'rightForearm' : 'leftForearm';
      const bulk = ram ? 14.5 : 11;
      cut('chest', ram || !wounds ? hide : 0x864638, [[s*5,-6,-8,3], [s*10,3,-9,11,9], [s*16,10,-5,12], [s*17,15,1,10], [s*14,19,4,8], [s*9,21,5,2]]);
      cut(upper, ram ? hide : bruise, [[0,-9,0,4], [0,-2,0,bulk], [0,4,1,bulk+1], [0,13,0,bulk-2], [0,21,0,bulk-3], [0,29,0,7]]);
      cut(arm, !wounds ? hide : ram ? 0x614139 : 0x6b3831, [[0,-6,0,4], [0,1,0,9], [0,8,0,bulk], [0,17,0,bulk-2], [0,28,0,7], [0,36,0,6]]);
      for (let i = -1; i <= 1; i++) {
        const x = i*4.5;
        cut(upper, i ? marrow : tendon, [[x,1,-9,1], [x,9,-bulk+1,4], [x,16,-bulk+3,4], [x/2,24,-9,3], [x/2,29,-7,1]]);
        cut(arm, ram ? gristle : tendon, [[x,1,-6,2], [x,8,-bulk+1,3], [x,18,-bulk+3,3], [x,29,-5,2], [x,34,-5,1]]);
        cut(arm, i ? hide : gristle, [[x,26,-1,2], [x,33,-2,4], [x,39,-2,4], [x,43,1,3.6], [x,40,6,2.5]]);
        cut(arm, ram ? bone : tendon, [[x,30,3,1], [x,38,5,2], [x,43,5,2.4], [x,43,2,1]]);
        if (ram) {
          cut(arm, i ? gristle : bone, [[x,1,6,1.5], [x,6,13,3], [x,12,15,3.8], [x,18,12,3], [x,24,9,1.7], [x,32,5,.4]]);
          cut(upper, i ? marrow : gristle, [[x,2,11,1], [x,7,14,2.5], [x,17,12,2.6], [x,27,6,1]]);
        }
      }
      if (!ram) {
        // Broad, paired pectorals. Keep the split at the sternum and taper the outer edges into
        // the deltoids. The back and shoulders flare above the waist even when seen from behind.
        const muscle = wounds ? 0x843d30 : hide;
        cut('chest', muscle, [
          [s*0.6,2,-13,7,4], [s*2.4,2,-15,10,7], [s*7,2,-15,11.5,10],
          [s*14,3,-14,11.5,10], [s*21,6,-10,9,8], [s*28,10,-4,5,4],
        ], true);
        cut('chest', muscle, [[s*20,0,-2,6], [s*26,6,-3,10,12], [s*26,13,-2,11,12], [s*21,20,0,7,8], [s*17,21,1,2]]);
        cut('chest', bruise, [[s*9,-26,4,5], [s*12,-14,6,8,9], [s*15,0,7,12,11], [s*14,11,6,14,12], [s*10,19,5,7]]);
        cut('chest', muscle, [[s*27,10,0,5], [s*20,15,1,9,10], [s*12,18,2,9,11], [s*7,22,3,7,8], [s*5,24,4,3]]);
        for (const y of [-6, 0, 6]) {
          cut('chest', wounds ? 0xa55540 : gristle, [[s*1,y,-20,.25], [s*6,y+1,-25,.76], [s*12,y+2,-24,.88], [s*18,6+y*.7,-21,.7], [s*23,10+y*.35,-15,.23]]);
        }
      }
      if (ram) {
        for (let i = 0; i < 3; i++) {
          const y = 9-i*4;
          cut('chest', gristle, [[s*2,y-5,-15,.6], [s*7,y-4,-18,1.2], [s*13,y,-18,1.3], [s*20,y+4,-10,.8]]);
        }
        for (let i = 0; i < 4; i++) {
          const x = 11+i*5, y=29-i*2;
          mark('chest', i%2 ? gristle : bone, [[x-2,7,-7,2], [x,14,-8,5,4], [x+2,y-4,-4,6,3], [x+5,y,2,3], [x+8,y+2,9,.8]]);
        }
      }
    }
  }

  // Sleeper has a torn scalp under matted, long grey locks. Bracket fungus has taken the left temple.
  {
    const cut = sculpt('sleeper');
    const mark = sculpt('sleeper', true);
    cut('head', 0x494244, [[0,12,0,4], [0,10,1,8,10], [0,5,6,10,10], [0,-10,9,11,7], [1,-23,12,11,5], [3,-36,11,7,3]]);
    for (let i = -5; i <= 5; i++) {
      const s = i < 0 ? -1 : 1;
      const x = s * (8 + Math.abs(i)*.7);
      const z = Math.abs(i)*3 - 9;
      const y = 26 + Math.abs(i)*3 + (i%3)*5;
      cut('head', i%2 ? 0x473e44 : 0x756761, [[s*1,11,z*.6,2], [s*7,8,z,3], [x,-1,z,2.3], [x+s,-13,z+1,1.7], [x+s*3,-22,z+3,1.5], [x+s*2,-y,z+5,.1]]);
    }
    for (let i = 0; i < 5; i++) {
      const y = 9 - 3.6*i;
      const r = 7 + i%3;
      mark('head', i%2 ? 0xcbba94 : 0x9f826c, [[-6,y+1,-3,1], [-9,y,-3,2,r], [-10-r*.6,y,-4,1.1,r], [-10-r,y+1,-5,.4,r*.5]]);
    }
    cut('chest', 0x827267, [[-4,10,3,3], [-11,12,4,8], [-18,12,4,6], [-23,8,3,2]]);
    for (let i = 0; i < 4; i++) {
      const x = -9-i*3;
      mark('chest', i%2 ? bone : gristle, [[x,12,2,1], [x-1,16,1,3,6], [x-4,20,2,2,8], [x-8,21,2,.4,2]]);
    }
  }

  // A torn scarf and a blood-stiffened cowl, trailing down one side of Drifter's back.
  {
    const cut = sculpt('drifter');
    const mark = sculpt('drifter', true);
    const wool = 0x482328, edge = 0x773b32;
    cut('head', wool, [[0,13,1,4,6], [0,11,1,9,11], [0,6,4,10,11], [0,-5,7,11,9], [1,-12,9,12,8], [2,-20,9,12,8]]);
    for (const s of sides) {
      mark('head', s > 0 ? edge : wool, [[0,11,-4,2.4], [s*6,9,-5,2.8], [s*9,2,-4,2.5,5], [s*9,-9,-4,2.5,6], [s*10,-19,1,3,8], [s*10,-21,4,3,6]]);
    }
    for (let i = 0; i < 3; i++) {
      const y = 16 - i*4;
      (i === 1 ? mark : cut)('chest', i === 1 ? clot : wool, [[-13,y+3,6,4], [-12,y+2,-6,5], [-3,y-4,-13,4], [6,y-5,-13,4], [14,y+2,-8,4], [12,y+4,6,2]]);
    }
    for (let i = 0; i < 4; i++) {
      const x = 11+i*2;
      mark('chest', i%2 ? wool : edge, [[10,14,-5,3], [x,15,4,4], [x+4,12,14,5,2], [x+7,2,22,4,1], [x+12,-11,28,3,.8], [x+13,-21-i*5,29,.1]]);
    }
  }

  // Rattle's sternum has split around a pulsing vocal cavity.
  {
    const cut = sculpt('rattle');
    const mark = sculpt('rattle', true);
    cut('chest', marrow, [[0,-14,-10,5], [1,-4,-12,12], [1,7,-10,15], [0,15,-5,12], [0,22,-4,6]]);
    if (wounds) cut('chest', 0x280e15, [[0,-11,-16,2], [0,0,-21,7,5], [0,8,-19,8,6], [0,15,-15,6,5], [0,17,-11,2]]);
    for (const s of sides) {
      mark('chest', tendon, [[s*2,-13,-14,1], [s*7,-5,-20,2.5], [s*9,6,-19,3], [s*6,14,-16,2], [s*5,19,-9,1]]);
      for (let i = 0; i < 5; i++) {
        const y = 12-i*4.8;
        if (wounds) cut('chest', i === 3 ? gristle : bone, [[s*16,y,0,1], [s*16,y-1,-8,2], [s*13,y,-14,1.8], [s*9,y+1,-20,1.5], [s*(3+i%3),y+3,-24,.2]]);
      }
      cut('chest', hide, [[s*11,9,4,6], [s*15,12,6,7], [s*17,15,7,5], [s*17,17,8,2]]);
      mark('chest', gristle, [[s*11,11,5,2], [s*16,15,6,3], [s*22,21,9,3], [s*27,25+s*3,17,.8]]);
      mark('chest', bone, [[s*8,10,6,2], [s*13,15,8,2.5], [s*16,20,11,2.5], [s*17,28-s*2,18,.7]]);
    }
  }

  // A drowned, crawling body with a ridge of brittle vertebrae and hanging mats of weed.
  {
    const cut = sculpt('mire');
    const mark = sculpt('mire', true);
    cut('chest', rot, [[0,-22,6,6], [0,-10,9,14], [1,4,11,20,15], [1,12,10,19,16], [2,18,8,15,11], [1,20,5,5]]);
    for (let i = 0; i < 7; i++) {
      const y = i*5-14, z=20+6*Math.sin(i*.5);
      mark('chest', i%2 ? hide : gristle, [[0,y,14,2], [1,y,z-2,4.5], [0,y+1,z+4,4], [1,y+5,z+11,1]]);
    }
    for (const s of sides) {
      for (let i = 0; i < 5; i++) {
        const x=s*(5+3*i);
        cut('chest', i%2 ? rot : 0x55512d, [[x,9,17,2], [x,19,11,4], [x+s*2,17,0,4], [x+s,12,-10,3], [x+s*3,-5-i,-14,1.5], [x+s*2,-16-i%3*8,-14,.1]]);
      }
      for (let i = 0; i < 3; i++) {
        const x=s*(8+i);
        mark('head', i === 1 ? 0x6c693c : rot, [[s*4,9,1,1], [x,7,i*4-4,3], [x,-3,i*4-5,2.5], [x+2*s,-10,i*4-5,1], [x,-19-i*4,i*3-4,.1]]);
      }
    }
  }

  const canvas = 0x4f4736, belt = 0x30251f, steel = 0x626664, rubber = 0x212429;
  const brass = 0xae8149, rust = 0x85503b, denim = 0x3a4c52;
  for (const strain of ['guard','cinder','collector','courier','muffler'] as const) {
    const cut = sculpt(strain);
    const mark = sculpt(strain, true);
    const guard = strain === 'guard', fire = strain === 'cinder', loot = strain === 'collector';
    if (guard || fire) {
      const shell = fire ? 0xa26327 : denim;
      mark('head', shell, [[0,4,1,11,14], [0,6,1,11,14], [0,9,1,10,13], [0,12,1,8,9], [0,14,1,4,5]]);
      cut('head', rubber, [[0,3,1,fire ? 15 : 11,fire ? 19 : 14], [0,3.7,1,fire ? 15 : 11,fire ? 19 : 14], [0,4,1,12,15]]);
      cut('head', fire ? brass : steel, [[0,4,1,11.5,14.5], [0,5,1,11.6,14.6], [0,5.5,1,11.5,14.5]]);
      for (const s of sides) {
        cut('head', shell, [[s*8,7,1,2], [s*10,4,1,2.5,9], [s*11,0,1,2,7], [s*11,-6,3,1.4,5]]);
        cut('head', rubber, [[s*11,-2,-4,1.3], [s*11,-8,-5,1], [s*9,-13,-6,1], [s*8,-17,-6,.5]]);
      }
      if (fire) {
        cut('head', brass, [[0,5,-13,3,.8], [0,10,-11,3,1], [0,14,-7,1.2], [0,15,1,1.2], [0,12,10,1]], true);
        cut('chest', rubber, [[0,9,2,13,15], [0,12,2,16,15], [0,16,2,15,13], [0,18,2,11,9]]);
        for (const s of sides) {
          const x = s*9;
          mark('chest', 0x4a453c, [[x,-24,18,4], [x,-21,18,7], [x,4,18,7], [x,18,18,7], [x,23,18,4], [x,24,18,2]]);
          cut('chest', brass, [[x,22,18,2.4], [x,26,18,2.4], [x,27,18,1.6]]);
          cut('chest', brass, [[s*11,-7,-17,2], [s*4,-11,-19,2], [s*1,-10,-18,1]]);
        }
        cut('chest', rubber, [[-6,3,-16,1.5], [-11,-2,-21,1.5], [-19,2,-17,1.7], [-22,11,-7,1.6], [-19,16,6,1.6], [-12,19,15,1.5]]);
        cut('chest', steel, [[0,-2,-16,3], [0,0,-19,6], [0,6,-18,6], [0,9,-15,3]]);
        cut('chest', rubber, [[0,3,-18,4], [0,3,-24,4], [0,3,-26,3]]);
      }
    }
    if (guard || loot) {
      cut('chest', guard ? rubber : canvas, [[0,-21,0,16,14], [0,-18,0,18,15], [0,0,0,19,16], [0,9,0,17,15], [0,12,0,12,11]], true);
      for (let i = 0; i < 4; i++) {
        const y = 10-i*7;
        const w = 14+(i === 0?-2 : 1);
        (i === 0 || i === 3 ? mark : cut)('chest', guard ? denim : (i%2 ? steel : rust), [[0,y-8,-15,w-1,2], [0,y-7,-15,w,4], [0,y-2,-15,w,3], [0,y,-15,w-2,1]],true);
        for (const s of sides) cut('chest', loot ? brass : steel, [[s*(w-3),y-5,-18,1], [s*(w-3),y-4,-19,1], [s*(w-3),y-3,-18,.5]]);
      }
    }
    if (loot || strain === 'courier') {
      const bag = loot ? belt : 0x44605a;
      cut('chest', bag, [[0,-29,17,12,6], [0,-27,18,17,9], [0,-11,17,17,10], [0,7,18,16,9], [0,13,17,14,8], [0,16,17,10,5]],true);
      mark('chest', loot ? canvas : denim, [[0,-8,24,14,4], [0,-2,24,17,5], [0,13,23,17,5], [0,19,21,12,4]],true);
      mark('chest', belt, [[16,9,-4,2.5], [12,7,-15,2.5], [4,0,loot ? -21 : -18,2.5], [-6,-10,loot ? -20 : -16,2.5], [-16,-18,-11,2.5], [-18,-21,-2,2.5]],true);
      for (const s of sides) {
        cut('chest', belt, [[s*9,-25,25,2], [s*9,-10,27,2], [s*9,3,29,2], [s*9,14,22,2]]);
        cut('chest', brass, [[s*9,-11,28,3,1], [s*9,-6,29,3,1]],true);
      }
      if (loot) {
        for (let i = 0; i < 4; i++) {
          const x=5+i*3;
          mark('chest', i%2 ? steel : rust, [[x-6,5,15,2], [x,17,18,2], [x+2,20+i*4,20,2], [x+4,23+i*4,22,1.6]],true);
        }
        cut('chest', brass, [[-13,2,13,3], [-17,9,15,6], [-22,14,16,5], [-23,18,18,2]]);
      } else {
        cut('chest', bag, [[-15,-33,-11,7,4], [-15,-29,-11,10,6], [-16,-17,-11,10,6], [-16,-13,-11,7,5]],true);
        mark('chest', canvas, [[-15,-24,-16,9,2], [-16,-15,-15,10,3]],true);
        cut('chest', brass, [[-16,-28,-18,2,1], [-16,-22,-18,2,1]],true);
      }
    }
    for (const s of sides) {
      const x = s*12;
      if (strain === 'muffler') {
        cut('head', rubber, [[s*9,-8,0,2,3], [s*10,-5,0,3,6], [s*10,1,0,3,6], [s*10,4,0,2,4]]);
        mark('head', 0x41615a, [[s*12,-8,0,2,4], [s*14,-5,0,3,7], [s*14,2,0,3,7], [s*13,5,0,2,4]]);
        cut('head', steel, [[s*15,-2,0,1], [s*14,4,0,.8], [s*11,8,0,1], [s*9,10,0,1], [s*6,11,0,1]]);
        cut('head', rubber, [[s*9,10,0,1,3], [s*5,12,0,1.6,3], [0,12,0,1.6,3]]);
        cut('head', belt, [[s*14,-4,2,.5], [s*15,-16,-1,.6], [s*18,-23,-6,.5], [s*16,-29,-9,.5], [s*12,-33,-9,.1]]);
        mark('chest', 0x314742, [[x,10,6,2], [x,13,-6,2.4,1], [s*4,1,-19,2.4,1], [-s*6,-9,-18,2.4,1], [-s*13,-16,-10,2.4,1], [-s*15,-16,-1,2]]);
      } else {
        const z = guard || loot ? -19 : -15;
        mark('chest', fire ? 0x87512c : belt, [[s*15,-15,-6,2.6,1], [x,-6,z,3,1], [x,7,z+2,3,1], [x,16,-1,3,2], [x,12,10,3,2], [x,3,14,3,2]], true);
        cut('chest', fire ? brass : steel, [[x,-6,z-1,3,1], [x,-1,z-1,3,1]], true);
        cut('chest', rubber, [[x,-5,z-2,2,.5], [x,-2,z-2,2,.5]], true);
      }
    }
  }
  return forms;
}
