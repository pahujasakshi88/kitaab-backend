import express from "express";
import { getSettings, updateSettings } from "../controllers/settingsController";
import { authMiddleware } from "../middleware/authMiddleware";
import { adminOnly } from "../middleware/roleMiddleware";

const router = express.Router();

router.get("/", getSettings); // public
router.put("/", authMiddleware, adminOnly, updateSettings);

export default router;
