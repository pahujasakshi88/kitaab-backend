import express from "express";

import {
  createBook,
  getAllBooks,
  getBookByIdAdmin,
  updateBook,
  deleteBook,
  getBooksForUser,
  getBookById,
  getPublicBooks,
  getPublicBookById,
  setFeatured,
  getAuthors,
} from "../controllers/bookController";

import { authMiddleware } from "../middleware/authMiddleware";
import { adminOnly } from "../middleware/roleMiddleware";
import { upload } from "../config/multer";

const router = express.Router();


// PUBLIC
router.get("/public", getPublicBooks);

router.get("/browse", getBooksForUser);

router.get("/authors", getAuthors);

router.get("/details/:id", getPublicBookById); // 👈 ADD

// USER
router.get("/user", authMiddleware, getBooksForUser);
router.get("/user/:id", authMiddleware, getBookById);
// ADMIN
router.get("/", authMiddleware, adminOnly, getAllBooks);
router.get("/:id", authMiddleware, adminOnly, getBookByIdAdmin); // naya, /public aur /user ke baad hi rakhna
router.post("/", authMiddleware, adminOnly, upload.single("image"), createBook);
router.patch(
  "/:id",
  authMiddleware,
  adminOnly,
  upload.single("image"),
  updateBook,
);
router.patch("/:id/featured", authMiddleware, adminOnly, setFeatured);
 // upload add hua
router.delete("/:id", authMiddleware, adminOnly, deleteBook);

export default router;
