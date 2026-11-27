/**
 * ============================================================================
 * ĐỒ ÁN HỌC TĂNG CƯỜNG (REINFORCEMENT LEARNING - HK7)
 * FILE: test_ppo_core.ts
 * MỤC ĐÍCH: Bộ kiểm thử đơn vị (Unit Tests) cho PPO Network, Action Masking,
 *           GAE, vòng lặp huấn luyện PPOAgent và lưu/nạp trọng số.
 * ============================================================================
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { GitHubVerificationEnv } from '../envs/ppo/githubVerificationEnv';
import { GitHubAction, ProfileArchetype } from '../envs/ppo/types';
import { PPOFeedForwardNet } from './ppoNetwork';
import { PPOAgent } from './ppoAgent';
import { PPOTransition } from './types';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`THẤT BẠI: ${message}`);
  }
  console.log(`  ✓ ĐẠT: ${message}`);
}

function assertClose(actual: number, expected: number, tol: number, message: string): void {
  const diff = Math.abs(actual - expected);
  assert(
    diff <= tol,
    `${message} (Kỳ vọng ${expected.toFixed(6)}, Thực tế ${actual.toFixed(6)})`
  );
}

function runPpoCoreTests(): void {
  console.log('=== [TEST SUITE] Kiểm thử Core PPO (Actor-Critic, GAE, Masking, Convergence) ===\n');

  // --------------------------------------------------------------------------
  // Test 1: PPOFeedForwardNet shapes & save/restore
  // --------------------------------------------------------------------------
  console.log('[Test 1] Kiểm tra PPOFeedForwardNet (12 -> 64 -> 32 -> 5 và 12 -> 64 -> 32 -> 1)...');
  const actorNet = new PPOFeedForwardNet(12, [64, 32], 5);
  const criticNet = new PPOFeedForwardNet(12, [64, 32], 1);
  const sampleState = new Array(12).fill(0).map((_, i) => (i + 1) / 12);

  const logits = actorNet.forward(sampleState);
  const valOut = criticNet.forward(sampleState);

  assert(logits.length === 5, 'ActorNet trả về đúng 5 logits');
  assert(logits.every((v) => Number.isFinite(v)), 'Logits của ActorNet không chứa NaN/Infinity');
  assert(valOut.length === 1 && Number.isFinite(valOut[0] ?? NaN), 'CriticNet trả về 1 scalar V(s) hợp lệ');

  const actorWeights = actorNet.getWeights();
  const actorNet2 = new PPOFeedForwardNet(12, [64, 32], 5);
  actorNet2.setWeights(actorWeights);
  const logits2 = actorNet2.forward(sampleState);
  for (let i = 0; i < 5; i++) {
    assertClose(logits2[i] ?? 0, logits[i] ?? 0, 1e-9, `Sao chép trọng số ActorNet khớp tại logit[${i}]`);
  }

  // --------------------------------------------------------------------------
  // Test 2: Action Masking & Entropy
  // --------------------------------------------------------------------------
  console.log('\n[Test 2] Kiểm tra Action Masking (404 mask & Normal mask)...');
  const mask404 = [false, false, false, true, false];
  const { probs: probs404, validMask: vm404 } = PPOAgent.maskedSoftmax(
    [2.5, 1.2, -0.5, 0.1, 3.0],
    mask404
  );
  assertClose(probs404[3] ?? 0, 1.0, 1e-6, 'Trên trang 404, xác suất ABORT_ON_404 = 1.0');
  assert(
    [0, 1, 2, 4].every((idx) => (probs404[idx] ?? -1) === 0),
    'Trên trang 404, 4 hành động còn lại có xác suất = 0'
  );
  const entropy404 = PPOAgent.computeEntropy(probs404, vm404);
  assertClose(entropy404, 0.0, 1e-6, 'Entropy trên trang 404 bằng 0');

  const maskNormal = [true, true, true, false, false];
  const { probs: probsNormal } = PPOAgent.maskedSoftmax([1.0, 0.5, -0.2, 10.0, 10.0], maskNormal);
  const sumNormal = probsNormal.reduce((acc, v) => acc + v, 0);
  assertClose(sumNormal, 1.0, 1e-6, 'Tổng xác suất các hành động hợp lệ bằng 1.0');
  assert((probsNormal[3] ?? -1) === 0 && (probsNormal[4] ?? -1) === 0, 'Các hành động bị mask có xác suất = 0');

  // --------------------------------------------------------------------------
  // Test 3: Generalized Advantage Estimation (GAE) math
  // --------------------------------------------------------------------------
  console.log('\n[Test 3] Kiểm tra công thức tính GAE (gamma=0.99, lambda=0.95)...');
  const gaeAgent = new PPOAgent({ gamma: 0.99, gaeLambda: 0.95 });
  const dummyRollout: PPOTransition[] = [
    {
      state: new Array(12).fill(0),
      action: 0,
      logProb: -1.0,
      reward: 4.5,
      value: 2.0,
      nextState: new Array(12).fill(0),
      done: false,
      actionMask: [true, true, true, false, false],
    },
    {
      state: new Array(12).fill(0),
      action: 2,
      logProb: -1.0,
      reward: 2.5,
      value: 5.0,
      nextState: new Array(12).fill(0),
      done: false,
      actionMask: [false, true, true, false, true],
    },
    {
      state: new Array(12).fill(0),
      action: 4,
      logProb: -0.5,
      reward: 9.5,
      value: 8.0,
      nextState: new Array(12).fill(0),
      done: true,
      actionMask: [false, false, false, false, true],
    },
  ];

  // Tính tay GAE ngược từ t=2 -> t=1 -> t=0:
  const gamma = 0.99;
  const lam = 0.95;
  const delta2 = 9.5 + gamma * 0 * 0 - 8.0; // 1.5
  const adv2 = delta2;
  const delta1 = 2.5 + gamma * 8.0 * 1 - 5.0; // 5.42
  const adv1 = delta1 + gamma * lam * 1 * adv2;
  const delta0 = 4.5 + gamma * 5.0 * 1 - 2.0; // 7.45
  const adv0 = delta0 + gamma * lam * 1 * adv1;

  const { advantages, returns } = gaeAgent.computeGAE(dummyRollout, 999);
  assertClose(advantages[2] ?? 0, adv2, 1e-6, 'GAE advantage tại bước terminal t=2 khớp công thức');
  assertClose(advantages[1] ?? 0, adv1, 1e-6, 'GAE advantage tại t=1 khớp công thức');
  assertClose(advantages[0] ?? 0, adv0, 1e-6, 'GAE advantage tại t=0 khớp công thức');
  assertClose(returns[0] ?? 0, adv0 + 2.0, 1e-6, 'Return R_0 = A_0 + V(s_0) khớp công thức');

  // --------------------------------------------------------------------------
  // Test 4: PPOAgent Training Convergence trên GitHubVerificationEnv (200 episodes)
  // --------------------------------------------------------------------------
  console.log('\n[Test 4] Huấn luyện PPOAgent 200 episodes trên GitHubVerificationEnv...');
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
    useActionMasking: true,
  });

  const history = agent.train(env, 200);
  assert(history.length === 200, 'Lịch sử huấn luyện có đủ 200 episodes');
  assert(
    history.every(
      (m) =>
        Number.isFinite(m.reward) &&
        Number.isFinite(m.policyLoss) &&
        Number.isFinite(m.valueLoss) &&
        Number.isFinite(m.entropy)
    ),
    'Tất cả metrics huấn luyện hợp lệ (không có NaN/Infinity)'
  );

  const last20 = history.slice(-20);
  const last20AvgReward = last20.reduce((s, m) => s + m.reward, 0) / last20.length;
  const last20SuccessRate =
    (last20.filter((m) => m.success).length / last20.length) * 100;

  console.log(
    `    [20 episodes cuối] Avg Reward = ${last20AvgReward.toFixed(2)}, Success Rate = ${last20SuccessRate.toFixed(1)}%`
  );
  assert(last20AvgReward > 11.0, `Avg Reward 20 episodes cuối > +11.0 (Thực tế: ${last20AvgReward.toFixed(2)})`);
  assert(last20SuccessRate >= 90, `Tỷ lệ thành công 20 episodes cuối >= 90% (Thực tế: ${last20SuccessRate.toFixed(1)}%)`);

  // Kiểm tra deterministic trên cả 4 archetypes
  const archetypes: ProfileArchetype[] = [
    'standard_pinned',
    'no_pinned',
    'rich_bio_readme',
    'error_404',
  ];
  for (const arch of archetypes) {
    let s = env.init(arch);
    let done = false;
    let totalR = 0;
    let lastStatus = '';
    const actions: number[] = [];

    while (!done) {
      const mask = env.getActionMask();
      const out = agent.selectAction(s, mask, true);
      actions.push(out.action);
      const res = env.step(out.action);
      s = res.state;
      totalR += res.reward;
      done = res.done;
      lastStatus = String(res.info.actionStatus ?? '');
    }

    if (arch === 'error_404') {
      assert(
        actions.length === 1 && actions[0] === GitHubAction.ABORT_ON_404 && totalR === 4.5,
        `Archetype '${arch}' dừng ngay trong 1 bước với reward +4.5 (${lastStatus})`
      );
    } else {
      assert(
        lastStatus === 'HOÀN_TẤT_XÁC_THỰC_THÀNH_CÔNG' && totalR >= 14.0,
        `Archetype '${arch}' hoàn thành xác thực tối ưu (${actions.map((a) => GitHubAction[a]).join(' -> ')}, reward=${totalR.toFixed(2)})`
      );
    }
  }

  // --------------------------------------------------------------------------
  // Test 5: Save & Load Weights round-trip
  // --------------------------------------------------------------------------
  console.log('\n[Test 5] Kiểm tra lưu và nạp trọng số PPOAgent...');
  const tmpFile = path.join(os.tmpdir(), `ppo_core_test_${Date.now()}.json`);
  try {
    agent.saveWeights(tmpFile, history);
    const loadedAgent = new PPOAgent();
    const loadedHistory = loadedAgent.loadWeights(tmpFile);

    assert(loadedHistory.length === 200, 'Nạp lại đúng 200 bản ghi trainingHistory');

    const testState = env.init('standard_pinned');
    const testMask = env.getActionMask();
    const origOut = agent.selectAction(testState, testMask, true);
    const loadOut = loadedAgent.selectAction(testState, testMask, true);

    assert(origOut.action === loadOut.action, 'Hành động deterministic sau khi load khớp 100%');
    for (let i = 0; i < 5; i++) {
      assertClose(
        loadOut.probs[i] ?? 0,
        origOut.probs[i] ?? 0,
        1e-6,
        `Xác suất action[${i}] sau khi load khớp chính xác`
      );
    }
  } finally {
    if (fs.existsSync(tmpFile)) {
      fs.unlinkSync(tmpFile);
    }
  }

  console.log('\n>>> TẤT CẢ UNIT TEST CORE PPO ĐÃ ĐẠT 100%! <<<\n');
}

runPpoCoreTests();
