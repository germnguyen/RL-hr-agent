import type {
  CandidateSortBy,
  DqnFilterAction,
  ICandidateScreeningQuery,
} from '../../../domain/candidate';

const VALID_DQN_FILTERS = new Set<DqnFilterAction>([
  'ACCEPT',
  'HOLD',
  'REJECT',
  'UNSCORED',
]);

export function parseCandidateScreeningQuery(
  raw: Record<string, unknown> = {}
): ICandidateScreeningQuery {
  const jobIdRaw = typeof raw.jobId === 'string' ? raw.jobId.trim() : undefined;
  const dqnRaw =
    typeof raw.dqnAction === 'string' ? raw.dqnAction.trim().toUpperCase() : undefined;
  const sortRaw = typeof raw.sortBy === 'string' ? raw.sortBy.trim() : undefined;

  return {
    jobId: jobIdRaw && jobIdRaw !== 'all' ? jobIdRaw : undefined,
    dqnAction:
      dqnRaw && VALID_DQN_FILTERS.has(dqnRaw as DqnFilterAction)
        ? (dqnRaw as DqnFilterAction)
        : undefined,
    sortBy:
      sortRaw === 'dqn_priority' || sortRaw === 'newest'
        ? (sortRaw as CandidateSortBy)
        : undefined,
  };
}
