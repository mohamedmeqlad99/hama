// Generated ambient sound for Focus Mode (Web Audio, no audio files).
export type AmbientKind = "off" | "rain" | "wind" | "fire";

function noiseBuffer(context: AudioContext, kind: "pink" | "brown") {
  const length = context.sampleRate * 4;
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, last = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    if (kind === "pink") {
      b0 = 0.99765 * b0 + white * 0.099046; b1 = 0.963 * b1 + white * 0.2965164; b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.11;
    } else {
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    }
  }
  return buffer;
}

export class AmbientPlayer {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private nodes: AudioNode[] = [];
  private timers: ReturnType<typeof setInterval>[] = [];
  private kind: AmbientKind = "off";

  play(kind: AmbientKind, volume: number) {
    if (kind === this.kind) { this.setVolume(volume); return; }
    this.stopSources();
    this.kind = kind;
    if (kind === "off") return;
    try {
      this.context ??= new AudioContext();
      void this.context.resume();
      const ctx = this.context;
      this.master = ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(ctx.destination);
      const source = ctx.createBufferSource();
      source.buffer = noiseBuffer(ctx, kind === "rain" ? "pink" : "brown");
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      if (kind === "rain") { filter.type = "highpass"; filter.frequency.value = 400; }
      else if (kind === "wind") {
        filter.type = "bandpass"; filter.frequency.value = 500; filter.Q.value = 0.7;
        // Slow gusts.
        this.timers.push(setInterval(() => filter.frequency.setTargetAtTime(250 + Math.random() * 600, ctx.currentTime, 1.5), 2500));
      } else { filter.type = "lowpass"; filter.frequency.value = 900; }
      source.connect(filter).connect(this.master);
      source.start();
      this.nodes.push(source, filter);
      if (kind === "fire") {
        // Occasional crackles, from one short pre-generated burst.
        const burst = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.06), ctx.sampleRate);
        burst.getChannelData(0).forEach((_, i, data) => { data[i] = (Math.random() * 2 - 1) * 0.5; });
        this.timers.push(setInterval(() => {
          if (Math.random() > 0.55 || !this.master) return;
          const crackle = ctx.createBufferSource();
          crackle.buffer = burst;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.6, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
          crackle.connect(g).connect(this.master); crackle.start(); crackle.stop(ctx.currentTime + 0.06);
        }, 180));
      }
      this.setVolume(volume);
    } catch { this.kind = "off"; }
  }

  setVolume(volume: number) {
    if (this.master && this.context) this.master.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)) * 0.5, this.context.currentTime, 0.4);
  }

  private stopSources() {
    this.timers.forEach(clearInterval); this.timers = [];
    this.nodes.forEach(node => { try { (node as AudioBufferSourceNode).stop?.(); } catch {} try { node.disconnect(); } catch {} });
    this.nodes = [];
    try { this.master?.disconnect(); } catch {}
    this.master = null;
  }

  stop() { this.stopSources(); this.kind = "off"; }
  dispose() { this.stop(); void this.context?.close(); this.context = null; }
}
