/**
 * ============================================================================
 * FILE: train_ppo_baseline.ts
 * MỤC ĐÍCH: Huấn luyện mô hình PPO chuẩn (250 episodes) trên GitHubVerificationEnv,
 *           đánh giá trên cả 2 tập dữ liệu TH1 (Ảo) và TH2 (Thật),
 *           và lưu trọng số mẫu vào backend/weights/ppo_baseline.json.
 * ============================================================================
 */

import fs from 'fs';
import path from 'path';
import { GitHubVerificationEnv } from '../envs/ppo/githubVerificationEnv';
import { GitHubAction } from '../envs/ppo/types';
import { PPOAgent } from '../core/ppoAgent';
import { GitHubProfileDatasetItem } from '../data/types';

function evaluateDataset(
  agent: PPOAgent,
  profiles: GitHubProfileDatasetItem[],
  label: string
): { successRate: number; acc404: number; avgSteps: number; avgReward: number } {
  const env = new GitHubVerificationEnv({ stochastic: false });
  let successCount = 0;
  let totalSteps = 0;
  let totalReward = 0;
  let totalCompletion = 0;
  let count404 = 0;
  let detected404 = 0;

  for (const profile of profiles) {
    let state = env.init(profile.archetype, profile);
    let done = false;
    let steps = 0;
    let epReward = 0;
    let lastStatus = '';

    while (!done) {
      const mask = env.getActionMask();
      const out = agent.selectAction(state, mask, true);
      const res = env.step(out.action);
      state = res.state;
      epReward += res.reward;
      done = res.done;
      steps += 1;
      lastStatus = String(res.info.actionStatus ?? '');
    }

    const ok = profile.is404
      ? lastStatus === 'DỪNG_404_THÀNH_CÔNG'
      : lastStatus === 'HOÀN_TẤT_XÁC_THỰC_THÀNH_CÔNG';

    if (profile.is404) {
      count404 += 1;
      if (ok) detected404 += 1;
    }

    if (ok) successCount += 1;
    totalSteps += steps;
    totalReward += epReward;
    totalCompletion += profile.is404 ? (ok ? 1 : 0) : (state[11] ?? 0);
  }

  const n = Math.max(1, profiles.length);
  const successRate = (successCount / n) * 100;
  const acc404 = count404 > 0 ? (detected404 / count404) * 100 : 100;
  const avgSteps = totalSteps / n;
  const avgReward = totalReward / n;
  const avgCompletion = (totalCompletion / n) * 100;

  console.log(
    `[${label}] Thành công: ${successCount}/${n} (${successRate.toFixed(1)}%) | ` +
      `Nhận diện 404: ${detected404}/${count404} (${acc404.toFixed(1)}%) | ` +
      `Bước TB: ${avgSteps.toFixed(2)} | Hoàn thành TB: ${avgCompletion.toFixed(1)}% | ` +
      `Reward TB: +${avgReward.toFixed(2)}`
  );

  return { successRate, acc404, avgSteps, avgReward };
}

function trainPpoBaseline(): void {
  console.log('================================================================');
  console.log('   HUẤN LUYỆN PPO BASELINE (ĐIỀU HƯỚNG KIỂM CHỨNG GITHUB)      ');
  console.log('================================================================\n');

  const synthPath = path.resolve(__dirname, '../data/synthetic_github_profiles.json');
  const realPath = path.resolve(__dirname, '../data/real_github_profiles.json');
  const weightsPath = path.resolve(__dirname, '../../../../../../weights/ppo_baseline.json');

  const synthProfiles = JSON.parse(
    fs.readFileSync(synthPath, 'utf-8')
  ) as GitHubProfileDatasetItem[];
  const realProfiles = JSON.parse(
    fs.readFileSync(realPath, 'utf-8')
  ) as GitHubProfileDatasetItem[];

  const env = new GitHubVerificationEnv({ stochastic: false });
  const agent = new PPOAgent({
    stateDim: 12,
    actionDim: 5,
    hiddenDims: [64, 32],
    learningRate: 0.003,
    criticLearningRate: 0.005,
    gamma: 0.99,
    gaeLambda: 0.95,
    clipEpsilon: 0.2,
    valueLossCoef: 0.5,
    entropyCoef: 0.01,
    ppoEpochs: 4,
    miniBatchSize: 16,
    rolloutSteps: 32,
    maxGradNorm: 0.5,
    useActionMasking: true,
  });

  const totalEpisodes = 250;
  const startTime = Date.now();
  console.log(`Bắt đầu huấn luyện PPO (${totalEpisodes} episodes, gamma=0.99, lambda=0.95, clip=0.2)...`);

  const history = agent.train(env, totalEpisodes, (m) => {
    if (m.episode === 1 || m.episode % 50 === 0 || m.episode === totalEpisodes) {
      console.log(
        `Episode ${String(m.episode).padStart(3)}/${totalEpisodes} | ` +
          `Reward: ${m.reward >= 0 ? '+' : ''}${m.reward.toFixed(2).padStart(6)} (TB20: ${m.avgReward.toFixed(2)}) | ` +
          `P.Loss: ${m.policyLoss.toFixed(4)} | V.Loss: ${m.valueLoss.toFixed(4)} | ` +
          `Entropy: ${m.entropy.toFixed(4)} | Bước: ${m.steps}`
      );
    }
  });

  console.log('\n--- ĐÁNH GIÁ CHÍNH SÁCH DETERMINISTIC TRÊN TH1 & TH2 ---');
  const th1Res = evaluateDataset(agent, synthProfiles, 'TH1 - GitHub Ảo');
  const th2Res = evaluateDataset(agent, realProfiles, 'TH2 - GitHub Thật');

  // Kiểm tra mẫu quỹ đạo hành động cho từng archetype
  const sampleTraceEnv = new GitHubVerificationEnv({ stochastic: false });
  for (const arch of ['standard_pinned', 'no_pinned', 'error_404'] as const) {
    let s = sampleTraceEnv.init(arch);
    let d = false;
    const acts: string[] = [];
    while (!d) {
      const out = agent.selectAction(s, sampleTraceEnv.getActionMask(), true);
      acts.push(GitHubAction[out.action] ?? String(out.action));
      const r = sampleTraceEnv.step(out.action);
      s = r.state;
      d = r.done;
    }
    console.log(`  Mẫu quỹ đạo [${arch}]: ${acts.join(' -> ')}`);
  }

  if (th1Res.successRate < 90 || th2Res.successRate < 90 || th1Res.acc404 < 100 || th2Res.acc404 < 100) {
    console.error('\n✗ Mô hình PPO chưa đạt ngưỡng chất lượng tối thiểu (Success >= 90%, 404 Acc = 100%).');
    process.exit(1);
  }

  agent.saveWeights(weightsPath, history);
  const duration = ((Date.now() - startTime) / 1000).toFixed(2);
  console.log(`\n✓ Huấn luyện PPO hoàn tất sau ${duration}s!`);
  console.log(`✓ Đã lưu trọng số chuẩn vào: ${weightsPath}\n`);
}

trainPpoBaseline();
