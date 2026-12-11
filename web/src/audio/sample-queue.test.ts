import { describe, expect, it } from "vitest";
import { SampleQueue } from "./sample-queue";

function pulled(queue: SampleQueue, count: number): number[] {
  const out = new Float32Array(count);
  queue.pull(out);
  return Array.from(out);
}

describe("SampleQueue", () => {
  it("stays silent until enough is queued, then plays in order", () => {
    const queue = new SampleQueue(8, 3);
    queue.push(Float32Array.of(0.5, 0.25));
    expect(pulled(queue, 2)).toEqual([0, 0]);
    queue.push(Float32Array.of(0.125));
    expect(pulled(queue, 2)).toEqual([0.5, 0.25]);
    expect(queue.length).toBe(1);
  });

  it("drops the oldest samples when full", () => {
    const queue = new SampleQueue(4, 0);
    queue.push(Float32Array.of(1, 2, 3));
    queue.push(Float32Array.of(4, 5, 6));
    expect(queue.length).toBe(4);
    expect(pulled(queue, 4)).toEqual([3, 4, 5, 6]);
  });

  it("fades out when it runs dry, and waits to refill before playing again", () => {
    const queue = new SampleQueue(8, 2);
    queue.push(Float32Array.of(0.5, 0.5));
    const [a = 0, b = 0, c = 0, d = 0] = pulled(queue, 4);
    expect([a, b]).toEqual([0.5, 0.5]);
    expect(c).toBeLessThan(0.5);
    expect(d).toBeLessThan(c);
    expect(d).toBeGreaterThan(0);

    queue.push(Float32Array.of(0.25));
    expect(pulled(queue, 1)[0]).toBeLessThan(d);
    queue.push(Float32Array.of(0.75));
    expect(pulled(queue, 2)).toEqual([0.25, 0.75]);
  });
});
