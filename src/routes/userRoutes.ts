import express from "express";

import {
  getMyProfile,
  getBooksForUser,
  getBookForUser,
  getMyPreferences,
  updateMyPreferences,
} from "../controllers/userController";

import { authMiddleware } from "../middleware/authMiddleware";

const router = express.Router();

router.get("/profile", authMiddleware, getMyProfile);

router.get("/books", authMiddleware, getBooksForUser);

router.get("/preferences", authMiddleware, getMyPreferences);

router.put("/preferences", authMiddleware, updateMyPreferences);

router.get("/books/:id", authMiddleware, getBookForUser);

export default router;
