import { INFECTED_STRAINS, INFECTED_TYPES, type InfectedStrain } from '@game/shared';
import boomer from './boomer.webp?url';
import brute from './brute.webp?url';
import portraits from './infected-portraits.webp?url';

// Each square in the strip is a posed infected model with its in-game mutations and gear, ordered by INFECTED_STRAINS.
// Standalone portraits override the strip without changing its order. No live models are loaded in the lobby.
const CATEGORY: Record<InfectedStrain, string> = {
  boomer: 'Specialist', ordinary: 'Common', brute: 'Wave leader',
  reeler: 'Specialist', vault: 'Specialist', bloom: 'Specialist', seep: 'Specialist',
  hitch: 'Specialist', ram: 'Specialist', sleeper: 'Specialist', drifter: 'Specialist',
  cinder: 'Uncommon', rattle: 'Uncommon', mire: 'Uncommon', muffler: 'Uncommon',
  guard: 'Uncommon', courier: 'Carrier', collector: 'Rare carrier',
};

const CSS = `
dialog.ig{--hot:#ff7a2e;--ink:#fff0e6;--deep:#14061c;--mono:ui-monospace,monospace;--disp:'Saira SC','Arial Narrow',sans-serif;font-family:system-ui,sans-serif;pointer-events:auto;padding:0;border:1px solid #8f5155;width:min(1150px,95vw);max-width:none;max-height:min(90dvh,960px);background:#1c1022;color:var(--ink);overscroll-behavior:contain;scrollbar-color:#965863 #1c1022;scrollbar-width:thin}
.ig::backdrop{background:rgba(11,5,18,.82)}
.ig header{display:flex;align-items:center;justify-content:space-between;gap:12px;position:sticky;top:0;z-index:1;padding:16px 22px;background:#241327;border-bottom:2px solid var(--hot)}
dialog.ig h2{margin:3px 0 0;color:var(--ink);opacity:1;letter-spacing:.02em;font:800 clamp(20px,4vw,34px)/1 var(--disp)}
.ig small{display:block;color:#f8b980;font:600 10px/1.3 var(--mono);letter-spacing:.12em;text-transform:uppercase}
dialog.ig button{background:#ffedda;color:var(--deep);font:700 13px/1 var(--mono);text-transform:uppercase;min-height:44px;padding:0 16px}
dialog.ig button:hover{background:var(--hot)}
dialog.ig button:focus-visible{outline:2px solid var(--hot);outline-offset:3px}
.ig ul{list-style:none;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(324px,100%),1fr));margin:0;padding:14px;gap:8px}
.ig li{background:#2f1d32;border:1px solid #4d3245;display:flex;align-items:stretch;gap:12px;padding-right:10px}
.ig li div{align-self:center;padding:9px 0}
.ig h3{font:800 21px/1 var(--disp);text-transform:uppercase;margin:3px 0 0}
.ig p{font-size:13px;line-height:1.35;margin:4px 0 0;color:#ebdfdf}
.ig i{display:block;position:relative;width:120px;flex-shrink:0;min-height:120px;background:radial-gradient(ellipse at 50% 50%,#5c717e,#172131)}
.ig i::after{position:absolute;content:'';inset:auto 0 0;aspect-ratio:1;background:var(--portraits) var(--offset) bottom/auto 100% no-repeat}
.ig li[data-kind="Wave leader"] i{background:radial-gradient(ellipse at 50% 65%,#aa4620,#481821)}
.ig li[data-kind="Carrier"] i,.ig li[data-kind="Rare carrier"] i{background:radial-gradient(ellipse at 50% 65%,#807336,#373924)}
@media(max-width:480px),(max-height:500px){.ig header{padding:11px 12px}.ig ul{padding:7px;gap:6px}.ig li{gap:9px}.ig i{width:clamp(87px,28vw,112px);min-height:clamp(87px,28vw,112px)}.ig h3{font-size:18px}.ig p{font-size:12px}}
`;

/** The browser traps focus in the dialog and returns it to the opener on Close or Escape. */
export function showInfectedGuide(parent: HTMLElement): void {
  const guide = document.createElement('dialog');
  guide.className = 'ig';
  guide.setAttribute('aria-labelledby', 'ig-title');
  guide.innerHTML = `<header><div><small>Zombie Survival · ${INFECTED_STRAINS.length} profiles</small><h2 id="ig-title">Infected field guide</h2></div>
    <button type="button" autofocus>Close</button></header><ul></ul>`;
  guide.append(Object.assign(document.createElement('style'), { textContent: CSS }));
  guide.style.setProperty('--portraits', `url("${portraits}")`);
  const list = guide.querySelector('ul')!;
  INFECTED_STRAINS.forEach((strain, i) => {
    const entry = document.createElement('li');
    entry.dataset.kind = CATEGORY[strain];
    const single = strain === 'boomer' ? boomer : strain === 'brute' ? brute : undefined;
    if (single) entry.style.setProperty('--portraits', `url("${single}")`);
    entry.style.setProperty('--offset', single ? '0%' : `${100 * i / 16}%`);
    const { name, tip } = INFECTED_TYPES[strain];
    entry.innerHTML = `<i aria-hidden="true"></i><div><small>${CATEGORY[strain]}</small><h3>${name}</h3><p>${tip}</p></div>`;
    list.append(entry);
  });
  guide.querySelector('button')!.addEventListener('click', () => guide.close());
  guide.addEventListener('close', () => guide.remove(), { once: true });
  guide.addEventListener('touchmove', e => e.stopPropagation(), { passive: true });
  parent.append(guide);
  guide.showModal();
}
