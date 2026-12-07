import { Router } from 'express';
import { adminController } from '../controllers/admin.controller.js';
import {
  authenticateToken,
  authorizeRoles,
  requireAdminElevation,
} from '../middlewares/auth.middleware.js';

const router = Router();

// All admin routes require authentication + admin role
router.use(authenticateToken, authorizeRoles('admin'));

// FR-7.2: Verify elevated admin credentials
router.post('/verify-credentials', adminController.verifyCredentials);

// FR-7.1 & FR-7.3: User management (status changes require elevated verification)
router.get('/users', adminController.listUsers);
router.patch('/users/:id/status', requireAdminElevation, adminController.updateUserStatus);

// FR-7.4 & FR-7.5: Central reports & selectable date range revenue report
router.get('/reports/revenue', adminController.getRevenueReport);

// FR-7.6, FR-7.7, FR-7.8: Financial records & analytics
router.get('/finance/transactions', adminController.listTransactions);
router.patch('/finance/transactions/:id/status', adminController.updateTransactionStatus);
router.get('/finance/analytics', adminController.getFinanceAnalytics);

// FR-7.9: Platform activity analytics
router.get('/platform/analytics', adminController.getPlatformAnalytics);

export default router;
