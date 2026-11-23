import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authMiddleware';
import { activate, create, deactivate, getAll, getById, refuseDelete, reset, update } from './users.controller';

const router = Router();

router.get('/', authenticate, authorize('users.read'), getAll);
router.post('/', authenticate, authorize('users.write'), create);
router.get('/:id', authenticate, authorize('users.read'), getById);
router.patch('/:id', authenticate, authorize('users.write'), update);
router.post('/:id/activate', authenticate, authorize('users.activate'), activate);
router.post('/:id/deactivate', authenticate, authorize('users.activate'), deactivate);
router.post('/:id/password-reset', authenticate, authorize('users.write'), reset);
router.delete('/:id', authenticate, authorize('users.write'), refuseDelete);

export default router;
