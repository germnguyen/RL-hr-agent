import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import Candidate from '../../database/models/candidate.model';
import { CandidateEntity } from '../../../domain/candidate/candidate.entity';
import {
  VerificationStatus,
  type IRlRecommendation,
  type RlActionLabel,
} from '../../../domain/candidate/candidate.types';
import { JobEntity } from '../../../domain/job/job.entity';
import { DQNAgent } from '../core/dqnAgent';
import { CandidateScreeningEnv } from '../envs/dqn/candidateScreeningEnv';
import { CandidateAction } from '../envs/dqn/types';
import type {
  IDqnScreeningService,
  IEvaluateCandidateOptions,
  IJobCandidateContextDoc,
} from '../../../application/ports/services/dqn-screening.service';

let sharedAgentInstance: DQNAgent | null = null;

export const dqnWeightsPath = path.resolve(
  __dirname,
  '../../../../../../weights/dqn_baseline.json'
);

export function getOrInitDqnAgent(): DQNAgent {
  if (!sharedAgentInstance) {
    sharedAgentInstance = new DQNAgent();
    if (fs.existsSync(dqnWeightsPath)) {
      sharedAgentInstance.loadWeights(dqnWeightsPath);
    }
  }
  return sharedAgentInstance;
}

export function setDqnAgentInstance(agent: DQNAgent): void {
  sharedAgentInstance = agent;
}

export function saveDqnAgentWeights(agent?: DQNAgent): void {
  const target = agent ?? getOrInitDqnAgent();
  target.saveWeights(dqnWeightsPath);
}

const STOP_WORDS = new Set([
  'và', 'các', 'cho', 'với', 'của', 'trong', 'có', 'là', 'được', 'làm', 'việc',
  'kinh', 'nghiệm', 'năm', 'yêu', 'cầu', 'ứng', 'viên', 'tốt', 'nghiệp', 'biết',
  'sử', 'dụng', 'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have',
  'years', 'experience', 'work', 'working', 'good', 'knowledge', 'skills',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#.\s-]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.min(1, Math.max(0, val));
}

function round4(val: number): number {
  return Number(val.toFixed(4));
}

function parseExperienceYears(durationStr: string): number {
  if (!durationStr) return 0;
  const lower = durationStr.toLowerCase();
  let totalMonths = 0;

  const yearMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:năm|year|years|yr|yrs)/);
  const monthMatch = lower.match(/(\d+)\s*(?:tháng|month|months|mo|mos)/);

  if (yearMatch?.[1]) totalMonths += parseFloat(yearMatch[1]) * 12;
  if (monthMatch?.[1]) totalMonths += parseInt(monthMatch[1], 10);

  if (totalMonths === 0) {
    const years = lower.match(/\b(19|20)\d{2}\b/g);
    if (years && years.length >= 2) {
      const start = parseInt(years[0]!, 10);
      const end = parseInt(years[years.length - 1]!, 10);
      if (end >= start) totalMonths += Math.max(6, (end - start) * 12);
    } else if (
      years &&
      years.length === 1 &&
      (lower.includes('present') ||
        lower.includes('nay') ||
        lower.includes('hiện tại') ||
        lower.includes('now'))
    ) {
      const start = parseInt(years[0]!, 10);
      const current = new Date().getFullYear();
      if (current >= start) totalMonths += Math.max(6, (current - start) * 12);
    }
  }

  return totalMonths / 12;
}

function parseRequiredYears(job: JobEntity): number {
  const combined = `${job.getTitle()} ${job.getDescription()} ${job.getRequirements().join(' ')}`.toLowerCase();
  const match = combined.match(/(\d+(?:\.\d+)?)\s*\+?\s*(?:năm|year|years|yr|yrs)/);
  if (match?.[1]) {
    const parsed = parseFloat(match[1]);
    if (parsed > 0 && parsed <= 15) return parsed;
  }
  return 2;
}

function mapActionToLabel(action: CandidateAction): RlActionLabel {
  if (action === CandidateAction.ACCEPT) return 'ACCEPT';
  if (action === CandidateAction.HOLD) return 'HOLD';
  return 'REJECT';
}

export class DqnScreeningService implements IDqnScreeningService {
  /**
   * Trích xuất 16 đặc trưng nội tại của ứng viên so với JD (s1 -> s16)
   */
  public extractIntrinsicFeatures(candidate: CandidateEntity, job: JobEntity): number[] {
    const profile = candidate.getDetailProfile();
    const candidateSkills = (profile.allSkills ?? []).map((s) => s.toLowerCase().trim()).filter(Boolean);
    const cvText = [
      profile.objective,
      profile.fullTextContent,
      ...profile.experiences.map((e) => `${e.position} ${e.company} ${e.description} ${(e.techStack ?? []).join(' ')}`),
      ...profile.projects.map((p) => `${p.title} ${p.description} ${(p.techStack ?? []).join(' ')}`),
      ...profile.educations.map((ed) => `${ed.school} ${ed.degree} ${ed.major}`),
      candidateSkills.join(' '),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    const jobRequirements = job.getRequirements().map((r) => r.toLowerCase().trim()).filter(Boolean);
    const jobTokens = Array.from(new Set(tokenize(`${job.getTitle()} ${job.getDescription()} ${jobRequirements.join(' ')}`)));

    // s1: semanticSimilarity (tỷ lệ trùng khớp từ khóa ngữ nghĩa giữa JD và CV)
    let matchedJobTokens = 0;
    for (const token of jobTokens) {
      if (cvText.includes(token)) matchedJobTokens++;
    }
    const rawSem = jobTokens.length > 0 ? matchedJobTokens / jobTokens.length : 0.6;
    const s1_semanticSimilarity = clamp01(0.25 + rawSem * 0.7);

    // s2: techStackMatch (tỷ lệ khớp các yêu cầu kỹ năng cứng trong JD)
    let matchedReqs = 0;
    if (jobRequirements.length > 0) {
      for (const reqItem of jobRequirements) {
        const reqTokens = tokenize(reqItem);
        const directMatch =
          cvText.includes(reqItem) ||
          candidateSkills.some((sk) => reqItem.includes(sk) || sk.includes(reqItem));
        const tokenHit =
          reqTokens.length > 0 && reqTokens.some((tk) => cvText.includes(tk));
        if (directMatch || tokenHit) matchedReqs++;
      }
    }
    const s2_techStackMatch =
      jobRequirements.length > 0
        ? clamp01(matchedReqs / jobRequirements.length)
        : clamp01(candidateSkills.length / 8);

    // s3: experienceMatch & s7: workExperienceYears
    const totalYears = parseExperienceYears(profile.duration);
    const requiredYears = parseRequiredYears(job);
    const s3_experienceMatch = clamp01(
      totalYears > 0 ? totalYears / requiredYears : profile.projects.length > 0 ? 0.45 : 0.2
    );
    const s7_workExperienceYears = clamp01(totalYears / 10);

    // s4: educationLevel
    const eduText = profile.educations
      .map((e) => `${e.degree} ${e.major} ${e.school}`)
      .join(' ')
      .toLowerCase();
    let s4_educationLevel = 0.4;
    if (/(tiến sĩ|phd|doctor|thạc sĩ|master|msc)/.test(eduText)) {
      s4_educationLevel = 1.0;
    } else if (/(đại học|bachelor|kỹ sư|cử nhân|university|engineer)/.test(eduText)) {
      s4_educationLevel = 0.8;
    } else if (/(cao đẳng|college)/.test(eduText)) {
      s4_educationLevel = 0.5;
    }

    // s5: projectScore & s8: completedProjects
    const projectCount = profile.projects.length;
    const richProjects = profile.projects.filter(
      (p) => (p.techStack?.length ?? 0) > 0 || Boolean(p.projectLink)
    ).length;
    const s5_projectScore = clamp01(projectCount * 0.25 + richProjects * 0.15);
    const s8_completedProjects = clamp01(projectCount / 20);

    // s6: bonusSkills (kỹ năng bổ sung không nằm trong requirement cơ bản)
    const extraSkills = candidateSkills.filter(
      (sk) => !jobRequirements.some((req) => req.includes(sk))
    );
    const s6_bonusSkills = clamp01(extraSkills.length / 5);

    // s9: gpa (chuẩn hóa về thang 4.0)
    let gpaNorm = 0.7;
    for (const edu of profile.educations) {
      const numMatch = String(edu.gpa || '').match(/(\d+(?:\.\d+)?)/);
      if (numMatch?.[1]) {
        let gpaVal = parseFloat(numMatch[1]);
        if (gpaVal > 4 && gpaVal <= 10) gpaVal = gpaVal / 2.5;
        if (gpaVal > 0 && gpaVal <= 4) {
          gpaNorm = clamp01(gpaVal / 4.0);
          break;
        }
      }
    }
    const s9_gpa = gpaNorm;

    // s10: githubStars & s11: pinnedRepos (ước lượng ban đầu trước khi Nanobrowser crawl)
    const hasGithub = Boolean(profile.personal?.githubLink?.trim());
    const s10_githubStars = hasGithub ? 0.45 : 0.0;
    const s11_pinnedRepos = hasGithub ? 0.5 : 0.0;

    // s12: verificationStatus
    let s12_verificationStatus = 0.0;
    if (profile.verificationStatus === VerificationStatus.VERIFIED) {
      s12_verificationStatus = 1.0;
    } else if (profile.verificationStatus === VerificationStatus.RISKY) {
      s12_verificationStatus = -1.0;
    }

    // s13: redFlags (lúc mới upload mặc định 0)
    const s13_redFlags = 0.0;

    // s14: jobStability
    const expCount = profile.experiences.length;
    const s14_jobStability =
      expCount > 0 ? clamp01(Math.max(0.35, totalYears / expCount / 5)) : 0.4;

    // s15: contactCompletion
    let contactPoints = 0;
    if (profile.personal?.email) contactPoints++;
    if (profile.personal?.phone) contactPoints++;
    if (
      hasGithub ||
      profile.personal?.socialLinks?.linkedin ||
      profile.personal?.socialLinks?.facebook
    ) {
      contactPoints++;
    }
    const s15_contactCompletion = clamp01(contactPoints / 3);

    // s16: locationMatch
    const s16_locationMatch = 0.75;

    return [
      round4(s1_semanticSimilarity),
      round4(s2_techStackMatch),
      round4(s3_experienceMatch),
      round4(s4_educationLevel),
      round4(s5_projectScore),
      round4(s6_bonusSkills),
      round4(s7_workExperienceYears),
      round4(s8_completedProjects),
      round4(s9_gpa),
      round4(s10_githubStars),
      round4(s11_pinnedRepos),
      round4(s12_verificationStatus),
      round4(s13_redFlags),
      round4(s14_jobStability),
      round4(s15_contactCompletion),
      round4(s16_locationMatch),
    ];
  }

  /**
   * Kết hợp 16 đặc trưng nội tại + 8 đặc trưng ngữ cảnh hạn ngạch -> chạy DQN suy luận
   */
  public async evaluateCandidateForJob(
    candidate: CandidateEntity,
    job: JobEntity,
    options?: IEvaluateCandidateOptions
  ): Promise<IRlRecommendation> {
    const features16 = this.extractIntrinsicFeatures(candidate, job);
    const score = CandidateScreeningEnv.computeScoreFromFeatures(features16);

    const budgetK = job.getInterviewQuota() || 5;
    const jobId = job.getId();
    const candidateId = candidate.getId();

    let existingDocs: IJobCandidateContextDoc[] = [];

    if (options?.existingDocs) {
      existingDocs = options.existingDocs.filter(
        (doc) => !candidateId || String(doc._id ?? '') !== candidateId
      );
    } else if (
      jobId &&
      mongoose.Types.ObjectId.isValid(jobId) &&
      mongoose.connection.readyState === 1
    ) {
      const query: Record<string, unknown> = {
        jobID: new mongoose.Types.ObjectId(jobId),
      };
      if (candidateId && mongoose.Types.ObjectId.isValid(candidateId)) {
        query._id = { $ne: new mongoose.Types.ObjectId(candidateId) };
      }
      existingDocs = await Candidate.find(query)
        .select('status rlRecommendation')
        .lean<IJobCandidateContextDoc[]>();
    }

    const acceptedDocs = existingDocs.filter(
      (doc) =>
        doc.status === 'interview' ||
        doc.status === 'offer' ||
        doc.rlRecommendation?.action === CandidateAction.ACCEPT
    );
    const rejectedDocs = existingDocs.filter(
      (doc) => doc.rlRecommendation?.action === CandidateAction.REJECT
    );

    const kRemain = Math.max(0, budgetK - acceptedDocs.length);
    const totalCandidates = existingDocs.length + 1;
    const poolDenominator = Math.max(totalCandidates, 10);
    const nRemain = 1;

    const kRemainRatio = budgetK > 0 ? kRemain / budgetK : 0;
    const nRemainRatio = clamp01(nRemain / poolDenominator);
    const scarcityRatio = clamp01(kRemain / (nRemain + 1));

    const avgAcceptedScore =
      acceptedDocs.length > 0
        ? acceptedDocs.reduce((acc, doc) => acc + (doc.rlRecommendation?.score ?? 75), 0) /
          (acceptedDocs.length * 100)
        : 0;

    const avgRejectedScore =
      rejectedDocs.length > 0
        ? rejectedDocs.reduce((acc, doc) => acc + (doc.rlRecommendation?.score ?? 50), 0) /
          (rejectedDocs.length * 100)
        : 0;

    const acceptanceRate = acceptedDocs.length / (existingDocs.length + 1);
    const progressRatio = clamp01(existingDocs.length / poolDenominator);
    const urgencyFlag = nRemain <= kRemain && kRemain > 0 ? 1.0 : 0.0;

    const stateVector = [
      ...features16,
      round4(kRemainRatio),
      round4(nRemainRatio),
      round4(scarcityRatio),
      round4(avgAcceptedScore),
      round4(avgRejectedScore),
      round4(acceptanceRate),
      round4(progressRatio),
      round4(urgencyFlag),
    ];

    const agent = getOrInitDqnAgent();
    const rawQValues = agent.getQValues(stateVector);
    const action = agent.selectAction(stateVector, 0.0);
    const actionLabel = mapActionToLabel(action);

    const qValues = {
      reject: Number((rawQValues[0] ?? 0).toFixed(2)),
      accept: Number((rawQValues[1] ?? 0).toFixed(2)),
      hold: Number((rawQValues[2] ?? 0).toFixed(2)),
    };

    let reasoning = '';
    if (action === CandidateAction.ACCEPT) {
      reasoning =
        score >= 85
          ? `Nhân tài nổi bật (${score}/100) — Q(ACCEPT)=${qValues.accept} vượt trội, còn ${kRemain}/${budgetK} suất phỏng vấn.`
          : `Hồ sơ phù hợp với JD (${score}/100) — Q(ACCEPT)=${qValues.accept} cao nhất trong ${kRemain}/${budgetK} suất còn lại.`;
    } else if (action === CandidateAction.HOLD) {
      reasoning = `Hồ sơ tiềm năng (${score}/100) — Q(HOLD)=${qValues.hold} đề xuất tạm giữ để so sánh thêm (còn ${kRemain}/${budgetK} suất).`;
    } else {
      reasoning =
        kRemain === 0
          ? `Đã hết hạn ngạch ${budgetK} suất phỏng vấn (điểm ${score}/100) — Q(REJECT)=${qValues.reject}.`
          : `Mức độ khớp JD còn hạn chế (${score}/100) — Q(REJECT)=${qValues.reject} vượt Q(ACCEPT)=${qValues.accept}.`;
    }

    return {
      action,
      actionLabel,
      score,
      qValues,
      stateVector,
      quotaContext: {
        budgetK,
        kRemain,
        totalCandidates,
      },
      reasoning,
      humanFeedback: options?.preserveHumanFeedback ?? null,
      evaluatedAt: new Date(),
    };
  }
}
