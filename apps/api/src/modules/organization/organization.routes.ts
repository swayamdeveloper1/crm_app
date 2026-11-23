import { Router } from 'express';
import { validateOrganizationPayload } from '@packages/validation';
import { authenticate, authorize } from '../../middleware/authMiddleware';
import validateBody from '../../middleware/validate';
import { create, show, update } from './organization.controller';

const router = Router();

router.get('/', authenticate, authorize('masters.read'), show);
router.post('/', authenticate, authorize('masters.write'), validateBody(validateOrganizationPayload), create);
router.put('/', authenticate, authorize('masters.write'), validateBody(validateOrganizationPayload), update);

export default router;
