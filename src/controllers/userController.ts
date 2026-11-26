import { Request, Response } from "express";
import User from "../models/User";
import Book from "../models/Book";

export const getMyProfile = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;

    const user = await User.findById(userId).select("-password");

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    return res.status(200).json({
      user,
    });
  } catch (error) {
    console.error("Get profile error:", error);

    return res.status(500).json({
      message: "Server error",
    });
  }
};

export const getBooksForUser = async (req: Request, res: Response) => {
  try {
    const books = await Book.find({
      stock: { $gt: 0 },
    })
      .select("title author description category price stock")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      books,
    });
  } catch (error) {
    console.error("Get books for user error:", error);

    return res.status(500).json({
      message: "Server error",
    });
  }
};

export const getBookForUser = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const book = await Book.findOne({
      _id: id,
      stock: { $gt: 0 },
    }).select("title author description category price stock");

    if (!book) {
      return res.status(404).json({
        message: "Book not found",
      });
    }

    return res.status(200).json({
      book,
    });
  } catch (error) {
    console.error("Get book for user error:", error);

    return res.status(500).json({
      message: "Server error",
    });
  }
};

const formatPrefs = (user: any) => {
  const p = user.preferences || {};
  return {
    orderUpdates: p.orderUpdates ?? true,
    newBooks: p.newBooks ?? true,
    promotions: p.promotions ?? true,
  };
};

export const getMyPreferences = async (req: Request, res: Response) => {
  try {
    const user = await User.findById((req as any).userId).select("preferences");
    if (!user) return res.status(404).json({ message: "User not found" });
    return res.status(200).json({ preferences: formatPrefs(user) });
  } catch (error) {
    console.error("Get preferences error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

export const updateMyPreferences = async (req: Request, res: Response) => {
  try {
    const { orderUpdates, newBooks, promotions } = req.body || {};
    const set: Record<string, boolean> = {};

    for (const [key, value] of Object.entries({
      orderUpdates,
      newBooks,
      promotions,
    })) {
      if (value === undefined) continue;
      if (typeof value !== "boolean") {
        return res
          .status(400)
          .json({ message: `${key} must be true or false` });
      }
      set[`preferences.${key}`] = value;
    }
    if (Object.keys(set).length === 0) {
      return res.status(400).json({ message: "Nothing to update" });
    }

    const user = await User.findByIdAndUpdate(
      (req as any).userId,
      { $set: set },
      { new: true },
    ).select("preferences");
    if (!user) return res.status(404).json({ message: "User not found" });

    return res
      .status(200)
      .json({ message: "Preferences saved", preferences: formatPrefs(user) });
  } catch (error) {
    console.error("Update preferences error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};