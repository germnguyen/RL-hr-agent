import { CandidatePoolItem } from '../envs/dqn/types';
import { MockGitHubProfile } from '../envs/ppo/types';

export interface DatasetFile {
  type: 'synthetic' | 'real';
  jobTitle: string;
  totalCandidates: number;
  candidates: CandidatePoolItem[];
}

export interface GitHubProfileDatasetItem extends MockGitHubProfile {
  id: string;
  candidateName: string;
  githubUrl: string;
  role: string;
  notes?: string;
}
