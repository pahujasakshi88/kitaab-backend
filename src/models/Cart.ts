import mongoose, { Schema, Document } from "mongoose";

export interface ICart extends Document {
  user: mongoose.Types.ObjectId;
  items: { book: mongoose.Types.ObjectId; quantity: number }[];
}

const cartSchema = new Schema<ICart>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true, // ek user = ek cart
    },
    items: [
      {
        _id: false,
        book: { type: Schema.Types.ObjectId, ref: "Book", required: true },
        quantity: { type: Number, required: true, min: 1, default: 1 },
      },
    ],
  },
  { timestamps: true },
);

const Cart = mongoose.model<ICart>("Cart", cartSchema);

export default Cart;
