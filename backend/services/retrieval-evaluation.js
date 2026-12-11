function validateCases(cases) {
  if (!Array.isArray(cases) || cases.length < 1 || cases.length > 500) {
    throw new TypeError("Evaluation requires 1–500 test cases.");
  }
  for (const item of cases) {
    if (!item || typeof item.query !== "string" || !item.query.trim() ||
        !Array.isArray(item.relevantChunkIds) || !item.relevantChunkIds.length ||
        !Array.isArray(item.retrievedChunkIds) ||
        !item.relevantChunkIds.every((id) => typeof id === "string" && id.length <= 160) ||
        !item.retrievedChunkIds.every((id) => typeof id === "string" && id.length <= 160)) {
      throw new TypeError("Each case needs a query and relevant/retrieved chunk ID arrays.");
    }
  }
}

export function evaluateRetrieval(cases, { k = 5 } = {}) {
  validateCases(cases);
  if (!Number.isInteger(k) || k < 1 || k > 20) {
    throw new TypeError("Evaluation cutoff k must be between 1 and 20.");
  }
  let precisionSum = 0, recallSum = 0, reciprocalRankSum = 0, hitSum = 0;
  const results = cases.map((item) => {
    const relevant = new Set(item.relevantChunkIds);
    const retrieved = item.retrievedChunkIds.slice(0, k);
    const hits = retrieved.filter((id) => relevant.has(id)).length;
    const firstRelevant = retrieved.findIndex((id) => relevant.has(id));
    const precision = hits / Math.max(1, retrieved.length);
    const recall = hits / relevant.size;
    const reciprocalRank = firstRelevant < 0 ? 0 : 1 / (firstRelevant + 1);
    precisionSum += precision;
    recallSum += recall;
    reciprocalRankSum += reciprocalRank;
    hitSum += hits > 0 ? 1 : 0;
    return {
      query: item.query,
      precisionAtK: precision,
      recallAtK: recall,
      reciprocalRank,
      hit: hits > 0,
      relevantFound: hits,
      relevantTotal: relevant.size
    };
  });
  const count = cases.length;
  const precisionAtK = precisionSum / count;
  const recallAtK = recallSum / count;
  return {
    caseCount: count,
    k,
    precisionAtK,
    recallAtK,
    f1AtK: precisionAtK + recallAtK
      ? (2 * precisionAtK * recallAtK) / (precisionAtK + recallAtK)
      : 0,
    meanReciprocalRank: reciprocalRankSum / count,
    hitRateAtK: hitSum / count,
    results
  };
}
