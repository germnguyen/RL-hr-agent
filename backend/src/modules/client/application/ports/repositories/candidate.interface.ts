import type {
  CandidateEntity,
  CandidateStatus,
  VerificationStatus,
  IPersonal,
  IRlHumanFeedback,
  IRlRecommendation,
} from '../../../domain/candidate';
import type { IJobCandidateContextDoc } from '../services/dqn-screening.service';

export interface ICandidateData {
  jobID?: string;
  addedBy?: string;
  status?: CandidateStatus;
  verificationStatus?: VerificationStatus;
  objective?: string;
  fullTextContent?: string;
  personal?: Record<string, unknown>;
  educations?: unknown[];
  experiences?: unknown[];
  projects?: unknown[];
}

export interface IStatus {
  status?: CandidateStatus;
  verificationStatus?: VerificationStatus;
}

export interface ICanidateWithScore {
  id: string;
  personal: Partial<IPersonal>;
  matchingScore: number | null;
  status?: CandidateStatus;
  rlRecommendation?: IRlRecommendation | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IBatchScreeningFilter {
  jobId?: string;
  candidateIds?: string[];
  onlyUnscored?: boolean;
}

export interface ICandidateReadRepo {
  getById(id: string): Promise<CandidateEntity | null>;

  getCandidates(userID: string, jobID?: string): Promise<CandidateEntity[]>;

  getCandidatesForBatchScreening(
    userID: string,
    filter: IBatchScreeningFilter
  ): Promise<CandidateEntity[]>;

  getJobScreeningContextDocs(jobID: string): Promise<IJobCandidateContextDoc[]>;

  checkExistsCandidate(email: string): Promise<boolean>;

  findByEmail(email: string): Promise<CandidateEntity | null>;

  countForStatistics(userId: string, startDate?: Date, endDate?: Date, status?: string): Promise<number>;

  getForStatistics(userId: string, startDate?: Date, endDate?: Date, status?: string): Promise<{ createdAt?: Date, updatedAt?: Date }[]>;

  getCanidateByJob(jobID: string, userID?: string): Promise<ICanidateWithScore[]>;
}

export interface ICandidateWriteRepo {
  create(candidate: CandidateEntity): Promise<CandidateEntity | null>;

  updateStatus(candidateID: string, status: IStatus): Promise<void>;

  update(candidate: CandidateEntity): Promise<CandidateEntity | null>;

  updateRlRecommendation(
    candidateID: string,
    rlRecommendation: IRlRecommendation
  ): Promise<void>;

  recordRlFeedback(
    candidateID: string,
    userID: string,
    feedback: IRlHumanFeedback,
    applyStatus?: boolean
  ): Promise<boolean>;
}