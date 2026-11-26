import { Request, Response } from "express";
import mongoose from "mongoose";
import ReadingList, { READING_STATUSES } from "../models/ReadingList";
import Book from "../models/Book";
import Order from "../models/Order";

const BOOK_FIELDS = "title author image pages";

// ==========================================
// Delivered orders ki books ko list mein daalo
// ==========================================
const syncFromOrders = async (userId: string) => {
  try {
    const userObjectId = new mongoose.Types.ObjectId(userId);

    const orders = await Order.find({
      user: userObjectId,
      status: "delivered",
    }).select("items.book");

    const bookIds = new Map<string, mongoose.Types.ObjectId>();
    orders.forEach((o) =>
      o.items.forEach((i) => bookIds.set(i.book.toString(), i.book)),
    );
    if (bookIds.size === 0) return;

    const ids = [...bookIds.values()];

    // jo book list mein nahi hai wo "reading" (0%) ke saath add
    await ReadingList.bulkWrite(
      ids.map((book) => ({
        updateOne: {
          filter: { user: userObjectId, book },
          update: {
            $set: { source: "order" as const },
            $setOnInsert: { status: "reading" as const, progress: 0 },
          },
          upsert: true,
        },
      })),
      { ordered: false },
    );

    // Want to Read mein thi aur ab khareed li -> Currently Reading
    await ReadingList.updateMany(
      { user: userObjectId, book: { $in: ids }, status: "want" },
      { $set: { status: "reading", startedAt: new Date() } },
    );
  } catch (error: any) {
    // parallel requests se duplicate key aa sakti hai, ignore
    if (error?.code !== 11000 && error?.writeErrors?.[0]?.code !== 11000) {
      console.error("Reading sync error:", error);
    }
  }
};

// ==========================================
// GET MY READING LIST
// ==========================================
export const getMyReading = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;

    await syncFromOrders(userId);

    const items = await ReadingList.find({ user: userId })
      .populate("book", BOOK_FIELDS)
      .sort({ updatedAt: -1 });

    // delete ho chuki books skip
    return res.status(200).json({ items: items.filter((i) => i.book) });
  } catch (error) {
    console.error("Get reading list error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// ==========================================
// ADD TO "WANT TO READ"
// ==========================================
export const addToReading = async (req: Request, res: Response) => {
  try {
    const { bookId } = req.body;
    const userId = (req as any).userId;

    if (!bookId) {
      return res.status(400).json({ message: "Book ID is required" });
    }
    if (!mongoose.isValidObjectId(bookId)) {
      return res.status(400).json({ message: "Invalid book ID" });
    }

    const book = await Book.findById(bookId);
    if (!book) {
      return res.status(404).json({ message: "Book not found" });
    }

    const exists = await ReadingList.findOne({ user: userId, book: bookId });
    if (exists) {
      return res.status(400).json({ message: "Book is already in your list" });
    }

    const created = await ReadingList.create({
      user: userId,
      book: bookId,
      status: "want",
      progress: 0,
      source: "manual",
    });

    const item = await ReadingList.findById(created._id).populate(
      "book",
      BOOK_FIELDS,
    );

    return res.status(201).json({ message: "Added to your list", item });
  } catch (error: any) {
    console.error("Add to reading error:", error);
    if (error.code === 11000) {
      return res.status(400).json({ message: "Book is already in your list" });
    }
    return res.status(500).json({ message: "Server error" });
  }
};

// ==========================================
// UPDATE STATUS / PROGRESS
// ==========================================
export const updateReading = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const userId = (req as any).userId;
    const { status } = req.body;
    let { progress } = req.body;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid ID" });
    }

    if (status !== undefined && !READING_STATUSES.includes(status)) {
      return res.status(400).json({ message: "Invalid status" });
    }

    if (progress !== undefined) {
      progress = Number(progress);
      if (!Number.isFinite(progress) || progress < 0 || progress > 100) {
        return res
          .status(400)
          .json({ message: "Progress must be between 0 and 100" });
      }
      progress = Math.round(progress);
    }

    const entry = await ReadingList.findOne({ _id: id, user: userId });
    if (!entry) {
      return res.status(404).json({ message: "Item not found" });
    }

    if (status === "want" && entry.source === "order") {
      return res.status(400).json({
        message: "Purchased books cannot be moved to Want to Read",
      });
    }

    // progress se status khud set (jab status nahi bheja)
    if (progress !== undefined) {
      entry.progress = progress;
      if (status === undefined) {
        if (progress >= 100) entry.status = "completed";
        else if (
          entry.status === "completed" ||
          (entry.status === "want" && progress > 0)
        ) {
          entry.status = "reading";
        }
      }
    }

    // status explicitly bheja to wo jeetta hai
    if (status !== undefined) {
      entry.status = status;
      if (status === "completed") entry.progress = 100;
      if (status === "want") entry.progress = 0;
      if (status === "reading" && entry.progress === 100) entry.progress = 0;
    }

    if (entry.status === "reading" && !entry.startedAt) {
      entry.startedAt = new Date();
    }
    if (entry.status === "completed") {
      entry.completedAt = entry.completedAt || new Date();
    } else {
      entry.completedAt = undefined;
    }

    await entry.save();
    await entry.populate("book", BOOK_FIELDS);

    return res.status(200).json({ message: "Updated", item: entry });
  } catch (error) {
    console.error("Update reading error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// ==========================================
// REMOVE (sirf manual add ki hui books)
// ==========================================
export const removeFromReading = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const userId = (req as any).userId;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid ID" });
    }

    const entry = await ReadingList.findOne({ _id: id, user: userId });
    if (!entry) {
      return res.status(404).json({ message: "Item not found" });
    }
    if (entry.source === "order") {
      return res
        .status(400)
        .json({ message: "Purchased books cannot be removed" });
    }

    await entry.deleteOne();
    return res.status(200).json({ message: "Removed from your list" });
  } catch (error) {
    console.error("Remove reading error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};
