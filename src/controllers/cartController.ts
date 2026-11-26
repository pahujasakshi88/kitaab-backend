import { Request, Response } from "express";
import mongoose from "mongoose";
import Cart from "../models/Cart";
import Book from "../models/Book";

// Cart ko frontend ke liye taiyar karo (book details + total)
const buildCart = async (userId: string) => {
  const cart = await Cart.findOne({ user: userId }).populate({
    path: "items.book",
    select: "title author price stock image category",
    populate: { path: "category", select: "name slug" },
  });

  // delete ho chuki books hata do
  const items = (cart?.items || []).filter((i) => i.book);

  const total = items.reduce(
    (sum, i: any) => sum + i.book.price * i.quantity,
    0,
  );
  const count = items.reduce((sum, i) => sum + i.quantity, 0);

  return { items, total, count };
};

// GET CART
export const getCart = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    return res.status(200).json(await buildCart(userId));
  } catch (error) {
    console.error("Get cart error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// ADD TO CART (pehle se hai to quantity badhao)
export const addToCart = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const { bookId } = req.body;
    const quantity = Number(req.body.quantity ?? 1);

    if (!bookId || !mongoose.isValidObjectId(bookId)) {
      return res.status(400).json({ message: "Valid book ID is required" });
    }
    if (!Number.isInteger(quantity) || quantity < 1) {
      return res.status(400).json({ message: "Quantity must be at least 1" });
    }

    const book = await Book.findById(bookId);
    if (!book) return res.status(404).json({ message: "Book not found" });
    if (book.stock === 0) {
      return res.status(400).json({ message: "Book is out of stock" });
    }

    let cart = await Cart.findOne({ user: userId });
    if (!cart) cart = new Cart({ user: userId, items: [] });

    const existing = cart.items.find((i) => i.book.toString() === bookId);
    const newQty = (existing?.quantity || 0) + quantity;

    if (newQty > book.stock) {
      return res
        .status(400)
        .json({ message: `Only ${book.stock} copies available` });
    }

    if (existing) {
      existing.quantity = newQty;
    } else {
      cart.items.push({ book: book._id as any, quantity });
    }

    await cart.save();

    return res.status(200).json(await buildCart(userId));
  } catch (error) {
    console.error("Add to cart error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// UPDATE QUANTITY
export const updateCartItem = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const { bookId } = req.params;
    const quantity = Number(req.body.quantity);

    if (!mongoose.isValidObjectId(bookId)) {
      return res.status(400).json({ message: "Invalid book ID" });
    }
    if (!Number.isInteger(quantity) || quantity < 1) {
      return res.status(400).json({ message: "Quantity must be at least 1" });
    }

    const book = await Book.findById(bookId);
    if (!book) return res.status(404).json({ message: "Book not found" });
    if (quantity > book.stock) {
      return res
        .status(400)
        .json({ message: `Only ${book.stock} copies available` });
    }

    const cart = await Cart.findOne({ user: userId });
    const item = cart?.items.find((i) => i.book.toString() === bookId);

    if (!cart || !item) {
      return res.status(404).json({ message: "Item not in cart" });
    }

    item.quantity = quantity;
    await cart.save();

    return res.status(200).json(await buildCart(userId));
  } catch (error) {
    console.error("Update cart error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// REMOVE ONE ITEM
export const removeFromCart = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const { bookId } = req.params;

    if (!mongoose.isValidObjectId(bookId)) {
      return res.status(400).json({ message: "Invalid book ID" });
    }

    await Cart.updateOne(
      { user: userId },
      { $pull: { items: { book: bookId } } },
    );

    return res.status(200).json(await buildCart(userId));
  } catch (error) {
    console.error("Remove from cart error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// CLEAR CART
export const clearCart = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    await Cart.updateOne({ user: userId }, { $set: { items: [] } });
    return res.status(200).json({ items: [], total: 0, count: 0 });
  } catch (error) {
    console.error("Clear cart error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};
