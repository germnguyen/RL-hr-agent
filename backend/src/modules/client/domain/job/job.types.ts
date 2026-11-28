export interface IJobSummary {
  id?: string;
  title: string;
  status: boolean;
  requirements: string[];
  interviewQuota?: number;
  createdAt?: Date;
}

export interface IJobDetail extends IJobSummary {
  description: string;
  requirements: string[];
  interviewQuota?: number;
  userID: string;
  deleted: boolean;
}

export interface IJobProps {
  id?: string;
  title: string;
  userID: string;
  description: string;
  requirements: string[];
  interviewQuota?: number;
  status: boolean;
  deleted: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
