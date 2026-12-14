import express from "express";

import {
  getStats,
  getAnalytics,
  getAllUsers,
  getUserById,
  updateUserStatus,
  deleteUser,
  sendPromotion,
  getDeliveryBoys,
  createDeliveryBoy,
} from "../controllers/adminController";

import { authMiddleware } from "../middleware/authMiddleware";
import { adminOnly } from "../middleware/roleMiddleware";

const router = express.Router();

router.post("/promotions", authMiddleware, adminOnly, sendPromotion);
router.get("/stats", authMiddleware, adminOnly, getStats);
router.get("/delivery-boys", authMiddleware, adminOnly, getDeliveryBoys);
router.post("/delivery-boys", authMiddleware, adminOnly, createDeliveryBoy);
router.get("/analytics", authMiddleware, adminOnly, getAnalytics);
router.get("/users", authMiddleware, adminOnly, getAllUsers);
router.get("/users/:id", authMiddleware, adminOnly, getUserById);
router.patch("/users/:id/status", authMiddleware, adminOnly, updateUserStatus);
router.delete("/users/:id", authMiddleware, adminOnly, deleteUser);

export default router;
