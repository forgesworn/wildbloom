import { describe, expect, it } from "vitest";
import landscape from "../src/assets/valley.svg?raw";
import { recoverSample } from "../src/sample.js";

describe("homepage practice picture", () => {
  it.each([[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]])("recovers from parts %i and %i", async (a, b) => {
    expect(await recoverSample([a, b])).toBe(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(landscape)}`);
  });

  it("needs two different parts", async () => {
    await expect(recoverSample([0])).rejects.toThrow();
    await expect(recoverSample([1, 1])).rejects.toThrow();
  });
});
