import { Router } from 'express';
import authRoutes from '../modules/auth/auth.routes';
import userRoutes from '../modules/users/users.routes';
import roleRoutes from '../modules/roles/roles.routes';
import permissionRoutes from '../modules/permissions/permissions.routes';
import dashboardRoutes from '../modules/dashboard/dashboard.routes';
import teamRoutes from '../modules/teams/teams.routes';
import auditRoutes from '../modules/audit/audit.routes';
import organizationRoutes from '../modules/organization/organization.routes';
import accountRoutes from '../modules/accounts/accounts.routes';
import contactRoutes from '../modules/contacts/contacts.routes';
import projectRoutes from '../modules/projects/projects.routes';
import enquiryRoutes from '../modules/enquiries/enquiries.routes';
import { activityRoutes, complaintRoutes, masterListRoutes, notificationRoutes, opportunityRoutes, productRoutes, quotationRoutes, reportRoutes, taskRoutes } from '../modules/pipeline/pipeline.routes';
import { competitorRoutes, interestRoutes, visitRoutes } from '../modules/field/field.routes';
import documentRoutes from '../modules/documents/documents.routes';
import { testConnection } from '../config/database';
import logger from '../utils/logger';

const router = Router();

router.get('/health', async (_req, res) => {
  try {
    await testConnection();
    res.json({
      status: 'healthy',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      database: { connected: true }
    });
  } catch (err) {
    logger.error('Health check failed', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({
      status: 'unhealthy',
      database: { connected: false }
    });
  }
});

router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/roles', roleRoutes);
router.use('/permissions', permissionRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/teams', teamRoutes);
router.use('/audit', auditRoutes);
router.use('/masters/organization', organizationRoutes);
router.use('/accounts', accountRoutes);
router.use('/contacts', contactRoutes);
router.use('/projects', projectRoutes);
router.use('/enquiries', enquiryRoutes);
router.use('/opportunities', opportunityRoutes);
router.use('/activities', activityRoutes);
router.use('/visits', visitRoutes);
router.use('/product-interests', interestRoutes);
router.use('/competitor-observations', competitorRoutes);
router.use('/tasks', taskRoutes);
router.use('/quotations', quotationRoutes);
router.use('/complaints', complaintRoutes);
router.use('/products', productRoutes);
router.use('/masters', masterListRoutes);
router.use('/notifications', notificationRoutes);
router.use('/reports', reportRoutes);
router.use('/documents', documentRoutes);

export default router;
