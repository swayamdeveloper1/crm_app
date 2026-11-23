import { Router } from 'express';
import { authenticate } from '../../middleware/authMiddleware';
import { getStatsController } from './dashboard.controller';

const router = Router();

router.get('/stats', authenticate, getStatsController);

export default router;
