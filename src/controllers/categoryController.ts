import { Request, Response } from "express";
import mongoose from "mongoose";
import Category from "../models/Category";
import Book from "../models/Book";
import redisClient from "../config/redis";
import { saveImage } from "../config/multer";
const slugify = (text: string) =>
  text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLUG_MSG =
  "Slug can only have small letters, numbers and hyphens (e.g. self-help)";

const clearCache = async () => {
  await redisClient.del("categories:public");
  await redisClient.del("categories:admin");
};

// PUBLIC: sirf active
export const getPublicCategories = async (_req: Request, res: Response) => {
  try {
    const cached = await redisClient.get("categories:public");
    if (cached) return res.json(JSON.parse(cached));

    const categories = await Category.find({ isActive: true }).sort({
      name: 1,
    });
    await redisClient.set("categories:public", JSON.stringify(categories), {
      EX: 3600,
    });
    res.json(categories);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch categories" });
  }
};

// ADMIN: sab, har category ki books ginti ke saath
export const getAdminCategories = async (_req: Request, res: Response) => {
  try {
    const [categories, counts] = await Promise.all([
      Category.find().sort({ createdAt: -1 }).lean(),
      Book.aggregate([{ $group: { _id: "$category", count: { $sum: 1 } } }]),
    ]);

    const map = new Map(counts.map((c) => [String(c._id), c.count]));
    res.json(
      categories.map((c) => ({ ...c, bookCount: map.get(String(c._id)) || 0 })),
    );
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch categories" });
  }
};

// ADMIN: ek category (edit page ke liye)
export const getAdminCategoryById = async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid category ID" });
    }
    const category = await Category.findById(id);
    if (!category)
      return res.status(404).json({ message: "Category not found" });
    res.json(category);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch category" });
  }
};

// ADMIN: create
export const createCategory = async (req: Request, res: Response) => {
  try {
    const name = String(req.body.name ?? "").trim();
    if (name.length < 2) {
      return res.status(400).json({ message: "Category name is required" });
    }

    const slug =
      String(req.body.slug ?? "")
        .trim()
        .toLowerCase() || slugify(name);
    if (!SLUG_RE.test(slug)) {
      return res.status(400).json({ message: SLUG_MSG });
    }

    const exists = await Category.findOne({ $or: [{ name }, { slug }] });
    if (exists) {
      return res
        .status(409)
        .json({ message: "A category with this name or slug already exists" });
    }

    const category = await Category.create({
      name,
      slug,
      description: String(req.body.description ?? "").trim(),
      image: req.file ? await saveImage(req.file) : undefined,
    });

    await clearCache();
    res.status(201).json(category);
  } catch (err: any) {
    if (err?.code === 11000) {
      return res
        .status(409)
        .json({ message: "A category with this name or slug already exists" });
    }
    res.status(500).json({ message: "Failed to create category" });
  }
};

// ADMIN: update
export const updateCategory = async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid category ID" });
    }

    const update: any = {};

    if (req.body.name !== undefined) {
      const name = String(req.body.name).trim();
      if (name.length < 2) {
        return res.status(400).json({ message: "Category name is required" });
      }
      update.name = name;
    }

    if (req.body.slug !== undefined) {
      const slug = String(req.body.slug).trim().toLowerCase();
      if (!SLUG_RE.test(slug)) {
        return res.status(400).json({ message: SLUG_MSG });
      }
      update.slug = slug;
    }

    if (req.body.description !== undefined) {
      update.description = String(req.body.description).trim();
    }
    if (req.body.isActive !== undefined) {
      update.isActive =
        req.body.isActive === "true" || req.body.isActive === true;
    }
if (req.file) update.image = await saveImage(req.file);
    // naam ya slug kisi doosri category ka to nahi
    if (update.name || update.slug) {
      const clash = await Category.findOne({
        _id: { $ne: id },
        $or: [
          ...(update.name ? [{ name: update.name }] : []),
          ...(update.slug ? [{ slug: update.slug }] : []),
        ],
      });
      if (clash) {
        return res
          .status(409)
          .json({
            message: "A category with this name or slug already exists",
          });
      }
    }

    const category = await Category.findByIdAndUpdate(id, update, {
      new: true,
    });
    if (!category)
      return res.status(404).json({ message: "Category not found" });

    await clearCache();
    res.json(category);
  } catch (err: any) {
    if (err?.code === 11000) {
      return res
        .status(409)
        .json({ message: "A category with this name or slug already exists" });
    }
        console.error("updateCategory failed:", err);
    res.status(500).json({ message: "Failed to update category" });
  }
};

// ADMIN: delete (books ho to nahi)
export const deleteCategory = async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid category ID" });
    }

    const inUse = await Book.countDocuments({ category: id });
    if (inUse > 0) {
      return res
        .status(400)
        .json({ message: `Cannot delete: ${inUse} book(s) use this category` });
    }

    const category = await Category.findByIdAndDelete(id);
    if (!category)
      return res.status(404).json({ message: "Category not found" });

    await clearCache();
    res.json({ message: "Category deleted" });
  } catch (err) {
    res.status(500).json({ message: "Failed to delete category" });
  }
};
