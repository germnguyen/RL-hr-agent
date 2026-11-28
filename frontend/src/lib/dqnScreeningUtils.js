export const DQN_PRIORITY = {
  ACCEPT: 0,
  HOLD: 1,
  REJECT: 2,
};

export function normalizeDqnActionLabel(actionLabel) {
  if (actionLabel === 'ACCEPT' || actionLabel === 'HOLD' || actionLabel === 'REJECT') {
    return actionLabel;
  }
  return null;
}

export function getDqnActionPriority(actionLabel) {
  const normalized = normalizeDqnActionLabel(actionLabel);
  if (!normalized) return 3;
  return DQN_PRIORITY[normalized];
}

export function getDqnSummaryCounts(items = []) {
  const counts = {
    all: items.length,
    ACCEPT: 0,
    HOLD: 0,
    REJECT: 0,
    UNSCORED: 0,
  };

  for (const item of items) {
    const label = normalizeDqnActionLabel(item?.rlRecommendation?.actionLabel);
    if (label) {
      counts[label] += 1;
    } else {
      counts.UNSCORED += 1;
    }
  }

  return counts;
}

export function matchesDqnAction(item, dqnFilter) {
  if (!dqnFilter || dqnFilter === 'all') return true;
  const label = normalizeDqnActionLabel(item?.rlRecommendation?.actionLabel);
  if (dqnFilter === 'UNSCORED') return label === null;
  return label === dqnFilter;
}

function getCandidateTimestamp(item) {
  const raw = item?.appliedAt || item?.createdAt || item?.updatedAt;
  if (!raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function getCandidateScore(item) {
  const rlScore = item?.rlRecommendation?.score;
  if (typeof rlScore === 'number' && Number.isFinite(rlScore)) {
    return rlScore;
  }
  const aiScore = item?.matchingScore;
  if (typeof aiScore === 'number' && Number.isFinite(aiScore)) {
    return aiScore;
  }
  return -1;
}

export function sortCandidatesList(items = [], sortBy = 'newest') {
  return [...items].sort((a, b) => {
    if (sortBy === 'dqn_priority') {
      const priorityDiff =
        getDqnActionPriority(a?.rlRecommendation?.actionLabel) -
        getDqnActionPriority(b?.rlRecommendation?.actionLabel);
      if (priorityDiff !== 0) return priorityDiff;

      const scoreDiff = getCandidateScore(b) - getCandidateScore(a);
      if (scoreDiff !== 0) return scoreDiff;
    }

    return getCandidateTimestamp(b) - getCandidateTimestamp(a);
  });
}

export function getDqnBadgeStyle(actionLabel) {
  switch (normalizeDqnActionLabel(actionLabel)) {
    case 'ACCEPT':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'HOLD':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'REJECT':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    default:
      return 'bg-slate-50 text-slate-500 border-slate-200';
  }
}
