import { Router } from 'express';
import { authenticate } from '../../middleware/authMiddleware';
import { documentBody, download, index, remove, show, upload } from './documents.controller';

const router = Router();

router.get('/', authenticate, index);
router.post('/', authenticate, documentBody, upload);
router.get('/:id/download', authenticate, download);
router.get('/:id', authenticate, show);
router.delete('/:id', authenticate, remove);

export default router;
