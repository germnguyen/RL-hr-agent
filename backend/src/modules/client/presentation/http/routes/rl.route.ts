import express from 'express';
import { authMiddleware } from '../middlewares/auth.middleware';
import {
  getDatasetsHandler,
  trainDqnHandler,
  simulateScreeningHandler,
  feedbackHandler,
  evaluateCandidatesHandler,
} from '../controllers/rl.controller';
import {
  getPpoDatasetsHandler,
  trainPpoHandler,
  simulatePpoVerificationHandler,
} from '../../../infrastructure/rl/controllers/ppo.controller';

const router = express.Router();

router.get('/datasets', getDatasetsHandler);
router.post('/train', authMiddleware, trainDqnHandler);
router.post('/simulate', simulateScreeningHandler);
router.post('/feedback', authMiddleware, feedbackHandler);
router.post('/evaluate-candidates', authMiddleware, evaluateCandidatesHandler);

router.get('/ppo/datasets', getPpoDatasetsHandler);
router.post('/ppo/train', authMiddleware, trainPpoHandler);
router.post('/ppo/simulate', simulatePpoVerificationHandler);

export const rlRoute: express.Router = router;
