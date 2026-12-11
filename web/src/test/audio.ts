import type { AudioOutput } from "../audio/output";

/** A sound card that records what it is told. */
export class FakeAudioOutput implements AudioOutput {
  readonly sampleRate = 48_000;
  queuedSeconds = 0;
  readonly played: Float32Array[] = [];
  volume = 1;
  resumed = false;
  closed = false;

  play(samples: Float32Array<ArrayBuffer>): void {
    this.played.push(samples);
  }

  setVolume(volume: number): void {
    this.volume = volume;
  }

  resume(): void {
    this.resumed = true;
  }

  close(): void {
    this.closed = true;
  }
}
