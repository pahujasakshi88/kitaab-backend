import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import User from "../models/User";
import redisClient from "../config/redis";
import { genToken } from "../utils/genToken";
import { notifyAdmin } from "../utils/notify";
import crypto from "crypto";
import { sendEmail } from "../utils/sendEmail";
const isProd = process.env.NODE_ENV === "production";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const cookieOptions = {
  httpOnly: true,
  secure: isProd,
  sameSite: (isProd ? "none" : "lax") as "none" | "lax",
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

const formatUser = (user: any) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone || "",
  role: user.role,
  status: user.status,
  createdAt: user.createdAt,
});

// Register
export const registerUser = async (req: Request, res: Response) => {
  try {
    // String() se object/operator wali value query mein nahi ja sakti
    const name = String(req.body?.name ?? "").trim();
    const email = String(req.body?.email ?? "")
      .trim()
      .toLowerCase();
    const password = String(req.body?.password ?? "");

    if (!name || !email || !password) {
      return res
        .status(400)
        .json({ message: "Name, email and password are required" });
    }
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ message: "Please enter a valid email" });
    }
    if (password.length < 6) {
      return res
        .status(400)
        .json({ message: "Password must be at least 6 characters" });
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(409).json({ message: "User already exists" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    // role body se kabhi nahi liya jata, hamesha "user"
    const user = await User.create({
      name,
      email,
      password: hashedPassword,
    });

    await notifyAdmin({
      type: "new_user",
      title: "New user registered",
      message: `${user.name} just joined.`,
      link: `/admin/users/${user._id}`,
    });

    const token = genToken(user._id.toString(), user.role);
    res.cookie("token", token, cookieOptions);

    return res.status(201).json({
      message: "User registered successfully",
      user: formatUser(user),
    });
  } catch (error) {
    console.error("Register error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// Login
export const loginUser = async (req: Request, res: Response) => {
  try {
    const email = String(req.body?.email ?? "")
      .trim()
      .toLowerCase();
    const password = String(req.body?.password ?? "");
    
    if (!email || !password) {
      return res
        .status(400)
        .json({ message: "Email and password are required" });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const isPasswordCorrect = await bcrypt.compare(password, user.password);
    if (!isPasswordCorrect) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    if (user.status === "inactive") {
      return res.status(403).json({ message: "User account is inactive" });
    }

    const token = genToken(user._id.toString(), user.role);
    res.cookie("token", token, cookieOptions);

    return res.status(200).json({
      message: "Login successful",
      user: formatUser(user),
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// Current user
export const getCurrentUser = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;

    const user = await User.findById(userId).select("-password");
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    if (user.status === "inactive") {
      const { maxAge, ...clearOptions } = cookieOptions;
      res.clearCookie("token", clearOptions);
      return res.status(403).json({ message: "User account is inactive" });
    }

    return res.status(200).json({ user: formatUser(user) });
  } catch (error) {
    console.error("Get current user error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// Logout
export const logoutUser = async (_req: Request, res: Response) => {
  try {
    const { maxAge, ...clearOptions } = cookieOptions;
    res.clearCookie("token", clearOptions);
    return res.status(200).json({ message: "Logout successful" });
  } catch (error) {
    console.error("Logout error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// Update profile (naam, phone). Email aur role yahan se kabhi nahi badalte.
export const updateProfile = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const name = String(req.body.name ?? "").trim();
    const phone = String(req.body.phone ?? "").trim();

    if (name.length < 2) {
      return res.status(400).json({ message: "Please enter your name" });
    }
    if (phone && !/^[6-9]\d{9}$/.test(phone)) {
      return res
        .status(400)
        .json({ message: "Enter a valid 10-digit mobile number" });
    }

    const user = await User.findByIdAndUpdate(
      userId,
      { name, phone },
      { new: true },
    ).select("-password");

    if (!user) return res.status(404).json({ message: "User not found" });

    await redisClient.del("admin:users"); // admin ki users list purani na rahe
    return res.status(200).json({ user: formatUser(user) });
  } catch (error) {
    console.error("Update profile error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// Change password
export const changePassword = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: "Both passwords are required" });
    }
    if (String(newPassword).length < 6) {
      return res
        .status(400)
        .json({ message: "New password must be at least 6 characters" });
    }

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ message: "User not found" });

    const ok = await bcrypt.compare(currentPassword, user.password);
    if (!ok) {
      return res.status(400).json({ message: "Current password is incorrect" });
    }
    if (currentPassword === newPassword) {
      return res.status(400).json({
        message: "New password must be different from the current one",
      });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();

    return res.status(200).json({ message: "Password updated" });
  } catch (error) {
    console.error("Change password error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};
const hashToken = (t: string) =>
  crypto.createHash("sha256").update(t).digest("hex");

export const forgotPassword = async (req: Request, res: Response) => {
  // Hamesha same jawab, taaki pata na chale kaunsa email registered hai
  const GENERIC = {
    message: "If an account exists for this email, a reset link has been sent.",
  };

  try {
    const email = String(req.body?.email || "")
      .trim()
      .toLowerCase();
    if (!email) return res.status(400).json({ message: "Email is required" });

    const user = await User.findOne({ email });
    if (!user || user.status !== "active") return res.status(200).json(GENERIC);

    const token = crypto.randomBytes(32).toString("hex");
    user.resetPasswordToken = hashToken(token);
    user.resetPasswordExpires = new Date(Date.now() + 15 * 60 * 1000);
    await user.save();

    const clientUrl = (process.env.CLIENT_URL || "http://localhost:3000")
      .split(",")[0]
      .trim()
      .replace(/\/$/, "");
    const link = `${clientUrl}/reset-password?token=${token}`;

    try {
      await sendEmail(
        user.email,
        "Reset your Kitaab password",
        `Hi ${user.name},\n\nReset your password using this link (valid for 15 minutes):\n${link}\n\nIf you did not ask for this, ignore this email.`,
        `<p>Hi ${user.name},</p><p>Reset your password using the link below (valid for 15 minutes):</p><p><a href="${link}">Reset password</a></p><p>If you did not ask for this, ignore this email.</p>`,
      );
    } catch (e) {
      console.error("Reset email failed:", e);
      user.resetPasswordToken = undefined;
      user.resetPasswordExpires = undefined;
      await user.save();
    }

    return res.status(200).json(GENERIC);
  } catch (error) {
    console.error("Forgot password error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

export const resetPassword = async (req: Request, res: Response) => {
  try {
    const { token, password } = req.body || {};

    if (!token || !password) {
      return res
        .status(400)
        .json({ message: "Token and new password are required" });
    }
    if (String(password).length < 6) {
      return res
        .status(400)
        .json({ message: "Password must be at least 6 characters" });
    }

    const user = await User.findOne({
      resetPasswordToken: hashToken(String(token)),
      resetPasswordExpires: { $gt: new Date() },
    });
    if (!user) {
      return res
        .status(400)
        .json({ message: "Reset link is invalid or has expired" });
    }

    user.password = await bcrypt.hash(String(password), 10);
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    await user.save();

    return res
      .status(200)
      .json({ message: "Password reset successful. You can now log in." });
  } catch (error) {
    console.error("Reset password error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};