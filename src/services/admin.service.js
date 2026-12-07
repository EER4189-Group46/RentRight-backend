import { adminRepository } from '../repositories/admin.repository.js';
import { userRepository } from '../repositories/user.repository.js';
import { passwordUtil } from '../utils/password.util.js';
import { jwtUtil } from '../utils/jwt.util.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../utils/errors.js';

/**
 * Admin Business Logic Service (FR-7.1 through FR-7.9).
 */
class AdminService {
  /**
   * FR-7.2: Verify Admin's elevated credentials before user-management actions.
   */
  async verifyCredentials(adminId, password) {
    if (!password) {
      throw new BadRequestError('Admin password is required for verification.');
    }

    const admin = await userRepository.findById(adminId);
    if (!admin || admin.role !== 'admin') {
      throw new ForbiddenError('Admin account not found.');
    }

    const isMatch = await passwordUtil.compare(password, admin.password_hash);
    if (!isMatch) {
      throw new UnauthorizedError('Invalid admin credentials.');
    }

    const adminVerifyToken = jwtUtil.generateToken(
      {
        id: admin.id,
        role: 'admin',
        elevated: true,
      },
      '15m'
    );

    return {
      verified: true,
      adminVerifyToken,
      expiresInSeconds: 900,
    };
  }

  /**
   * FR-7.1: View Renter and Item Provider accounts.
   */
  async listUsers(filters) {
    return adminRepository.findUsers(filters);
  }

  /**
   * FR-7.1 & FR-7.3: Suspend, ban, or reactivate a user account.
   */
  async updateUserStatus(targetUserId, status, reason, adminId) {
    const allowedStatuses = ['active', 'suspended', 'banned'];
    if (!allowedStatuses.includes(status)) {
      throw new BadRequestError(
        `Invalid status. Must be one of: ${allowedStatuses.join(', ')}`
      );
    }

    const targetUser = await userRepository.findById(targetUserId);
    if (!targetUser) {
      throw new NotFoundError('User account not found.');
    }

    if (Number(targetUserId) === Number(adminId)) {
      throw new BadRequestError('You cannot modify your own account status.');
    }

    if (targetUser.role === 'admin') {
      throw new ForbiddenError('Cannot suspend or ban another admin account.');
    }

    if ((status === 'suspended' || status === 'banned') && (!reason || !reason.trim())) {
      throw new BadRequestError(
        `A policy violation reason is required when setting status to ${status}.`
      );
    }

    const cleanReason = status === 'active' ? null : reason.trim();
    return adminRepository.updateUserStatus(targetUserId, status, cleanReason, adminId);
  }

  /**
   * FR-7.4 & FR-7.5: Generate platform-wide revenue report over a selectable date range.
   */
  async generateRevenueReport({ startDate, endDate, groupBy = 'day' }) {
    if (startDate && endDate && startDate > endDate) {
      throw new BadRequestError('Start date cannot be after end date.');
    }
    if (!['day', 'month'].includes(groupBy)) {
      throw new BadRequestError('groupBy must be either "day" or "month".');
    }

    return adminRepository.getRevenueReport({ startDate, endDate, groupBy });
  }

  /**
   * FR-7.7: View complete list of platform payment transactions.
   */
  async listTransactions(filters) {
    return adminRepository.findTransactions(filters);
  }

  /**
   * FR-7.6: Manage financial records (update transaction status, e.g., refund).
   */
  async updateTransactionStatus(transactionId, status) {
    const allowedStatuses = ['completed', 'pending', 'failed', 'refunded'];
    if (!allowedStatuses.includes(status)) {
      throw new BadRequestError(
        `Invalid payment status. Must be one of: ${allowedStatuses.join(', ')}`
      );
    }

    const existing = await adminRepository.findTransactionById(transactionId);
    if (!existing) {
      throw new NotFoundError('Payment transaction not found.');
    }

    return adminRepository.updateTransactionStatus(transactionId, status);
  }

  /**
   * FR-7.8: Analyze financial records (trends, totals by category/period).
   */
  async analyzeFinanceRecords() {
    return adminRepository.getFinanceAnalytics();
  }

  /**
   * FR-7.9: Analyze general platform activity records independent of financial data.
   */
  async analyzePlatformRecords() {
    return adminRepository.getPlatformAnalytics();
  }
}

export const adminService = new AdminService();
