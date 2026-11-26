import mongoose, { Document, Schema } from "mongoose";

export interface IWislist extends Document {
    user: mongoose.Types.ObjectId;
    book: mongoose.Types.ObjectId;
}

const wishlistSchema = new Schema<IWislist>({
  user: {
    type: Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },

  book: {
    type: Schema.Types.ObjectId,
    ref: "Book",
    required: true,
  },
},
{
    timestamps: true,
}
);

wishlistSchema.index(
    {user: 1, book: 1},
    {unique: true}
);

const Wishlist = mongoose.model<IWislist>(
    "Wishlist",
    wishlistSchema
);

export default Wishlist;