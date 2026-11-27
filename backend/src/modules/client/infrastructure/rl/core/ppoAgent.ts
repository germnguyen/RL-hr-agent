/**
 * ============================================================================
 * FILE: ppoAgent.ts
 * MỤC ĐÍCH: Hiện thực thuật toán Proximal Policy Optimization (PPO) theo kiến trúc
 *           Actor-Critic với Generalized Advantage Estimation (GAE), Clipped Surrogate
 *           Objective (L_CLIP), Value Loss, Entropy Bonus và Action Masking trên cây DOM.
 * TÀI LIỆU THAM CHIẾU: MDP.md (Phần 3: Thuật toán 2 - Kiểm chứng GitHub Nanobrowser)
 * ============================================================================
 */

import fs from 'fs';
import path from 'path';
import { GitHubVerificationEnv } from '../envs/ppo/githubVerificationEnv';
import { PPOFeedForwardNet } from './ppoNetwork';
import {
  PPOActionOutput,
  PPOAgentConfig,
  PPOTrainingMetric,
  PPOTransition,
  PPOWeightsPayload,
} from './types';

export class PPOAgent {
  public readonly config: Required<PPOAgentConfig>;
  public readonly actorNet: PPOFeedForwardNet;
  public readonly criticNet: PPOFeedForwardNet;

  constructor(customConfig?: PPOAgentConfig) {
    this.config = {
      stateDim: customConfig?.stateDim ?? 12,
      actionDim: customConfig?.actionDim ?? 5,
      hiddenDims: customConfig?.hiddenDims ?? [64, 32],
      learningRate: customConfig?.learningRate ?? 0.003,
      criticLearningRate: customConfig?.criticLearningRate ?? 0.005,
      gamma: customConfig?.gamma ?? 0.99,
      gaeLambda: customConfig?.gaeLambda ?? 0.95,
      clipEpsilon: customConfig?.clipEpsilon ?? 0.2,
      valueLossCoef: customConfig?.valueLossCoef ?? 0.5,
      entropyCoef: customConfig?.entropyCoef ?? 0.01,
      ppoEpochs: customConfig?.ppoEpochs ?? 4,
      miniBatchSize: customConfig?.miniBatchSize ?? 16,
      rolloutSteps: customConfig?.rolloutSteps ?? 32,
      maxGradNorm: customConfig?.maxGradNorm ?? 0.5,
      useActionMasking: customConfig?.useActionMasking ?? true,
    };

    this.actorNet = new PPOFeedForwardNet(
      this.config.stateDim,
      this.config.hiddenDims,
      this.config.actionDim
    );

    this.criticNet = new PPOFeedForwardNet(
      this.config.stateDim,
      this.config.hiddenDims,
      1
    );
  }

  /**
   * Softmax có áp dụng Action Masking theo MDP.md §3.6:
   * Các hành động không hợp lệ bị gán logit = -Infinity (xác suất = 0).
   */
  public static maskedSoftmax(
    logits: number[],
    mask?: boolean[]
  ): { probs: number[]; validMask: boolean[] } {
    const n = logits.length;
    const hasAnyValid = Array.isArray(mask) && mask.length === n && mask.some(Boolean);
    const validMask = hasAnyValid
      ? mask.map((v) => Boolean(v))
      : new Array<boolean>(n).fill(true);

    let maxLogit = -Infinity;
    for (let j = 0; j < n; j++) {
      if (validMask[j]) {
        const val = logits[j] ?? 0;
        if (val > maxLogit) {
          maxLogit = val;
        }
      }
    }

    const exps = new Array<number>(n).fill(0);
    let sumExp = 0;
    for (let j = 0; j < n; j++) {
      if (validMask[j]) {
        const e = Math.exp((logits[j] ?? 0) - maxLogit);
        exps[j] = e;
        sumExp += e;
      }
    }

    const probs = new Array<number>(n).fill(0);
    if (sumExp > 0) {
      for (let j = 0; j < n; j++) {
        probs[j] = validMask[j] ? (exps[j] ?? 0) / sumExp : 0;
      }
    } else {
      const validCount = validMask.filter(Boolean).length || n;
      for (let j = 0; j < n; j++) {
        probs[j] = validMask[j] ? 1.0 / validCount : 0;
      }
    }

    return { probs, validMask };
  }

  /**
   * Tính Policy Entropy: S[pi](s) = -sum(p_a * log(p_a))
   */
  public static computeEntropy(probs: number[], validMask: boolean[]): number {
    let entropy = 0;
    for (let j = 0; j < probs.length; j++) {
      if (validMask[j]) {
        const p = probs[j] ?? 0;
        if (p > 1e-8) {
          entropy -= p * Math.log(p);
        }
      }
    }
    return entropy;
  }

  public getValue(state: number[]): number {
    const out = this.criticNet.forward(state);
    return out[0] ?? 0;
  }

  public getPolicyDistribution(
    state: number[],
    actionMask?: boolean[],
    useMaskOverride?: boolean
  ): { probs: number[]; validMask: boolean[]; entropy: number; value: number } {
    const applyMask = useMaskOverride ?? this.config.useActionMasking;
    const logits = this.actorNet.forward(state);
    const { probs, validMask } = PPOAgent.maskedSoftmax(
      logits,
      applyMask ? actionMask : undefined
    );
    const entropy = PPOAgent.computeEntropy(probs, validMask);
    const value = this.getValue(state);
    return { probs, validMask, entropy, value };
  }

  public selectAction(
    state: number[],
    actionMask?: boolean[],
    deterministic = false,
    useMaskOverride?: boolean
  ): PPOActionOutput {
    const { probs, validMask, entropy, value } = this.getPolicyDistribution(
      state,
      actionMask,
      useMaskOverride
    );

    let chosenAction = 0;
    let lastValid = 0;
    for (let j = 0; j < validMask.length; j++) {
      if (validMask[j]) {
        lastValid = j;
      }
    }

    if (deterministic) {
      let bestProb = -1;
      for (let j = 0; j < probs.length; j++) {
        if (validMask[j] && (probs[j] ?? 0) > bestProb) {
          bestProb = probs[j] ?? 0;
          chosenAction = j;
        }
      }
    } else {
      const r = Math.random();
      let cdf = 0;
      let picked = false;
      for (let j = 0; j < probs.length; j++) {
        if (!validMask[j]) continue;
        cdf += probs[j] ?? 0;
        if (r <= cdf) {
          chosenAction = j;
          picked = true;
          break;
        }
      }
      if (!picked) {
        chosenAction = lastValid;
      }
    }

    const chosenProb = Math.max(probs[chosenAction] ?? 0, 1e-8);
    const logProb = Math.log(chosenProb);

    return {
      action: chosenAction,
      probs,
      logProb,
      value,
      entropy,
    };
  }

  /**
   * Ước lượng lợi thế tổng quát GAE(gamma, lambda)
   */
  public computeGAE(
    rollout: PPOTransition[],
    lastNextValue: number
  ): { advantages: number[]; returns: number[] } {
    const len = rollout.length;
    const advantages = new Array<number>(len).fill(0);
    const returns = new Array<number>(len).fill(0);

    let gae = 0;
    for (let t = len - 1; t >= 0; t--) {
      const transition = rollout[t];
      if (!transition) continue;

      const nextNonTerminal = transition.done ? 0 : 1;
      const nextTransition = rollout[t + 1];
      const nextValue = t === len - 1 ? lastNextValue : (nextTransition?.value ?? 0);

      const delta =
        transition.reward +
        this.config.gamma * nextValue * nextNonTerminal -
        transition.value;

      gae = delta + this.config.gamma * this.config.gaeLambda * nextNonTerminal * gae;
      advantages[t] = gae;
      returns[t] = gae + transition.value;
    }

    return { advantages, returns };
  }

  /**
   * Cập nhật trọng số Actor-Critic bằng Clipped Surrogate Objective (L_CLIP)
   */
  public update(
    rollout: PPOTransition[],
    lastNextValue: number
  ): { policyLoss: number; valueLoss: number; entropy: number; totalLoss: number } {
    const n = rollout.length;
    if (n === 0) {
      return { policyLoss: 0, valueLoss: 0, entropy: 0, totalLoss: 0 };
    }

    const { advantages, returns } = this.computeGAE(rollout, lastNextValue);

    // Chuẩn hóa advantages (Zero mean, Unit std)
    let normAdvantages = [...advantages];
    if (n > 1) {
      const mean = advantages.reduce((acc, v) => acc + v, 0) / n;
      const variance =
        advantages.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / n;
      const std = Math.sqrt(variance);
      normAdvantages = advantages.map((v) => (v - mean) / (std + 1e-8));
    }

    const indices = Array.from({ length: n }, (_, i) => i);
    const batchSize = Math.max(1, Math.min(this.config.miniBatchSize, n));

    let totalPolicyLoss = 0;
    let totalValueLoss = 0;
    let totalEntropy = 0;
    let sampleUpdates = 0;

    for (let epoch = 0; epoch < this.config.ppoEpochs; epoch++) {
      // Fisher-Yates shuffle
      for (let i = indices.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = indices[i] ?? 0;
        indices[i] = indices[j] ?? 0;
        indices[j] = tmp;
      }

      for (let start = 0; start < n; start += batchSize) {
        const batchIndices = indices.slice(start, start + batchSize);
        if (batchIndices.length === 0) continue;

        this.actorNet.zeroGrad();
        this.criticNet.zeroGrad();

        for (const idx of batchIndices) {
          const t = rollout[idx];
          if (!t) continue;

          const adv = normAdvantages[idx] ?? 0;
          const ret = returns[idx] ?? 0;

          // 1. Actor forward & masked probabilities
          const actorRes = this.actorNet.forwardWithCache(t.state);
          const { probs, validMask } = PPOAgent.maskedSoftmax(
            actorRes.output,
            this.config.useActionMasking ? t.actionMask : undefined
          );
          const entropy = PPOAgent.computeEntropy(probs, validMask);

          const chosenProb = Math.max(probs[t.action] ?? 0, 1e-8);
          const newLogProb = Math.log(chosenProb);
          const ratio = Math.exp(Math.max(-20, Math.min(20, newLogProb - t.logProb)));

          const clippedRatio = Math.max(
            1 - this.config.clipEpsilon,
            Math.min(1 + this.config.clipEpsilon, ratio)
          );
          const surr1 = ratio * adv;
          const surr2 = clippedRatio * adv;
          const policyLoss = -Math.min(surr1, surr2);

          const isUnclipped =
            (adv >= 0 && ratio <= 1 + this.config.clipEpsilon) ||
            (adv < 0 && ratio >= 1 - this.config.clipEpsilon);

          const gradLogits = new Array<number>(this.config.actionDim).fill(0);
          for (let j = 0; j < this.config.actionDim; j++) {
            if (!validMask[j]) continue;
            const pj = probs[j] ?? 0;
            let g = 0;
            if (isUnclipped) {
              const indicator = j === t.action ? 1 : 0;
              g += -ratio * adv * (indicator - pj);
            }
            if (pj > 1e-8) {
              g += this.config.entropyCoef * pj * (Math.log(pj) + entropy);
            }
            gradLogits[j] = g;
          }

          this.actorNet.accumulateBackward(gradLogits, actorRes.caches);

          // 2. Critic forward & MSE value loss
          const criticRes = this.criticNet.forwardWithCache(t.state);
          const vPred = criticRes.output[0] ?? 0;
          const vErr = vPred - ret;
          const valueLoss = vErr * vErr;
          this.criticNet.accumulateBackward(
            [2 * this.config.valueLossCoef * vErr],
            criticRes.caches
          );

          totalPolicyLoss += policyLoss;
          totalValueLoss += valueLoss;
          totalEntropy += entropy;
          sampleUpdates += 1;
        }

        this.actorNet.step(
          this.config.learningRate,
          batchIndices.length,
          this.config.maxGradNorm
        );
        this.criticNet.step(
          this.config.criticLearningRate,
          batchIndices.length,
          this.config.maxGradNorm
        );
      }
    }

    const denom = Math.max(1, sampleUpdates);
    const avgPolicyLoss = totalPolicyLoss / denom;
    const avgValueLoss = totalValueLoss / denom;
    const avgEntropy = totalEntropy / denom;
    const totalLoss =
      avgPolicyLoss +
      this.config.valueLossCoef * avgValueLoss -
      this.config.entropyCoef * avgEntropy;

    return {
      policyLoss: avgPolicyLoss,
      valueLoss: avgValueLoss,
      entropy: avgEntropy,
      totalLoss,
    };
  }

  /**
   * Vòng lặp huấn luyện PPO đầy đủ trên GitHubVerificationEnv
   */
  public train(
    env: GitHubVerificationEnv,
    episodes: number = 200,
    onEpisodeEnd?: (metric: PPOTrainingMetric) => void
  ): PPOTrainingMetric[] {
    const history: PPOTrainingMetric[] = [];
    let rollout: PPOTransition[] = [];

    let lastLosses = {
      policyLoss: 0,
      valueLoss: 0,
      entropy: Math.log(this.config.actionDim),
      totalLoss: 0,
    };

    const rewardWindow: number[] = [];
    const stepsWindow: number[] = [];

    for (let ep = 1; ep <= episodes; ep++) {
      let state = env.init();
      let done = false;
      let epReward = 0;
      let epSteps = 0;
      let lastInfo: Record<string, any> = {};

      while (!done) {
        const actionMask = env.getActionMask();
        const { action, logProb, value } = this.selectAction(state, actionMask, false);
        const stepResult = env.step(action);

        rollout.push({
          state: [...state],
          action,
          logProb,
          reward: stepResult.reward,
          value,
          nextState: [...stepResult.state],
          done: stepResult.done,
          actionMask: [...actionMask],
        });

        epReward += stepResult.reward;
        epSteps += 1;
        state = stepResult.state;
        done = stepResult.done;
        lastInfo = stepResult.info;

        if (rollout.length >= this.config.rolloutSteps) {
          const lastNextValue = done ? 0 : this.getValue(state);
          lastLosses = this.update(rollout, lastNextValue);
          rollout = [];
        }
      }

      if (ep === episodes && rollout.length > 0) {
        lastLosses = this.update(rollout, 0);
        rollout = [];
      }

      const profile = env.getProfile();
      const success = profile.is404
        ? lastInfo.actionStatus === 'DỪNG_404_THÀNH_CÔNG'
        : lastInfo.actionStatus === 'HOÀN_TẤT_XÁC_THỰC_THÀNH_CÔNG';

      const completionRate = profile.is404
        ? success
          ? 1.0
          : 0.0
        : (state[11] ?? 0);

      rewardWindow.push(epReward);
      if (rewardWindow.length > 20) rewardWindow.shift();
      stepsWindow.push(epSteps);
      if (stepsWindow.length > 20) stepsWindow.shift();

      const avgReward =
        rewardWindow.reduce((acc, v) => acc + v, 0) / rewardWindow.length;
      const avgSteps =
        stepsWindow.reduce((acc, v) => acc + v, 0) / stepsWindow.length;

      const metric: PPOTrainingMetric = {
        episode: ep,
        reward: Number(epReward.toFixed(2)),
        avgReward: Number(avgReward.toFixed(2)),
        policyLoss: Number(lastLosses.policyLoss.toFixed(4)),
        valueLoss: Number(lastLosses.valueLoss.toFixed(4)),
        totalLoss: Number(lastLosses.totalLoss.toFixed(4)),
        entropy: Number(lastLosses.entropy.toFixed(4)),
        steps: epSteps,
        avgSteps: Number(avgSteps.toFixed(2)),
        success,
        completionRate: Number(completionRate.toFixed(2)),
      };

      history.push(metric);
      if (onEpisodeEnd) {
        onEpisodeEnd(metric);
      }
    }

    return history;
  }

  public saveWeights(
    filePath: string,
    trainingHistory?: PPOTrainingMetric[]
  ): void {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const payload: PPOWeightsPayload = {
      config: this.config,
      actorWeights: this.actorNet.getWeights(),
      criticWeights: this.criticNet.getWeights(),
      trainingHistory,
      trainedAt: new Date().toISOString(),
    };

    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf-8');
  }

  public loadWeights(filePath: string): PPOTrainingMetric[] {
    if (!fs.existsSync(filePath)) {
      throw new Error(`Không tìm thấy tệp trọng số PPO: ${filePath}`);
    }

    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as PPOWeightsPayload;

    this.actorNet.setWeights(parsed.actorWeights);
    this.criticNet.setWeights(parsed.criticWeights);

    if (parsed.config) {
      if (typeof parsed.config.useActionMasking === 'boolean') {
        this.config.useActionMasking = parsed.config.useActionMasking;
      }
      if (typeof parsed.config.clipEpsilon === 'number') {
        this.config.clipEpsilon = parsed.config.clipEpsilon;
      }
    }

    return parsed.trainingHistory ?? [];
  }
}
