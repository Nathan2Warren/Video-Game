import * as THREE from 'three/webgpu';
import {
  ARENA_EDGE, LADDER, STAGE_NAMES, TICK_HZ, Weapon, arenaInput, type GunGameMessage, type GunRow, type InputCommand,
} from '@game/shared';

const css = `
body.in-arena :is(.hud-cash,.hud-wanted,.hud-dead,.hud-slots){display:none}
.gg{position:fixed;z-index:13;right:calc(env(safe-area-inset-right) + 16px);top:calc(env(safe-area-inset-top) + 14px);
  box-sizing:border-box;width:248px;color:#fff;font:600 13px/1.3 system-ui,sans-serif;font-variant-numeric:tabular-nums;
  pointer-events:none;padding:12px 15px 11px;border-radius:12px;background:linear-gradient(110deg,#101527f5,#17283af2);
  box-shadow:0 4px 18px #08152544;border:1px solid #fff3}
.gg header,.gg footer,.gg-line{display:flex;align-items:center;justify-content:space-between;gap:6px}
.gg header{font-size:11px;letter-spacing:.15em;color:#ffaf69;text-transform:uppercase}
.gg time{font-size:14px;letter-spacing:.04em;color:white}
.gg b{font-size:22px;letter-spacing:-.02em}
.gg strong{color:#7de8dc;font-size:16px}
.gg-track{display:flex;gap:4px;margin:7px 0}
.gg-track i{height:5px;background:#ffffff30;border-radius:3px;flex:1}
.gg-track .done{background:#77dbcd}
.gg-track .now{background:#ff944b}
.gg footer{font-size:12px;color:#cfdfeb}
.gg aside{margin-top:6px;color:#ffe2b4;font-size:12px}
.gg aside:empty,.gg-notice:empty,.gg-results:empty{display:none}
.gg-notice,.gg-results{position:fixed;left:50%;transform:translateX(-50%);top:23%;width:max-content;max-width:78vw;
  text-align:center;font-weight:750;font-size:18px;border-radius:10px;padding:9px 18px;background:#101527ed;color:#fff}
.gg-results{top:50%;transform:translate(-50%,-50%);padding:16px 24px;min-width:min(72vw,300px)}
.gg-results div{display:grid;grid-template-columns:1fr auto auto;gap:15px;text-align:left;font-size:14px;padding:4px;color:#e0e5ec}
.gg-results .winner,.gg-results b{color:#ffb76e}
.gg-results b{display:block;margin-bottom:6px}
@media(max-width:980px),(max-height:510px){
 .gg{width:202px;padding:7px 10px;top:calc(env(safe-area-inset-top) + 8px);right:calc(env(safe-area-inset-right) + 10px)}
 .gg b{font-size:16px}.gg header,.gg aside,.gg footer{font-size:10px}.gg time,.gg strong{font-size:12px}
 .gg-track{margin:4px 0}.gg-track i{height:4px}.gg-notice{top:31%;font-size:13px}
 .gg-results{padding:8px 14px}.gg-results div{padding:2px;font-size:12px}
 body.in-arena .rb span{display:none}
}
@media(max-width:620px){.gg{top:calc(env(safe-area-inset-top) + 54px)}}
`;

export function compareGunRows(a: GunRow, b: GunRow): number {
  return Number(b.winner) - Number(a.winner) || Number(a.away) - Number(b.away) || b.stage - a.stage || a.id - b.id;
}

function seconds(ticks: number): number { return Math.max(0, Math.ceil(ticks / TICK_HZ)); }

// Short traffic dividers follow the shared outline. A single instanced draw keeps the cost independent of perimeter.
function barriers() {
  const parts: { x: number; y: number; z: number; w: number; h: number; d: number; color: number }[] = [];
  ARENA_EDGE.forEach(([x, z], i) => {
    const [endX, endZ] = ARENA_EDGE[(i + 1) % ARENA_EDGE.length]!;
    const length = Math.hypot(endX - x, endZ - z);
    const n = Math.ceil(length / 2.4);
    for (let k = 0; k < n; k++) {
      const along = (k + 0.5) / n;
      const color = k % 2 ? 0xff572b : 0xf3eee0;
      for (const [y, h, width, paint] of [[0.16, 0.32, 0.58, color], [0.54, 0.44, 0.32, color], [0.8, 0.08, 0.34, 0xffc656]] as const) {
        const span = length / n - 0.025;
        parts.push({ x: x + along * (endX - x), y, z: z + along * (endZ - z), w: x === endX ? width : span, d: x === endX ? span : width, h, color: paint });
      }
    }
  });
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.84 }), parts.length);
  parts.forEach((p, i) => {
    mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(p.w, p.h, p.d).setPosition(p.x, p.y, p.z));
    mesh.setColorAt(i, new THREE.Color(p.color));
  });
  mesh.receiveShadow = true;
  return mesh;
}

export class GunGameView {
  private readonly root = document.createElement('section');
  private readonly style = document.createElement('style');
  private readonly edge = barriers();
  private readonly rings = new THREE.InstancedMesh(new THREE.RingGeometry(0.61, 0.68, 36).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x5fffe7, side: THREE.DoubleSide }), 18);
  private readonly matrix = new THREE.Matrix4();
  private readonly title: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly stage: HTMLElement;
  private readonly progress: HTMLElement[];
  private readonly next: HTMLElement;
  private readonly leader: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly notice: HTMLElement;
  private readonly results: HTMLElement;
  private start = false;

  takeStart(): boolean {
    const start = this.start;
    this.start = false;
    return start;
  }

  private event = '';
  private until = 0;
  private message: GunGameMessage | null = null;
  private mine: GunRow | undefined;

  constructor(scene: THREE.Scene, private readonly id: number, private readonly touch: boolean) {
    this.rings.frustumCulled = false;
    this.rings.count = 0;
    scene.add(this.edge, this.rings);
    this.style.textContent = css;
    this.root.className = 'gg';
    this.root.setAttribute('aria-label', 'Gun Game');
    this.root.innerHTML = '<header>Gun Game<time></time></header><div class="gg-line"><b></b><strong></strong></div>' +
      '<div class="gg-track">' + '<i></i>'.repeat(LADDER.length) + '</div><footer><span></span><span></span></footer>' +
      '<aside></aside><div class="gg-notice" role="status"></div><div class="gg-results"></div>';
    this.title = this.root.querySelector('b')!;
    this.stage = this.root.querySelector('strong')!;
    this.clock = this.root.querySelector('time')!;
    this.progress = Array.from(this.root.querySelectorAll('i'));
    this.next = this.root.querySelector('footer span')!;
    this.leader = this.root.querySelector('footer span:last-child')!;
    this.hint = this.root.querySelector('aside')!;
    this.notice = this.root.querySelector('.gg-notice')!;
    this.results = this.root.querySelector('.gg-results')!;
    document.head.append(this.style);
    document.body.classList.add('in-arena');
    document.body.append(this.root);
  }

  get toggle(): boolean { return !!this.mine && this.mine.stage < LADDER.length; }

  input(raw: InputCommand): InputCommand {
    const phase = this.message?.phase;
    if (!this.mine || this.mine.respawn || (phase !== 'live' && phase !== 'waiting')) {
      return { seq: raw.seq, yaw: raw.yaw, moveX: 0, moveZ: 0, buttons: 0 };
    }
    return arenaInput(raw, this.mine.stage, phase === 'live');
  }

  update(m: GunGameMessage): boolean {
    const prev = this.message;
    if (prev && (m.round < prev.round || (m.round === prev.round && m.revision <= prev.revision))) return false;
    const old = this.mine;
    this.message = m;
    if (m.phase === 'countdown' && prev?.phase !== 'countdown') this.start = true;
    const me = this.mine = m.rows.find(r => r.id === this.id);
    this.root.dataset.phase = m.phase;
    const stage = me?.stage ?? 1;
    this.title.textContent = STAGE_NAMES[stage - 1]!;
    this.stage.textContent = stage + ' / ' + LADDER.length;
    this.progress.forEach((bar, i) => bar.className = i + 1 < stage ? 'done' : i + 1 === stage ? 'now' : '');
    this.next.textContent = this.toggle ? 'Next · ' + STAGE_NAMES[stage] : 'Final stage';
    this.leader.textContent = 'Lead ' + Math.max(1, ...m.rows.filter(r => !r.away).map(r => r.stage)) + '/' + LADDER.length;
    if (prev && old && me && m.phase === 'live' && prev.round === m.round) {
      const finalist = m.rows.find(p => p.stage === LADDER.length && prev.rows.some(q => q.id === p.id && q.stage < p.stage));
      const text = me.setback ? 'Set back by ' + m.rows.find(p => p.id === me.setback)?.name + ' · ' + old.stage + ' → ' + stage :
        stage !== old.stage ? 'Stage ' + stage + ' · ' + this.title.textContent :
        finalist ? finalist.name + ' is on Knife' : m.rows.some(r => r.setback === this.id) ? 'Opponent set back' : '';
      if (text) { this.event = text; this.until = m.tick + 2 * TICK_HZ; }
    } else this.event = '';
    this.results.replaceChildren();
    if (m.phase === 'results') {
      const winners = m.rows.filter(r => r.winner).map(r => r.name);
      const heading = document.createElement('b');
      heading.textContent = m.outcome === 'draw' ? 'Draw · Time expired' : m.outcome === 'abandoned' ? 'No contest' :
        winners.length > 1 ? 'Shared win · ' + winners.join(' & ') : winners[0] + ' wins';
      this.results.append(heading);
      for (const p of [...m.rows].sort(compareGunRows)) {
        const div = document.createElement('div');
        if (p.winner) div.className = 'winner';
        for (const text of [p.name + (p.away ? ' (away)' : ''), 'Stage ' + p.stage, p.kills + ' K / ' + p.deaths + ' D']) {
          const span = document.createElement('span');
          span.textContent = text;
          div.append(span);
        }
        this.results.append(div);
      }
    }
    return true;
  }

  frame(tick: number, held: number, players: readonly { id: number; x: number; y: number; z: number }[]): void {
    const m = this.message;
    if (!m) return;
    const elapsed = Math.max(0, tick - m.tick);
    const left = seconds(m.left - elapsed);
    const time = m.phase === 'waiting' ? 'Lobby' : Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
    if (this.clock.textContent !== time) this.clock.textContent = time;
    const live = m.phase === 'live';
    const shield = (this.mine?.shield ?? 0) - elapsed;
    const respawn = (this.mine?.respawn ?? 0) - elapsed;
    const status = m.phase === 'waiting' ? 'Waiting for one more player' : m.phase === 'countdown' ? 'Round starts in ' + left :
      m.phase === 'paused' ? 'Waiting for an opponent · ' + left + 's' : m.phase === 'results' ? '' :
      respawn > 0 ? 'Back in ' + seconds(respawn) + 's · ' + this.title.textContent : tick < this.until ? this.event : '';
    if (this.notice.textContent !== status) this.notice.textContent = status;
    const hint = m.phase === 'waiting' ? 'Menu · Copy Gun Game link' : m.phase === 'results' ? 'Next round in ' + left + 's' : live && respawn > 0 && this.event && tick < this.until ? this.event :
      live && shield > 0 ? 'Protected · ' + seconds(shield) + 's' : !this.toggle ? 'One elimination to win' :
      held === Weapon.Knife ? 'Setback · Rival drops 1 (min 1)' : (this.touch ? 'WEAPON' : 'Q') + ' · Knife for setback';
    if (this.hint.textContent !== hint) this.hint.textContent = hint;
    let i = 0;
    if (live) for (const p of players) {
      if ((m.rows.find(r => r.id === p.id)?.shield ?? 0) > elapsed) this.rings.setMatrixAt(i++, this.matrix.makeTranslation(p.x, p.y + 0.06, p.z));
    }
    this.rings.count = i;
    if (i) this.rings.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.root.remove();
    this.style.remove();
    document.body.classList.remove('in-arena');
    for (const mesh of [this.edge, this.rings]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
  }
}
