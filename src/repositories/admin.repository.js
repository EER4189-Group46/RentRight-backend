import { getPool } from '../database/db.js';

/**
 * Admin Repository: MySQL Data Access Layer for Admin Panel operations
 * (User Management, Financial Records, Revenue Reports, and Platform Analytics).
 */
class AdminRepository {
  /**
   * List users with optional filtering and pagination.
   */
  async findUsers({ role, status, search, page = 1, limit = 20 } = {}) {
    const pool = getPool();
    const safePage = Math.max(1, parseInt(page, 10) || 1);
    const safeLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
    const offset = (safePage - 1) * safeLimit;

    const conditions = [];
    const params = [];

    if (role && ['renter', 'provider', 'admin'].includes(role)) {
      conditions.push('u.role = ?');
      params.push(role);
    }

    if (status && ['active', 'suspended', 'banned'].includes(status)) {
      conditions.push('u.status = ?');
      params.push(status);
    }

    if (search && search.trim()) {
      const term = `%${search.trim()}%`;
      conditions.push('(u.name LIKE ? OR u.email LIKE ? OR u.business_name LIKE ?)');
      params.push(term, term, term);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total FROM users u ${whereClause}`,
      params
    );
    const total = countRows[0].total;

    const [rows] = await pool.execute(
      `SELECT
         u.id,
         u.name,
         u.email,
         u.phone,
         u.role,
         u.status,
         u.status_reason,
         u.status_updated_at,
         u.status_updated_by,
         u.provider_type,
         u.business_name,
         u.created_at,
         u.updated_at,
         (SELECT COUNT(*) FROM items i WHERE i.provider_id = u.id) AS items_count,
         (SELECT COUNT(*) FROM rental_requests rr WHERE rr.renter_id = u.id) AS requests_count
       FROM users u
       ${whereClause}
       ORDER BY u.created_at DESC
       LIMIT ${safeLimit} OFFSET ${offset}`,
      params
    );

    return {
      users: rows,
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.ceil(total / safeLimit) || 1,
    };
  }

  /**
   * Update user account status (active, suspended, banned).
   */
  async updateUserStatus(userId, status, reason = null, adminId = null) {
    const pool = getPool();
    await pool.execute(
      `UPDATE users
       SET status = ?,
           status_reason = ?,
           status_updated_at = NOW(),
           status_updated_by = ?
       WHERE id = ?`,
      [status, reason, adminId, userId]
    );

    const [rows] = await pool.execute(
      `SELECT
         id, name, email, phone, role, status, status_reason,
         status_updated_at, status_updated_by, provider_type, business_name,
         created_at, updated_at
       FROM users
       WHERE id = ?
       LIMIT 1`,
      [userId]
    );
    return rows[0] || null;
  }

  /**
   * List all platform payment transactions with filtering and pagination (FR-7.7).
   */
  async findTransactions({ status, payment_method, search, startDate, endDate, page = 1, limit = 20 } = {}) {
    const pool = getPool();
    const safePage = Math.max(1, parseInt(page, 10) || 1);
    const safeLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
    const offset = (safePage - 1) * safeLimit;

    const conditions = [];
    const params = [];

    if (status && ['completed', 'pending', 'failed', 'refunded'].includes(status)) {
      conditions.push('p.status = ?');
      params.push(status);
    }

    if (payment_method && payment_method.trim()) {
      conditions.push('p.payment_method = ?');
      params.push(payment_method.trim());
    }

    if (startDate) {
      conditions.push('DATE(p.created_at) >= ?');
      params.push(startDate);
    }

    if (endDate) {
      conditions.push('DATE(p.created_at) <= ?');
      params.push(endDate);
    }

    if (search && search.trim()) {
      const term = `%${search.trim()}%`;
      conditions.push(
        '(p.transaction_id LIKE ? OR renter.name LIKE ? OR renter.email LIKE ? OR i.name LIKE ?)'
      );
      params.push(term, term, term, term);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const baseJoin = `
      FROM payments p
      JOIN rental_requests rr ON p.rental_request_id = rr.id
      JOIN items i ON rr.item_id = i.id
      JOIN categories c ON i.category_id = c.id
      JOIN users renter ON p.user_id = renter.id
      JOIN users provider ON i.provider_id = provider.id
    `;

    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total ${baseJoin} ${whereClause}`,
      params
    );
    const total = countRows[0].total;

    const [rows] = await pool.execute(
      `SELECT
         p.id,
         p.rental_request_id,
         p.user_id,
         p.amount,
         p.payment_method,
         p.transaction_id,
         p.status,
         p.created_at,
         rr.start_date,
         rr.end_date,
         rr.status AS request_status,
         i.id AS item_id,
         i.name AS item_name,
         c.name AS category_name,
         renter.name AS renter_name,
         renter.email AS renter_email,
         provider.id AS provider_id,
         provider.name AS provider_name,
         provider.email AS provider_email
       ${baseJoin}
       ${whereClause}
       ORDER BY p.created_at DESC
       LIMIT ${safeLimit} OFFSET ${offset}`,
      params
    );

    return {
      transactions: rows.map((row) => ({
        ...row,
        amount: parseFloat(row.amount),
      })),
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.ceil(total / safeLimit) || 1,
    };
  }

  /**
   * Find single payment transaction by ID.
   */
  async findTransactionById(id) {
    const pool = getPool();
    const [rows] = await pool.execute(
      'SELECT * FROM payments WHERE id = ? LIMIT 1',
      [id]
    );
    if (!rows[0]) return null;
    return {
      ...rows[0],
      amount: parseFloat(rows[0].amount),
    };
  }

  /**
   * Update a payment transaction's status (FR-7.6).
   */
  async updateTransactionStatus(id, status) {
    const pool = getPool();
    await pool.execute('UPDATE payments SET status = ? WHERE id = ?', [status, id]);
    return this.findTransactionById(id);
  }

  /**
   * Generate platform-wide revenue report over a selectable date range (FR-7.4, FR-7.5).
   */
  async getRevenueReport({ startDate = null, endDate = null, groupBy = 'day' } = {}) {
    const pool = getPool();
    const conditions = [];
    const params = [];

    if (startDate) {
      conditions.push('DATE(p.created_at) >= ?');
      params.push(startDate);
    }
    if (endDate) {
      conditions.push('DATE(p.created_at) <= ?');
      params.push(endDate);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const dateFormat = groupBy === 'month' ? '%Y-%m' : '%Y-%m-%d';

    const [summaryRows] = await pool.execute(
      `SELECT
         COUNT(*) AS total_transactions,
         COALESCE(SUM(CASE WHEN p.status = 'completed' THEN p.amount ELSE 0 END), 0) AS total_revenue,
         COALESCE(SUM(CASE WHEN p.status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_count,
         COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN p.amount ELSE 0 END), 0) AS refunded_amount,
         COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN 1 ELSE 0 END), 0) AS refunded_count,
         COALESCE(SUM(CASE WHEN p.status = 'pending' THEN p.amount ELSE 0 END), 0) AS pending_amount,
         COALESCE(AVG(CASE WHEN p.status = 'completed' THEN p.amount ELSE NULL END), 0) AS avg_transaction_value
       FROM payments p
       ${whereClause}`,
      params
    );

    const [periodRows] = await pool.execute(
      `SELECT
         DATE_FORMAT(p.created_at, '${dateFormat}') AS period,
         COUNT(*) AS transaction_count,
         COALESCE(SUM(CASE WHEN p.status = 'completed' THEN p.amount ELSE 0 END), 0) AS revenue,
         COALESCE(SUM(CASE WHEN p.status = 'refunded' THEN p.amount ELSE 0 END), 0) AS refunded
       FROM payments p
       ${whereClause}
       GROUP BY period
       ORDER BY period ASC`,
      params
    );

    const [categoryRows] = await pool.execute(
      `SELECT
         c.id AS category_id,
         c.name AS category_name,
         COUNT(p.id) AS transaction_count,
         COALESCE(SUM(CASE WHEN p.status = 'completed' THEN p.amount ELSE 0 END), 0) AS revenue
       FROM payments p
       JOIN rental_requests rr ON p.rental_request_id = rr.id
       JOIN items i ON rr.item_id = i.id
       JOIN categories c ON i.category_id = c.id
       ${whereClause}
       GROUP BY c.id, c.name
       ORDER BY revenue DESC`,
      params
    );

    const [methodRows] = await pool.execute(
      `SELECT
         p.payment_method,
         COUNT(*) AS transaction_count,
         COALESCE(SUM(CASE WHEN p.status = 'completed' THEN p.amount ELSE 0 END), 0) AS revenue
       FROM payments p
       ${whereClause}
       GROUP BY p.payment_method
       ORDER BY revenue DESC`,
      params
    );

    const [topItemRows] = await pool.execute(
      `SELECT
         i.id AS item_id,
         i.name AS item_name,
         u.name AS provider_name,
         COUNT(p.id) AS rental_count,
         COALESCE(SUM(CASE WHEN p.status = 'completed' THEN p.amount ELSE 0 END), 0) AS revenue
       FROM payments p
       JOIN rental_requests rr ON p.rental_request_id = rr.id
       JOIN items i ON rr.item_id = i.id
       JOIN users u ON i.provider_id = u.id
       ${whereClause}
       GROUP BY i.id, i.name, u.name
       ORDER BY revenue DESC
       LIMIT 10`,
      params
    );

    const s = summaryRows[0];
    return {
      filters: { startDate, endDate, groupBy },
      summary: {
        total_transactions: Number(s.total_transactions),
        total_revenue: parseFloat(s.total_revenue),
        completed_count: Number(s.completed_count),
        refunded_amount: parseFloat(s.refunded_amount),
        refunded_count: Number(s.refunded_count),
        pending_amount: parseFloat(s.pending_amount),
        avg_transaction_value: parseFloat(s.avg_transaction_value),
      },
      by_period: periodRows.map((r) => ({
        ...r,
        transaction_count: Number(r.transaction_count),
        revenue: parseFloat(r.revenue),
        refunded: parseFloat(r.refunded),
      })),
      by_category: categoryRows.map((r) => ({
        ...r,
        transaction_count: Number(r.transaction_count),
        revenue: parseFloat(r.revenue),
      })),
      by_payment_method: methodRows.map((r) => ({
        ...r,
        transaction_count: Number(r.transaction_count),
        revenue: parseFloat(r.revenue),
      })),
      top_items: topItemRows.map((r) => ({
        ...r,
        rental_count: Number(r.rental_count),
        revenue: parseFloat(r.revenue),
      })),
    };
  }

  /**
   * Analyze financial records: trends, totals by status, category, method, and top providers (FR-7.8).
   */
  async getFinanceAnalytics() {
    const pool = getPool();

    const [statusRows] = await pool.execute(
      `SELECT
         status,
         COUNT(*) AS count,
         COALESCE(SUM(amount), 0) AS total_amount
       FROM payments
       GROUP BY status`
    );

    const [monthlyRows] = await pool.execute(
      `SELECT
         DATE_FORMAT(created_at, '%Y-%m') AS month,
         COUNT(*) AS transaction_count,
         COALESCE(SUM(CASE WHEN status = 'completed' THEN amount ELSE 0 END), 0) AS completed_amount,
         COALESCE(SUM(CASE WHEN status = 'refunded' THEN amount ELSE 0 END), 0) AS refunded_amount
       FROM payments
       GROUP BY month
       ORDER BY month ASC`
    );

    const [categoryRows] = await pool.execute(
      `SELECT
         c.id AS category_id,
         c.name AS category_name,
         COUNT(p.id) AS transaction_count,
         COALESCE(SUM(CASE WHEN p.status = 'completed' THEN p.amount ELSE 0 END), 0) AS total_amount
       FROM categories c
       LEFT JOIN items i ON i.category_id = c.id
       LEFT JOIN rental_requests rr ON rr.item_id = i.id
       LEFT JOIN payments p ON p.rental_request_id = rr.id
       GROUP BY c.id, c.name
       ORDER BY total_amount DESC`
    );

    const [providerRows] = await pool.execute(
      `SELECT
         u.id AS provider_id,
         u.name AS provider_name,
         u.email AS provider_email,
         COUNT(p.id) AS transaction_count,
         COALESCE(SUM(CASE WHEN p.status = 'completed' THEN p.amount ELSE 0 END), 0) AS total_revenue
       FROM payments p
       JOIN rental_requests rr ON p.rental_request_id = rr.id
       JOIN items i ON rr.item_id = i.id
       JOIN users u ON i.provider_id = u.id
       GROUP BY u.id, u.name, u.email
       ORDER BY total_revenue DESC
       LIMIT 10`
    );

    return {
      by_status: statusRows.map((r) => ({
        status: r.status,
        count: Number(r.count),
        total_amount: parseFloat(r.total_amount),
      })),
      monthly_trends: monthlyRows.map((r) => ({
        month: r.month,
        transaction_count: Number(r.transaction_count),
        completed_amount: parseFloat(r.completed_amount),
        refunded_amount: parseFloat(r.refunded_amount),
      })),
      by_category: categoryRows.map((r) => ({
        category_id: r.category_id,
        category_name: r.category_name,
        transaction_count: Number(r.transaction_count),
        total_amount: parseFloat(r.total_amount),
      })),
      top_providers: providerRows.map((r) => ({
        provider_id: r.provider_id,
        provider_name: r.provider_name,
        provider_email: r.provider_email,
        transaction_count: Number(r.transaction_count),
        total_revenue: parseFloat(r.total_revenue),
      })),
    };
  }

  /**
   * Analyze general platform activity records independent of financial data (FR-7.9).
   */
  async getPlatformAnalytics() {
    const pool = getPool();

    const [userRoleRows] = await pool.execute(
      `SELECT role, COUNT(*) AS count FROM users GROUP BY role`
    );
    const [userStatusRows] = await pool.execute(
      `SELECT status, COUNT(*) AS count FROM users GROUP BY status`
    );
    const [userGrowthRows] = await pool.execute(
      `SELECT
         DATE_FORMAT(created_at, '%Y-%m') AS month,
         COUNT(*) AS new_users,
         SUM(CASE WHEN role = 'renter' THEN 1 ELSE 0 END) AS new_renters,
         SUM(CASE WHEN role = 'provider' THEN 1 ELSE 0 END) AS new_providers
       FROM users
       GROUP BY month
       ORDER BY month ASC`
    );

    const [itemStatusRows] = await pool.execute(
      `SELECT status, COUNT(*) AS count FROM items GROUP BY status`
    );
    const [itemCategoryRows] = await pool.execute(
      `SELECT
         c.id AS category_id,
         c.name AS category_name,
         COUNT(i.id) AS item_count
       FROM categories c
       LEFT JOIN items i ON i.category_id = c.id
       GROUP BY c.id, c.name
       ORDER BY item_count DESC`
    );

    const [requestStatusRows] = await pool.execute(
      `SELECT status, COUNT(*) AS count FROM rental_requests GROUP BY status`
    );
    const [requestTrendRows] = await pool.execute(
      `SELECT
         DATE_FORMAT(created_at, '%Y-%m') AS month,
         COUNT(*) AS request_count,
         SUM(CASE WHEN status IN ('accepted', 'completed') THEN 1 ELSE 0 END) AS approved_count
       FROM rental_requests
       GROUP BY month
       ORDER BY month ASC`
    );

    const [messageCountRows] = await pool.execute(
      `SELECT COUNT(*) AS total_messages FROM messages`
    );

    return {
      users: {
        by_role: userRoleRows.map((r) => ({ role: r.role, count: Number(r.count) })),
        by_status: userStatusRows.map((r) => ({ status: r.status, count: Number(r.count) })),
        monthly_growth: userGrowthRows.map((r) => ({
          month: r.month,
          new_users: Number(r.new_users),
          new_renters: Number(r.new_renters),
          new_providers: Number(r.new_providers),
        })),
      },
      listings: {
        by_status: itemStatusRows.map((r) => ({ status: r.status, count: Number(r.count) })),
        by_category: itemCategoryRows.map((r) => ({
          category_id: r.category_id,
          category_name: r.category_name,
          item_count: Number(r.item_count),
        })),
      },
      rental_requests: {
        by_status: requestStatusRows.map((r) => ({ status: r.status, count: Number(r.count) })),
        monthly_trends: requestTrendRows.map((r) => ({
          month: r.month,
          request_count: Number(r.request_count),
          approved_count: Number(r.approved_count),
        })),
      },
      messaging: {
        total_messages: Number(messageCountRows[0].total_messages),
      },
    };
  }
}

export const adminRepository = new AdminRepository();
