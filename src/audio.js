export class GameAudio {
  constructor() {
    this.context = null;
    this.master = null;
    this.music = new Audio('./assets/foosball-funk.wav');
    this.music.loop = true;
    this.music.preload = 'auto';
    this.music.volume = 0.25;
    this.sfxVolume = 0.72;
    this.muted = false;
    this.lastRod = 0;
  }

  unlock() {
    if (!this.context) {
      this.context = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.context.createGain();
      this.master.gain.value = this.sfxVolume;
      this.master.connect(this.context.destination);
    }
    if (this.context.state === 'suspended') this.context.resume();
  }

  startMusic() {
    this.unlock();
    if (this.muted) return;
    this.music.play().catch(() => {});
  }

  setMusicVolume(value) {
    this.music.volume = Math.max(0, Math.min(1, Number(value) || 0));
  }

  setSfxVolume(value) {
    this.sfxVolume = Math.max(0, Math.min(1, Number(value) || 0));
    if (this.master) this.master.gain.setTargetAtTime(this.sfxVolume, this.context.currentTime, 0.02);
  }

  setMuted(muted) {
    this.muted = muted;
    this.music.muted = muted;
    if (this.master && this.context) this.master.gain.setTargetAtTime(muted ? 0 : this.sfxVolume, this.context.currentTime, 0.02);
  }

  tone(frequency, duration, { type = 'triangle', gain = 0.18, endFrequency = null } = {}) {
    if (this.muted) return;
    this.unlock();
    const now = this.context.currentTime;
    const osc = this.context.createOscillator();
    const volume = this.context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, now);
    if (endFrequency) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), now + duration);
    volume.gain.setValueAtTime(gain, now);
    volume.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(volume);
    volume.connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  noise(duration, gain = 0.12, cutoff = 1200) {
    if (this.muted) return;
    this.unlock();
    const length = Math.max(1, Math.floor(this.context.sampleRate * duration));
    const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const volume = this.context.createGain();
    const now = this.context.currentTime;
    source.buffer = buffer;
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    volume.gain.setValueAtTime(gain, now);
    volume.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter);
    filter.connect(volume);
    volume.connect(this.master);
    source.start(now);
  }

  impact(kind, strength = 1) {
    if (this.muted) return;
    const level = Math.max(0.15, Math.min(1.2, strength));
    if (kind === 'wall') {
      this.tone(118 + level * 32, 0.11, { type: 'sine', gain: 0.21 * level, endFrequency: 72 });
      this.noise(0.065, 0.09 * level, 900);
    } else if (kind === 'man') {
      this.tone(260 + level * 90, 0.055, { type: 'triangle', gain: 0.18 * level, endFrequency: 150 });
      this.noise(0.035, 0.10 * level, 2100);
    } else if (kind === 'floor') {
      this.tone(180, 0.08, { type: 'sine', gain: 0.08 * level, endFrequency: 90 });
    } else if (kind === 'no-score') {
      this.tone(150, 0.11, { type: 'sine', gain: 0.10, endFrequency: 85 });
    }
  }

  rod(speed = 1) {
    const now = performance.now();
    if (now - this.lastRod < 90 || this.muted) return;
    this.lastRod = now;
    const strength = Math.min(1, Math.abs(speed) / 6);
    this.tone(680 + strength * 240, 0.065, { type: 'sawtooth', gain: 0.045 + strength * 0.025, endFrequency: 360 });
    this.noise(0.035, 0.035 + strength * 0.025, 2400);
  }

  goal() {
    if (this.muted) return;
    this.tone(523.25, 0.3, { type: 'sine', gain: 0.18 });
    setTimeout(() => this.tone(659.25, 0.36, { type: 'sine', gain: 0.15 }), 110);
    this.noise(0.14, 0.08, 1800);
  }
}
