/** Where the emulator's sound goes: the sound card, or a stand-in in tests. */
export interface AudioOutput {
  /** Samples per second it plays. */
  readonly sampleRate: number;
  /** Seconds of sound queued and not yet played, as last reported. */
  readonly queuedSeconds: number;
  /** Queues samples to play after those already queued. It may take the array over. */
  play(samples: Float32Array<ArrayBuffer>): void;
  /** Sets the volume, from 0 (silent) to 1. */
  setVolume(volume: number): void;
  /** Starts the sound. Browsers only allow this after the user has interacted with the page. */
  resume(): void;
  /** Stops the sound for good and releases the sound card. */
  close(): void;
}
