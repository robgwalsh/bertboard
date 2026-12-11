import { SAMPLE_PLAYER, type SamplePlayerOptions } from "./protocol";
import type { AudioOutput } from "./output";
import { TARGET_LATENCY_SECONDS } from "./rate-control";
import samplePlayerUrl from "./worklet/sample-player.ts?worker&url";

const PLAYER_OPTIONS: SamplePlayerOptions = {
  startSeconds: TARGET_LATENCY_SECONDS,
  capacitySeconds: 0.5,
};

/** How quickly volume changes take effect, in seconds: fast, but without a click. */
const VOLUME_RAMP_SECONDS = 0.02;

/**
 * Opens the sound card through the Web Audio API: the sample player on the
 * audio thread, then a gain node for the volume.
 */
export async function openWebAudio(): Promise<AudioOutput> {
  const context = new AudioContext({ latencyHint: "interactive" });
  await context.audioWorklet.addModule(samplePlayerUrl);
  const player = new AudioWorkletNode(context, SAMPLE_PLAYER, {
    numberOfInputs: 0,
    outputChannelCount: [1],
    processorOptions: PLAYER_OPTIONS,
  });
  const gain = new GainNode(context);
  player.connect(gain).connect(context.destination);
  return new WebAudioOutput(context, player, gain);
}

class WebAudioOutput implements AudioOutput {
  readonly #context: AudioContext;
  readonly #player: AudioWorkletNode;
  readonly #gain: GainNode;
  #queuedSamples = 0;

  constructor(context: AudioContext, player: AudioWorkletNode, gain: GainNode) {
    this.#context = context;
    this.#player = player;
    this.#gain = gain;
    player.port.onmessage = (event: MessageEvent<number>) => {
      this.#queuedSamples = event.data;
    };
  }

  get sampleRate(): number {
    return this.#context.sampleRate;
  }

  get queuedSeconds(): number {
    return this.#queuedSamples / this.#context.sampleRate;
  }

  play(samples: Float32Array<ArrayBuffer>): void {
    this.#player.port.postMessage(samples, [samples.buffer]);
  }

  setVolume(volume: number): void {
    this.#gain.gain.setTargetAtTime(volume, this.#context.currentTime, VOLUME_RAMP_SECONDS);
  }

  resume(): void {
    void this.#context.resume();
  }

  close(): void {
    void this.#context.close();
  }
}
