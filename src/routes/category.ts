import { Router } from "express";

import {
  getPublicCategories,
  getAdminCategories,
  createCategory,
  updateCategory,
  getAdminCategoryById,
  deleteCategory,
} from "../controllers/categoryController";

import { authMiddleware } from "../middleware/authMiddleware";
import { adminOnly } from "../middleware/roleMiddleware";

import { upload } from "../config/multer";

const router = Router();

router.get("/", getPublicCategories);

router.get("/admin", authMiddleware, adminOnly, getAdminCategories);

router.get("/admin/:id", authMiddleware, adminOnly, getAdminCategoryById);

router.post(
  "/",
  authMiddleware,
  adminOnly,
  upload.single("image"),
  createCategory,
);

router.put(
  "/:id",
  authMiddleware,
  adminOnly,
  upload.single("image"),
  updateCategory,
);

router.delete("/:id", authMiddleware, adminOnly, deleteCategory);

export default router;
