import express from "express";
import { authMiddleware } from "../middleware/authMiddleware";

import {
  registerUser,
  loginUser,
  getCurrentUser,
  logoutUser,
  forgotPassword,
   resetPassword,
  updateProfile,
  changePassword,
} from "../controllers/authController";

import {
  loginLimiter,
  registerLimiter,
  passwordResetLimiter,
} from "../middleware/rateLimiter";

const router = express.Router();

router.post("/register", registerLimiter, registerUser);
router.post("/login", loginLimiter, loginUser);
router.post("/logout", logoutUser);
router.post("/forgot-password", passwordResetLimiter, forgotPassword);
router.post("/reset-password", passwordResetLimiter, resetPassword);
router.get("/me", authMiddleware, getCurrentUser);
router.patch("/profile", authMiddleware, updateProfile);
router.patch("/password", authMiddleware, changePassword);

export default router;
