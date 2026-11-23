import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authMiddleware';
import { getAll } from './permissions.controller';

const router = Router();

router.get('/', authenticate, authorize('users.read'), getAll);

export default router;
