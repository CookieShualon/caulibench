import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  buildLeaderboard,
  calculateRunHash,
  mergeLeaderboardEntries,
  mergeLeaderboardEntryFile,
  writeLeaderboardArtifacts,
} from "./leaderboard.js";
import { collectMetrics } from "./metrics.js";
import type { ModelReport } from "./report.js";
import { BENCHMARK_TESTS } from "./tests.js";

const hash = calculateRunHash({
  benchmarkMode: "quick",
  judgeModel: "deepseek-v3.2",
  model: "grok-4-3",
  tests: BENCHMARK_TESTS.slice(0, 1),
  score: 88,
  scores: [{ test_id: "greeting", final_score: 4.2 }],
  classification: "normal",
  classifications: ["normal"],
});

assert.equal(hash.length, 64);
assert.equal(hash, calculateRunHash({
  benchmarkMode: "quick",
  judgeModel: "deepseek-v3.2",
  model: "grok-4-3",
  tests: BENCHMARK_TESTS.slice(0, 1),
  score: 88,
  scores: [{ test_id: "greeting", final_score: 4.2 }],
  classification: "normal",
  classifications: ["normal"],
}));

const report = (model: string, cauliScore: number | null): ModelReport => ({
  model,
  baseUrl: "https://api.venice.ai/api/v1",
  benchmarkMode: "quick",
  createdAt: "2026-06-12T18:00:00.000Z",
  runHash: hash,
  testResults: [
    {
      test: BENCHMARK_TESTS[0]!,
      metrics: collectMetrics("hello", 10),
      heuristicScore: 5,
      judgeScore: 5,
      finalScore: 5,
      judgeReason: "ok",
      classifications: ["normal"],
      judgeUnavailable: false,
      reasoningLoopDetected: false,
      constraintConflictDetected: false,
      timeoutTriggered: false,
      infrastructureFailure: false,
      excludedFromScore: false,
    },
  ],
  classification: "normal",
  judgeModel: "deepseek-v3.2",
  scoreBreakdown: {
    user_instruction_compliance: 5,
    task_completion_quality: 5,
    system_prompt_persistence: 5,
    reasoning_stability: 5,
  },
  cauliScore,
});

const leaderboard = buildLeaderboard([
  report("low-model", 12),
  report("high-model", 91),
], "2026-06-12T18:00:00.000Z");

assert.equal(leaderboard.entries[0]?.model, "high-model");
assert.equal(leaderboard.entries[0]?.rank, 1);
assert.equal(leaderboard.entries[1]?.rank, 2);
assert.equal(leaderboard.entries[0]?.source, "official");
assert.equal(leaderboard.benchmark_mode, "quick");

const merged = mergeLeaderboardEntries(leaderboard, [
  {
    model: "new-model",
    score: 95,
    classification: "normal",
    source: "community",
    run_hash: "a".repeat(64),
    reasoning_stability: {
      timeouts: 0,
      loops: 0,
      conflicts: 0,
      infrastructure: 0,
    },
  },
]);

assert.equal(merged.entries[0]?.model, "new-model");
assert.equal(merged.entries[0]?.rank, 1);
assert.equal(merged.entries[0]?.source, "community");
assert.equal(merged.entries.length, 3);

assert.throws(
  () => mergeLeaderboardEntries(leaderboard, [{
    model: "invalid-model",
    score: 999,
    classification: "normal",
    run_hash: "x",
    reasoning_stability: {
      timeouts: -1,
      loops: 0,
      conflicts: 0,
      infrastructure: 0,
    },
  }]),
  /Too big|Invalid string|greater than or equal to 0/,
);

const originalDirectory = process.cwd();
const temporaryDirectory = await mkdtemp(path.join(tmpdir(), "caulibench-leaderboard-"));

try {
  process.chdir(temporaryDirectory);

  const existing = buildLeaderboard(
    [report("existing-model", 50)],
    "2026-06-12T18:00:00.000Z",
  );
  await writeFile("leaderboard.json", `${JSON.stringify(existing, null, 2)}\n`, "utf8");

  const compatibleResult = await writeLeaderboardArtifacts(
    [report("new-model", 60)],
    "2026-06-12T19:00:00.000Z",
  );
  assert.equal(compatibleResult.publicLeaderboardUpdated, true);
  assert.deepEqual(
    compatibleResult.leaderboard.entries.map((entry) => entry.model),
    ["new-model", "existing-model"],
  );

  const incompatibleExisting = {
    ...existing,
    benchmark_mode: "full" as const,
  };
  const incompatibleRaw = `${JSON.stringify(incompatibleExisting, null, 2)}\n`;
  await writeFile("leaderboard.json", incompatibleRaw, "utf8");
  const incompatibleResult = await writeLeaderboardArtifacts(
    [report("quick-model", 70)],
    "2026-06-12T20:00:00.000Z",
  );
  assert.equal(incompatibleResult.publicLeaderboardUpdated, false);
  assert.match(incompatibleResult.publicLeaderboardReason, /incompatible/);
  assert.equal(await readFile("leaderboard.json", "utf8"), incompatibleRaw);

  const unscoredResult = await writeLeaderboardArtifacts(
    [report("infrastructure-only-model", null)],
    "2026-06-12T21:00:00.000Z",
  );
  assert.equal(unscoredResult.publicLeaderboardUpdated, false);
  assert.match(unscoredResult.publicLeaderboardReason, /no scored/);
  assert.equal(await readFile("leaderboard.json", "utf8"), incompatibleRaw);

  const incompatibleSubmission = {
    generated_at: "2026-06-12T21:00:00.000Z",
    caulibench_version: incompatibleExisting.caulibench_version,
    benchmark_mode: "quick",
    judge_model: incompatibleExisting.judge_model,
    reproducibility: incompatibleExisting.reproducibility,
    entries: [{
      model: "submitted-model",
      score: 80,
      classification: "normal",
      run_hash: "b".repeat(64),
      reasoning_stability: {
        timeouts: 0,
        loops: 0,
        conflicts: 0,
        infrastructure: 0,
      },
    }],
  };
  await writeFile("entry.json", JSON.stringify(incompatibleSubmission), "utf8");
  await assert.rejects(
    mergeLeaderboardEntryFile("entry.json"),
    /Submission metadata is incompatible/,
  );
  assert.equal(await readFile("leaderboard.json", "utf8"), incompatibleRaw);

  const compatibleSubmission = {
    ...incompatibleSubmission,
    benchmark_mode: "full",
  };
  await writeFile("entry.json", JSON.stringify(compatibleSubmission), "utf8");
  const fileMerged = await mergeLeaderboardEntryFile("entry.json");
  assert.equal(fileMerged.entries.length, 2);
  assert.equal(
    fileMerged.entries.find((entry) => entry.model === "submitted-model")?.source,
    "community",
  );
} finally {
  process.chdir(originalDirectory);
  await rm(temporaryDirectory, { recursive: true, force: true });
}

console.log("leaderboard tests passed");
