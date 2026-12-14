import { Request, Response } from "express";
import mongoose from "mongoose";
import User from "../models/User";
import Book from "../models/Book";
import Category from "../models/Category";
import redisClient from "../config/redis";
import Order from "../models/Order";
import { notifyAllUsers } from "../utils/notify";
import bcrypt from "bcryptjs";
// Dashboard stats
const pctChange = (current: number, previous: number) => {
  if (previous === 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 100);
};

// Date ko India time (IST) ke hisaab se YYYY-MM-DD banata hai
const istDay = (d: Date) =>
  d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export const getStats = async (req: Request, res: Response) => {
  try {
    const days = Number(req.query.days) === 30 ? 30 : 7;
    const DAY = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const last30 = new Date(now - 30 * DAY);
    const prev30 = new Date(now - 60 * DAY);
    const chartFrom = new Date(now - days * DAY);

    const [
      users,
      books,
      categories,
      orders,
      revenueAgg,
      lowStock,
      recentUsers,
      recentOrders,
      salesAgg,
      topSelling,
      usersNow,
      usersPrev,
      booksNow,
      booksPrev,
      ordersNow,
      ordersPrev,
      revenueNowAgg,
      revenuePrevAgg,
    ] = await Promise.all([
      User.countDocuments({ role: "user" }),
      Book.countDocuments(),
      Category.countDocuments(),
      Order.countDocuments(),
      // revenue sirf delivered orders ka (COD mein paisa delivery par aata hai)
      Order.aggregate([
        { $match: { status: "delivered" } },
        { $group: { _id: null, total: { $sum: "$total" } } },
      ]),
      Book.find({ stock: { $lte: 5 } })
        .select("title author stock image")
        .sort({ stock: 1 })
        .limit(5),
      User.find({ role: "user" })
        .select("name email status createdAt")
        .sort({ createdAt: -1 })
        .limit(5),
      Order.find()
        .populate("user", "name")
        .select("orderNumber user total status createdAt")
        .sort({ createdAt: -1 })
        .limit(5),

      // Sales chart: cancelled ko chhodkar, din ke hisaab se
      Order.aggregate([
        { $match: { status: { $ne: "cancelled" }, createdAt: { $gte: chartFrom } } },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$createdAt",
                timezone: "Asia/Kolkata",
              },
            },
            sales: { $sum: "$total" },
            orders: { $sum: 1 },
          },
        },
      ]),

      // Top selling books (cancelled orders ginti me nahi)
      Order.aggregate([
        { $match: { status: { $ne: "cancelled" } } },
        { $unwind: "$items" },
        {
          $group: {
            _id: "$items.book",
            title: { $first: "$items.title" },
            author: { $first: "$items.author" },
            image: { $first: "$items.image" },
            sold: { $sum: "$items.quantity" },
          },
        },
        { $sort: { sold: -1 } },
        { $limit: 5 },
      ]),

      // "last month se" wale trends: pichhle 30 din vs usse pehle ke 30 din
      User.countDocuments({ role: "user", createdAt: { $gte: last30 } }),
      User.countDocuments({
        role: "user",
        createdAt: { $gte: prev30, $lt: last30 },
      }),
      Book.countDocuments({ createdAt: { $gte: last30 } }),
      Book.countDocuments({ createdAt: { $gte: prev30, $lt: last30 } }),
      Order.countDocuments({ createdAt: { $gte: last30 } }),
      Order.countDocuments({ createdAt: { $gte: prev30, $lt: last30 } }),
      Order.aggregate([
        { $match: { status: "delivered", createdAt: { $gte: last30 } } },
        { $group: { _id: null, total: { $sum: "$total" } } },
      ]),
      Order.aggregate([
        {
          $match: {
            status: "delivered",
            createdAt: { $gte: prev30, $lt: last30 },
          },
        },
        { $group: { _id: null, total: { $sum: "$total" } } },
      ]),
    ]);

    // Jis din order nahi aaya, us din 0 dikhao
    const salesMap = new Map<string, { sales: number; orders: number }>();
    salesAgg.forEach((s: any) =>
      salesMap.set(s._id, { sales: s.sales, orders: s.orders }),
    );
    const salesByDay = Array.from({ length: days }, (_, i) => {
      const key = istDay(new Date(now - (days - 1 - i) * DAY));
      const row = salesMap.get(key);
      return { date: key, sales: row?.sales || 0, orders: row?.orders || 0 };
    });

    return res.status(200).json({
      users,
      books,
      categories,
      orders,
      revenue: revenueAgg[0]?.total || 0,
      lowStock,
      recentUsers,
      recentOrders,
      days,
      salesByDay,
      topSelling,
      trends: {
        users: pctChange(usersNow, usersPrev),
        books: pctChange(booksNow, booksPrev),
        orders: pctChange(ordersNow, ordersPrev),
        revenue: pctChange(
          revenueNowAgg[0]?.total || 0,
          revenuePrevAgg[0]?.total || 0,
        ),
      },
    });
  } catch (error) {
    console.error("Stats error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};
export const getAllUsers = async (_req: Request, res: Response) => {
  try {
    const cachedUser = await redisClient.get("admin:users");

    if (cachedUser) {
      return res.status(200).json({
        users: JSON.parse(cachedUser),
        source: "redis",
      });
    }

    const users = await User.find({ role: "user" })
      .select("-password")
      .sort({ createdAt: -1 });

    await redisClient.set("admin:users", JSON.stringify(users), { EX: 60 });

    return res.status(200).json({ users, source: "mongodb" });
  } catch (error) {
    console.error("Get all users error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// Get single user
export const getUserById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid user ID" });
    }

    const user = await User.findOne({ _id: id, role: "user" }).select(
      "-password",
    );

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    const [orders, totals] = await Promise.all([
      Order.find({ user: id })
        .select("orderNumber total status createdAt items")
        .sort({ createdAt: -1 })
        .limit(50),
      Order.aggregate([
        { $match: { user: user._id, status: { $ne: "cancelled" } } },
        {
          $group: {
            _id: null,
            orders: { $sum: 1 },
            spent: { $sum: "$total" },
          },
        },
      ]),
    ]);

    return res.status(200).json({
      user,
      orders,
      stats: {
        totalOrders: orders.length,
        activeOrders: totals[0]?.orders || 0, // cancelled ke bina
        totalSpent: totals[0]?.spent || 0,
      },
    });
  } catch (error) {
    console.error("Get user error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// Update user status
export const updateUserStatus = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid user ID" });
    }

    if (!status || !["active", "inactive"].includes(status)) {
      return res.status(400).json({
        message: "Status must be active or inactive",
      });
    }

    const user = await User.findOneAndUpdate(
      { _id: id, role: "user" },
      { status },
      { new: true },
    ).select("-password");

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    await redisClient.del("admin:users");

    return res.status(200).json({
      message: "User status updated successfully",
      user,
    });
  } catch (error) {
    console.error("Update user status error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// Delete user
export const deleteUser = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid user ID" });
    }

    const user = await User.findOneAndDelete({ _id: id, role: "user" });

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    await redisClient.del("admin:users");

    return res.status(200).json({ message: "User deleted successfully" });
  } catch (error) {
    console.error("Delete user error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};


// ---------- Analytics ----------
export const getAnalytics = async (req: Request, res: Response) => {
  try {
    const q = Number(req.query.days);
    const days = q === 30 || q === 90 ? q : 7;
    const DAY = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const from = new Date(now - days * DAY);
    const prevFrom = new Date(now - 2 * days * DAY);

    const cur = { createdAt: { $gte: from } };
    const prev = { createdAt: { $gte: prevFrom, $lt: from } };

    const revenueOf = (match: object) =>
      Order.aggregate([
        { $match: match },
        { $group: { _id: null, total: { $sum: "$total" } } },
      ]);

    const soldOf = (match: object) =>
      Order.aggregate([
        { $match: match },
        { $unwind: "$items" },
        { $group: { _id: null, qty: { $sum: "$items.quantity" } } },
      ]);

    const [
      revNow,
      revPrev,
      ordersNow,
      ordersPrev,
      soldNow,
      soldPrev,
      usersNow,
      usersPrev,
      dailyAgg,
      catAgg,
    ] = await Promise.all([
      revenueOf({ ...cur, status: "delivered" }),
      revenueOf({ ...prev, status: "delivered" }),
      Order.countDocuments({ ...cur, status: { $ne: "cancelled" } }),
      Order.countDocuments({ ...prev, status: { $ne: "cancelled" } }),
      soldOf({ ...cur, status: { $ne: "cancelled" } }),
      soldOf({ ...prev, status: { $ne: "cancelled" } }),
      User.countDocuments({ role: "user", ...cur }),
      User.countDocuments({ role: "user", ...prev }),

      // din ke hisaab se delivered revenue
      Order.aggregate([
        { $match: { ...cur, status: "delivered" } },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$createdAt",
                timezone: "Asia/Kolkata",
              },
            },
            total: { $sum: "$total" },
          },
        },
      ]),

      // category ke hisaab se kitni kitabein bikin
      Order.aggregate([
        { $match: { ...cur, status: { $ne: "cancelled" } } },
        { $unwind: "$items" },
        {
          $lookup: {
            from: "books",
            localField: "items.book",
            foreignField: "_id",
            as: "book",
          },
        },
        { $unwind: "$book" },
        { $group: { _id: "$book.category", qty: { $sum: "$items.quantity" } } },
        {
          $lookup: {
            from: "categories",
            localField: "_id",
            foreignField: "_id",
            as: "cat",
          },
        },
        { $unwind: "$cat" },
        { $project: { _id: 0, name: "$cat.name", qty: 1 } },
        { $sort: { qty: -1 } },
      ]),
    ]);

    // Har din ki list banao (khali din = 0)
    const dayMap = new Map<string, number>();
    dailyAgg.forEach((d: any) => dayMap.set(d._id, d.total));
    const daily = Array.from({ length: days }, (_, i) => {
      const key = istDay(new Date(now - (days - 1 - i) * DAY));
      return { date: key, revenue: dayMap.get(key) || 0 };
    });

    // 7 din = 7 bars, 30 din = 6 bars (5-5 din), 90 din = 6 bars (15-15 din)
    const size = days === 7 ? 1 : days / 6;
    const revenueBuckets: { from: string; to: string; revenue: number }[] = [];
    for (let i = 0; i < daily.length; i += size) {
      const part = daily.slice(i, i + size);
      revenueBuckets.push({
        from: part[0].date,
        to: part[part.length - 1].date,
        revenue: part.reduce((s, p) => s + p.revenue, 0),
      });
    }

    // Top 5 categories, baaki "Other" me
    const top = catAgg.slice(0, 5);
    const restQty = catAgg
      .slice(5)
      .reduce((s: number, c: any) => s + c.qty, 0);
    const popularCategories =
      restQty > 0 ? [...top, { name: "Other", qty: restQty }] : top;

    const rev = revNow[0]?.total || 0;
    const revOld = revPrev[0]?.total || 0;
    const sold = soldNow[0]?.qty || 0;
    const soldOld = soldPrev[0]?.qty || 0;

    return res.status(200).json({
      days,
      cards: {
        revenue: { value: rev, trend: pctChange(rev, revOld) },
        orders: { value: ordersNow, trend: pctChange(ordersNow, ordersPrev) },
        booksSold: { value: sold, trend: pctChange(sold, soldOld) },
        newUsers: { value: usersNow, trend: pctChange(usersNow, usersPrev) },
      },
      revenueBuckets,
      popularCategories,
    });
  } catch (error) {
    console.error("Analytics error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};
// Promotion notification (sirf unko jinhone "Promotions" on rakha hai)
export const sendPromotion = async (req: Request, res: Response) => {
  try {
    const title = String(req.body?.title ?? "").trim();
    const message = String(req.body?.message ?? "").trim();
    const link = String(req.body?.link ?? "").trim();

    if (!title || !message) {
      return res.status(400).json({ message: "Title and message are required" });
    }
    if (title.length > 80 || message.length > 200) {
      return res
        .status(400)
        .json({ message: "Title max 80 and message max 200 characters" });
    }
    // sirf app ke andar ka link (bahar ke link se phishing ka risk)
    if (link && (!link.startsWith("/") || link.startsWith("//"))) {
      return res.status(400).json({ message: "Link must start with /" });
    }

    const sent = await notifyAllUsers("promotions", {
      type: "promotion",
      title,
      message,
      link: link || undefined,
    });

    return res
      .status(200)
      .json({ message: `Promotion sent to ${sent} users`, sent });
  } catch (error) {
    console.error("Send promotion error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};
// DELIVERY BOYS (admin banata aur dekhta hai)
export const getDeliveryBoys = async (_req: Request, res: Response) => {
  try {
    const deliveryBoys = await User.find({ role: "deliveryBoy" })
      .select("name email phone status createdAt")
      .sort({ name: 1 });
    return res.status(200).json({ deliveryBoys });
  } catch (error) {
    console.error("Get delivery boys error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

export const createDeliveryBoy = async (req: Request, res: Response) => {
  try {
    const name = String(req.body?.name ?? "").trim();
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const phone = String(req.body?.phone ?? "").trim();
    const password = String(req.body?.password ?? "");

    if (!name || !email || !password) {
      return res
        .status(400)
        .json({ message: "Name, email and password are required" });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: "Please enter a valid email" });
    }
    if (password.length < 6) {
      return res
        .status(400)
        .json({ message: "Password must be at least 6 characters" });
    }
    if (await User.findOne({ email })) {
      return res.status(409).json({ message: "User already exists" });
    }

    const user = await User.create({
      name,
      email,
      phone,
      password: await bcrypt.hash(password, 10),
      role: "deliveryBoy",
    });

    return res.status(201).json({
      message: "Delivery boy created",
      deliveryBoy: {
        _id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        status: user.status,
      },
    });
  } catch (error) {
    console.error("Create delivery boy error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};