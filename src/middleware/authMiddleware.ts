import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import User from "../models/User";

interface AuthRequest extends Request {
  userId?: string;
  userRole?: "user" | "admin" | "deliveryBoy";
}

export const authMiddleware = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const token = req.cookies.token;
    if (!token) {
      return res.status(401).json({ message: "Not authenticated" });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET as string) as {
      userId: string;
    };

    // DB se taza role aur status
    const user = await User.findById(decoded.userId).select("role status");
    if (!user) {
      res.clearCookie("token");
      return res.status(401).json({ message: "Not authenticated" });
    }
    if (user.status === "inactive") {
      res.clearCookie("token");
      return res.status(403).json({ message: "User account is inactive" });
    }

    req.userId = user._id.toString();
    req.userRole = user.role as AuthRequest["userRole"];
    next();
  } catch {
    return res.status(401).json({ message: "Invalid or expired token" });
  }
};
