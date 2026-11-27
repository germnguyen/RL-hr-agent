/**
 * ============================================================================
 * FILE: test_ppo_api.ts
 * MỤC ĐÍCH: Bộ kiểm thử Controller & API Express cho mô-đun PPO (Kiểm chứng GitHub).
 * ============================================================================
 */

import fs from 'fs';
import path from 'path';
import {
  getPpoDatasetsHandler,
  trainPpoHandler,
  simulatePpoVerificationHandler,
} from '../controllers/ppo.controller';

function createMockReqRes(body = {}, query = {}, params = {}) {
  const req: any = { body, query, params };
  let statusCode = 200;
  let responseData: any = null;

  const res: any = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(data: any) {
      responseData = data;
      return res;
    },
  };

  return { req, res, getResult: () => ({ statusCode, responseData }) };
}

async function runPpoApiTests() {
  console.log('=== [TEST SUITE] Kiểm thử Controller & API RL (PPO) ===\n');

  // Test 1: GET /rl/ppo/datasets
  console.log('[Test 1] Kiểm tra getPpoDatasetsHandler...');
  const { req: req1, res: res1, getResult: getRes1 } = createMockReqRes();
  await getPpoDatasetsHandler(req1, res1);
  const resObj1 = getRes1();

  if (resObj1.statusCode !== 200 || !resObj1.responseData?.success) {
    throw new Error(`getPpoDatasetsHandler thất bại: ${JSON.stringify(resObj1.responseData)}`);
  }
  if (
    resObj1.responseData.synthetic?.length !== 20 ||
    resObj1.responseData.real?.length !== 20
  ) {
    throw new Error('Mỗi tập dữ liệu PPO TH1/TH2 phải có đúng 20 hồ sơ GitHub.');
  }
  console.log('✓ getPpoDatasetsHandler trả về đúng 20 hồ sơ TH1 và 20 hồ sơ TH2.');

  // Test 2: POST /rl/ppo/simulate (TH1)
  console.log('\n[Test 2] Kiểm tra simulatePpoVerificationHandler (TH1 - GitHub Ảo)...');
  const { req: req2, res: res2, getResult: getRes2 } = createMockReqRes({
    datasetType: 'synthetic',
    deterministic: true,
  });
  await simulatePpoVerificationHandler(req2, res2);
  const resObj2 = getRes2();

  if (resObj2.statusCode !== 200 || !resObj2.responseData?.success) {
    throw new Error(`simulatePpoVerificationHandler TH1 thất bại: ${JSON.stringify(resObj2.responseData)}`);
  }
  const { profiles: p1, summary: s1 } = resObj2.responseData;
  if (!Array.isArray(p1) || p1.length !== 20) {
    throw new Error(`TH1 phải trả về 20 kết quả, thực tế: ${p1?.length}`);
  }
  if (s1.successRate < 90 || s1.error404Accuracy !== 100) {
    throw new Error(`TH1 không đạt ngưỡng: successRate=${s1.successRate}, acc404=${s1.error404Accuracy}`);
  }
  const firstTrace = p1[0]?.trace?.[0];
  if (
    !firstTrace ||
    !Array.isArray(firstTrace.probs) ||
    firstTrace.probs.length !== 5 ||
    !Array.isArray(firstTrace.stateBefore) ||
    firstTrace.stateBefore.length !== 12
  ) {
    throw new Error('Trace bước đầu tiên của TH1 thiếu probs(5) hoặc stateBefore(12).');
  }
  console.log(
    `✓ TH1 Simulate thành công: Thành công ${s1.successCount}/${s1.totalProfiles} (${s1.successRate}%), ` +
      `404 Acc=${s1.error404Accuracy}%, Bước TB=${s1.avgSteps}, Reward TB=+${s1.avgReward}`
  );

  // Test 3: POST /rl/ppo/simulate (TH2)
  console.log('\n[Test 3] Kiểm tra simulatePpoVerificationHandler (TH2 - GitHub Thật)...');
  const { req: req3, res: res3, getResult: getRes3 } = createMockReqRes({
    datasetType: 'real',
    deterministic: true,
  });
  await simulatePpoVerificationHandler(req3, res3);
  const resObj3 = getRes3();

  if (resObj3.statusCode !== 200 || !resObj3.responseData?.success) {
    throw new Error(`simulatePpoVerificationHandler TH2 thất bại: ${JSON.stringify(resObj3.responseData)}`);
  }
  const { profiles: p2, summary: s2 } = resObj3.responseData;
  if (!Array.isArray(p2) || p2.length !== 20) {
    throw new Error(`TH2 phải trả về 20 kết quả, thực tế: ${p2?.length}`);
  }
  if (s2.successRate < 90 || s2.error404Accuracy !== 100) {
    throw new Error(`TH2 không đạt ngưỡng: successRate=${s2.successRate}, acc404=${s2.error404Accuracy}`);
  }
  console.log(
    `✓ TH2 Simulate thành công: Thành công ${s2.successCount}/${s2.totalProfiles} (${s2.successRate}%), ` +
      `404 Acc=${s2.error404Accuracy}%, Bước TB=${s2.avgSteps}, Reward TB=+${s2.avgReward}`
  );

  // Test 4: POST /rl/ppo/train (backup & restore ppo_baseline.json)
  console.log('\n[Test 4] Kiểm tra trainPpoHandler (60 episodes) và bảo toàn baseline weights...');
  const weightsPath = path.resolve(__dirname, '../../../../../../weights/ppo_baseline.json');
  const hasBackup = fs.existsSync(weightsPath);
  const backupContent = hasBackup ? fs.readFileSync(weightsPath, 'utf-8') : null;

  try {
    const { req: req4, res: res4, getResult: getRes4 } = createMockReqRes({
      episodes: 60,
      useActionMasking: true,
      clipEpsilon: 0.2,
    });
    await trainPpoHandler(req4, res4);
    const resObj4 = getRes4();

    if (resObj4.statusCode !== 200 || !resObj4.responseData?.success) {
      throw new Error(`trainPpoHandler thất bại: ${JSON.stringify(resObj4.responseData)}`);
    }
    const hist = resObj4.responseData.history;
    if (!Array.isArray(hist) || hist.length !== 60) {
      throw new Error(`history phải có 60 episodes, thực tế: ${hist?.length}`);
    }
    const validMetrics = hist.every(
      (m: any) =>
        Number.isFinite(m.reward) &&
        Number.isFinite(m.policyLoss) &&
        Number.isFinite(m.valueLoss) &&
        Number.isFinite(m.entropy) &&
        Number.isFinite(m.steps)
    );
    if (!validMetrics) {
      throw new Error('Metrics trả về từ trainPpoHandler có giá trị không hợp lệ.');
    }
    console.log(
      `✓ trainPpoHandler thành công: 60 episodes, AvgReward cuối=${resObj4.responseData.summary?.finalAvgReward}`
    );
  } finally {
    if (backupContent !== null) {
      fs.writeFileSync(weightsPath, backupContent, 'utf-8');
      console.log('✓ Đã khôi phục nguyên vẹn trọng số baseline 250 episodes.');
    }
  }

  console.log('\n>>> TẤT CẢ TEST CONTROLLER API PPO ĐÃ ĐẠT 100%! <<<\n');
}

runPpoApiTests().catch((err) => {
  console.error('Lỗi kiểm thử API PPO:', err);
  process.exit(1);
});
