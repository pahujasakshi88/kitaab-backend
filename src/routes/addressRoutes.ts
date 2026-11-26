import express from "express";
import {
  getAddresses,
  createAddress,
  updateAddress,
  deleteAddress,
} from "../controllers/addressController";
import { authMiddleware } from "../middleware/authMiddleware";
import { userOnly } from "../middleware/roleMiddleware";

const router = express.Router();

router.get("/", authMiddleware, userOnly, getAddresses);
router.post("/", authMiddleware, userOnly, createAddress);
router.patch("/:id", authMiddleware, userOnly, updateAddress);
router.delete("/:id", authMiddleware, userOnly, deleteAddress);

export default router;
