/**
 * ============================================================================
 * FILE: ppo.controller.ts
 * MỤC ĐÍCH: Controller Express phục vụ huấn luyện, mô phỏng và truy xuất
 *           dữ liệu kiểm chứng GitHub bằng thuật toán PPO (Thuật toán 2).
 * ============================================================================
 */

import { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { GitHubVerificationEnv } from '../envs/ppo/githubVerificationEnv';
import { GitHubAction, ProfileArchetype } from '../envs/ppo/types';
import { PPOAgent } from '../core/ppoAgent';
import { PPOTrainingMetric } from '../core/types';
import { GitHubProfileDatasetItem } from '../data/types';

let ppoAgentInstance: PPOAgent | null = null;
let baselineTrainingHistory: PPOTrainingMetric[] = [];

const ppoWeightsPath = path.resolve(__dirname, '../../../../../../weights/ppo_baseline.json');
const synthGithubPath = path.resolve(__dirname, '../data/synthetic_github_profiles.json');
const realGithubPath = path.resolve(__dirname, '../data/real_github_profiles.json');

function getOrInitPpoAgent(): PPOAgent {
  if (!ppoAgentInstance) {
    ppoAgentInstance = new PPOAgent();
    if (fs.existsSync(ppoWeightsPath)) {
      baselineTrainingHistory = ppoAgentInstance.loadWeights(ppoWeightsPath);
    }
  }
  return ppoAgentInstance;
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

/**
 * [GET] /rl/ppo/datasets
 * Trả về danh sách hồ sơ GitHub của cả 2 tập dữ liệu TH1 (Ảo) và TH2 (Thật)
 */
export const getPpoDatasetsHandler = async (req: Request, res: Response): Promise<void> => {
  try {
    const synthetic = JSON.parse(
      fs.readFileSync(synthGithubPath, 'utf-8')
    ) as GitHubProfileDatasetItem[];
    const real = JSON.parse(
      fs.readFileSync(realGithubPath, 'utf-8')
    ) as GitHubProfileDatasetItem[];

    res.status(200).json({
      success: true,
      message: 'Lấy tập dữ liệu GitHub PPO thành công',
      synthetic,
      real,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || 'Lỗi khi tải tập dữ liệu GitHub PPO',
    });
  }
};

/**
 * [POST] /rl/ppo/train
 * Kích hoạt huấn luyện mô hình PPO Actor-Critic trực tiếp từ giao diện web
 */
export const trainPpoHandler = async (req: Request, res: Response): Promise<void> => {
  try {
    const episodes = Math.round(clampNumber(req.body?.episodes, 200, 20, 500));
    const useActionMasking =
      req.body?.useActionMasking !== undefined ? Boolean(req.body.useActionMasking) : true;
    const clipEpsilon = clampNumber(req.body?.clipEpsilon, 0.2, 0.05, 0.5);
    const gamma = clampNumber(req.body?.gamma, 0.99, 0.5, 0.999);
    const gaeLambda = clampNumber(req.body?.gaeLambda, 0.95, 0.5, 1.0);
    const learningRate = clampNumber(req.body?.learningRate, 0.003, 0.0001, 0.05);

    const env = new GitHubVerificationEnv({ stochastic: false });
    const agent = new PPOAgent({
      stateDim: 12,
      actionDim: 5,
      hiddenDims: [64, 32],
      learningRate,
      criticLearningRate: Math.min(0.05, learningRate * 1.6),
      gamma,
      gaeLambda,
      clipEpsilon,
      valueLossCoef: 0.5,
      entropyCoef: 0.01,
      ppoEpochs: 4,
      miniBatchSize: 16,
      rolloutSteps: 32,
      maxGradNorm: 0.5,
      useActionMasking,
    });

    const history = agent.train(env, episodes);

    // Lưu trọng số và cập nhật singleton runtime
    agent.saveWeights(ppoWeightsPath, history);
    ppoAgentInstance = agent;
    baselineTrainingHistory = history;

    const tail = history.slice(-20);
    const tailLen = Math.max(1, tail.length);
    const lastMetric = history[history.length - 1];

    const summary = {
      episodes,
      finalAvgReward: Number(
        (tail.reduce((acc, m) => acc + m.reward, 0) / tailLen).toFixed(2)
      ),
      finalAvgSteps: Number(
        (tail.reduce((acc, m) => acc + m.steps, 0) / tailLen).toFixed(2)
      ),
      finalSuccessRate: Number(
        ((tail.filter((m) => m.success).length / tailLen) * 100).toFixed(1)
      ),
      finalEntropy: Number((lastMetric?.entropy ?? 0).toFixed(4)),
      finalPolicyLoss: Number((lastMetric?.policyLoss ?? 0).toFixed(4)),
      finalValueLoss: Number((lastMetric?.valueLoss ?? 0).toFixed(4)),
    };

    res.status(200).json({
      success: true,
      message: `Huấn luyện PPO thành công ${episodes} episodes!`,
      config: agent.config,
      history,
      summary,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || 'Lỗi trong quá trình huấn luyện PPO',
    });
  }
};

/**
 * [POST] /rl/ppo/simulate
 * Chạy suy luận PPO trên tập dữ liệu TH1 hoặc TH2, trả về trace từng bước
 */
export const simulatePpoVerificationHandler = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const datasetType = req.body?.datasetType === 'real' ? 'real' : 'synthetic';
    const deterministic =
      req.body?.deterministic !== undefined ? Boolean(req.body.deterministic) : true;

    const agent = getOrInitPpoAgent();
    const effectiveMasking =
      req.body?.useActionMasking !== undefined
        ? Boolean(req.body.useActionMasking)
        : agent.config.useActionMasking;

    const dataFilePath = datasetType === 'real' ? realGithubPath : synthGithubPath;
    const profiles = JSON.parse(
      fs.readFileSync(dataFilePath, 'utf-8')
    ) as GitHubProfileDatasetItem[];

    const env = new GitHubVerificationEnv({ stochastic: false });

    const archetypes: ProfileArchetype[] = [
      'standard_pinned',
      'no_pinned',
      'rich_bio_readme',
      'error_404',
    ];
    const byArchetype: Record<
      ProfileArchetype,
      { total: number; successCount: number; totalSteps: number; totalReward: number }
    > = {
      standard_pinned: { total: 0, successCount: 0, totalSteps: 0, totalReward: 0 },
      no_pinned: { total: 0, successCount: 0, totalSteps: 0, totalReward: 0 },
      rich_bio_readme: { total: 0, successCount: 0, totalSteps: 0, totalReward: 0 },
      error_404: { total: 0, successCount: 0, totalSteps: 0, totalReward: 0 },
    };

    let successCount = 0;
    let totalSteps = 0;
    let totalReward = 0;
    let totalCompletion = 0;
    let error404Total = 0;
    let error404Detected = 0;

    const results = profiles.map((profile) => {
      let state = env.init(profile.archetype, profile);
      let done = false;
      let steps = 0;
      let epReward = 0;
      let lastStatus = '';

      const trace: Array<{
        step: number;
        pageBefore: string;
        pageAfter: string;
        stateBefore: number[];
        action: number;
        actionName: string;
        probs: number[];
        actionMask: boolean[];
        valueEstimate: number;
        entropy: number;
        reward: number;
        actionStatus: string;
        message: string;
        done: boolean;
        completionRatio: number;
      }> = [];

      while (!done && steps < 10) {
        const pageBefore = env.getCurrentPage();
        const stateBefore = [...state];
        const actionMask = env.getActionMask();
        const out = agent.selectAction(
          stateBefore,
          actionMask,
          deterministic,
          effectiveMasking
        );

        const stepRes = env.step(out.action);
        const pageAfter = env.getCurrentPage();
        const actionStatus = String(stepRes.info.actionStatus ?? '');
        const message = String(stepRes.info.message ?? actionStatus);

        steps += 1;
        epReward += stepRes.reward;
        state = stepRes.state;
        done = stepRes.done;
        lastStatus = actionStatus;

        trace.push({
          step: steps,
          pageBefore,
          pageAfter,
          stateBefore,
          action: out.action,
          actionName: GitHubAction[out.action] ?? `ACTION_${out.action}`,
          probs: out.probs.map((p) => Number(p.toFixed(3))),
          actionMask: [...actionMask],
          valueEstimate: Number(out.value.toFixed(2)),
          entropy: Number(out.entropy.toFixed(3)),
          reward: Number(stepRes.reward.toFixed(2)),
          actionStatus,
          message,
          done,
          completionRatio: Number((state[11] ?? 0).toFixed(2)),
        });
      }

      const success = profile.is404
        ? lastStatus === 'DỪNG_404_THÀNH_CÔNG'
        : lastStatus === 'HOÀN_TẤT_XÁC_THỰC_THÀNH_CÔNG';

      const outcome = profile.is404
        ? success
          ? 'ABORTED_404_CORRECTLY'
          : 'FAILED_OR_INCOMPLETE'
        : success
          ? 'VERIFIED_SUCCESS'
          : 'FAILED_OR_INCOMPLETE';

      const completionRatio = profile.is404
        ? success
          ? 1
          : 0
        : Number((state[11] ?? 0).toFixed(2));

      if (profile.is404) {
        error404Total += 1;
        if (success) error404Detected += 1;
      }

      if (success) successCount += 1;
      totalSteps += steps;
      totalReward += epReward;
      totalCompletion += completionRatio;

      const archBucket = byArchetype[profile.archetype];
      if (archBucket) {
        archBucket.total += 1;
        if (success) archBucket.successCount += 1;
        archBucket.totalSteps += steps;
        archBucket.totalReward += epReward;
      }

      return {
        id: profile.id,
        candidateName: profile.candidateName,
        username: profile.username,
        githubUrl: profile.githubUrl,
        role: profile.role,
        school: profile.school,
        bio: profile.bio,
        totalStars: profile.totalStars,
        topLanguages: profile.topLanguages,
        archetype: profile.archetype,
        is404: profile.is404,
        hasPinnedSection: profile.hasPinnedSection,
        hasReadmeSection: profile.hasReadmeSection,
        notes: profile.notes,
        steps,
        totalReward: Number(epReward.toFixed(2)),
        completionRatio,
        success,
        outcome,
        actionSequence: trace.map((t) => t.actionName),
        trace,
      };
    });

    const totalProfiles = profiles.length;
    const denom = Math.max(1, totalProfiles);

    const archetypeSummary = archetypes.reduce(
      (acc, arch) => {
        const b = byArchetype[arch];
        const d = Math.max(1, b.total);
        acc[arch] = {
          total: b.total,
          successCount: b.successCount,
          successRate: b.total > 0 ? Number(((b.successCount / d) * 100).toFixed(1)) : 0,
          avgSteps: b.total > 0 ? Number((b.totalSteps / d).toFixed(2)) : 0,
          avgReward: b.total > 0 ? Number((b.totalReward / d).toFixed(2)) : 0,
        };
        return acc;
      },
      {} as Record<
        ProfileArchetype,
        {
          total: number;
          successCount: number;
          successRate: number;
          avgSteps: number;
          avgReward: number;
        }
      >
    );

    res.status(200).json({
      success: true,
      datasetType,
      useActionMasking: effectiveMasking,
      config: agent.config,
      profiles: results,
      summary: {
        totalProfiles,
        successCount,
        successRate: Number(((successCount / denom) * 100).toFixed(1)),
        avgSteps: Number((totalSteps / denom).toFixed(2)),
        avgReward: Number((totalReward / denom).toFixed(2)),
        avgCompletionRate: Number(((totalCompletion / denom) * 100).toFixed(1)),
        error404Total,
        error404Detected,
        error404Accuracy:
          error404Total > 0
            ? Number(((error404Detected / error404Total) * 100).toFixed(1))
            : 100,
      },
      byArchetype: archetypeSummary,
      trainingHistory: baselineTrainingHistory,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || 'Lỗi khi chạy mô phỏng kiểm chứng PPO',
    });
  }
};
