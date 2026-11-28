import {
  filterAndSortCandidates,
  type ICandidateScreeningQuery,
  type ICandidateSummaryProfile,
} from '../../../domain/candidate';
import type { ICandidateReadRepo } from '../../../application/ports/repositories/candidate.interface';

export class GetCandidatesUseCase {
  constructor(private readonly candidateRepo: ICandidateReadRepo) { }

  async execute(
    userID: string,
    options?: ICandidateScreeningQuery
  ): Promise<ICandidateSummaryProfile[]> {
    const candidates = await this.candidateRepo.getCandidates(userID, options?.jobId);
    const summaries = candidates.map((c) => c.getSummaryProfile());

    return filterAndSortCandidates(summaries, options, 'newest');
  }
}