import {
  filterAndSortCandidates,
  type ICandidateScreeningQuery,
} from '../../../domain/candidate';
import {
  ICandidateReadRepo,
  ICanidateWithScore,
} from '../../../application/ports/repositories/candidate.interface';

export interface IGetCandidateByJobOptions
  extends Omit<ICandidateScreeningQuery, 'jobId'> {
  userID?: string;
}

export class GetCanidateByJobUseCase {
  constructor(
    private readonly candidateRepo: ICandidateReadRepo
  ) { }

  async execute(
    jobID: string,
    options?: IGetCandidateByJobOptions
  ): Promise<ICanidateWithScore[]> {
    const candidatesWithScore = await this.candidateRepo.getCanidateByJob(
      jobID,
      options?.userID
    );

    return filterAndSortCandidates(
      candidatesWithScore,
      {
        dqnAction: options?.dqnAction,
        sortBy: options?.sortBy,
      },
      'dqn_priority'
    );
  }
}