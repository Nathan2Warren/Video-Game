import { MAX_VOICE_DATA, MessageType, type VoiceMessage } from '@game/shared';

const BITRATE = 24_000;
const stopTracks = (stream: MediaStream): void => stream.getTracks().forEach((track) => track.stop());

interface Peer {
  pc: RTCPeerConnection;
  audio: HTMLAudioElement;
  pending: Promise<void>;
  timer: number;
}

/** One opt-in. The game socket carries admission and setup only. The browser handles all audio. */
export class TeamVoice {
  private readonly peers = new Map<number, Peer>();
  private stream: MediaStream | null = null;
  private self = 0;
  private listening = false;
  private closed = false;
  private timer = 0;

  constructor(
    private readonly send: (message: VoiceMessage) => void,
    private readonly status: (detail: string, live: boolean) => void,
    private readonly stop: (reason: string) => void,
    private readonly silenced: ReadonlySet<number> = new Set(),
    private readonly onPlayback?: (listening: boolean) => void,
  ) {}

  start(): void {
    this.timer = window.setTimeout(() => this.stop('Voice did not respond. Try again.'), 10_000);
    this.signal('join');
  }

  private signal(kind: VoiceMessage['kind'], peer = 0, data = ''): void {
    if (!this.closed) this.send({ type: MessageType.Voice, kind, peer, data });
  }

  get muted(): boolean {
    return !this.stream?.getAudioTracks()[0]?.enabled;
  }

  setMuted(muted: boolean): void {
    for (const track of this.stream?.getAudioTracks() ?? []) track.enabled = !muted;
  }

  setPlayerMuted(id: number, muted: boolean): void {
    const link = this.peers.get(id);
    if (link) link.audio.muted = muted;
  }

  receive({ kind, peer, data }: VoiceMessage): void {
    if (this.closed) return;
    if (kind === 'unavailable') return this.stop('Voice is unavailable. Try again later.');
    if (kind === 'full') return this.stop('Voice chat is full. Try again later.');
    if (kind === 'joined' && !this.self) {
      clearTimeout(this.timer);
      this.self = peer;
      void this.capture();
      return;
    }
    if (!this.stream || peer === this.self) return;
    const link = this.peers.get(peer);
    if (kind === 'peer' && !link) {
      try {
        this.connect(peer, this.stream);
      } catch {
        this.failed(peer);
      }
    } else if (link && kind === 'leave') {
      this.drop(peer);
      this.report();
    } else if (link && (kind === 'offer' || kind === 'answer' || kind === 'ice')) {
      // Preserve socket order across async SDP processing so ICE never runs ahead of the description.
      link.pending = link.pending.then(async () => {
        if (this.peers.get(peer) !== link) return;
        const pc = link.pc;
        if (kind === 'ice') {
          if (pc.remoteDescription) await pc.addIceCandidate(JSON.parse(data) as RTCIceCandidateInit);
          return;
        }
        if ((kind === 'offer') !== (peer < this.self) || pc.remoteDescription) return;
        const media = data.match(/^m=\S+/gm);
        if (media?.length !== 1 || media[0] !== 'm=audio') throw new Error('Expected one audio track');
        await pc.setRemoteDescription({ type: kind, sdp: data });
        if (kind === 'offer') await this.describe(peer, link);
      }).catch(() => { if (this.peers.get(peer) === link) this.failed(peer); });
    }
  }

  // Follow local playback changes, including individual and whole-channel mutes.
  // Keep the mix steady across pauses in speech without polling or analysing audio.
  private refreshPlayback = (): void => {
    let listening = false;
    for (const { audio } of this.peers.values()) {
      if (!audio.paused && !audio.ended && !audio.muted && audio.volume > 0 && audio.readyState >= 2) {
        listening = true;
        break;
      }
    }
    if (listening === this.listening) return;
    this.listening = listening;
    this.onPlayback?.(listening);
  };

  private async capture(): Promise<void> {
    this.status('Allow microphone access to join. Tap again to cancel.', false);
    this.timer = window.setTimeout(() => this.stop('Microphone request expired. Tap to try again.'), 30_000);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      // Permission can resolve after a disconnect, team change, or a second tap.
      if (this.closed) return stopTracks(stream);
      clearTimeout(this.timer);
      this.stream = stream;
      const track = stream.getAudioTracks()[0];
      if (!track || track.readyState === 'ended') return this.stop('No microphone available.');
      // Let supporting encoders prioritise speech within the existing bitrate cap.
      try {
        if ('contentHint' in track) track.contentHint = 'speech';
      } catch { /* Optional hint. Keep the working microphone. */ }
      track.onended = () => { if (!this.closed) this.stop('Microphone disconnected. Tap to rejoin.'); };
      this.signal('ready');
      this.report();
    } catch (error) {
      if (!this.closed) this.stop(error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'Microphone blocked. Allow access in site settings and try again.'
        : 'Could not start the microphone. Check your input device and try again.');
    }
  }

  private connect(id: number, stream: MediaStream): void {
    // No discovery service for local testing. On the internet use STUN for direct connections.
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    const stun = import.meta.env.VITE_VOICE_STUN_URL ?? 'stun:stun.l.google.com:19302';
    const pc = new RTCPeerConnection({ iceServers: local || !stun ? [] : [{ urls: stun }] });
    const audio = new Audio();
    audio.muted = this.silenced.has(id);
    const link: Peer = { pc, audio, pending: Promise.resolve(), timer: window.setTimeout(() => this.failed(id), 20_000) };
    this.peers.set(id, link);
    const active = (): boolean => this.peers.get(id) === link;
    const sender = pc.addTrack(stream.getAudioTracks()[0]!, stream);
    pc.onicecandidate = ({ candidate }) => {
      if (active() && candidate?.candidate) {
        const data = JSON.stringify(candidate.toJSON());
        if (new TextEncoder().encode(data).length <= MAX_VOICE_DATA) this.signal('ice', id, data);
      }
    };
    pc.ontrack = ({ track }) => {
      if (!active() || track.kind !== 'audio') return;
      audio.onplaying = audio.onpause = audio.onended = audio.onvolumechange = this.refreshPlayback;
      audio.srcObject = new MediaStream([track]);
      void audio.play().catch(() => { if (active()) this.failed(id); });
    };
    pc.onconnectionstatechange = () => {
      if (!active()) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') return this.failed(id);
      if (pc.connectionState === 'connected') {
        clearTimeout(link.timer);
        const params = sender.getParameters();
        if (params.encodings[0]) {
          params.encodings[0].maxBitrate = BITRATE;
          // Some browsers negotiate their own audio rate and reject encoder changes.
          void sender.setParameters(params).catch(() => {});
        }
      }
      this.report();
    };
    // Both players get the same invitation. Only the lower ID makes an offer.
    if (this.self < id) link.pending = this.describe(id, link).catch(() => { if (active()) this.failed(id); });
    this.report();
  }

  private async describe(id: number, link: Peer): Promise<void> {
    await link.pc.setLocalDescription();
    if (this.peers.get(id) !== link) return;
    const local = link.pc.localDescription!;
    this.signal(this.self < id ? 'offer' : 'answer', id, local.sdp);
  }

  private report(): void {
    const n = [...this.peers.values()].filter(({ pc }) => pc.connectionState === 'connected').length;
    this.status(n ? `Connected to ${n} player${n === 1 ? '' : 's'}. Mute individuals in Room standings.`
      : this.peers.size ? 'Connecting to players…' : 'Waiting for other players to enable voice.', true);
  }

  private failed(id: number): void {
    this.drop(id);
    this.status('Could not connect to a player. Toggle voice off and on to retry.', true);
  }

  private drop(id: number): void {
    const link = this.peers.get(id);
    if (!link) return;
    this.peers.delete(id);
    clearTimeout(link.timer);
    link.pc.close();
    link.audio.onplaying = link.audio.onpause = link.audio.onended = link.audio.onvolumechange = null;
    link.audio.pause();
    link.audio.srcObject = null;
    this.refreshPlayback();
  }

  close(): void {
    if (this.closed) return;
    this.signal('leave');
    this.closed = true;
    clearTimeout(this.timer);
    for (const id of this.peers.keys()) this.drop(id);
    if (this.stream) stopTracks(this.stream);
    this.stream = null;
  }
}
