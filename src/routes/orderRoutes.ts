import express from "express";
import {
  placeOrder,
  getMyOrders,
  getMyOrderById,
  cancelMyOrder,
  verifyPayment,
  getAllOrders,
  getOrderByIdAdmin,
  updateOrderStatus,
  assignDeliveryBoy,
  getMyDeliveries,
  markDelivered,
} from "../controllers/orderController";
import { authMiddleware } from "../middleware/authMiddleware";
import {
  adminOnly,
  userOnly,
  deliveryOnly,
} from "../middleware/roleMiddleware";
const router = express.Router();

// ADMIN
router.get("/admin/all", authMiddleware, adminOnly, getAllOrders);
router.get("/admin/:id", authMiddleware, adminOnly, getOrderByIdAdmin);
router.patch("/admin/:id/status", authMiddleware, adminOnly, updateOrderStatus);

router.patch("/admin/:id/assign", authMiddleware, adminOnly, assignDeliveryBoy);

// DELIVERY BOY
router.get("/delivery/mine", authMiddleware, deliveryOnly, getMyDeliveries);
router.patch(
  "/delivery/:id/delivered",
  authMiddleware,
  deliveryOnly,
  markDelivered,
);
// USER
router.post("/", authMiddleware, userOnly, placeOrder);
router.post("/verify-payment", authMiddleware, userOnly, verifyPayment);
router.get("/", authMiddleware, userOnly, getMyOrders);
router.get("/:id", authMiddleware, userOnly, getMyOrderById);
router.patch("/:id/cancel", authMiddleware, userOnly, cancelMyOrder);

export default router;
