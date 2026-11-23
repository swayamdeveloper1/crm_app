import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authMiddleware';
import { add, create, index, remove, update } from './teams.controller';

const router = Router();

router.get('/', authenticate, authorize('teams.view'), index);
router.post('/', authenticate, authorize('teams.manage'), create);
router.patch('/:id', authenticate, authorize('teams.manage'), update);
router.post('/:id/members', authenticate, authorize('teams.manage'), add);
router.delete('/:id/members/:userId', authenticate, authorize('teams.manage'), remove);

export default router;
