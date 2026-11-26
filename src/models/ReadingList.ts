import mongoose, { Schema, Document } from "mongoose";

export const READING_STATUSES = ["want", "reading", "completed"] as const;
export type ReadingStatus = (typeof READING_STATUSES)[number];

export interface IReadingList extends Document {
  user: mongoose.Types.ObjectId;
  book: mongoose.Types.ObjectId;
  status: ReadingStatus;
  progress: number; // 0 - 100
  source: "order" | "manual";
  startedAt?: Date;
  completedAt?: Date;
}

const readingListSchema = new Schema<IReadingList>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    book: { type: Schema.Types.ObjectId, ref: "Book", required: true },
    status: { type: String, enum: READING_STATUSES, default: "want" },
    progress: { type: Number, default: 0, min: 0, max: 100 },
    source: { type: String, enum: ["order", "manual"], default: "manual" },
    startedAt: { type: Date },
    completedAt: { type: Date },
  },
  { timestamps: true },
);

// ek user ki list mein ek book sirf ek baar
readingListSchema.index({ user: 1, book: 1 }, { unique: true });

const ReadingList = mongoose.model<IReadingList>(
  "ReadingList",
  readingListSchema,
);
export default ReadingList;
