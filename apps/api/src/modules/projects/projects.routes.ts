import { Router } from 'express';
import { validateProjectPayload } from '@packages/validation';
import { authenticate, authorize } from '../../middleware/authMiddleware';
import validateBody from '../../middleware/validate';
import { create, deactivate, duplicates, index, owners, show, status, update } from './projects.controller';

const router = Router();

router.get('/', authenticate, authorize('projects.read'), index);
router.post('/duplicates', authenticate, authorize('projects.read'), validateBody(validateProjectPayload), duplicates);
router.get('/owners', authenticate, authorize('projects.write'), owners);
router.post('/', authenticate, authorize('projects.write'), validateBody(validateProjectPayload), create);
router.get('/:id', authenticate, authorize('projects.read'), show);
router.put('/:id', authenticate, authorize('projects.write'), validateBody(validateProjectPayload), update);
router.patch('/:id/status', authenticate, authorize('projects.write'), status);
router.patch('/:id/deactivate', authenticate, authorize('projects.deactivate'), deactivate);

export default router;
