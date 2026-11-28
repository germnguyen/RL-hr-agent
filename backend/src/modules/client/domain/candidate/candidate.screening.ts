import type {
  CandidateSortBy,
  DqnFilterAction,
  ICandidateScreeningQuery,
  IRlRecommendation,
  RlActionLabel,
} from './candidate.types';

const DQN_ACTION_PRIORITY: Record<RlActionLabel, number> = {
  ACCEPT: 0,
  HOLD: 1,
  REJECT: 2,
};

export interface IScreenableCandidate {
  jobID?: string | null;
  rlRecommendation?: Pick<IRlRecommendation, 'actionLabel' | 'score'> | null;
  matchingScore?: number | null;
  appliedAt?: Date | string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export function normalizeDqnActionLabel(
  actionLabel?: string | null
): RlActionLabel | null {
  if (actionLabel === 'ACCEPT' || actionLabel === 'HOLD' || actionLabel === 'REJECT') {
    return actionLabel;
  }
  return null;
}

export function getDqnActionPriority(actionLabel?: string | null): number {
  const normalized = normalizeDqnActionLabel(actionLabel);
  if (!normalized) return 3;
  return DQN_ACTION_PRIORITY[normalized];
}

function getTimestamp(item: IScreenableCandidate): number {
  const raw = item.appliedAt ?? item.createdAt ?? item.updatedAt;
  if (!raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function getEffectiveScore(item: IScreenableCandidate): number {
  const rlScore = item.rlRecommendation?.score;
  if (typeof rlScore === 'number' && Number.isFinite(rlScore)) {
    return rlScore;
  }
  const aiScore = item.matchingScore;
  if (typeof aiScore === 'number' && Number.isFinite(aiScore)) {
    return aiScore;
  }
  return -1;
}

export function matchesDqnActionFilter(
  rlRecommendation: Pick<IRlRecommendation, 'actionLabel'> | null | undefined,
  dqnAction?: DqnFilterAction | 'all'
): boolean {
  if (!dqnAction || dqnAction === ('all' as string)) return true;
  const normalized = normalizeDqnActionLabel(rlRecommendation?.actionLabel);
  if (dqnAction === 'UNSCORED') {
    return normalized === null;
  }
  return normalized === dqnAction;
}

export function compareCandidatesByDqnPriority(
  a: IScreenableCandidate,
  b: IScreenableCandidate
): number {
  const priorityDiff =
    getDqnActionPriority(a.rlRecommendation?.actionLabel) -
    getDqnActionPriority(b.rlRecommendation?.actionLabel);
  if (priorityDiff !== 0) return priorityDiff;

  const scoreDiff = getEffectiveScore(b) - getEffectiveScore(a);
  if (scoreDiff !== 0) return scoreDiff;

  return getTimestamp(b) - getTimestamp(a);
}

export function filterAndSortCandidates<T extends IScreenableCandidate>(
  items: T[],
  options: ICandidateScreeningQuery = {},
  defaultSort: CandidateSortBy = 'newest'
): T[] {
  const { jobId, dqnAction, sortBy = defaultSort } = options;

  const filtered = items.filter((item) => {
    if (jobId && jobId !== 'all' && String(item.jobID ?? '') !== String(jobId)) {
      return false;
    }
    if (dqnAction && !matchesDqnActionFilter(item.rlRecommendation, dqnAction)) {
      return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    if (sortBy === 'dqn_priority') {
      return compareCandidatesByDqnPriority(a, b);
    }
    return getTimestamp(b) - getTimestamp(a);
  });
}
