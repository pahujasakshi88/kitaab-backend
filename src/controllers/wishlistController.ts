import { Request, Response } from "express";
import mongoose from "mongoose";
import Wishlist from "../models/Wishlist";
import Book from "../models/Book";

// ==========================================
// ADD BOOK TO WISHLIST
// ==========================================

export const addToWishlist = async (req: Request, res: Response) => {
  try {
    const { bookId } = req.body;
    const userId = (req as any).userId;

    // Check bookId
    if (!bookId) {
      return res.status(400).json({
        message: "Book ID is required",
      });
    }

    // Check valid MongoDB ObjectId
    if (!mongoose.isValidObjectId(bookId)) {
      return res.status(400).json({
        message: "Invalid book ID",
      });
    }

    // Check book exists
    const book = await Book.findById(bookId);

    if (!book) {
      return res.status(404).json({
        message: "Book not found",
      });
    }

    // Check duplicate wishlist
    const existingWishlist = await Wishlist.findOne({
      user: userId,
      book: bookId,
    });

    if (existingWishlist) {
      return res.status(400).json({
        message: "Book already exists in wishlist",
      });
    }

    // Create wishlist
    const wishlist = await Wishlist.create({
      user: userId,
      book: bookId,
    });

    // Return book + category
    const populatedWishlist = await Wishlist.findById(wishlist._id).populate({
      path: "book",
      populate: {
        path: "category",
        select: "name slug",
      },
    });

    return res.status(201).json({
      message: "Book added to wishlist",
      wishlist: populatedWishlist,
    });
  } catch (error: any) {
    console.error("Add wishlist error:", error);

    // Duplicate key protection
    if (error.code === 11000) {
      return res.status(400).json({
        message: "Book already exists in wishlist",
      });
    }

    return res.status(500).json({
      message: "Server error",
    });
  }
};

// ==========================================
// GET WISHLIST
// ==========================================

export const getWishlist = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;

    const wishlist = await Wishlist.find({ user: userId })
      .populate({
        path: "book",
        populate: {
          path: "category",
          select: "name slug",
        },
      })
      .sort({ createdAt: -1 });

    // Deleted books ko hide karo
    const validItems = wishlist.filter((item) => item.book);

    return res.status(200).json({
      message: "Wishlist fetched successfully",
      wishlist: validItems,
    });
  } catch (error) {
    console.error("Get wishlist error:", error);

    return res.status(500).json({
      message: "Server error",
    });
  }
};

// ==========================================
// REMOVE BOOK FROM WISHLIST
// ==========================================

export const removeFromWishlist = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const userId = (req as any).userId;

    // Check valid wishlist ID
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        message: "Invalid wishlist ID",
      });
    }

    // Delete only current user's wishlist item
    const removed = await Wishlist.findOneAndDelete({
      _id: id,
      user: userId,
    });

    // Wishlist item doesn't exist
    if (!removed) {
      return res.status(404).json({
        message: "Wishlist item not found",
      });
    }

    return res.status(200).json({
      message: "Book removed from wishlist",
    });
  } catch (error) {
    console.error("Remove wishlist error:", error);

    return res.status(500).json({
      message: "Server error",
    });
  }
};
//..............................
export const clearWishlist = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    await Wishlist.deleteMany({ user: userId });
    return res.status(200).json({ message: "Wishlist cleared" });
  } catch (error) {
    console.error("Clear wishlist error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};