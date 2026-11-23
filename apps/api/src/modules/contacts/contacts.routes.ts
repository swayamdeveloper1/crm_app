import { Router } from 'express';
import { validateContactPayload } from '@packages/validation';
import { authenticate, authorize } from '../../middleware/authMiddleware';
import validateBody from '../../middleware/validate';
import { create, deactivate, duplicates, index, show, update } from './contacts.controller';

const router = Router();

router.get('/', authenticate, authorize('contacts.read'), index);
router.post('/duplicates', authenticate, authorize('contacts.read'), validateBody(validateContactPayload), duplicates);
router.post('/', authenticate, authorize('contacts.write'), validateBody(validateContactPayload), create);
router.get('/:id', authenticate, authorize('contacts.read'), show);
router.put('/:id', authenticate, authorize('contacts.write'), validateBody(validateContactPayload), update);
router.patch('/:id/deactivate', authenticate, authorize('contacts.deactivate'), deactivate);

export default router;
