import { Request, Response } from "express";
import mongoose from "mongoose";
import Review from "../models/Review";
import Book from "../models/Book";
import Order from "../models/Order";

// Book par average aur count dobara nikaal ke save karo
const recalc = async (bookId: string) => {
  const [agg] = await Review.aggregate([
    { $match: { book: new mongoose.Types.ObjectId(bookId) } },
    { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 } } },
  ]);

  await Book.findByIdAndUpdate(bookId, {
    ratingAverage: agg ? Math.round(agg.avg * 10) / 10 : 0,
    ratingCount: agg ? agg.count : 0,
  });
};

// kya is user ko ye book mil chuki hai (delivered order)
const hasReceived = (userId: string, bookId: string) =>
  Order.exists({
    user: userId,
    status: "delivered",
    "items.book": bookId,
  });

// PUBLIC: book ke reviews + summary
export const getBookReviews = async (req: Request, res: Response) => {
  try {
    const bookId = String(req.params.bookId);
    if (!mongoose.isValidObjectId(bookId)) {
      return res.status(400).json({ message: "Invalid book ID" });
    }

    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = 8;
    const match = { book: new mongoose.Types.ObjectId(bookId) };

    const [reviews, total, byRating, book] = await Promise.all([
      Review.find(match)
        .populate("user", "name")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Review.countDocuments(match),
      Review.aggregate([
        { $match: match },
        { $group: { _id: "$rating", count: { $sum: 1 } } },
      ]),
      Book.findById(bookId).select("ratingAverage ratingCount"),
    ]);

    const breakdown: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    byRating.forEach((r) => (breakdown[r._id] = r.count));

    return res.status(200).json({
      reviews,
      summary: {
        average: book?.ratingAverage || 0,
        count: book?.ratingCount || 0,
        breakdown,
      },
      pagination: { currentPage: page, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error("Get reviews error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// USER: kya main review likh sakta hu, aur mera purana review
export const getMyReview = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const bookId = String(req.params.bookId);
    if (!mongoose.isValidObjectId(bookId)) {
      return res.status(400).json({ message: "Invalid book ID" });
    }

    const [canReview, review] = await Promise.all([
      hasReceived(userId, bookId),
      Review.findOne({ user: userId, book: bookId }),
    ]);

    return res.status(200).json({ canReview: !!canReview, review });
  } catch (error) {
    console.error("Get my review error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// USER: review likho ya update karo
export const saveReview = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const bookId = String(req.params.bookId);
    const rating = Number(req.body.rating);
    const comment = String(req.body.comment ?? "")
      .trim()
      .slice(0, 500);

    if (!mongoose.isValidObjectId(bookId)) {
      return res.status(400).json({ message: "Invalid book ID" });
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res
        .status(400)
        .json({ message: "Please choose a rating from 1 to 5" });
    }

    const book = await Book.findById(bookId).select("_id");
    if (!book) return res.status(404).json({ message: "Book not found" });

    if (!(await hasReceived(userId, bookId))) {
      return res.status(403).json({
        message:
          "You can review a book only after it has been delivered to you",
      });
    }

    const review = await Review.findOneAndUpdate(
      { user: userId, book: bookId },
      { rating, comment },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    await recalc(bookId);
    return res.status(200).json({ review });
  } catch (error) {
    console.error("Save review error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// USER (apna) ya ADMIN (koi bhi)
export const deleteReview = async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid review ID" });
    }

    const isAdmin = (req as any).userRole === "admin";
    const filter: any = { _id: id };
    if (!isAdmin) filter.user = (req as any).userId;

    const review = await Review.findOneAndDelete(filter);
    if (!review) return res.status(404).json({ message: "Review not found" });

    await recalc(review.book.toString());
    return res.status(200).json({ message: "Review deleted" });
  } catch (error) {
    console.error("Delete review error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};
