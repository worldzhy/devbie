import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { describeErrorCause } from "../src/error-cause.util";

function withCause(message: string, cause: unknown): Error {
  const error = new Error(message);
  (error as Error & { cause?: unknown }).cause = cause;
  return error;
}

describe("describeErrorCause", () => {
  it("returns undefined when the error has no cause", () => {
    assert.equal(describeErrorCause(new Error("plain")), undefined);
    assert.equal(describeErrorCause("not an error"), undefined);
  });

  it("formats a nested Error cause chain", () => {
    const root = withCause("outer", withCause("inner", new TypeError("deep")));

    assert.equal(describeErrorCause(root), "Error: inner <- TypeError: deep");
  });

  it("stringifies non-Error causes and stops after them", () => {
    assert.equal(describeErrorCause(withCause("outer", "plain reason")), "UnknownError: plain reason");
  });

  it("caps the chain length and survives cyclic causes", () => {
    let current = new Error("leaf");
    for (let i = 0; i < 6; i += 1) current = withCause(`level-${i}`, current);

    const text = describeErrorCause(current);
    assert.equal(text?.split(" <- ").length, 4);

    const cyclic = new Error("cycle");
    (cyclic as Error & { cause?: unknown }).cause = cyclic;
    assert.equal(describeErrorCause(cyclic), "Error: cycle");
  });
});
