import jwt from "jsonwebtoken";

export const genToken = (
  userId: string,
  role: "user" | "admin" | "deliveryBoy",): string => {
  try {
    return jwt.sign({ userId, role }, process.env.JWT_SECRET as string, {
      expiresIn: "7d",
    });
  } catch (error) {
    console.error("Token generation error:", error);
    throw error;
  }
};
