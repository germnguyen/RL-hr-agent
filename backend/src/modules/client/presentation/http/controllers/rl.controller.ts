import { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { CandidateRepository } from '../../../infrastructure/database/repositories/candidate.repository';
import { JobRepository } from '../../../infrastructure/database/repositories/job.repository';
import { CandidateScreeningEnv } from '../../../infrastructure/rl/envs/dqn/candidateScreeningEnv';
import { DQNAgent } from '../../../infrastructure/rl/core/dqnAgent';
import {
  CandidateAction,
  CandidatePoolItem,
} from '../../../infrastructure/rl/envs/dqn/types';
import {
  DqnScreeningService,
  getOrInitDqnAgent,
  saveDqnAgentWeights,
  setDqnAgentInstance,
} from '../../../infrastructure/rl/services/dqnScreening.service';
import {
  BatchScreeningValidationError,
  EvaluateCandidatesDqnUseCase,
} from '../../../application/use-cases/candidate/evaluate-candidates-dqn.use-case';

const synthPath = path.resolve(
  __dirname,
  '../../../infrastructure/rl/data/synthetic_candidates.json'
);
const realPath = path.resolve(
  __dirname,
  '../../../infrastructure/rl/data/real_candidates.json'
);

const candidateRepository = new CandidateRepository();
const jobRepository = new JobRepository();
const dqnScreeningService = new DqnScreeningService();

const VALID_ACTIONS = new Set([
  CandidateAction.REJECT,
  CandidateAction.ACCEPT,
  CandidateAction.HOLD,
]);

function isValidDiscreteAction(action: unknown): action is CandidateAction {
  return typeof action === 'number' && Number.isInteger(action) && VALID_ACTIONS.has(action);
}

export const getDatasetsHandler = async (req: Request, res: Response): Promise<void> => {
  try {
    const synthData: CandidatePoolItem[] = JSON.parse(fs.readFileSync(synthPath, 'utf-8'));
    const realData: CandidatePoolItem[] = JSON.parse(fs.readFileSync(realPath, 'utf-8'));

    res.status(200).json({
      success: true,
      message: 'Lấy dữ liệu thành công',
      synthetic: synthData,
      real: realData,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || 'Lỗi khi tải tập dữ liệu',
    });
  }
};

export const trainDqnHandler = async (req: Request, res: Response): Promise<void> => {
  try {
    const episodes = Number(req.body.episodes) || 100;
    const env = new CandidateScreeningEnv({
      defaultBudgetK: 5,
      defaultPoolSize: 30,
      terminateOnQuotaFilled: true,
    });

    const agent = new DQNAgent({
      learningRate: 0.0005,
      gamma: 0.95,
      epsilonStart: 1.0,
      epsilonEnd: 0.05,
      epsilonDecay: 0.985,
    });

    const history = await agent.train(env, Math.min(300, Math.max(10, episodes)));

    saveDqnAgentWeights(agent);
    setDqnAgentInstance(agent);

    res.status(200).json({
      success: true,
      message: `Huấn luyện thành công ${episodes} episodes!`,
      history,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || 'Lỗi trong quá trình huấn luyện DQN',
    });
  }
};

export const simulateScreeningHandler = async (req: Request, res: Response): Promise<void> => {
  try {
    const datasetType = req.body.datasetType === 'real' ? 'real' : 'synthetic';
    const budgetK = Number(req.body.budgetK) || 5;

    const dataFilePath = datasetType === 'real' ? realPath : synthPath;
    const candidatePool: CandidatePoolItem[] = JSON.parse(
      fs.readFileSync(dataFilePath, 'utf-8')
    );

    const agent = getOrInitDqnAgent();

    const env = new CandidateScreeningEnv({
      defaultBudgetK: budgetK,
      defaultPoolSize: candidatePool.length,
      terminateOnQuotaFilled: true,
    });

    let state = env.init(candidatePool, budgetK);
    let done = false;
    let stepCount = 0;
    const evaluatedDecisions: any[] = [];

    while (!done && stepCount < candidatePool.length) {
      const currentCand = candidatePool[stepCount];
      if (!currentCand) break;

      const qValues = agent.getQValues(state);
      const action = agent.selectAction(state, 0.0);
      const stepResult = env.step(action);

      let actionLabel = 'REJECT';
      let reasoning = 'Điểm chưa đạt chuẩn phỏng vấn (dưới 75)';
      if (action === CandidateAction.ACCEPT) {
        actionLabel = 'ACCEPT';
        reasoning =
          currentCand.score >= 85
            ? 'Nhân tài xuất sắc - Q(ACCEPT) vượt trội'
            : 'Hồ sơ đạt chuẩn phỏng vấn';
      } else if (action === CandidateAction.HOLD) {
        actionLabel = 'HOLD';
        reasoning = 'Hồ sơ tiềm năng, tạm giữ xem xét sau';
      }

      evaluatedDecisions.push({
        step: stepCount + 1,
        candidateId: currentCand.id,
        name: currentCand.name,
        score: currentCand.score,
        tier: (currentCand.rawInfo as any)?.tier ?? 'N/A',
        rawInfo: currentCand.rawInfo,
        state: [...state],
        qValues: qValues.map((v) => Number(v.toFixed(2))),
        action,
        actionLabel,
        reward: Number(stepResult.reward.toFixed(2)),
        kRemain: env.getKRemain(),
        reasoning,
        status: 'evaluated',
      });

      state = stepResult.state;
      done = stepResult.done;
      stepCount++;
    }

    const allDecisions = [...evaluatedDecisions];
    for (let i = stepCount; i < candidatePool.length; i++) {
      const unScreened = candidatePool[i];
      if (!unScreened) continue;
      allDecisions.push({
        step: i + 1,
        candidateId: unScreened.id,
        name: unScreened.name,
        score: unScreened.score,
        tier: (unScreened.rawInfo as any)?.tier ?? 'N/A',
        rawInfo: unScreened.rawInfo,
        qValues: [0, 0, 0],
        action: -1,
        actionLabel: 'SKIPPED',
        reward: 0,
        kRemain: 0,
        reasoning: 'Đã tuyển đủ chỉ tiêu K suất phỏng vấn - Bỏ qua xét duyệt',
        status: 'skipped',
      });
    }

    const accepted = env.getAcceptedCandidates();
    const rejected = env.getRejectedCandidates();
    const held = env.getHeldCandidates();
    const avgScore =
      accepted.length > 0
        ? accepted.reduce((acc, c) => acc + c.score, 0) / accepted.length
        : 0;

    res.status(200).json({
      success: true,
      datasetType,
      budgetK,
      totalCandidates: candidatePool.length,
      decisions: allDecisions,
      summary: {
        totalAccepted: accepted.length,
        totalRejected: rejected.length,
        totalHeld: held.length,
        totalSkipped: candidatePool.length - stepCount,
        avgAcceptedScore: Number(avgScore.toFixed(1)),
        totalReward: Number(env.getEpisodeReward().toFixed(2)),
        quotaFilled: accepted.length >= budgetK,
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || 'Lỗi khi chạy mô phỏng sàng lọc',
    });
  }
};

export const feedbackHandler = async (req: Request, res: Response): Promise<void> => {
  try {
    const { candidateId, state, originalAction, humanAction, isAgree, applyStatus } =
      req.body || {};

    if (
      !Array.isArray(state) ||
      !isValidDiscreteAction(originalAction) ||
      !isValidDiscreteAction(humanAction)
    ) {
      res.status(400).json({
        success: false,
        message: 'Thiếu hoặc sai định dạng tham số feedback!',
      });
      return;
    }

    const candIdStr = candidateId !== undefined ? String(candidateId) : '';
    const isRealDbCandidate =
      Boolean(candIdStr) && mongoose.Types.ObjectId.isValid(candIdStr);

    if (isRealDbCandidate) {
      const userID = res.locals?.user?.id?.toString() || '';
      if (!userID) {
        res.status(401).json({
          success: false,
          message: 'Vui lòng đăng nhập để cập nhật phản hồi ứng viên.',
        });
        return;
      }

      const humanActionLabel =
        humanAction === CandidateAction.ACCEPT
          ? 'ACCEPT'
          : humanAction === CandidateAction.HOLD
            ? 'HOLD'
            : 'REJECT';

      const updated = await candidateRepository.recordRlFeedback(
        candIdStr,
        userID,
        {
          isAgree: Boolean(isAgree),
          humanAction,
          humanActionLabel,
          updatedAt: new Date(),
        },
        applyStatus === true
      );

      if (!updated) {
        res.status(404).json({
          success: false,
          message: 'Không tìm thấy ứng viên thuộc quyền quản lý của bạn!',
        });
        return;
      }
    }

    const agent = getOrInitDqnAgent();
    const result = agent.learnFromHumanFeedback(
      state,
      originalAction,
      humanAction,
      Boolean(isAgree)
    );

    saveDqnAgentWeights(agent);

    res.status(200).json({
      success: true,
      candidateId,
      message: isAgree
        ? 'HR đồng ý: Đã củng cố trọng số cho hành động này (+2.0)'
        : 'HR đã sửa quyết định: Đã phạt hành động cũ và học hành động mới từ HR',
      reward: result.reward,
      oldQValues: result.oldQValues.map((v) => Number(v.toFixed(3))),
      newQValues: result.newQValues.map((v) => Number(v.toFixed(3))),
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || 'Lỗi xử lý phản hồi người dùng',
    });
  }
};

export const evaluateCandidatesHandler = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = res.locals?.user?.id?.toString() || '';
    const { candidateIds, jobId, force } = (req.body || {}) as {
      candidateIds?: string[];
      jobId?: string;
      force?: boolean;
    };

    const useCase = new EvaluateCandidatesDqnUseCase(
      candidateRepository,
      jobRepository,
      dqnScreeningService
    );

    const { evaluatedCount, skippedCount } = await useCase.execute({
      userId,
      candidateIds,
      jobId,
      force,
    });

    res.status(200).json({
      success: true,
      evaluatedCount,
      skippedCount,
      message: `Đã chạy DQN sàng lọc cho ${evaluatedCount} ứng viên${skippedCount > 0 ? ` (bỏ qua ${skippedCount} hồ sơ chưa gắn Job)` : ''}.`,
    });
  } catch (error: unknown) {
    if (error instanceof BatchScreeningValidationError) {
      res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
      return;
    }
    const e = error as { message?: string };
    res.status(500).json({
      success: false,
      message: e.message || 'Lỗi khi chạy DQN sàng lọc hàng loạt',
    });
  }
};
