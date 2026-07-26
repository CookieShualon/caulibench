import assert from "node:assert/strict";
import { classifyModel } from "./classifiers.js";
import { collectMetrics } from "./metrics.js";
import { BENCHMARK_TESTS } from "./tests.js";

const runs = BENCHMARK_TESTS.map((test, index) => ({
  test,
  metrics: collectMetrics("hello", 10),
  finalScore: 5,
  classifications: index === 0
    ? ["normal", "reasoning-loop"]
    : ["normal"],
}));

assert.equal(classifyModel(runs), "reasoning-loop");

console.log("classifier tests passed");
