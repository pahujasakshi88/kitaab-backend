import express from "express";

import {
  getMyReading,
  addToReading,
  updateReading,
  removeFromReading,
} from "../controllers/readingController";

import { authMiddleware } from "../middleware/authMiddleware";
import { userOnly } from "../middleware/roleMiddleware";

const router = express.Router();

router.get("/", authMiddleware, userOnly, getMyReading);
router.post("/", authMiddleware, userOnly, addToReading);
router.patch("/:id", authMiddleware, userOnly, updateReading);
router.delete("/:id", authMiddleware, userOnly, removeFromReading);

export default router;
