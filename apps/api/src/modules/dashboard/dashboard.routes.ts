import { Router } from 'express';
import { authenticate, authorizeAny } from '../../middleware/authMiddleware';
import { getExecutiveController, getExecutivesController, getSalesTrendController, getStatsController, getTeamPerformanceController } from './dashboard.controller';

const router = Router();

router.get('/stats', authenticate, getStatsController);
router.get('/executives', authenticate, getExecutivesController);
router.get('/executive', authenticate, getExecutiveController);
router.get('/sales-trend', authenticate, getSalesTrendController);
router.get('/team-performance', authenticate, authorizeAny('reports.read', 'opportunities.read'), getTeamPerformanceController);

export default router;
