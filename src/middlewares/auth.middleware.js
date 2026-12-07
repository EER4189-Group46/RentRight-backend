import { jwtUtil } from '../utils/jwt.util.js';
import { userRepository } from '../repositories/user.repository.js';
import { sanitizeUser } from '../services/auth.service.js';
import { responseUtil } from '../utils/response.util.js';

/**
 * Middleware: Verifies the JWT Bearer token in the Authorization header.
 * Attaches the authenticated user to req.user.
 */
export async function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return responseUtil.error(res, 'Authentication token required. Please sign in.', 401);
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwtUtil.verifyToken(token);
    const user = await userRepository.findById(decoded.id);

    if (!user) {
      return responseUtil.error(res, 'User session expired or user no longer exists.', 401);
    }

    if (user.status === 'suspended' || user.status === 'banned') {
      const reasonSuffix = user.status_reason ? ` Reason: ${user.status_reason}` : '';
      return responseUtil.error(
        res,
        `Your account has been ${user.status}.${reasonSuffix}`,
        403
      );
    }

    req.user = sanitizeUser(user);
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return responseUtil.error(res, 'Token expired. Please sign in again.', 401);
    }
    return responseUtil.error(res, 'Invalid authentication token.', 401);
  }
}

/**
 * Middleware: Restricts route access to specific roles (e.g. 'provider', 'admin').
 * @param  {...string} allowedRoles
 */
export function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return responseUtil.error(
        res,
        `Access denied. Requires one of the following roles: ${allowedRoles.join(', ')}`,
        403
      );
    }
    next();
  };
}

/**
 * Middleware: Verifies elevated admin credentials token (FR-7.2)
 * before allowing sensitive user-management actions.
 */
export function requireAdminElevation(req, res, next) {
  const verifyToken =
    req.headers['x-admin-verify-token'] ||
    (req.body && req.body.adminVerifyToken);

  if (!verifyToken) {
    return res.status(403).json({
      success: false,
      code: 'ADMIN_VERIFICATION_REQUIRED',
      message: 'Admin credential verification is required before performing user management actions.',
    });
  }

  try {
    const decoded = jwtUtil.verifyToken(verifyToken);
    if (!decoded.elevated || decoded.id !== req.user?.id || decoded.role !== 'admin') {
      return res.status(403).json({
        success: false,
        code: 'ADMIN_VERIFICATION_REQUIRED',
        message: 'Invalid or mismatched elevated admin verification token.',
      });
    }
    next();
  } catch (err) {
    return res.status(403).json({
      success: false,
      code: 'ADMIN_VERIFICATION_REQUIRED',
      message: 'Elevated admin verification expired or invalid. Please re-verify your password.',
    });
  }
}
