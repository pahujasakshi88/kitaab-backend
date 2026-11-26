
import mongoose from "mongoose";
import { Request, Response } from "express";
import Book from "../models/Book";
import Wishlist from "../models/Wishlist";
import redisClient from "../config/redis";
import Review from "../models/Review";
import { saveImage } from "../config/multer";
import { notifyAllUsers } from "../utils/notify";

// "" ya undefined => undefined, warna number. Number nahi hai to NaN
const optNumber = (v: any) =>
  v === undefined || v === null || String(v).trim() === ""
    ? undefined
    : Number(v);

const checkExtras = (d: {
  price: number;
  originalPrice?: number;
  pages?: number;
  publishedYear?: number;
}) => {
  if (d.originalPrice !== undefined) {
    if (Number.isNaN(d.originalPrice) || d.originalPrice <= d.price)
      return "Original price must be greater than the selling price";
  }
  if (d.pages !== undefined) {
    if (!Number.isInteger(d.pages) || d.pages < 1)
      return "Pages must be a whole number";
  }
  if (d.publishedYear !== undefined) {
    const max = new Date().getFullYear() + 1;
    if (
      !Number.isInteger(d.publishedYear) ||
      d.publishedYear < 1000 ||
      d.publishedYear > max
    )
      return "Enter a valid published year";
  }
  return null;
};
// ==========================================
// ADMIN - CREATE BOOK
// ==========================================
export const createBook = async (req: Request, res: Response) => {
  try {
    const { title, author, description, category, price, stock } = req.body;

    if (
      !title ||
      !author ||
      !description ||
      !category ||
      price === undefined ||
      stock === undefined
    ) {
      return res.status(400).json({ message: "All book fields are required" });
    }

    const originalPrice = optNumber(req.body.originalPrice);
    const pages = optNumber(req.body.pages);
    const publishedYear = optNumber(req.body.publishedYear);
    const language = String(req.body.language ?? "").trim() || undefined;

    const err = checkExtras({
      price: Number(price),
      originalPrice,
      pages,
      publishedYear,
    });
    if (err) return res.status(400).json({ message: err });

    let imagePath = "";
if (req.file) imagePath = await saveImage(req.file);
    const book = await Book.create({
      title,
      author,
      description,
      category,
      price,
      stock,
      originalPrice,
      language,
      pages,
      publishedYear,
      image: imagePath,
      createdBy: (req as any).userId,
    });

    await redisClient.del("admin:books");

    // await nahi: notification bhejne mein der ho to book create ka response na ruke
    notifyAllUsers("newBooks", {
      type: "new_book",
      title: "New book added",
      message: `${book.title} by ${book.author} is now available.`,
      link: `/dashboard/books/${book._id}`,
    });
    const populatedBook = await Book.findById(book._id)
      .populate("category", "name slug")
      .populate("createdBy", "name email");

    return res
      .status(201)
      .json({ message: "Book created successfully", book: populatedBook });
  } catch (error) {
    console.error("Create book error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};
// ==========================================
// ADMIN - GET ALL BOOKS
// ==========================================

export const getAllBooks = async (req: Request, res: Response) => {
  try {
    const cacheKey = "admin:books";

    const cachedBooks = await redisClient.get(cacheKey);

    if (cachedBooks) {
      return res.status(200).json({
        source: "redis",
        books: JSON.parse(cachedBooks),
      });
    }

    const books = await Book.find()
      .populate("category", "name slug")
      .populate("createdBy", "name email")
      .sort({ createdAt: -1 });

    await redisClient.set(cacheKey, JSON.stringify(books), {
      EX: 60,
    });

    return res.status(200).json({
      source: "mongodb",
      books,
    });
  } catch (error) {
    console.error("Get all books error:", error);

    return res.status(500).json({
      message: "Server error",
    });
  }
};

// ==========================================
// ADMIN - UPDATE BOOK
// ==========================================

export const updateBook = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { title, author, description, category, price, stock } = req.body;

    const book = await Book.findById(id);
    if (!book) return res.status(404).json({ message: "Book not found" });

    if (title !== undefined) book.title = title;
    if (author !== undefined) book.author = author;
    if (description !== undefined) book.description = description;
    if (category !== undefined) book.category = category;
    if (price !== undefined) book.price = price;
    if (stock !== undefined) book.stock = stock;

    // khali bheja = hata do, bheja hi nahi = jaisa hai waisa
    if (req.body.originalPrice !== undefined)
      book.originalPrice = optNumber(req.body.originalPrice);
    if (req.body.pages !== undefined) book.pages = optNumber(req.body.pages);
    if (req.body.publishedYear !== undefined)
      book.publishedYear = optNumber(req.body.publishedYear);
    if (req.body.language !== undefined)
      book.language = String(req.body.language).trim() || undefined;

    const err = checkExtras({
      price: Number(book.price),
      originalPrice: book.originalPrice,
      pages: book.pages,
      publishedYear: book.publishedYear,
    });
    if (err) return res.status(400).json({ message: err });

if (req.file) book.image = await saveImage(req.file);
    await book.save();
    await redisClient.del("admin:books");

    const updatedBook = await Book.findById(book._id)
      .populate("category", "name slug")
      .populate("createdBy", "name email");

    return res
      .status(200)
      .json({ message: "Book updated successfully", book: updatedBook });
  } catch (error) {
    console.error("Update book error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};
// ADMIN - GET SINGLE BOOK (stock ki shart nahi)
export const getBookByIdAdmin = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid book ID" });
    }

    const book = await Book.findById(id)
      .populate("category", "name slug")
      .populate("createdBy", "name email");

    if (!book) {
      return res.status(404).json({ message: "Book not found" });
    }

    return res.status(200).json({ book });
  } catch (error) {
    console.error("Get book admin error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// ==========================================
// ADMIN - DELETE BOOK
// ==========================================

export const deleteBook = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const book = await Book.findById(id);

    if (!book) {
      return res.status(404).json({
        message: "Book not found",
      });
    }

    await Book.findByIdAndDelete(id);

    // Remove this book from all users' wishlists
    await Wishlist.deleteMany({
      book: id,
    });
    await Review.deleteMany({ book: id });
    // Clear cache
    await redisClient.del("admin:books");

    return res.status(200).json({
      message: "Book deleted successfully",
    });
  } catch (error) {
    console.error("Delete book error:", error);

    return res.status(500).json({
      message: "Server error",
    });
  }
};

// ==========================================
// USER - GET BOOKS
// SEARCH + FILTER + PAGINATION
// ==========================================
export const getBooksForUser = async (req: Request, res: Response) => {
  try {
    const {
      search,
      category,
      author,
      minPrice,
      maxPrice,
      sort,
      page = "1",
      limit = "8",
    } = req.query;

    const pageNumber = Math.max(Number(page), 1);
    const limitNumber = Math.min(Math.max(Number(limit), 1), 50);
    const skip = (pageNumber - 1) * limitNumber;

    const filter: any = { stock: { $gt: 0 } };

    if (search) {
      const s = escapeRegex(String(search).trim());
      filter.$or = [
        { title: { $regex: s, $options: "i" } },
        { author: { $regex: s, $options: "i" } },
      ];
    }

    if (category) filter.category = category;

    if (author) {
      filter.author = {
        $regex: `^${escapeRegex(String(author).trim())}$`,
        $options: "i",
      };
    }

    if (minPrice !== undefined || maxPrice !== undefined) {
      filter.price = {};
      if (minPrice !== undefined) filter.price.$gte = Number(minPrice);
      if (maxPrice !== undefined) filter.price.$lte = Number(maxPrice);
    }

    const sortMap: Record<string, any> = {
      newest: { createdAt: -1 },
      "price-asc": { price: 1 },
      "price-desc": { price: -1 },
    };
    const sortBy = sortMap[String(sort)] || { createdAt: -1 };

    const totalBooks = await Book.countDocuments(filter);

    const books = await Book.find(filter)
      .select(
        "title author description category price originalPrice language pages publishedYear ratingAverage ratingCount stock image",
      )
      .populate("category", "name slug")
      .sort(sortBy)
      .skip(skip)
      .limit(limitNumber);

    return res.status(200).json({
      books,
      pagination: {
        currentPage: pageNumber,
        totalPages: Math.ceil(totalBooks / limitNumber),
        totalBooks,
        limit: limitNumber,
      },
    });
  } catch (error) {
    console.error("Get books for user error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};
// ==========================================
// USER - GET SINGLE BOOK
// ==========================================

export const getBookById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const book = await Book.findOne({
      _id: id,
      stock: { $gt: 0 },
    })
      .select(
        "title author description category price originalPrice language pages publishedYear ratingAverage ratingCount stock image",
      )
      .populate("category", "name slug");

    if (!book) {
      return res.status(404).json({
        message: "Book not found or out of stock",
      });
    }

    return res.status(200).json({
      book,
    });
  } catch (error) {
    console.error("Get book by id error:", error);

    return res.status(500).json({
      message: "Server error",
    });
  }
};

// user ka text regex mein safe tareeke se daalne ke liye
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ==========================================
// PUBLIC - GET BOOKS
// ==========================================

export const getPublicBooks = async (req: Request, res: Response) => {
  try {
    const onlyFeatured = req.query.featured === "true";

    const books = await Book.find({
      stock: { $gt: 0 },
      ...(onlyFeatured ? { isFeatured: true } : {}),
    })
      .select(
        "title author description category price originalPrice language pages publishedYear ratingAverage ratingCount stock image isFeatured",
      )
      .populate("category", "name slug")
      .sort({ createdAt: -1 })
      .limit(8);

    return res.status(200).json({ books });
  } catch (error) {
    console.error("Get public books error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// PUBLIC - SINGLE BOOK (stock ki shart nahi)
export const getPublicBookById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid book ID" });
    }

    const book = await Book.findById(id)
      .select(
        "title author description category price originalPrice language pages publishedYear ratingAverage ratingCount stock image",
      )
      .populate("category", "name slug");

    if (!book) {
      return res.status(404).json({ message: "Book not found" });
    }

    return res.status(200).json({ book });
  } catch (error) {
    console.error("Get public book error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// ADMIN - FEATURED ON/OFF
export const setFeatured = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { isFeatured } = req.body;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid book ID" });
    }
    if (typeof isFeatured !== "boolean") {
      return res
        .status(400)
        .json({ message: "isFeatured must be true or false" });
    }

    const book = await Book.findByIdAndUpdate(
      id,
      { isFeatured },
      { new: true },
    ).select("title isFeatured");

    if (!book) return res.status(404).json({ message: "Book not found" });

    await redisClient.del("admin:books");
    return res.status(200).json({ book });
  } catch (error) {
    console.error("Set featured error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// PUBLIC - authors ki list (filter dropdown ke liye)
export const getAuthors = async (_req: Request, res: Response) => {
  try {
    const authors = (await Book.distinct("author", {  
      stock: { $gt: 0 },
    })) as string[];
    authors.sort((a, b) => a.localeCompare(b));
    return res.status(200).json({ authors });
  } catch (error) {
    console.error("Get authors error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};