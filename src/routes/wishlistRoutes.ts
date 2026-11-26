import express from "express";

import {
  getWishlist,
  addToWishlist,
  removeFromWishlist,
  clearWishlist,
} from "../controllers/wishlistController";

import { authMiddleware } from "../middleware/authMiddleware";

const router = express.Router();

// Get wishlist
router.get("/", authMiddleware, getWishlist);

// Add book to wishlist
router.post("/", authMiddleware, addToWishlist);

// Clear ALL wishlist
router.delete("/", authMiddleware, clearWishlist);

// Remove ONE wishlist item
router.delete("/:id", authMiddleware, removeFromWishlist);

export default router;
