import mongoose, { Schema, Document } from "mongoose";

export interface IBook extends Document {
  title: string;
  author: string;
  description: string;
  category: mongoose.Types.ObjectId;
  price: number;
  stock: number;
  image?: string;
  isFeatured: boolean;
  originalPrice?: number;
  language?: string;
  pages?: number;
  publishedYear?: number;
  createdBy: mongoose.Types.ObjectId;
  ratingAverage: number;
  ratingCount: number;
}

const bookSchema = new Schema<IBook>(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },

    author: {
      type: String,
      required: true,
      trim: true,
    },

    description: {
      type: String,
      required: true,
      trim: true,
    },

    category: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      required: true,
    },

    price: {
      type: Number,
      required: true,
      min: 0,
    },

    stock: {
      type: Number,
      required: true,
      min: 0,
    },

    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    image: {
      type: String,
    },
    isFeatured: { type: Boolean, default: false, index: true },
    ratingAverage: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
    originalPrice: { type: Number, min: 0 },
    language: { type: String, trim: true, maxlength: 30 },
    pages: { type: Number, min: 1 },
    publishedYear: { type: Number, min: 1000 },
  },
  {
    timestamps: true,
  },
);

const Book = mongoose.model<IBook>("Book", bookSchema);

export default Book;
