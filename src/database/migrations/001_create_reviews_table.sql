-- =====================================================================
-- Migration 001: Create `reviews` table (FR-6.7 – Rate and Review Item)
-- Database: rentright_db (MySQL 8 / MariaDB 10.4+ as shipped with XAMPP)
--
-- Safe to run on an existing database:
--   * Uses CREATE TABLE IF NOT EXISTS – no existing table is altered,
--     dropped or truncated, and no existing rows are touched.
--   * Running it more than once has no effect.
--
-- Note: the backend also applies this table automatically on startup
-- (it is included in src/database/schema.sql). Running this script
-- manually in phpMyAdmin is only needed if you want to create the table
-- before starting the server.
--
-- FR-6.8 (View Earnings) requires NO schema changes: earnings are
-- calculated from the existing `payments` and `rental_requests` tables.
-- =====================================================================

USE rentright_db;

CREATE TABLE IF NOT EXISTS reviews (
  id INT AUTO_INCREMENT PRIMARY KEY,
  rental_request_id INT NOT NULL UNIQUE,
  item_id INT NOT NULL,
  renter_id INT NOT NULL,
  rating TINYINT UNSIGNED NOT NULL,
  comment TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT chk_reviews_rating CHECK (rating BETWEEN 1 AND 5),
  FOREIGN KEY (rental_request_id) REFERENCES rental_requests(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE,
  FOREIGN KEY (renter_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_reviews_item (item_id),
  INDEX idx_reviews_renter (renter_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- Rollback (only if you need to undo this migration – deletes all reviews):
-- DROP TABLE IF EXISTS reviews;
-- ---------------------------------------------------------------------
