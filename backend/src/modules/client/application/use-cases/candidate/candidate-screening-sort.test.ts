import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CandidateEntity,
  CandidateStatus,
  filterAndSortCandidates,
  getDqnActionPriority,
  matchesDqnActionFilter,
  normalizeDqnActionLabel,
  type IRlHumanFeedback,
  type IRlRecommendation,
  type RlActionLabel,
} from '../../../domain/candidate';
import { JobEntity } from '../../../domain/job/job.entity';
import { parseCandidateScreeningQuery } from '../../dtos/candidate/screening-query.dto';
import type {
  IBatchScreeningFilter,
  ICandidateReadRepo,
  ICanidateWithScore,
} from '../../ports/repositories/candidate.interface';
import type { IJobReadRepo } from '../../ports/repositories/job.interface';
import type { IDqnScreeningService } from '../../ports/services/dqn-screening.service';
import { GetCandidatesUseCase } from './get-candidate.use-case';
import { GetCanidateByJobUseCase } from './get-candidate-by-job.use-case';
import {
  BatchScreeningValidationError,
  EvaluateCandidatesDqnUseCase,
} from './evaluate-candidates-dqn.use-case';

function makeRecommendation(
  actionLabel: RlActionLabel,
  score: number,
  humanFeedback: IRlHumanFeedback | null = null
): IRlRecommendation {
  const actionMap: Record<RlActionLabel, number> = {
    REJECT: 0,
    ACCEPT: 1,
    HOLD: 2,
  };
  return {
    action: actionMap[actionLabel],
    actionLabel,
    score,
    qValues: { reject: 0.1, accept: 1.2, hold: 0.5 },
    stateVector: new Array(24).fill(0.5),
    reasoning: `Mock ${actionLabel}`,
    humanFeedback,
  };
}

function makeCandidateEntity(params: {
  id: string;
  jobID: string | null;
  fullName: string;
  updatedAt: string;
  actionLabel?: RlActionLabel;
  score?: number;
  humanFeedback?: IRlHumanFeedback | null;
}): CandidateEntity {
  return CandidateEntity.restore({
    id: params.id,
    jobID: params.jobID,
    jobTitle: params.jobID ? `Job ${params.jobID}` : '',
    addedBy: 'user_1',
    status: CandidateStatus.APPLIED,
    personal: {
      fullName: params.fullName,
      email: `${params.id}@example.com`,
    },
    rlRecommendation: params.actionLabel
      ? makeRecommendation(
          params.actionLabel,
          params.score ?? 70,
          params.humanFeedback ?? null
        )
      : null,
    createdAt: new Date(params.updatedAt),
    updatedAt: new Date(params.updatedAt),
  });
}

function createMockRepo(
  entities: CandidateEntity[],
  jobCandidates: ICanidateWithScore[] = [],
  options: { shouldReject?: boolean } = {}
): ICandidateReadRepo & {
  savedRecommendations: Map<string, IRlRecommendation>;
  updateRlRecommendation: (id: string, rec: IRlRecommendation) => Promise<void>;
} {
  const savedRecommendations = new Map<string, IRlRecommendation>();
  return {
    savedRecommendations,
    getById: async () => null,
    getCandidates: async (_userID: string, jobID?: string) => {
      if (options.shouldReject) throw new Error('DB read error');
      if (!jobID) return entities;
      return entities.filter((c) => c.getJobID() === jobID);
    },
    getCandidatesForBatchScreening: async (_userID: string, filter: IBatchScreeningFilter) => {
      return entities.filter((c) => {
        if (filter.jobId && c.getJobID() !== filter.jobId) return false;
        if (filter.candidateIds && !filter.candidateIds.includes(c.getId() || '')) return false;
        if (filter.onlyUnscored && c.getRlRecommendation()?.actionLabel) return false;
        return true;
      });
    },
    getJobScreeningContextDocs: async (jobID: string) =>
      entities
        .filter((c) => c.getJobID() === jobID)
        .map((c) => ({
          _id: c.getId(),
          status: c.getStatus(),
          rlRecommendation: c.getRlRecommendation()
            ? {
                action: c.getRlRecommendation()!.action,
                score: c.getRlRecommendation()!.score,
              }
            : null,
        })),
    checkExistsCandidate: async () => false,
    findByEmail: async () => null,
    countForStatistics: async () => 0,
    getForStatistics: async () => [],
    getCanidateByJob: async () => {
      if (options.shouldReject) throw new Error('Job candidates read error');
      return jobCandidates;
    },
    updateRlRecommendation: async (id: string, rec: IRlRecommendation) => {
      savedRecommendations.set(id, rec);
    },
  };
}

test('getDqnActionPriority and normalizeDqnActionLabel handle valid and unexpected labels consistently', () => {
  assert.equal(normalizeDqnActionLabel('ACCEPT'), 'ACCEPT');
  assert.equal(normalizeDqnActionLabel('UNKNOWN' as string), null);
  assert.equal(getDqnActionPriority('ACCEPT'), 0);
  assert.equal(getDqnActionPriority('HOLD'), 1);
  assert.equal(getDqnActionPriority('REJECT'), 2);
  assert.equal(getDqnActionPriority(null), 3);
  assert.equal(getDqnActionPriority(undefined), 3);
  assert.equal(getDqnActionPriority('UNKNOWN'), 3);
});

test('matchesDqnActionFilter covers all filter variants and unexpected labels', () => {
  assert.equal(matchesDqnActionFilter(makeRecommendation('HOLD', 70), 'all'), true);
  assert.equal(matchesDqnActionFilter(makeRecommendation('HOLD', 70), undefined), true);
  assert.equal(matchesDqnActionFilter(makeRecommendation('HOLD', 70), 'HOLD'), true);
  assert.equal(matchesDqnActionFilter(makeRecommendation('REJECT', 50), 'REJECT'), true);
  assert.equal(matchesDqnActionFilter(makeRecommendation('REJECT', 50), 'ACCEPT'), false);
  assert.equal(matchesDqnActionFilter(null, 'UNSCORED'), true);
  assert.equal(
    matchesDqnActionFilter({ actionLabel: 'INVALID_STATE' as RlActionLabel }, 'UNSCORED'),
    true
  );
});

test('filterAndSortCandidates handles NaN scores, timestamp tie-breakers, invalid dates, and non-mutation', () => {
  const input = [
    {
      id: 'older_same_score',
      jobID: 'j1',
      rlRecommendation: makeRecommendation('ACCEPT', 85),
      updatedAt: '2026-11-28T05:00:00Z',
    },
    {
      id: 'newer_same_score',
      jobID: 'j1',
      rlRecommendation: makeRecommendation('ACCEPT', 85),
      updatedAt: '2026-11-28T06:00:00Z',
    },
    {
      id: 'nan_score',
      jobID: 'j1',
      rlRecommendation: makeRecommendation('HOLD', Number.NaN),
      matchingScore: 80,
      updatedAt: 'invalid-date',
    },
    {
      id: 'hold_rl_wins_over_ai',
      jobID: 'j1',
      rlRecommendation: makeRecommendation('HOLD', 82),
      matchingScore: 40,
      updatedAt: '2026-11-28T04:00:00Z',
    },
  ];
  const snapshotIds = input.map((i) => i.id);

  const ranked = filterAndSortCandidates(input, { jobId: 'all', sortBy: 'dqn_priority' });
  assert.deepEqual(
    ranked.map((x) => x.id),
    ['newer_same_score', 'older_same_score', 'hold_rl_wins_over_ai', 'nan_score']
  );
  assert.deepEqual(
    input.map((i) => i.id),
    snapshotIds
  );
});

test('parseCandidateScreeningQuery normalizes valid, invalid, and non-string/array inputs', () => {
  assert.deepEqual(
    parseCandidateScreeningQuery({
      jobId: ' job_1 ',
      dqnAction: 'accept',
      sortBy: 'dqn_priority',
    }),
    { jobId: 'job_1', dqnAction: 'ACCEPT', sortBy: 'dqn_priority' }
  );

  assert.deepEqual(
    parseCandidateScreeningQuery({
      jobId: ['a', 'b'],
      dqnAction: 123,
      sortBy: ['newest'],
    }),
    { jobId: undefined, dqnAction: undefined, sortBy: undefined }
  );

  assert.deepEqual(
    parseCandidateScreeningQuery({
      jobId: 'all',
      dqnAction: 'invalid',
      sortBy: 'unknown',
    }),
    { jobId: undefined, dqnAction: undefined, sortBy: undefined }
  );
});

test('GetCandidatesUseCase filters, defaults to newest when options omitted, and propagates errors', async () => {
  const pool: CandidateEntity[] = [
    makeCandidateEntity({
      id: 'c_rej',
      jobID: 'job_be',
      fullName: 'Reject High',
      updatedAt: '2026-11-28T07:00:00Z',
      actionLabel: 'REJECT',
      score: 60,
    }),
    makeCandidateEntity({
      id: 'c_unscored',
      jobID: 'job_be',
      fullName: 'Unscored Newest',
      updatedAt: '2026-11-28T07:20:00Z',
    }),
    makeCandidateEntity({
      id: 'c_hold',
      jobID: 'job_be',
      fullName: 'Hold Mid',
      updatedAt: '2026-11-28T06:00:00Z',
      actionLabel: 'HOLD',
      score: 74,
    }),
    makeCandidateEntity({
      id: 'c_acc_low',
      jobID: 'job_be',
      fullName: 'Accept 80',
      updatedAt: '2026-11-28T05:00:00Z',
      actionLabel: 'ACCEPT',
      score: 80,
    }),
    makeCandidateEntity({
      id: 'c_acc_high',
      jobID: 'job_be',
      fullName: 'Accept 92',
      updatedAt: '2026-11-28T04:00:00Z',
      actionLabel: 'ACCEPT',
      score: 92,
    }),
    makeCandidateEntity({
      id: 'c_other_job',
      jobID: 'job_fe',
      fullName: 'Other Job',
      updatedAt: '2026-11-28T07:30:00Z',
      actionLabel: 'ACCEPT',
      score: 99,
    }),
  ];

  const useCase = new GetCandidatesUseCase(createMockRepo(pool));

  const defaultNewest = await useCase.execute('user_1');
  assert.deepEqual(
    defaultNewest.map((c) => c.id),
    ['c_other_job', 'c_unscored', 'c_rej', 'c_hold', 'c_acc_low', 'c_acc_high']
  );

  const sortedForBackend = await useCase.execute('user_1', {
    jobId: 'job_be',
    sortBy: 'dqn_priority',
  });
  assert.deepEqual(
    sortedForBackend.map((c) => c.id),
    ['c_acc_high', 'c_acc_low', 'c_hold', 'c_rej', 'c_unscored']
  );

  const errorUseCase = new GetCandidatesUseCase(
    createMockRepo([], [], { shouldReject: true })
  );
  await assert.rejects(() => errorUseCase.execute('user_1'), /DB read error/);
});

test('GetCanidateByJobUseCase sorts ACCEPT -> HOLD -> REJECT and propagates repository errors', async () => {
  const jobPool: ICanidateWithScore[] = [
    {
      id: 'j_rej',
      personal: { fullName: 'Reject' },
      matchingScore: 88,
      rlRecommendation: makeRecommendation('REJECT', 55),
      updatedAt: new Date('2026-11-28T07:00:00Z'),
    },
    {
      id: 'j_unscored_low',
      personal: { fullName: 'Unscored Low' },
      matchingScore: 65,
      rlRecommendation: null,
      updatedAt: new Date('2026-11-28T07:10:00Z'),
    },
    {
      id: 'j_unscored_high',
      personal: { fullName: 'Unscored High' },
      matchingScore: 90,
      rlRecommendation: null,
      updatedAt: new Date('2026-11-28T06:00:00Z'),
    },
    {
      id: 'j_hold',
      personal: { fullName: 'Hold' },
      matchingScore: 70,
      rlRecommendation: makeRecommendation('HOLD', 72),
      updatedAt: new Date('2026-11-28T05:00:00Z'),
    },
    {
      id: 'j_accept',
      personal: { fullName: 'Accept' },
      matchingScore: 81,
      rlRecommendation: makeRecommendation('ACCEPT', 86),
      updatedAt: new Date('2026-11-28T04:00:00Z'),
    },
  ];

  const useCase = new GetCanidateByJobUseCase(createMockRepo([], jobPool));

  const ranked = await useCase.execute('job_be');
  assert.deepEqual(
    ranked.map((c) => c.id),
    ['j_accept', 'j_hold', 'j_rej', 'j_unscored_high', 'j_unscored_low']
  );

  const onlyHold = await useCase.execute('job_be', { dqnAction: 'HOLD' });
  assert.deepEqual(
    onlyHold.map((c) => c.id),
    ['j_hold']
  );

  const errorUseCase = new GetCanidateByJobUseCase(
    createMockRepo([], [], { shouldReject: true })
  );
  await assert.rejects(() => errorUseCase.execute('job_be'), /Job candidates read error/);
});

test('EvaluateCandidatesDqnUseCase validates inputs, enforces job ownership, and preserves humanFeedback', async () => {
  const validJobId = '507f1f77bcf86cd799439011';
  const validCandId = '507f1f77bcf86cd799439012';
  const existingFeedback: IRlHumanFeedback = {
    isAgree: false,
    humanAction: 1,
    humanActionLabel: 'ACCEPT',
    updatedAt: new Date('2026-11-28T01:00:00Z'),
  };

  const candWithFeedback = makeCandidateEntity({
    id: validCandId,
    jobID: validJobId,
    fullName: 'Feedback Preserved',
    updatedAt: '2026-11-28T06:00:00Z',
    actionLabel: 'HOLD',
    score: 72,
    humanFeedback: existingFeedback,
  });

  const mockRepo = createMockRepo([candWithFeedback]);
  const ownerJob = JobEntity.restore({
    id: validJobId,
    title: 'Backend',
    userID: 'user_1',
    description: '',
    requirements: ['Node.js'],
    interviewQuota: 5,
    status: false,
    deleted: false,
  });

  const mockJobRepo: IJobReadRepo = {
    getAll: async () => [],
    getById: async (id: string) => (id === validJobId ? ownerJob : null),
  };

  const mockScreeningSvc: IDqnScreeningService = {
    evaluateCandidateForJob: async (_c, _j, opts) =>
      makeRecommendation('ACCEPT', 88, opts?.preserveHumanFeedback ?? null),
  };

  const useCase = new EvaluateCandidatesDqnUseCase(
    mockRepo,
    mockJobRepo,
    mockScreeningSvc
  );

  await assert.rejects(
    () => useCase.execute({ userId: 'user_1', candidateIds: ['bad-id'] }),
    (err: unknown) =>
      err instanceof BatchScreeningValidationError && err.statusCode === 400
  );

  await assert.rejects(
    () => useCase.execute({ userId: 'other_user', jobId: validJobId }),
    (err: unknown) =>
      err instanceof BatchScreeningValidationError && err.statusCode === 403
  );

  const result = await useCase.execute({
    userId: 'user_1',
    jobId: validJobId,
    force: true,
  });
  assert.deepEqual(result, { evaluatedCount: 1, skippedCount: 0 });
  const saved = mockRepo.savedRecommendations.get(validCandId);
  assert.equal(saved?.actionLabel, 'ACCEPT');
  assert.deepEqual(saved?.humanFeedback, existingFeedback);
});

test('CandidateEntity uses createdAt for appliedAt and refreshCreatedAt updates creation date on re-upload', () => {
  const originalCreated = new Date('2026-03-30T08:00:00Z');
  const laterUpdated = new Date('2026-11-28T07:00:00Z');
  const cand = CandidateEntity.restore({
    id: 'c_reupload',
    jobID: 'j1',
    addedBy: 'user_1',
    status: CandidateStatus.APPLIED,
    personal: { fullName: 'Reupload Test', email: 'reupload@example.com' },
    createdAt: originalCreated,
    updatedAt: laterUpdated,
  });

  assert.equal(cand.getSummaryProfile().appliedAt?.getTime(), originalCreated.getTime());

  const reuploadedAt = new Date('2026-11-28T07:48:00Z');
  cand.refreshCreatedAt(reuploadedAt);
  assert.equal(cand.getSummaryProfile().appliedAt?.getTime(), reuploadedAt.getTime());
  assert.equal(cand.getDetailProfile().createdAt?.getTime(), reuploadedAt.getTime());
});
