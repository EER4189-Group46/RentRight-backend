import { reviewRepository } from '../repositories/review.repository.js';
import { itemRepository } from '../repositories/item.repository.js';
import { rentalRequestRepository } from '../repositories/rental-request.repository.js';
import {
  BadRequestError,
  NotFoundError,
  ForbiddenError,
  ConflictError,
} from '../utils/errors.js';

/**
 * Parse a route/body ID into a positive integer, or null if invalid.
 */
function toPositiveInt(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Review Service: Business rules for item ratings & reviews (FR-6.7).
 *
 * Rules:
 *  - Anyone can read an item's reviews.
 *  - Only a renter can submit a review, and only for their own rental of that item.
 *  - The rental must have status 'completed'.
 *  - One review per completed rental (enforced in code and by a UNIQUE key).
 */
class ReviewService {
  /**
   * Load an item or throw 404.
   */
  async #getItemOrThrow(itemId) {
    const id = toPositiveInt(itemId);
    if (!id) {
      throw new BadRequestError('Invalid item ID.');
    }
    const item = await itemRepository.findById(id);
    if (!item) {
      throw new NotFoundError('Item not found.');
    }
    return item;
  }

  /**
   * Public: rating summary and reviews for an item.
   * @param {number|string} itemId
   */
  async getItemReviews(itemId) {
    const item = await this.#getItemOrThrow(itemId);
    const [summary, reviews] = await Promise.all([
      reviewRepository.getSummaryByItemId(item.id),
      reviewRepository.findByItemId(item.id),
    ]);
    return { item_id: item.id, summary, reviews };
  }

  /**
   * Authenticated: whether the current user may review this item, and for which rentals.
   * @param {object} user  req.user
   * @param {number|string} itemId
   */
  async getReviewEligibility(user, itemId) {
    const item = await this.#getItemOrThrow(itemId);

    const result = {
      item_id: item.id,
      can_review: false,
      reason: null,
      eligible_rentals: [],
      reviewed_rentals_count: 0,
    };

    if (user.role !== 'renter') {
      result.reason = 'Only renters can rate and review items.';
      return result;
    }

    if (Number(item.provider_id) === Number(user.id)) {
      result.reason = 'You cannot review your own listing.';
      return result;
    }

    const rentals = await reviewRepository.findCompletedRentalsForReview(item.id, user.id);
    const eligible = rentals.filter((r) => !r.review_id);

    result.reviewed_rentals_count = rentals.length - eligible.length;
    result.eligible_rentals = eligible.map(({ review_id, ...rest }) => rest);
    result.can_review = eligible.length > 0;

    if (rentals.length === 0) {
      result.reason = 'You can review this item once you have completed a rental of it.';
    } else if (eligible.length === 0) {
      result.reason = 'You have already reviewed all of your completed rentals of this item.';
    }

    return result;
  }

  /**
   * Renter: submit a rating & review for a completed rental of an item.
   * Payload shape is validated by validateReview.create middleware.
   * @param {number|string} renterId
   * @param {number|string} itemId
   * @param {{ rental_request_id: number, rating: number, comment: string }} payload
   */
  async submitReview(renterId, itemId, payload) {
    const item = await this.#getItemOrThrow(itemId);
    const { rental_request_id, rating, comment } = payload;

    const rental = await rentalRequestRepository.findById(rental_request_id);
    if (!rental) {
      throw new NotFoundError('Rental not found.');
    }

    if (Number(rental.item_id) !== Number(item.id)) {
      throw new BadRequestError('This rental is not for the selected item.');
    }

    if (Number(rental.renter_id) !== Number(renterId)) {
      throw new ForbiddenError('You can only review items from your own rentals.');
    }

    if (rental.status !== 'completed') {
      throw new BadRequestError('You can only review an item after the rental has been completed.');
    }

    const existing = await reviewRepository.findByRentalRequestId(rental.id);
    if (existing) {
      throw new ConflictError('You have already submitted a review for this rental.');
    }

    try {
      return await reviewRepository.create({
        rental_request_id: rental.id,
        item_id: item.id,
        renter_id: renterId,
        rating,
        comment,
      });
    } catch (err) {
      // Concurrent duplicate submission caught by the UNIQUE(rental_request_id) key
      if (err.code === 'ER_DUP_ENTRY' || err.errno === 1062) {
        throw new ConflictError('You have already submitted a review for this rental.');
      }
      throw err;
    }
  }
}

export const reviewService = new ReviewService();
