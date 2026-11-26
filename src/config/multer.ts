import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";

// File memory mein aati hai, phir saveImage() usse Cloudinary (ya local) mein rakhta hai
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 }, // 2 MB
  fileFilter: (_req, file, cb) => {
    if (/^image\/(jpeg|png|webp)$/.test(file.mimetype)) return cb(null, true);
    cb(new Error("Only JPG, PNG or WEBP images are allowed"));
  },
});

// Image save karke uska URL/path lautata hai
export const saveImage = async (file: Express.Multer.File): Promise<string> => {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } =
    process.env;

  // 1) Cloudinary keys hon to wahan upload (deploy ke liye)
  if (CLOUDINARY_CLOUD_NAME && CLOUDINARY_API_KEY && CLOUDINARY_API_SECRET) {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const folder = "kitaab";
    const signature = crypto
      .createHash("sha1")
      .update(`folder=${folder}&timestamp=${timestamp}${CLOUDINARY_API_SECRET}`)
      .digest("hex");

    const form = new FormData();
    form.append(
      "file",
      new Blob([new Uint8Array(file.buffer)], { type: file.mimetype }),
      file.originalname,
    );
    form.append("api_key", CLOUDINARY_API_KEY);
    form.append("timestamp", timestamp);
    form.append("folder", folder);
    form.append("signature", signature);

    const r = await fetch(
      `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
      { method: "POST", body: form },
    );
    const data: any = await r.json();
    if (!r.ok) throw new Error(data?.error?.message || "Image upload failed");
    return data.secure_url as string;
  }

  // 2) Keys na hon (local development) to purane tareeke se src/uploads mein
  const dir = path.join(__dirname, "../uploads");
  await fs.promises.mkdir(dir, { recursive: true });
  const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
  const fileName = `${Date.now()}-${safeName}`;
  await fs.promises.writeFile(path.join(dir, fileName), file.buffer);
  return `/uploads/${fileName}`;
};
