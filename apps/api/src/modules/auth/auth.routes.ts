import { Router } from 'express';
import { authenticate, authorize } from '../../middleware/authMiddleware';
import { authBudgetLimiter, authFailureLimiter } from '../../middleware/rateLimit';
import validateBody from '../../middleware/validate';
import {
  validateForgotPassword,
  validateLoginPayload,
  validatePasswordChange,
  validateProfile,
  validateResetPassword
} from '../../validators/auth';
import {
  forgotController,
  loginController,
  logoutController,
  me,
  passwordController,
  profileController,
  resetController
} from './auth.controller';

const router = Router();

router.post('/login', authFailureLimiter, validateBody(validateLoginPayload), loginController);
router.post('/logout', authenticate, logoutController);
router.get('/me', authenticate, me);
router.post('/password', authenticate, authorize('password.change'), validateBody(validatePasswordChange), passwordController);
router.patch('/profile', authenticate, authorize('profile.update'), validateBody(validateProfile), profileController);
router.post('/forgot-password', authBudgetLimiter, validateBody(validateForgotPassword), forgotController);
router.post('/reset-password', authFailureLimiter, validateBody(validateResetPassword), resetController);

export default router;
