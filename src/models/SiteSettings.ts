import mongoose, { Schema } from "mongoose";

const siteSettingsSchema = new Schema(
  {
    key: { type: String, default: "main", unique: true },
    hero: { heading: String, highlight: String, subheading: String },
    why: {
      eyebrow: String,
      title: String,
      subtitle: String,
      features: [{ _id: false, icon: String, title: String, text: String }],
    },
    cta: { title: String, text: String, buttonText: String },
    footer: {
      about: String,
      email: String,
      phone: String,
      address: String,
      instagram: String,
      facebook: String,
      twitter: String,
    },
  },
  { timestamps: true },
);

export default mongoose.model("SiteSettings", siteSettingsSchema);
