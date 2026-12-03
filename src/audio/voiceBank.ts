// Drop-in officer / grunt bark bank (`public/audio/barks/<id>.wav`) with procedural synth fallback.
// Replace any WAV in `public/audio/barks/` with your own recorded voice clip — zero code changes required.
export type BarkId = "feu" | "en_avant" | "chargez" | "hold_the_line" | "marshal_is_down";

export const BARK_FILES: Record<BarkId, string> = {
  feu: "audio/barks/feu.wav",
  en_avant: "audio/barks/en_avant.wav",
  chargez: "audio/barks/chargez.wav",
  hold_the_line: "audio/barks/hold_the_line.wav",
  marshal_is_down: "audio/barks/marshal_is_down.wav",
};

/** Procedural fallback cadence specs (Hz pairs + duration) if WAV is still loading or absent. */
const FALLBACK_TONES: Record<BarkId, readonly [number, number, number]> = {
  feu: [520, 390, 0.18],
  en_avant: [380, 510, 0.28],
  chargez: [440, 660, 0.34],
  hold_the_line: [320, 320, 0.32],
  marshal_is_down: [310, 195, 0.45],
};

export class VoiceBank {
  private readonly buffers = new Map<BarkId, AudioBuffer>();
  private loading = false;
  private readonly baseUrl: string;

  constructor(baseUrl = "/") {
    this.baseUrl = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  }

  hasLoaded(id: BarkId): boolean {
    return this.buffers.has(id);
  }

  /** Pre-fetch and decode all drop-in barks from `public/audio/barks/`. Silent fallback on miss. */
  async preload(ctx: AudioContext): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    const ids = Object.keys(BARK_FILES) as BarkId[];
    await Promise.all(
      ids.map(async (id) => {
        try {
          const resp = await fetch(`${this.baseUrl}${BARK_FILES[id]}`);
          if (!resp.ok) return;
          const arr = await resp.arrayBuffer();
          const buf = await ctx.decodeAudioData(arr);
          this.buffers.set(id, buf);
        } catch {
          // Graceful fallback to procedural synth bark
        }
      }),
    );
  }

  /** Play a bark onto the provided destination GainNode (typically the un-stealable MARSHAL_CUE bus). */
  play(ctx: AudioContext, dest: AudioNode, id: BarkId, volume = 0.85, pitchJitter = 1.0): void {
    const now = ctx.currentTime;
    const buf = this.buffers.get(id);
    if (buf) {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buf;
      src.playbackRate.value = pitchJitter;
      gain.gain.value = volume;
      src.connect(gain);
      gain.connect(dest);
      src.start(now);
      src.onended = (): void => {
        gain.disconnect();
        src.disconnect();
      };
      return;
    }

    // Procedural horn/bark fallback
    const [f0, f1, dur] = FALLBACK_TONES[id];
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(f0 * pitchJitter, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, f1 * pitchJitter), now + dur);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume * 0.22, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + dur + 0.02);
    osc.onended = (): void => {
      gain.disconnect();
      osc.disconnect();
    };
  }
}
