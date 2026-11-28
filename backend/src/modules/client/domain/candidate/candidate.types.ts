export enum CandidateStatus {
  APPLIED = "applied",
  SCREENING = "screening",
  INTERVIEW = "interview",
  OFFER = "offer",
}

export enum VerificationStatus {
  UNVERIFIED = "unverified",
  VERIFIED = "verified",
  RISKY = "risky",
}

export interface IPersonal {
  fullName: string;
  email: string;
  phone: string;
  avatar: string;
  cvLink: string;
  githubLink: string;
  socialLinks: Record<string, string>;
}

export interface IEducation {
  school: string;
  degree: string;
  major: string;
  gpa: string;
  period: string;
}

export interface IExperience {
  company: string;
  position: string;
  duration: string;
  description: string;
  techStack: string[];
}

export interface IProject {
  title: string;
  description: string;
  techStack: string[];
  projectLink: string;
}

export type RlActionLabel = "REJECT" | "ACCEPT" | "HOLD";
export type DqnFilterAction = RlActionLabel | "UNSCORED";
export type CandidateSortBy = "newest" | "dqn_priority";

export interface ICandidateScreeningQuery {
  jobId?: string;
  dqnAction?: DqnFilterAction;
  sortBy?: CandidateSortBy;
}

export interface IRlHumanFeedback {
  isAgree: boolean;
  humanAction: number;
  humanActionLabel: RlActionLabel;
  updatedAt?: Date;
}

export interface IRlRecommendation {
  action: number;
  actionLabel: RlActionLabel;
  score: number;
  qValues: {
    reject: number;
    accept: number;
    hold: number;
  };
  stateVector: number[];
  quotaContext?: {
    budgetK: number;
    kRemain: number;
    totalCandidates: number;
  };
  reasoning: string;
  humanFeedback?: IRlHumanFeedback | null;
  evaluatedAt?: Date;
}

export interface ICandidateSummaryProfile {
  id?: string | null;
  jobID: string | null;
  jobTitle: string;
  fullName: string;
  email: string;
  phone: string;
  cvLink: string;
  topSkills: string[];
  duration: string;
  isVerify?: boolean;
  status: CandidateStatus;
  verificationStatus: VerificationStatus;
  rlRecommendation?: IRlRecommendation | null;
  appliedAt: Date | undefined;
  updatedAt?: Date | undefined;
}

export interface ICandidateDetailProfile {
  id?: string | null;
  jobID: string | null;
  addedBy: string | null;
  status: CandidateStatus;
  verificationStatus: VerificationStatus;
  objective: string;
  fullTextContent?: string;
  personal: IPersonal;
  educations: IEducation[];
  experiences: IExperience[];
  projects: IProject[];
  allSkills: string[];
  duration: string;
  rlRecommendation?: IRlRecommendation | null;
  createdAt: Date | undefined;
  updatedAt: Date | undefined;
}

export interface ICandidateProps {
  id?: string | { toString(): string } | null;
  jobID?: string | { toString(): string } | null;
  jobTitle?: string;
  addedBy?: string | { toString(): string } | null;
  status: CandidateStatus;
  verificationStatus?: VerificationStatus;
  objective?: string;
  fullTextContent?: string;
  isVerify?: boolean;
  personal?: Partial<IPersonal>;
  educations?: Partial<IEducation>[];
  experiences?: Partial<IExperience>[];
  projects?: Partial<IProject>[];
  rlRecommendation?: IRlRecommendation | null;
  createdAt?: Date;
  updatedAt?: Date;
}
