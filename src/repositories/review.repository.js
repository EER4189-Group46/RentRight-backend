import { getPool } from '../database/db.js';

/**
 * Shorten a reviewer's full name for public display (e.g. "Sunil Weerasinghe" -> "Sunil W.").
 */
function toDisplayName(fullName) {
  if (!fullName) return 'Verified Renter';
  const parts = String(fullName).trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1].charAt(0).toUpperCase()}.`;
}

/**
 * Format raw review row for public display.
 */
function formatReview(row) {
  if (!row) return null;
  const { renter_name, ...rest } = row;
  return {
    ...rest,
    rating: parseInt(row.rating, 10),
    reviewer_name: toDisplayName(renter_name),
  };
}

/**
 * Review Repository: MySQL Data Access Layer for item ratings & reviews (FR-6.7).
 */
class ReviewRepository {
  /**
   * Create a new review.
   * @param {object} data
   * @returns {Promise<object>}
   */
  async create(data) {
    const pool = getPool();
    const { rental_request_id, item_id, renter_id, rating, comment } = data;

    const [result] = await pool.execute(
      `INSERT INTO reviews (rental_request_id, item_id, renter_id, rating, comment)
       VALUES (?, ?, ?, ?, ?)`,
      [rental_request_id, item_id, renter_id, rating, comment]
    );

    return this.findById(result.insertId);
  }

  /**
   * Find a review by ID with reviewer and rental details.
   * @param {number|string} id
   * @returns {Promise<object|null>}
   */
  async findById(id) {
    const pool = getPool();
    const [rows] = await pool.execute(
      `SELECT
         rv.id,
         rv.rental_request_id,
         rv.item_id,
         rv.renter_id,
         rv.rating,
         rv.comment,
         rv.created_at,
         u.name AS renter_name,
         r.start_date,
         r.end_date
       FROM reviews rv
       INNER JOIN users u ON rv.renter_id = u.id
       INNER JOIN rental_requests r ON rv.rental_request_id = r.id
       WHERE rv.id = ?
       LIMIT 1`,
      [id]
    );
    return rows[0] ? formatReview(rows[0]) : null;
  }

  /**
   * Find the review attached to a specific rental request (if any).
   * @param {number|string} rentalRequestId
   * @returns {Promise<object|null>}
   */
  async findByRentalRequestId(rentalRequestId) {
    const pool = getPool();
    const [rows] = await pool.execute(
      'SELECT id, rental_request_id, item_id, renter_id, rating FROM reviews WHERE rental_request_id = ? LIMIT 1',
      [rentalRequestId]
    );
    return rows[0] || null;
  }

  /**
   * List all reviews for an item, newest first.
   * @param {number|string} itemId
   * @returns {Promise<Array>}
   */
  async findByItemId(itemId) {
    const pool = getPool();
    const [rows] = await pool.execute(
      `SELECT
         rv.id,
         rv.rental_request_id,
         rv.item_id,
         rv.renter_id,
         rv.rating,
         rv.comment,
         rv.created_at,
         u.name AS renter_name,
         r.start_date,
         r.end_date
       FROM reviews rv
       INNER JOIN users u ON rv.renter_id = u.id
       INNER JOIN rental_requests r ON rv.rental_request_id = r.id
       WHERE rv.item_id = ?
       ORDER BY rv.created_at DESC, rv.id DESC`,
      [itemId]
    );
    return rows.map(formatReview);
  }

  /**
   * Aggregate rating summary for an item.
   * @param {number|string} itemId
   * @returns {Promise<{ review_count: number, average_rating: number, distribution: object }>}
   */
  async getSummaryByItemId(itemId) {
    const pool = getPool();
    const [rows] = await pool.execute(
      `SELECT
         COUNT(*) AS review_count,
         COALESCE(AVG(rating), 0) AS average_rating,
         COALESCE(SUM(rating = 5), 0) AS r5,
         COALESCE(SUM(rating = 4), 0) AS r4,
         COALESCE(SUM(rating = 3), 0) AS r3,
         COALESCE(SUM(rating = 2), 0) AS r2,
         COALESCE(SUM(rating = 1), 0) AS r1
       FROM reviews
       WHERE item_id = ?`,
      [itemId]
    );

    const row = rows[0] || {};
    return {
      review_count: parseInt(row.review_count || 0, 10),
      average_rating: Math.round(parseFloat(row.average_rating || 0) * 10) / 10,
      distribution: {
        5: parseInt(row.r5 || 0, 10),
        4: parseInt(row.r4 || 0, 10),
        3: parseInt(row.r3 || 0, 10),
        2: parseInt(row.r2 || 0, 10),
        1: parseInt(row.r1 || 0, 10),
      },
    };
  }

  /**
   * List a renter's completed rentals of an item, with any existing review ID.
   * Used to decide whether the renter may submit a review.
   * @param {number|string} itemId
   * @param {number|string} renterId
   * @returns {Promise<Array>}
   */
  async findCompletedRentalsForReview(itemId, renterId) {
    const pool = getPool();
    const [rows] = await pool.execute(
      `SELECT
         r.id AS rental_request_id,
         r.start_date,
         r.end_date,
         r.updated_at AS completed_at,
         rv.id AS review_id
       FROM rental_requests r
       LEFT JOIN reviews rv ON rv.rental_request_id = r.id
       WHERE r.item_id = ?
         AND r.renter_id = ?
         AND r.status = 'completed'
       ORDER BY r.updated_at DESC, r.id DESC`,
      [itemId, renterId]
    );
    return rows;
  }
}

export const reviewRepository = new ReviewRepository();
