export class SoundManager {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly barkAudio: HTMLAudioElement;
  private readonly baaAudios: HTMLAudioElement[];
  private lastBaaIdx = -1;

  // Seamless looping soundtrack state (Web Audio API gapless loop + HTMLAudio fallback)
  private musicBuffer: AudioBuffer | null = null;
  private musicLoading: Promise<AudioBuffer | null> | null = null;
  private musicSource: AudioBufferSourceNode | null = null;
  private musicGain: GainNode | null = null;
  private musicFallbackAudio: HTMLAudioElement | null = null;
  private musicPlaying = false;
  private readonly musicVolume = 0.42;

  public musicEnabled = true;
  public sfxEnabled = true;

  public get enabled(): boolean {
    return this.musicEnabled || this.sfxEnabled;
  }

  constructor() {
    this.barkAudio = new Audio('./bark.wav');
    this.barkAudio.preload = 'auto';
    this.barkAudio.volume = 1.0;

    this.baaAudios = ['./baa1.wav', './baa2.wav', './baa3.wav'].map((src) => {
      const a = new Audio(src);
      a.preload = 'auto';
      a.volume = 0.62;
      return a;
    });
  }

  private loadMusicBuffer(ctx: AudioContext): Promise<AudioBuffer | null> {
    if (this.musicBuffer) return Promise.resolve(this.musicBuffer);
    if (this.musicLoading) return this.musicLoading;
    this.musicLoading = fetch('./iherd-music.mp3')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((data) => ctx.decodeAudioData(data))
      .then((decoded) => {
        this.musicBuffer = decoded;
        return decoded;
      })
      .catch(() => null);
    return this.musicLoading;
  }

  private startMusicBufferNode(ctx: AudioContext, buffer: AudioBuffer): void {
    if (!this.musicEnabled || !this.musicPlaying) return;
    if (this.musicSource) return;

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = 0;
    source.loopEnd = buffer.duration;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(this.musicVolume, ctx.currentTime);

    source.connect(gain);
    gain.connect(ctx.destination);
    source.start(0);

    this.musicSource = source;
    this.musicGain = gain;
  }

  public startMusic(): void {
    if (!this.musicEnabled || this.musicPlaying) return;
    this.musicPlaying = true;
    this.unlock();

    this.withContext((ctx) => {
      void this.loadMusicBuffer(ctx).then((buffer) => {
        if (!this.musicEnabled || !this.musicPlaying) return;
        if (buffer) {
          this.startMusicBufferNode(ctx, buffer);
        } else {
          // Fallback to HTMLAudioElement if Web Audio decoding fails
          if (!this.musicFallbackAudio) {
            this.musicFallbackAudio = new Audio('./iherd-music.mp3');
            this.musicFallbackAudio.loop = true;
            this.musicFallbackAudio.volume = this.musicVolume;
          }
          void this.musicFallbackAudio.play().catch(() => {});
        }
      });
    });
  }

  public stopMusic(): void {
    this.musicPlaying = false;
    if (this.musicSource) {
      try {
        this.musicSource.stop();
        this.musicSource.disconnect();
      } catch {
        // Ignore already-stopped source
      }
      this.musicSource = null;
    }
    if (this.musicGain) {
      this.musicGain.disconnect();
      this.musicGain = null;
    }
    if (this.musicFallbackAudio) {
      this.musicFallbackAudio.pause();
      this.musicFallbackAudio.currentTime = 0;
    }
  }

  public unlock(): void {
    if (!this.enabled) return;
    // Unlock HTML5 sheep audio clips during user gesture
    for (const a of this.baaAudios) {
      if (a.paused && a.currentTime === 0) {
        const prevVol = a.volume;
        a.volume = 0;
        void a
          .play()
          .then(() => {
            a.pause();
            a.currentTime = 0;
            a.volume = prevVol;
          })
          .catch(() => {
            a.volume = prevVol;
          });
      }
    }
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (this.ctx && !this.noiseBuffer) {
      const sampleRate = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, sampleRate * 0.5, sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
    }
  }

  private withContext(fn: (ctx: AudioContext) => void): void {
    if (!this.enabled) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().then(() => fn(ctx));
    } else {
      fn(ctx);
    }
  }

  public playBark(): void {
    if (!this.sfxEnabled) return;
    this.barkAudio.currentTime = 0;
    void this.barkAudio.play().catch(() => {
      this.withContext((ctx) => {
        const t0 = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(240, t0);
        osc.frequency.exponentialRampToValueAtTime(110, t0 + 0.14);
        gain.gain.setValueAtTime(0.6, t0);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.15);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.16);
      });
    });
  }

  public playBaa(): void {
    if (!this.sfxEnabled || this.baaAudios.length === 0) return;
    let idx = Math.floor(Math.random() * this.baaAudios.length);
    if (idx === this.lastBaaIdx && this.baaAudios.length > 1) {
      idx = (idx + 1) % this.baaAudios.length;
    }
    this.lastBaaIdx = idx;
    const clip = this.baaAudios[idx];
    clip.currentTime = 0;
    clip.playbackRate = 0.94 + Math.random() * 0.12;
    void clip.play().catch(() => {});
  }

  public playPenChime(): void {
    if (!this.sfxEnabled) return;
    this.withContext((ctx) => {
      const now = ctx.currentTime;
      const notes = [523.25, 659.25];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.06);
        gain.gain.setValueAtTime(0.001, now + i * 0.06);
        gain.gain.linearRampToValueAtTime(0.14, now + i * 0.06 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.06);
        osc.stop(now + i * 0.06 + 0.3);
      });
    });
  }

  public playVictory(): void {
    if (!this.sfxEnabled) return;
    this.withContext((ctx) => {
      const now = ctx.currentTime;
      const chord = [523.25, 659.25, 783.99, 1046.5];
      chord.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + i * 0.09);
        gain.gain.setValueAtTime(0.001, now + i * 0.09);
        gain.gain.linearRampToValueAtTime(0.16, now + i * 0.09 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.55);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.09);
        osc.stop(now + i * 0.09 + 0.6);
      });
    });
  }
}
