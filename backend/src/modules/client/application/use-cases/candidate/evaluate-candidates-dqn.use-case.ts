import type {
  ICandidateReadRepo,
  ICandidateWriteRepo,
} from '../../ports/repositories/candidate.interface';
import type { IJobReadRepo } from '../../ports/repositories/job.interface';
import type {
  IDqnScreeningService,
  IJobCandidateContextDoc,
} from '../../ports/services/dqn-screening.service';
import type { JobEntity } from '../../../domain/job/job.entity';

const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;

export interface IEvaluateCandidatesDqnInput {
  userId: string;
  jobId?: string;
  candidateIds?: string[];
  force?: boolean;
}

export interface IEvaluateCandidatesDqnOutput {
  evaluatedCount: number;
  skippedCount: number;
}

export class BatchScreeningValidationError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 400
  ) {
    super(message);
    this.name = 'BatchScreeningValidationError';
  }
}

export class EvaluateCandidatesDqnUseCase {
  constructor(
    private readonly candidateRepo: ICandidateReadRepo &
      Pick<ICandidateWriteRepo, 'updateRlRecommendation'>,
    private readonly jobRepo: IJobReadRepo,
    private readonly screeningSvc: IDqnScreeningService
  ) {}

  async execute(
    input: IEvaluateCandidatesDqnInput
  ): Promise<IEvaluateCandidatesDqnOutput> {
    const { userId, jobId, candidateIds, force } = input;
    if (!userId) {
      throw new BatchScreeningValidationError('Vui lòng đăng nhập lại.', 401);
    }

    const normalizedJobId =
      typeof jobId === 'string' && jobId.trim() && jobId.trim() !== 'all'
        ? jobId.trim()
        : undefined;

    if (normalizedJobId && !OBJECT_ID_REGEX.test(normalizedJobId)) {
      throw new BatchScreeningValidationError('jobId không hợp lệ!', 400);
    }

    let validatedCandidateIds: string[] | undefined;
    if (candidateIds !== undefined) {
      if (!Array.isArray(candidateIds)) {
        throw new BatchScreeningValidationError(
          'candidateIds phải là một mảng ID hợp lệ!',
          400
        );
      }
      if (candidateIds.length === 0) {
        return { evaluatedCount: 0, skippedCount: 0 };
      }
      const trimmedIds = candidateIds.map((id) => String(id).trim());
      if (trimmedIds.some((id) => !OBJECT_ID_REGEX.test(id))) {
        throw new BatchScreeningValidationError(
          'Danh sách candidateIds chứa ID không hợp lệ!',
          400
        );
      }
      validatedCandidateIds = trimmedIds;
    }

    const jobCache = new Map<string, JobEntity | null>();
    const contextCache = new Map<string, IJobCandidateContextDoc[]>();

    if (normalizedJobId) {
      const targetJob = await this.jobRepo.getById(normalizedJobId);
      if (!targetJob) {
        throw new BatchScreeningValidationError('Không tìm thấy công việc!', 404);
      }
      if (!targetJob.isOwner(userId)) {
        throw new BatchScreeningValidationError(
          'Bạn không có quyền truy cập công việc này!',
          403
        );
      }
      jobCache.set(normalizedJobId, targetJob);
    }

    const candidates = await this.candidateRepo.getCandidatesForBatchScreening(
      userId,
      {
        jobId: normalizedJobId,
        candidateIds: validatedCandidateIds,
        onlyUnscored: validatedCandidateIds ? false : force !== true,
      }
    );

    let evaluatedCount = 0;
    let skippedCount = 0;

    for (const candidate of candidates) {
      const candId = candidate.getId();
      const candJobId = candidate.getJobID();
      if (!candId || !candJobId) {
        skippedCount++;
        continue;
      }

      if (!jobCache.has(candJobId)) {
        const fetchedJob = await this.jobRepo.getById(candJobId);
        jobCache.set(candJobId, fetchedJob);
      }

      const jobEntity = jobCache.get(candJobId);
      if (!jobEntity) {
        skippedCount++;
        continue;
      }

      if (!contextCache.has(candJobId)) {
        const docs = await this.candidateRepo.getJobScreeningContextDocs(candJobId);
        contextCache.set(candJobId, docs);
      }

      const existingDocs = contextCache.get(candJobId) ?? [];
      const preserveHumanFeedback =
        candidate.getRlRecommendation()?.humanFeedback ?? null;

      const rlRecommendation = await this.screeningSvc.evaluateCandidateForJob(
        candidate,
        jobEntity,
        {
          existingDocs,
          preserveHumanFeedback,
        }
      );

      await this.candidateRepo.updateRlRecommendation(candId, rlRecommendation);

      // Đồng bộ snapshot trong contextCache để các hồ sơ cùng Job nhìn thấy trạng thái batch nhất quán
      const existingEntry = existingDocs.find(
        (d) => String(d._id ?? '') === candId
      );
      if (existingEntry) {
        existingEntry.rlRecommendation = {
          action: rlRecommendation.action,
          score: rlRecommendation.score,
        };
      }

      evaluatedCount++;
    }

    return { evaluatedCount, skippedCount };
  }
}
