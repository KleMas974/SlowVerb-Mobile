// Live SlowVerb engine: port of the desktop Web Audio chain.
// source -> bass (lowshelf) -> tone (lowpass) -> dry ----------------> limiter -> out
//                                            \-> predelay -> convolver -> wet -/
import {
  AudioBuffer,
  AudioBufferSourceNode,
  AudioContext,
  AudioManager,
  BiquadFilterNode,
  ConvolverNode,
  DelayNode,
  GainNode,
  PlaybackNotificationManager,
  WaveShaperNode,
} from 'react-native-audio-api';
import { Platform } from 'react-native';
import { DEFAULT_FX, FxParams } from './presets';

export type Track = { uri: string; title: string; artist?: string; album?: string; artwork?: string };

type Listener = () => void;

class SlowVerbEngine {
  private ctx: AudioContext | null = null;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  // Each source plays through its own gain "gate" that we close ourselves on stop,
  // so pause always silences it even if the source ignores stop() (web time-stretch).
  private gate: GainNode | null = null;
  private appliedRate = NaN;
  private appliedDetune = NaN;
  private sourceCorrected = false;
  private correctionFailed = false;
  private n!: {
    bass: BiquadFilterNode;
    tone: BiquadFilterNode;
    dry: GainNode;
    wet: GainNode;
    pre: DelayNode;
    conv: ConvolverNode;
    limiter: WaveShaperNode;
    out: GainNode;
  };
  private irCache = new Map<string, AudioBuffer>();
  private roomLoaded = -1;

  fx: FxParams = { ...DEFAULT_FX };
  track: Track | null = null;
  playing = false;
  loading = false;
  private loadToken = 0;
  // Hooks for the queue (player.ts).
  onEnded: (() => void) | null = null;
  onNext: (() => void) | null = null;
  onPrevious: (() => void) | null = null;
  // Position in the song (seconds of the original file), tracked against ctx time.
  private offset = 0;
  private startedAt = 0;
  private listeners = new Set<Listener>();
  private notifReady = false;

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  get duration() {
    return this.buffer?.duration ?? 0;
  }

  get position() {
    if (!this.ctx || !this.playing) return this.offset;
    const p = this.offset + (this.ctx.currentTime - this.startedAt) * this.fx.speed;
    return Math.min(p, this.duration);
  }

  private ensureContext() {
    if (this.ctx) return this.ctx;
    if (Platform.OS === 'ios') {
      // 'playback' = keeps playing with the silent switch on and when the screen is locked.
      // No options: iOS refuses allowBluetoothA2DP / allowAirPlay with 'playback' (they're only for
      // playAndRecord), which made the whole session fail = 'Failed to resume audio context'.
      // Bluetooth and AirPlay work anyway with 'playback'.
      AudioManager.setSystemOptions({ ios: { category: 'playback', mode: 'default', options: [] } });
    }
    const c = new AudioContext();
    const bass = c.createBiquadFilter();
    bass.type = 'lowshelf';
    bass.frequency.value = 120;
    const tone = c.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = 0.5;
    const dry = c.createGain();
    const wet = c.createGain();
    const pre = c.createDelay(0.2);
    pre.delayTime.value = 0.025;
    const conv = c.createConvolver();
    // No DynamicsCompressor in react-native-audio-api: a soft-clip curve keeps
    // the boosted bass + reverb from clipping harshly.
    const limiter = c.createWaveShaper();
    limiter.curve = softClipCurve();
    const out = c.createGain();
    bass.connect(tone);
    tone.connect(dry);
    tone.connect(pre);
    pre.connect(conv);
    conv.connect(wet);
    dry.connect(limiter);
    wet.connect(limiter);
    limiter.connect(out);
    out.connect(c.destination);
    this.ctx = c;
    this.n = { bass, tone, dry, wet, pre, conv, limiter, out };
    this.applyFx(true);
    return c;
  }

  /** Show 'chargement…' (and the song's name) while the PC is still fetching it. */
  showLoading(track: Track) {
    ++this.loadToken; // an older load() finishing now must not take over
    this.stopSource();
    this.playing = false;
    this.buffer = null;
    this.track = track;
    this.loading = true;
    this.emit();
  }

  clearLoading() {
    if (!this.loading) return;
    this.loading = false;
    this.emit();
  }

  /** Resolves true when this track is ready, false if a newer load() replaced it. */
  async load(track: Track): Promise<boolean> {
    const c = this.ensureContext();
    const token = ++this.loadToken;
    this.stopSource();
    this.playing = false;
    this.offset = 0;
    this.track = track;
    this.buffer = null;
    this.loading = true;
    this.emit();
    try {
      const buf = await c.decodeAudioData(track.uri);
      if (token !== this.loadToken) return false;
      this.buffer = buf;
      return true;
    } finally {
      if (token === this.loadToken) {
        this.loading = false;
        this.emit();
      }
    }
  }

  async play() {
    if (!this.buffer || !this.ctx) return;
    if (this.playing) return;
    await this.resumeContext();
    if (this.offset >= this.duration - 0.05) this.offset = 0;
    this.startSource(this.offset);
    this.playing = true;
    this.updateNotification();
    this.emit();
  }

  /** Resume the audio context; on iOS retry once after re-activating the audio session. */
  private async resumeContext() {
    const c = this.ctx!;
    try {
      await c.resume();
    } catch (e) {
      if (Platform.OS !== 'ios') throw e;
      await AudioManager.setAudioSessionActivity(true);
      await c.resume();
    }
  }

  pause() {
    if (!this.playing) return;
    this.offset = this.position;
    this.stopSource();
    this.playing = false;
    this.updateNotification();
    this.emit();
  }

  toggle() {
    return this.playing ? this.pause() : this.play();
  }

  seek(seconds: number) {
    const t = Math.max(0, Math.min(seconds, this.duration));
    if (this.playing) {
      this.stopSource();
      this.startSource(t);
    } else {
      this.offset = t;
    }
    this.updateNotification();
    this.emit();
  }

  setFx(patch: Partial<FxParams>) {
    const prev = this.fx;
    const pos = this.position; // read before speed changes
    this.fx = { ...prev, ...patch };
    if (this.playing && this.ctx) {
      // Re-anchor the clock so the position stays right after a speed change.
      this.offset = pos;
      this.startedAt = this.ctx.currentTime;
    }
    // pitchCorrection is fixed when a source node is created, so switching
    // between turntable and time-stretch mode restarts the source in place.
    if (this.playing && !this.correctionFailed && needsCorrection(this.fx) !== this.sourceCorrected) {
      this.stopSource();
      this.startSource(pos);
    }
    this.applyFx(false);
    this.emit();
  }

  private startSource(at: number) {
    const c = this.ctx!;
    let corrected = needsCorrection(this.fx);
    let src;
    try {
      src = c.createBufferSource({ pitchCorrection: corrected });
    } catch (e) {
      // Never let the music stop: fall back to a plain source if time-stretch is unavailable.
      console.warn('pitchCorrection', e);
      corrected = false;
      this.correctionFailed = true;
      src = c.createBufferSource();
    }
    src.buffer = this.buffer;
    const gate = c.createGain();
    src.connect(gate);
    gate.connect(this.n.bass);
    this.gate = gate;
    this.source = src;
    this.sourceCorrected = corrected;
    this.applySourceRate(true);
    src.onended = () => {
      // Fires on stop() too; only treat it as "song finished" for the live source.
      if (this.source !== src) return;
      this.source = null;
      this.playing = false;
      this.offset = this.duration;
      this.updateNotification();
      this.emit();
      this.onEnded?.();
    };
    this.offset = at;
    this.startedAt = c.currentTime;
    src.start(0, at);
  }

  private stopSource() {
    const src = this.source;
    const gate = this.gate;
    this.source = null;
    this.gate = null;
    if (gate) {
      gate.gain.value = 0;
      gate.disconnect();
    }
    if (src) {
      try {
        src.stop();
      } catch {}
      try {
        src.disconnect();
      } catch {}
    }
  }

  private applySourceRate(force: boolean) {
    const src = this.source;
    if (!src || !this.ctx) return;
    const { speed, pitch, keepVoice } = this.fx;
    // Turntable mode (classic slowed): the voice follows the speed, detune unused.
    // Time-stretch mode: playbackRate = tempo and detune = pitch, independently.
    // Without "keep voice" the pitch still follows the speed, plus the Tonalité shift.
    const rate = speed;
    // The time-stretch engine accepts ±12 semitones.
    const detune = this.sourceCorrected ? Math.max(-1200, Math.min(1200, (keepVoice ? 0 : 1200 * Math.log2(speed)) + pitch * 100)) : 0;
    // Only touch the source when tempo/pitch really change: reverb, bass… sliders also land here,
    // and flooding the time-stretch engine with automation made it glitch.
    if (!force && rate === this.appliedRate && detune === this.appliedDetune) return;
    this.appliedRate = rate;
    this.appliedDetune = detune;
    // Time-stretched sources take plain values (their smoothing is built in).
    const hard = force || this.sourceCorrected;
    setParam(this.ctx, src.playbackRate, rate, hard);
    setParam(this.ctx, src.detune, detune, hard);
  }

  private applyFx(force: boolean) {
    const c = this.ctx;
    if (!c) return;
    const { bass, tone, mix, room } = this.fx;
    setParam(c, this.n.bass.gain, bass, force);
    setParam(c, this.n.tone.frequency, 20000 * Math.pow(1200 / 20000, tone), force);
    setParam(c, this.n.dry.gain, Math.cos((mix * Math.PI) / 2), force);
    setParam(c, this.n.wet.gain, Math.sin((mix * Math.PI) / 2) * 1.4, force);
    setParam(c, this.n.out.gain, 0.95, force);
    if (room !== this.roomLoaded) {
      this.n.conv.buffer = this.getIR(room);
      this.roomLoaded = room;
    }
    this.applySourceRate(force);
  }

  private getIR(seconds: number) {
    const c = this.ctx!;
    const key = `${c.sampleRate}_${seconds}`;
    let ir = this.irCache.get(key);
    if (!ir) {
      ir = makeIR(c, seconds);
      this.irCache.set(key, ir);
    }
    return ir;
  }

  // ---------- Lock screen / Control Center ----------
  private async updateNotification() {
    if (Platform.OS === 'web' || !this.track) return;
    try {
      if (!this.notifReady) {
        this.notifReady = true;
        PlaybackNotificationManager.addEventListener('playbackNotificationPlay', () => this.play());
        PlaybackNotificationManager.addEventListener('playbackNotificationPause', () => this.pause());
        PlaybackNotificationManager.addEventListener('playbackNotificationSeekTo', (e) => this.seek(e.value));
        PlaybackNotificationManager.addEventListener('playbackNotificationSkipForward', (e) => this.seek(this.position + e.value));
        PlaybackNotificationManager.addEventListener('playbackNotificationNextTrack', () => this.onNext?.());
        PlaybackNotificationManager.addEventListener('playbackNotificationPreviousTrack', () => this.onPrevious?.());
        await PlaybackNotificationManager.enableControl('seekTo', true);
        await PlaybackNotificationManager.enableControl('nextTrack', true);
        await PlaybackNotificationManager.enableControl('previousTrack', true);
      }
      await PlaybackNotificationManager.show({
        title: this.track.title,
        artist: this.track.artist ?? 'MariRiRi',
        album: this.track.album,
        artwork: this.track.artwork,
        duration: this.duration,
        elapsedTime: this.position,
        speed: this.playing ? this.fx.speed : 0,
        state: this.playing ? 'playing' : 'paused',
      });
    } catch (e) {
      console.warn('notification', e);
    }
  }
}

// Time-stretch is only needed when tempo and pitch must move separately.
function needsCorrection(fx: FxParams) {
  return fx.keepVoice || fx.pitch !== 0;
}

function setParam(c: AudioContext, p: { value: number; setTargetAtTime: (v: number, t: number, k: number) => unknown }, v: number, force: boolean) {
  if (force) p.value = v;
  else p.setTargetAtTime(v, c.currentTime, 0.05);
}

// Algorithmic stereo reverb impulse, same as desktop SlowVerb.
function makeIR(c: AudioContext, seconds: number) {
  const rate = c.sampleRate;
  const len = Math.floor(rate * seconds);
  const ir = c.createBuffer(2, len, rate);
  const chans: Float32Array<ArrayBuffer>[] = [];
  let e = 0;
  for (let ch = 0; ch < 2; ch++) {
    const d = new Float32Array(len);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.pow(1 - t, 2.2) * (i < rate * 0.01 ? i / (rate * 0.01) : 1);
      const k = 0.15 + 0.6 * t; // darker tail over time
      lp += (Math.random() * 2 - 1 - lp) * (1 - k);
      d[i] = lp * env;
      e += d[i] * d[i];
    }
    chans.push(d);
  }
  const g = (1 / Math.sqrt(e / 2)) * 0.6;
  chans.forEach((d, ch) => {
    for (let i = 0; i < len; i++) d[i] *= g;
    ir.copyToChannel(d, ch);
  });
  return ir;
}

function softClipCurve() {
  const n = 2048;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    // linear up to ~0.8, then smoothly saturates towards 1
    curve[i] = Math.abs(x) < 0.8 ? x : Math.sign(x) * (0.8 + 0.2 * Math.tanh((Math.abs(x) - 0.8) / 0.2));
  }
  return curve;
}

export const engine = new SlowVerbEngine();

// Dev-only (web): window.postMessage({ svTest: url }) loads + plays a file so
// the engine can be exercised without the file picker.
if (__DEV__ && Platform.OS === 'web' && typeof window !== 'undefined') {
  (window as any).__slowverb = engine;
  window.addEventListener('message', async (ev: MessageEvent) => {
    if (!ev.data?.svTest) return;
    try {
      await engine.load({ uri: ev.data.svTest, title: 'Test' });
      await engine.play();
    } catch (err) {
      console.error('svTest', err);
    }
  });
}
