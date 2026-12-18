import { describe, expect, it } from "vitest";
import { Random } from "../src/random.js";

describe("Random", () => {
  it("gives the same numbers for the same seed", () => {
    const a = new Random(42);
    const b = new Random(42);
    expect(Array.from({ length: 20 }, () => a.next())).toEqual(Array.from({ length: 20 }, () => b.next()));
  });

  it("gives different numbers for another seed", () => {
    expect(new Random(1).next()).not.toBe(new Random(2).next());
  });

  it("keeps values in their ranges", () => {
    const rng = new Random(7);
    for (let i = 0; i < 1000; i++) {
      const f = rng.next();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      const n = rng.int(3, 5);
      expect([3, 4, 5]).toContain(n);
    }
  });

  it("samples without repeats and never more than there is", () => {
    const rng = new Random(9);
    const picked = rng.sample([1, 2, 3, 4, 5], 3);
    expect(new Set(picked).size).toBe(3);
    expect(rng.sample([1, 2], 10)).toHaveLength(2);
    expect(rng.sample([1, 2], 0)).toEqual([]);
  });

  it("follows the weights roughly", () => {
    const rng = new Random(3);
    const counts = { a: 0, b: 0 };
    for (let i = 0; i < 4000; i++) counts[rng.weighted({ a: 3, b: 1 })]++;
    expect(counts.a / 4000).toBeGreaterThan(0.7);
    expect(counts.a / 4000).toBeLessThan(0.8);
  });

  it("refuses a seed that isn't a whole number", () => {
    expect(() => new Random(1.5)).toThrow(/whole number/);
  });

  it("refuses to pick from nothing", () => {
    expect(() => new Random(1).pick([])).toThrow(/empty/);
  });
});
