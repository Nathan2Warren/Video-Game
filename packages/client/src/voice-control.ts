import type { VoiceMessage } from '@game/shared';
import type { SettingsMenu, ToggleHandle } from './settings-menu';
import { MixChannel } from './audio/mix-channel';
import type { TeamVoice } from './team-voice';

const NO_TEAM = 'Only active survivors can join voice. Wait for the next run.';

/** A fresh opt-in for each team. Loading the game never requests the mic or loads WebRTC code. */
export class VoiceControl {
  private readonly volume = new MixChannel('voice', level => this.session?.setPlaybackVolume(level));
  private readonly toggle: ToggleHandle;
  private readonly mute: ToggleHandle;
  private readonly indicator = document.createElement('button');
  private eligible = false;
  private invite = '';
  private session: TeamVoice | null = null;
  // A listener's choices stay with the player through score changes and voice rejoins in this room.
  private readonly silenced = new Set<number>();
  private request = 0;

  constructor(menu: SettingsMenu, badge: HTMLElement, private readonly send: (message: VoiceMessage) => void) {
    menu.addVolume('Incoming voice', this.volume);
    this.toggle = menu.addToggle({
      id: 'team-voice', title: 'Voice chat', detail: '',
      onChange: (on) => { if (on) void this.start(); else this.stop(); },
    });
    this.toggle.lock('Joining room…');
    this.mute = menu.addToggle({
      id: 'mute-mic', title: 'Mute microphone', detail: 'Keep listening without sending your voice.',
      onChange: (muted) => this.setMuted(muted),
    });
    this.mute.show(false);
    this.indicator.type = 'button';
    this.indicator.className = 'rb-mic';
    this.indicator.hidden = true;
    this.indicator.onclick = () => this.setMuted(!this.session?.muted);
    badge.insertBefore(this.indicator, badge.querySelector('span'));
  }

  get connected(): boolean { return this.session !== null; }

  room(survival: boolean): void {
    this.invite = `Open mic for ${survival ? 'active survivors' : 'everyone in this room'}. Direct calls can reveal your IP address to other players.`;
    this.toggle.lock(survival ? NO_TEAM : null);
    this.team(!survival);
  }

  team(eligible: boolean): void {
    if (eligible === this.eligible) return;
    this.eligible = eligible;
    if (!eligible) this.stop();
    this.toggle.lock(eligible ? null : NO_TEAM);
    if (eligible) this.toggle.set(false, this.invite);
  }

  private async start(): Promise<void> {
    if (!this.eligible || document.hidden) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      this.toggle.set(false, 'Voice requires HTTPS or localhost and a browser with microphone support.');
      return;
    }
    const request = ++this.request;
    this.toggle.set(true, 'Joining voice chat… Tap again to cancel.');
    document.addEventListener('visibilitychange', this.onVisibility);
    try {
      const { TeamVoice } = await import('./team-voice');
      if (this.request !== request) return;
      this.session = new TeamVoice(this.send, (detail, live) => {
        this.toggle.set(true, detail);
        if (live && this.indicator.hidden) {
          this.mute.show(true);
          this.indicator.hidden = false;
          this.setMuted(false);
        }
      }, (reason) => this.stop(reason), this.silenced);
      this.session.setPlaybackVolume(this.volume.percent / 100);
      this.session.start();
    } catch {
      if (this.request === request) this.stop('Could not load voice chat. Try again.');
    }
  }

  receive(message: VoiceMessage): void {
    this.session?.receive(message);
  }

  isPlayerMuted(id: number): boolean {
    return this.silenced.has(id);
  }

  setPlayerMuted(id: number, muted: boolean): void {
    if (muted) this.silenced.add(id);
    else this.silenced.delete(id);
    this.session?.refreshPlayerMute(id);
  }

  private setMuted(muted: boolean): void {
    this.session?.setMuted(muted);
    this.indicator.textContent = muted ? 'Mic muted' : '● Mic live';
    this.indicator.title = muted ? 'Unmute microphone' : 'Mute microphone';
    this.mute.set(muted);
  }

  private onVisibility = (): void => {
    if (document.hidden) this.stop('Voice turned off when you left this tab. Tap to rejoin.');
  };

  private stop(detail = this.invite): void {
    this.request++;
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.session?.close();
    this.session = null;
    this.indicator.hidden = true;
    this.mute.show(false);
    this.toggle.set(false, detail);
  }

  dispose(): void {
    this.stop();
    this.indicator.remove();
  }
}
