import express, { Request, Response, NextFunction } from "express";
import dotenv from "dotenv";
import cookieParser from "cookie-parser";
import connectDB from "./config/db";
import authRoutes from "./routes/authRoutes";
import adminRoutes from "./routes/adminRoutes";
import redisClient from "./config/redis";
import bookRoutes from "./routes/bookRoutes";
import userRoutes from "./routes/userRoutes";
import wishlistRoutes from "./routes/wishlistRoutes";
import cors from "cors";
import path from "path";
import categoryRoutes from "./routes/category";
import cartRoutes from "./routes/cartRoutes";
import addressRoutes from "./routes/addressRoutes";
import orderRoutes from "./routes/orderRoutes";
import reviewRoutes from "./routes/reviewRoutes";
import settingsRoutes from "./routes/settingsRoutes";
import notificationRoutes from "./routes/notificationRoutes";
import readingRoutes from "./routes/readingRoutes";
import {
  expireUnpaidOnlineOrders,
  razorpayWebhook,
} from "./controllers/orderController";
dotenv.config();
// Zaruri settings nahi hain to server shuru hi na ho
const missingEnv = ["MONGODB_URI", "JWT_SECRET"].filter(
  (k) => !process.env[k],
);
if (missingEnv.length > 0) {
  console.error(`Missing required .env values: ${missingEnv.join(", ")}`);
  process.exit(1);
}
const app = express();
app.set("trust proxy", 1); // hosting ke peeche sahi IP ke liye (rate limiter)
// CLIENT_URL mein ek ya zyada frontend URLs (comma se alag)
const allowedOrigins = (process.env.CLIENT_URL || "http://localhost:3000")
  .split(",")
  .map((o) => o.trim().replace(/\/$/, ""))
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, cb) => {
      // origin nahi hota jab request Postman jaise tool se aaye
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
      cb(null, false);
    },
    credentials: true,
  }),
);
// CSRF se bachav: cookie wali request sirf apni frontend se aani chahiye
app.use((req: Request, res: Response, next: NextFunction) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && !allowedOrigins.includes(origin.replace(/\/$/, ""))) {
    return res.status(403).json({ message: "Origin not allowed" });
  }
  next();
});

app.use("/uploads", express.static(path.join(__dirname, "uploads")));

// Razorpay webhook: signature ke liye RAW body chahiye, isliye express.json() se PEHLE
app.post(
  "/api/orders/webhook",
  express.raw({ type: "application/json" }),
  razorpayWebhook,
);

app.use(express.json());

app.use(cookieParser());

app.use("/api/auth", authRoutes);

app.use("/api/admin", adminRoutes);

app.use("/api/books", bookRoutes);

app.use("/api/users", userRoutes);

app.use("/api/wishlist", wishlistRoutes);

app.use("/api/categories", categoryRoutes);

app.use("/api/cart", cartRoutes);

app.use("/api/addresses", addressRoutes);

app.use("/api/orders", orderRoutes);
app.use("/api/settings", settingsRoutes);

app.use("/api/notifications", notificationRoutes);

app.use("/api/reviews", reviewRoutes);

app.use("/api/reading", readingRoutes);
app.get("/", (req, res) => {
  res.json({
    message: "Book App API is running",
  });
});

// Upload/anya errors ka saaf jawab
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err?.code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({ message: "Image must be under 2 MB" });
  }
  if (typeof err?.message === "string" && err.message.startsWith("Only JPG")) {
    return res.status(400).json({ message: err.message });
  }
  console.error("Unhandled error:", err);
  return res.status(500).json({ message: "Server error" });
});
const PORT = process.env.PORT || 8000;

connectDB();

// Adhoori online payment wale orders har 5 minute mein cancel + stock wapas
setInterval(
  () => {
    expireUnpaidOnlineOrders().catch((e) =>
      console.error("Expire unpaid orders failed:", e),
    );
  },
  5 * 60 * 1000,
).unref();
redisClient.connect();

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
