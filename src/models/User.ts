import mongoose, { Schema, Document } from "mongoose";

export interface IUser extends Document {
  name: string;
  email: string;
  phone: String;
  password: string;
  role: "user" | "admin" | "deliveryBoy";
  status: "active" | "inactive";
  preferences?: {
    orderUpdates: boolean;
    newBooks: boolean;
    promotions: boolean;
  };
  resetPasswordToken?: string;
  resetPasswordExpires?: Date;
}

const userSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    phone: { type: String, trim: true },
    password: {
      type: String,
      required: true,
    },
    role: {
      type: String,
      enum: ["user", "admin", "deliveryBoy"],
      default: "user",
    },

    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "active",
    },
    resetPasswordToken: { type: String, select: false },
    resetPasswordExpires: { type: Date, select: false },
    preferences: {
      orderUpdates: { type: Boolean, default: true },
      newBooks: { type: Boolean, default: true },
      promotions: { type: Boolean, default: true },
    },
  },
  {
    timestamps: true,
  },
);
const User = mongoose.model<IUser>("User",userSchema);

export default User;
