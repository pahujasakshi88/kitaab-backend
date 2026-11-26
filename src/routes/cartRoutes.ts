import express from "express";
import {
  getCart,
  addToCart,
  updateCartItem,
  removeFromCart,
  clearCart,
} from "../controllers/cartController";
import { authMiddleware } from "../middleware/authMiddleware";
import { userOnly } from "../middleware/roleMiddleware";

const router = express.Router();

router.get("/", authMiddleware, userOnly, getCart);
router.post("/", authMiddleware, userOnly, addToCart);
router.delete("/", authMiddleware, userOnly, clearCart);
router.patch("/:bookId", authMiddleware, userOnly, updateCartItem);
router.delete("/:bookId", authMiddleware, userOnly, removeFromCart);

export default router;
