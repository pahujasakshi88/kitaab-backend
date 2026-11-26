import express from "express";
import {
  getBookReviews,
  getMyReview,
  saveReview,
  deleteReview,
} from "../controllers/reviewController";
import { authMiddleware } from "../middleware/authMiddleware";
import { allowRoles, userOnly } from "../middleware/roleMiddleware";

const router = express.Router();

router.get("/book/:bookId", getBookReviews); // public
router.get("/book/:bookId/mine", authMiddleware, userOnly, getMyReview);
router.post("/book/:bookId", authMiddleware, userOnly, saveReview);
router.delete(
  "/:id",
  authMiddleware,
  allowRoles("user", "admin"),
  deleteReview,
);

export default router;
