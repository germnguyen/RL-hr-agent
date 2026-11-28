import type { CandidateEntity, IRlHumanFeedback, IRlRecommendation } from '../../../domain/candidate';
import type { JobEntity } from '../../../domain/job/job.entity';

export interface IJobCandidateContextDoc {
  _id?: unknown;
  status?: string;
  rlRecommendation?: { action?: number; score?: number } | null;
}

export interface IEvaluateCandidateOptions {
  existingDocs?: IJobCandidateContextDoc[];
  preserveHumanFeedback?: IRlHumanFeedback | null;
}

export interface IDqnScreeningService {
  evaluateCandidateForJob(
    candidate: CandidateEntity,
    job: JobEntity,
    options?: IEvaluateCandidateOptions
  ): Promise<IRlRecommendation>;
}
