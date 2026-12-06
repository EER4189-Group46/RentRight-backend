import { adminService } from '../services/admin.service.js';
import { responseUtil } from '../utils/response.util.js';

/**
 * Admin Controller: HTTP handlers for Admin Panel endpoints (FR-7.1 to FR-7.9).
 */
class AdminController {
  /**
   * POST /api/admin/verify-credentials (FR-7.2)
   */
  async verifyCredentials(req, res, next) {
    try {
      const { password } = req.body;
      const result = await adminService.verifyCredentials(req.user.id, password);
      return responseUtil.success(res, result, 'Admin credentials verified.', 200);
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/admin/users (FR-7.1)
   */
  async listUsers(req, res, next) {
    try {
      const result = await adminService.listUsers(req.query);
      return responseUtil.success(res, result, 'Users retrieved successfully.', 200);
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/admin/users/:id/status (FR-7.1, FR-7.2, FR-7.3)
   */
  async updateUserStatus(req, res, next) {
    try {
      const { status, reason } = req.body;
      const updatedUser = await adminService.updateUserStatus(
        req.params.id,
        status,
        reason,
        req.user.id
      );
      return responseUtil.success(
        res,
        updatedUser,
        `User account status updated to ${status}.`,
        200
      );
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/admin/reports/revenue (FR-7.4, FR-7.5)
   */
  async getRevenueReport(req, res, next) {
    try {
      const { startDate, endDate, groupBy } = req.query;
      const report = await adminService.generateRevenueReport({
        startDate: startDate || null,
        endDate: endDate || null,
        groupBy: groupBy || 'day',
      });
      return responseUtil.success(res, report, 'Revenue report generated.', 200);
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/admin/finance/transactions (FR-7.6, FR-7.7)
   */
  async listTransactions(req, res, next) {
    try {
      const result = await adminService.listTransactions(req.query);
      return responseUtil.success(res, result, 'Transactions retrieved successfully.', 200);
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/admin/finance/transactions/:id/status (FR-7.6)
   */
  async updateTransactionStatus(req, res, next) {
    try {
      const { status } = req.body;
      const updated = await adminService.updateTransactionStatus(req.params.id, status);
      return responseUtil.success(res, updated, 'Transaction status updated.', 200);
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/admin/finance/analytics (FR-7.8)
   */
  async getFinanceAnalytics(req, res, next) {
    try {
      const analytics = await adminService.analyzeFinanceRecords();
      return responseUtil.success(res, analytics, 'Finance analytics retrieved.', 200);
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/admin/platform/analytics (FR-7.9)
   */
  async getPlatformAnalytics(req, res, next) {
    try {
      const analytics = await adminService.analyzePlatformRecords();
      return responseUtil.success(res, analytics, 'Platform analytics retrieved.', 200);
    } catch (err) {
      next(err);
    }
  }
}

export const adminController = new AdminController();
