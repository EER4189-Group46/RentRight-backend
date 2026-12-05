import { reviewService } from '../services/review.service.js';
import { responseUtil } from '../utils/response.util.js';

/**
 * Review Controller: HTTP endpoints for item ratings & reviews (FR-6.7).
 * Mounted under /api/items/:id/reviews
 */
class ReviewController {
  /**
   * GET /api/items/:id/reviews
   * Public rating summary and review list for an item
   */
  async getForItem(req, res, next) {
    try {
      const data = await reviewService.getItemReviews(req.params.id);
      return responseUtil.success(res, data, 'Item reviews retrieved successfully.');
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/items/:id/reviews/eligibility
   * Whether the authenticated user can review this item
   */
  async getEligibility(req, res, next) {
    try {
      const data = await reviewService.getReviewEligibility(req.user, req.params.id);
      return responseUtil.success(res, data, 'Review eligibility retrieved successfully.');
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/items/:id/reviews
   * Renter submits a rating and review for a completed rental
   */
  async create(req, res, next) {
    try {
      const review = await reviewService.submitReview(req.user.id, req.params.id, req.body);
      return responseUtil.success(res, review, 'Thank you! Your review has been submitted.', 201);
    } catch (err) {
      next(err);
    }
  }
}

export const reviewController = new ReviewController();
