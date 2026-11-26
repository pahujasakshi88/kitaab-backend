import mongoose, { Schema, Document } from "mongoose";

export type NotificationType =
  | "order_placed"
  | "order_status"
  | "order_cancelled"
  | "new_user"
  | "low_stock"
  | "new_book"
  | "promotion";

export interface INotification extends Document {
  recipient: "admin" | "user";
  user?: mongoose.Types.ObjectId;
  type: NotificationType;
  title: string;
  message: string;
  link?: string;
  isRead: boolean;
}

const notificationSchema = new Schema<INotification>(
  {
    recipient: {
      type: String,
      enum: ["admin", "user"],
      required: true,
      index: true,
    },
    user: { type: Schema.Types.ObjectId, ref: "User", index: true },
    type: { type: String, required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    link: { type: String },
    isRead: { type: Boolean, default: false },
  },
  { timestamps: true },
);

notificationSchema.index({ recipient: 1, user: 1, createdAt: -1 });

const Notification = mongoose.model<INotification>(
  "Notification",
  notificationSchema,
);
export default Notification;
