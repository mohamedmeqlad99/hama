import { describe, expect, it } from "vitest";
import { parseMinutes } from "./focus-input";

describe("typed focus minutes", () => {
  it("accepts whole minutes from 1 to 180, in Latin or Arabic digits", () => {
    expect(["1", "25", " 90 ", "180", "٤٥", "١٢٠"].map(parseMinutes)).toEqual([1, 25, 90, 180, 45, 120]);
  });
  it("rejects empty, zero, too long, decimals and text", () => {
    expect(["", "0", "181", "1000", "2.5", "-5", "abc", "25m"].map(parseMinutes)).toEqual(Array(8).fill(null));
  });
});
