import { Request, Response } from "express";
import mongoose from "mongoose";
import Notification from "../models/Notification";

// Admin ko admin wali, user ko sirf apni
const scope = (req: Request): Record<string, any> => {
  const role = (req as any).userRole;
  const userId = (req as any).userId;
  return role === "admin"
    ? { recipient: "admin" }
    : { recipient: "user", user: userId };
};

export const getNotifications = async (req: Request, res: Response) => {
  try {
    const filter = scope(req);
    const [notifications, unreadCount] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).limit(50),
      Notification.countDocuments({ ...filter, isRead: false }),
    ]);
    return res.status(200).json({ notifications, unreadCount });
  } catch (error) {
    console.error("Get notifications error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

export const getUnreadCount = async (req: Request, res: Response) => {
  try {
    const unreadCount = await Notification.countDocuments({
      ...scope(req),
      isRead: false,
    });
    return res.status(200).json({ unreadCount });
  } catch (error) {
    console.error("Unread count error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

export const markAsRead = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid notification ID" });
    }
    const notification = await Notification.findOneAndUpdate(
      { _id: id, ...scope(req) },
      { $set: { isRead: true } },
      { new: true },
    );
    if (!notification) {
      return res.status(404).json({ message: "Notification not found" });
    }
    return res.status(200).json({ notification });
  } catch (error) {
    console.error("Mark read error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

export const markAllAsRead = async (req: Request, res: Response) => {
  try {
    await Notification.updateMany(
      { ...scope(req), isRead: false },
      { $set: { isRead: true } },
    );
    return res.status(200).json({ message: "All marked as read" });
  } catch (error) {
    console.error("Mark all read error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};
