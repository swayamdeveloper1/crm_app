import { Router } from 'express';
import { authenticate } from '../../middleware/authMiddleware';
import { getExecutiveController, getStatsController } from './dashboard.controller';

const router = Router();

router.get('/stats', authenticate, getStatsController);
router.get('/executive', authenticate, getExecutiveController);

export default router;
