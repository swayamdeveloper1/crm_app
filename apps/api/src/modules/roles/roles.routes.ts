import { Router } from 'express';
import { authenticate, authorize, authorizeAny } from '../../middleware/authMiddleware';
import { create, getAll, getOne, getRegistry, setActive, update } from './roles.controller';

const router = Router();

router.get('/registry', authenticate, authorize('roles.read'), getRegistry);
router.get('/', authenticate, authorizeAny('roles.read', 'users.read'), getAll);
router.post('/', authenticate, authorize('roles.write'), create);
router.get('/:id', authenticate, authorize('roles.read'), getOne);
router.put('/:id', authenticate, authorize('roles.write'), update);
router.post('/:id/active', authenticate, authorize('roles.write'), setActive);

export default router;
