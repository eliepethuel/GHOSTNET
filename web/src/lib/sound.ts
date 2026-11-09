import { useSyncExternalStore } from 'react';

import { store } from './storage';

/**
 * Habillage sonore de GHOSTNET, entièrement synthétisé avec Web Audio (aucun fichier audio) :
 * - une ambiance musicale générative (nappe en ré mineur, notes isolées avec écho),
 * - des effets « dossier noir » : machine à écrire, tampon, télex, sonar, alarme…
 * Les navigateurs n'autorisent le son qu'après un geste de l'utilisateur : unlock() est appelé
 * au premier toucher, et rien n'est joué tant que le contexte audio n'est pas actif.
 */

export type Sfx =
  | 'tap'
  | 'key'
  | 'send'
  | 'receive'
  | 'dm'
  | 'stamp'
  | 'decrypt'
  | 'scan'
  | 'radar'
  | 'ping'
  | 'alarm'
  | 'denied'
  | 'fail'
  | 'unmask'
  | 'coin'
  | 'shield'
  | 'trap'
  | 'telex'
  | 'deal'
  | 'burn'
  | 'whoosh'
  | 'access'
  | 'reveal';

export interface SoundPrefs {
  enabled: boolean; // interrupteur général
  music: boolean;
  sfx: boolean;
  volume: number; // 0..1
}

interface FilterSpec {
  type: BiquadFilterType;
  freq: number;
  to?: number;
  q?: number;
}

const BAR = 8; // secondes par accord
// Progression i – VI – iv – V en ré mineur, voix serrées dans le grave.
const CHORDS = [
  [146.83, 174.61, 220.0], // Rém
  [116.54, 146.83, 174.61], // Si♭
  [98.0, 116.54, 146.83], // Solm
  [110.0, 138.59, 164.81], // La
];
const MELODY = [587.33, 659.25, 698.46, 783.99, 880.0, 932.33, 1046.5, 1174.66];
/** Délai (ms) pendant lequel un même son n'est pas rejoué. */
const DEDUPE: Partial<Record<Sfx, number>> = {
  coin: 400,
  stamp: 250,
  unmask: 700,
  fail: 700,
  reveal: 1500,
  access: 800,
  telex: 700,
  alarm: 600,
  denied: 300,
  decrypt: 150,
  receive: 120,
  dm: 120,
};

const readPrefs = (): SoundPrefs => ({
  enabled: store.get('sound.enabled') !== '0',
  music: store.get('sound.music') !== '0',
  sfx: store.get('sound.sfx') !== '0',
  volume: Math.min(1, Math.max(0, Number(store.get('sound.volume') ?? 0.7))),
});

class SoundEngine {
  prefs: SoundPrefs = readPrefs();
  private version = 0;
  private listeners = new Set<() => void>();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private reverb: GainNode | null = null;
  private echo: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private ambientTimer: ReturnType<typeof setInterval> | undefined;
  private nextBar = 0;
  private bar = 0;
  private lastKey = 0;

  // ------------------------------------------------------------ préférences ---
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  getVersion = () => this.version;

  private changed() {
    this.version++;
    for (const l of this.listeners) l();
  }

  /** La question « avec ou sans le son » a-t-elle déjà été posée ? */
  get asked(): boolean {
    return store.get('sound.asked') === '1';
  }

  setPrefs(patch: Partial<SoundPrefs>) {
    this.prefs = { ...this.prefs, ...patch };
    store.set('sound.enabled', this.prefs.enabled ? '1' : '0');
    store.set('sound.music', this.prefs.music ? '1' : '0');
    store.set('sound.sfx', this.prefs.sfx ? '1' : '0');
    store.set('sound.volume', String(this.prefs.volume));
    this.applyLevels();
    if (this.prefs.enabled && this.prefs.music) this.startAmbient();
    else this.stopAmbient();
    this.changed();
  }

  /** Réponse à la porte d'entrée « avec / sans le son ». */
  choose(withSound: boolean) {
    store.set('sound.asked', '1');
    this.setPrefs({ enabled: withSound });
    if (withSound) this.unlock();
  }

  // ------------------------------------------------------------- moteur ---
  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    const ctx = new Ctor();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 4;
    comp.connect(ctx.destination);
    const master = ctx.createGain();
    master.connect(comp);
    const musicBus = ctx.createGain();
    musicBus.connect(master);
    const sfxBus = ctx.createGain();
    sfxBus.connect(master);

    // Réverbération : réponse impulsionnelle de bruit qui décroît sur 2,4 s.
    const len = Math.floor(ctx.sampleRate * 2.4);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    const conv = ctx.createConvolver();
    conv.buffer = ir;
    const reverb = ctx.createGain();
    reverb.gain.value = 0.55;
    reverb.connect(conv);
    conv.connect(master);

    // Écho pour les notes de l'ambiance.
    const echo = ctx.createGain();
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.375;
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2200;
    echo.connect(delay);
    delay.connect(tone);
    tone.connect(fb);
    fb.connect(delay);
    tone.connect(musicBus);

    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    Object.assign(this, { ctx, master, musicBus, sfxBus, reverb, echo, noiseBuf: noise });
    this.applyLevels();
    return ctx;
  }

  private applyLevels() {
    if (!this.ctx || !this.master || !this.musicBus || !this.sfxBus) return;
    const t = this.ctx.currentTime;
    const p = this.prefs;
    this.master.gain.setTargetAtTime(p.enabled ? p.volume : 0, t, 0.05);
    this.musicBus.gain.setTargetAtTime(p.music ? 0.55 : 0, t, 0.6);
    this.sfxBus.gain.setTargetAtTime(p.sfx ? 1 : 0, t, 0.05);
  }

  /** À appeler dans un geste de l'utilisateur (toucher, touche clavier). */
  unlock() {
    if (!this.prefs.enabled) return;
    const ctx = this.ensure();
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume().then(() => this.prefs.music && this.startAmbient());
    else if (this.prefs.music) this.startAmbient();
  }

  /** Coupe tout quand l'app passe en arrière-plan, reprend au retour. */
  setBackground(hidden: boolean) {
    if (!this.ctx) return;
    if (hidden) void this.ctx.suspend();
    else if (this.prefs.enabled) void this.ctx.resume();
  }

  private running(): AudioContext | null {
    return this.ctx && this.ctx.state === 'running' && this.prefs.enabled ? this.ctx : null;
  }

  // ------------------------------------------------------------ briques ---
  private tone(o: {
    type?: OscillatorType;
    freq: number;
    to?: number;
    at?: number;
    dur: number;
    gain: number;
    attack?: number;
    filter?: FilterSpec;
    wet?: number;
    bus?: AudioNode | null;
    detune?: number;
  }) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + (o.at ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.freq, t);
    if (o.detune) osc.detune.value = o.detune;
    if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.to), t + o.dur);
    const g = ctx.createGain();
    const a = o.attack ?? 0.004;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    let node: AudioNode = osc;
    if (o.filter) node = this.filtered(node, o.filter, t, o.dur);
    node.connect(g);
    g.connect(o.bus ?? this.sfxBus!);
    if (o.wet && this.reverb) {
      const w = ctx.createGain();
      w.gain.value = o.wet;
      g.connect(w);
      w.connect(this.reverb);
    }
    osc.start(t);
    osc.stop(t + o.dur + 0.05);
  }

  private noise(o: { at?: number; dur: number; gain: number; filter?: FilterSpec; wet?: number; attack?: number }) {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuf) return;
    const t = ctx.currentTime + (o.at ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain, t + (o.attack ?? 0.002));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    let node: AudioNode = src;
    if (o.filter) node = this.filtered(node, o.filter, t, o.dur);
    node.connect(g);
    g.connect(this.sfxBus!);
    if (o.wet && this.reverb) {
      const w = ctx.createGain();
      w.gain.value = o.wet;
      g.connect(w);
      w.connect(this.reverb);
    }
    src.start(t, Math.random() * 0.5);
    src.stop(t + o.dur + 0.05);
  }

  private filtered(input: AudioNode, f: FilterSpec, t: number, dur: number): AudioNode {
    const ctx = this.ctx!;
    const bq = ctx.createBiquadFilter();
    bq.type = f.type;
    bq.frequency.setValueAtTime(f.freq, t);
    if (f.to) bq.frequency.exponentialRampToValueAtTime(f.to, t + dur);
    if (f.q) bq.Q.value = f.q;
    input.connect(bq);
    return bq;
  }

  // ------------------------------------------------------------- effets ---
  private lastPlayed = new Map<Sfx, number>();

  play(name: Sfx) {
    if (!this.prefs.sfx || !this.running()) return;
    // Une même action peut arriver deux fois (mon clic, puis la dépêche du serveur) : un seul son.
    const now = performance.now();
    const quiet = DEDUPE[name];
    if (quiet && now - (this.lastPlayed.get(name) ?? -1e9) < quiet) return;
    this.lastPlayed.set(name, now);
    const r = (a: number, b: number) => a + Math.random() * (b - a);
    switch (name) {
      case 'tap': // déclic de papier / interrupteur
        this.noise({ dur: 0.025, gain: 0.07, filter: { type: 'bandpass', freq: 2400, q: 2 } });
        this.tone({ freq: 1300, dur: 0.03, gain: 0.025, type: 'triangle' });
        break;
      case 'key': {
        // frappe de machine à écrire, limitée pour ne pas saturer
        const now = performance.now();
        if (now - this.lastKey < 28) return;
        this.lastKey = now;
        this.noise({ dur: 0.03, gain: 0.08, filter: { type: 'bandpass', freq: r(2800, 4200), q: 6 } });
        this.tone({ freq: r(140, 180), dur: 0.035, gain: 0.05 });
        break;
      }
      case 'send': // souffle qui part + bip de confirmation
        this.noise({ dur: 0.28, gain: 0.09, attack: 0.05, filter: { type: 'bandpass', freq: 500, to: 3800, q: 1.5 } });
        this.tone({ freq: 880, to: 1320, at: 0.18, dur: 0.16, gain: 0.07, type: 'triangle', wet: 0.3 });
        break;
      case 'receive': // transmission entrante
        this.tone({ freq: 880, dur: 0.35, gain: 0.07, type: 'triangle', wet: 0.4 });
        this.tone({ freq: 1174.66, at: 0.09, dur: 0.45, gain: 0.06, type: 'triangle', wet: 0.4 });
        break;
      case 'dm': // ligne privée : trois notes montantes
        [587.33, 698.46, 880].forEach((f, i) => this.tone({ freq: f, at: i * 0.08, dur: 0.4, gain: 0.08, type: 'triangle', wet: 0.45 }));
        break;
      case 'stamp': // coup de tampon
        this.tone({ freq: 95, to: 42, dur: 0.22, gain: 0.45 });
        this.noise({ dur: 0.07, gain: 0.3, filter: { type: 'lowpass', freq: 900 } });
        this.noise({ at: 0.01, dur: 0.12, gain: 0.05, filter: { type: 'highpass', freq: 3000 }, wet: 0.3 });
        break;
      case 'decrypt': // bruit de données qui se résout
        for (let i = 0; i < 9; i++) this.tone({ freq: r(900, 3200), at: i * 0.035, dur: 0.03, gain: 0.025, type: 'square' });
        this.tone({ freq: 1567.98, at: 0.34, dur: 0.25, gain: 0.05, type: 'sine', wet: 0.4 });
        break;
      case 'scan': // balayage montant
        this.tone({ freq: 180, to: 2200, dur: 0.55, gain: 0.06, type: 'sawtooth', filter: { type: 'bandpass', freq: 400, to: 3000, q: 4 } });
        for (let i = 0; i < 5; i++) this.tone({ freq: r(1500, 2600), at: 0.1 + i * 0.08, dur: 0.03, gain: 0.025, type: 'square' });
        break;
      case 'radar': // TRACE : impulsion de sonar et écho
        this.tone({ freq: 1046.5, dur: 0.9, gain: 0.1, wet: 0.8 });
        this.tone({ freq: 1046.5, at: 0.45, dur: 0.6, gain: 0.03, wet: 0.8 });
        break;
      case 'ping':
        this.tone({ freq: 1567.98, dur: 0.5, gain: 0.08, wet: 0.7 });
        break;
      case 'alarm': // quelqu'un te vise
        [0, 0.22, 0.44].forEach((at) => {
          this.tone({ freq: 660, at, dur: 0.11, gain: 0.07, type: 'square', filter: { type: 'lowpass', freq: 1800 } });
          this.tone({ freq: 440, at: at + 0.11, dur: 0.11, gain: 0.07, type: 'square', filter: { type: 'lowpass', freq: 1800 } });
        });
        break;
      case 'denied':
        this.tone({ freq: 220, dur: 0.12, gain: 0.08, type: 'square', filter: { type: 'lowpass', freq: 900 } });
        this.tone({ freq: 165, at: 0.1, dur: 0.18, gain: 0.08, type: 'square', filter: { type: 'lowpass', freq: 900 } });
        break;
      case 'fail': // fausse piste : descente grave
        this.tone({ freq: 300, to: 90, dur: 0.6, gain: 0.12, type: 'sawtooth', filter: { type: 'lowpass', freq: 700 } });
        this.tone({ freq: 70, at: 0.05, dur: 0.4, gain: 0.25 });
        break;
      case 'unmask': // victoire : arpège en ré
        [587.33, 698.46, 880, 1174.66].forEach((f, i) => this.tone({ freq: f, at: 0.12 + i * 0.07, dur: 0.6, gain: 0.08, type: 'triangle', wet: 0.5 }));
        this.noise({ at: 0.4, dur: 0.6, gain: 0.03, filter: { type: 'highpass', freq: 6000 }, wet: 0.6 });
        break;
      case 'coin': // pièces qui tintent
        [0, 0.07].forEach((at) => {
          this.tone({ freq: 2637, at, dur: 0.25, gain: 0.06, wet: 0.3 });
          this.tone({ freq: 3520, at: at + 0.005, dur: 0.18, gain: 0.04, wet: 0.3 });
        });
        break;
      case 'shield': // pare-feu qui monte
        this.noise({ dur: 0.6, gain: 0.06, attack: 0.3, filter: { type: 'lowpass', freq: 300, to: 2500 } });
        this.tone({ freq: 220, dur: 0.7, gain: 0.06, type: 'triangle', attack: 0.2, wet: 0.4 });
        this.tone({ freq: 329.63, dur: 0.7, gain: 0.05, type: 'triangle', attack: 0.25, wet: 0.4 });
        break;
      case 'trap': // honeypot qui se referme
        this.tone({ freq: 120, to: 60, dur: 0.25, gain: 0.25 });
        this.noise({ at: 0.18, dur: 0.04, gain: 0.15, filter: { type: 'bandpass', freq: 2500, q: 3 } });
        break;
      case 'telex': // télex qui crépite, puis la clochette
        for (let i = 0; i < 9; i++) this.noise({ at: i * 0.045, dur: 0.025, gain: 0.07, filter: { type: 'bandpass', freq: r(2500, 4000), q: 5 } });
        this.tone({ freq: 2093, at: 0.45, dur: 0.7, gain: 0.07, wet: 0.5 });
        break;
      case 'deal': // une carte qui tombe sur la table
        this.noise({ dur: 0.06, gain: 0.08, filter: { type: 'highpass', freq: 1800 } });
        this.tone({ freq: r(180, 240), dur: 0.05, gain: 0.05 });
        break;
      case 'burn': // carte grillée
        this.noise({ dur: 0.32, gain: 0.07, filter: { type: 'lowpass', freq: 4000, to: 300 } });
        break;
      case 'whoosh':
        this.noise({ dur: 0.5, gain: 0.08, attack: 0.2, filter: { type: 'bandpass', freq: 3000, to: 300, q: 1 } });
        break;
      case 'access': // accès accordé
        [293.66, 440, 587.33].forEach((f, i) => this.tone({ freq: f, at: i * 0.05, dur: 1.1, gain: 0.06, type: 'triangle', attack: 0.08, wet: 0.6 }));
        break;
      case 'reveal': // révélation finale : coup sourd et scintillement
        this.tone({ freq: 55, dur: 1.6, gain: 0.35, wet: 0.5 });
        this.noise({ dur: 1.2, gain: 0.05, attack: 0.4, filter: { type: 'highpass', freq: 5000 }, wet: 0.8 });
        [1174.66, 1396.91, 1760].forEach((f, i) => this.tone({ freq: f, at: 0.4 + i * 0.12, dur: 1, gain: 0.04, wet: 0.8 }));
        break;
    }
  }

  // ----------------------------------------------------------- ambiance ---
  startAmbient() {
    const ctx = this.running();
    if (!ctx || this.ambientTimer || !this.prefs.music) return;
    this.nextBar = ctx.currentTime + 0.2;
    this.ambientTimer = setInterval(() => this.scheduleAmbient(), 500);
    this.scheduleAmbient();
  }

  stopAmbient() {
    clearInterval(this.ambientTimer);
    this.ambientTimer = undefined;
  }

  private scheduleAmbient() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    while (this.nextBar < ctx.currentTime + 2) {
      this.scheduleBar(this.nextBar, this.bar++);
      this.nextBar += BAR;
    }
  }

  private scheduleBar(t: number, index: number) {
    const ctx = this.ctx!;
    const chord = CHORDS[index % CHORDS.length];
    const startIn = t - ctx.currentTime;

    // Nappe : deux scies désaccordées par note, filtrées, en fondu enchaîné d'un accord à l'autre.
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(420, t);
    lp.frequency.linearRampToValueAtTime(760, t + BAR / 2);
    lp.frequency.linearRampToValueAtTime(420, t + BAR + 2);
    const pad = ctx.createGain();
    pad.gain.setValueAtTime(0.0001, t);
    pad.gain.linearRampToValueAtTime(0.05, t + 2.5);
    pad.gain.setValueAtTime(0.05, t + BAR - 0.5);
    pad.gain.linearRampToValueAtTime(0.0001, t + BAR + 2.5);
    lp.connect(pad);
    pad.connect(this.musicBus!);
    for (const f of chord) {
      for (const cents of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = cents;
        o.connect(lp);
        o.start(t);
        o.stop(t + BAR + 2.6);
      }
    }
    // Basse.
    this.tone({ freq: chord[0] / 2, at: startIn, dur: BAR + 1.5, gain: 0.07, attack: 1.5, bus: this.musicBus });

    // Quelques notes isolées, avec écho.
    const notes = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < notes; i++) {
      const at = startIn + 1 + Math.random() * (BAR - 2);
      const f = MELODY[Math.floor(Math.random() * MELODY.length)];
      this.tone({ freq: f, at, dur: 2.2, gain: 0.035, type: 'triangle', bus: this.musicBus, wet: 0.5 });
      this.tone({ freq: f, at, dur: 1.2, gain: 0.02, type: 'triangle', bus: this.echo });
    }
  }
}

export const sound = new SoundEngine();

/** Hook React : réglages du son, mis à jour en direct. */
export function useSoundPrefs(): SoundPrefs {
  useSyncExternalStore(sound.subscribe, sound.getVersion);
  return sound.prefs;
}
