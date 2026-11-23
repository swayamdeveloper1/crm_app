import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authMiddleware';
import { sendPaginated } from '../../utils/response';
import { getAuditLog } from './audit.service';

const router = Router();

router.get('/', authenticate, authorize('audit.read'), async (req, res, next) => {
  try {
    const result = await getAuditLog(req.query as Record<string, string | undefined>);
    sendPaginated(res, result.items, { page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages }, 'Audit history retrieved');
  } catch (err) {
    next(err);
  }
});

export default router;
