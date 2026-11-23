import { Router } from 'express';
import { validateAccountPayload } from '@packages/validation';
import { authenticate, authorize } from '../../middleware/authMiddleware';
import validateBody from '../../middleware/validate';
import { classifications, create, deactivate, duplicates, index, owners, show, status, summary, timeline, update } from './accounts.controller';

const router = Router();

router.get('/', authenticate, authorize('accounts.read'), index);
router.post('/duplicates', authenticate, authorize('accounts.read'), validateBody(validateAccountPayload), duplicates);
router.get('/owners', authenticate, authorize('accounts.write'), owners);
router.get('/classifications', authenticate, authorize('accounts.read'), classifications);
router.post('/', authenticate, authorize('accounts.write'), validateBody(validateAccountPayload), create);
router.get('/:id/summary', authenticate, authorize('accounts.read'), summary);
router.get('/:id/timeline', authenticate, authorize('accounts.read'), timeline);
router.get('/:id', authenticate, authorize('accounts.read'), show);
router.put('/:id', authenticate, authorize('accounts.write'), validateBody(validateAccountPayload), update);
router.patch('/:id/status', authenticate, authorize('accounts.write'), status);
router.patch('/:id/deactivate', authenticate, authorize('accounts.deactivate'), deactivate);

export default router;
