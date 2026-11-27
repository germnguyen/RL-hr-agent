import express from 'express';
import {
  getDatasetsHandler,
  trainDqnHandler,
  simulateScreeningHandler,
  feedbackHandler,
} from '../../../infrastructure/rl/controllers/rl.controller';
import {
  getPpoDatasetsHandler,
  trainPpoHandler,
  simulatePpoVerificationHandler,
} from '../../../infrastructure/rl/controllers/ppo.controller';

const router = express.Router();

router.get('/datasets', getDatasetsHandler);
router.post('/train', trainDqnHandler);
router.post('/simulate', simulateScreeningHandler);
router.post('/feedback', feedbackHandler);

router.get('/ppo/datasets', getPpoDatasetsHandler);
router.post('/ppo/train', trainPpoHandler);
router.post('/ppo/simulate', simulatePpoVerificationHandler);

export const rlRoute: express.Router = router;
