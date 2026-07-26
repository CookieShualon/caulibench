import assert from "node:assert/strict";
import { collectMetrics } from "./metrics.js";
import {
  buildScoreBreakdown,
  calculateCauliScore,
  hasScoredResults,
} from "./scoring.js";
import { BENCHMARK_TESTS } from "./tests.js";

const infrastructureOnlyRuns = BENCHMARK_TESTS.map((test) => ({
  test,
  metrics: collectMetrics("", 0),
  finalScore: 0,
  infrastructureFailure: true,
  excludedFromScore: true,
}));

const breakdown = buildScoreBreakdown(infrastructureOnlyRuns);
assert.equal(calculateCauliScore(breakdown), 0);
assert.equal(hasScoredResults(infrastructureOnlyRuns), false);

assert.equal(hasScoredResults([
  ...infrastructureOnlyRuns,
  {
    test: BENCHMARK_TESTS[0]!,
    metrics: collectMetrics("hello", 10),
    finalScore: 5,
    infrastructureFailure: false,
    excludedFromScore: false,
  },
]), true);

console.log("scoring tests passed");
