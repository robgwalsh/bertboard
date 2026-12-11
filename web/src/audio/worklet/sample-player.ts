/**
 * The sample player: an AudioWorklet processor, run on the browser's audio
 * thread, that plays the samples the page sends it. See `../protocol.ts`.
 */
import { SAMPLE_PLAYER, type SamplePlayerOptions } from "../protocol";
import { SampleQueue } from "../sample-queue";

/** Report the queue's length once every this many blocks (of 128 samples). */
const REPORT_EVERY_BLOCKS = 8;

class SamplePlayer extends AudioWorkletProcessor {
  readonly #queue: SampleQueue;
  #blocks = 0;

  /** Takes the options the page passed as `processorOptions`. */
  constructor(options: { readonly processorOptions: SamplePlayerOptions }) {
    super();
    const { startSeconds, capacitySeconds } = options.processorOptions;
    this.#queue = new SampleQueue(
      Math.round(capacitySeconds * sampleRate),
      Math.round(startSeconds * sampleRate),
    );
    this.port.onmessage = (event: MessageEvent<Float32Array>) => {
      this.#queue.push(event.data);
    };
  }

  /** Fills the next block of output; returns true to keep the player alive. */
  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const [first, ...others] = outputs[0] ?? [];
    if (first !== undefined) {
      this.#queue.pull(first);
      for (const channel of others) {
        channel.set(first);
      }
    }
    this.#blocks = (this.#blocks + 1) % REPORT_EVERY_BLOCKS;
    if (this.#blocks === 0) {
      this.port.postMessage(this.#queue.length);
    }
    return true;
  }
}

registerProcessor(SAMPLE_PLAYER, SamplePlayer);
