import { Router } from 'express';
import { reviewController } from '../controllers/review.controller.js';
import { authenticateToken, authorizeRoles } from '../middlewares/auth.middleware.js';
import { validateReview } from '../middlewares/validate.middleware.js';

// mergeParams exposes the parent :id (item ID) from item.routes.js
const router = Router({ mergeParams: true });

// Public: rating summary + reviews for an item
router.get('/', reviewController.getForItem);

// Authenticated: can the current user review this item?
router.get('/eligibility', authenticateToken, reviewController.getEligibility);

// Renter only: submit rating & review for a completed rental
router.post(
  '/',
  authenticateToken,
  authorizeRoles('renter'),
  validateReview.create,
  reviewController.create
);

export default router;
