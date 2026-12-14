// Same presets and ranges as the desktop SlowVerb app.
export type FxParams = {
  speed: number; // 0.5 – 1.5
  pitch: number; // semitones, -12 – 12
  mix: number; // reverb amount, 0 – 1
  room: number; // reverb tail in seconds, 0.5 – 8
  bass: number; // low-shelf boost in dB, 0 – 12
  tone: number; // softness (low-pass), 0 – 1
  keepVoice: boolean; // change speed without changing pitch
};

export const DEFAULT_FX: FxParams = {
  speed: 1,
  pitch: 0,
  mix: 0,
  room: 2,
  bass: 0,
  tone: 0,
  keepVoice: false,
};

export type Preset = { name: string; sub: string; fx: Partial<FxParams> };

export const PRESETS: Preset[] = [
  { name: 'Original', sub: 'sans effet', fx: { speed: 1.0, mix: 0, room: 2, bass: 0, tone: 0 } },
  { name: 'Slowed + Reverb', sub: 'le classique', fx: { speed: 0.85, mix: 0.35, room: 3.5, bass: 3, tone: 0.25 } },
  { name: 'Ultra Slowed', sub: 'très lent, très spacieux', fx: { speed: 0.7, mix: 0.5, room: 6, bass: 5, tone: 0.4 } },
  { name: 'Sped Up', sub: 'accéléré', fx: { speed: 1.25, mix: 0, room: 2, bass: 0, tone: 0 } },
  { name: 'Nightcore', sub: 'rapide + aigu', fx: { speed: 1.35, mix: 0.1, room: 1.5, bass: 2, tone: 0 } },
  { name: 'Dreamy', sub: 'atmosphérique', fx: { speed: 0.92, mix: 0.6, room: 7, bass: 2, tone: 0.5 } },
];
