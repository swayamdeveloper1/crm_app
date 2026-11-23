import { Router } from 'express';
import { validateEnquiryPayload } from '@packages/validation';
import { authenticate, authorize } from '../../middleware/authMiddleware';
import validateBody from '../../middleware/validate';
import { categories, closeReasons, create, currency, duplicates, index, owners, show, sources, status, update } from './enquiries.controller';

const router = Router();

router.get('/', authenticate, authorize('enquiries.read'), index);
router.post('/duplicates', authenticate, authorize('enquiries.read'), validateBody(validateEnquiryPayload), duplicates);
router.get('/owners', authenticate, authorize('enquiries.write'), owners);
router.get('/sources', authenticate, authorize('enquiries.read'), sources);
router.get('/categories', authenticate, authorize('enquiries.read'), categories);
router.get('/close-reasons', authenticate, authorize('enquiries.read'), closeReasons);
router.get('/currency', authenticate, authorize('enquiries.read'), currency);
router.post('/', authenticate, authorize('enquiries.write'), validateBody(validateEnquiryPayload), create);
router.get('/:id', authenticate, authorize('enquiries.read'), show);
router.put('/:id', authenticate, authorize('enquiries.write'), validateBody(validateEnquiryPayload), update);
router.patch('/:id/status', authenticate, authorize('enquiries.write'), status);

export default router;
