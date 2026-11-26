import { Request, Response, NextFunction } from "express";

type Role = "user" | "admin" | "deliveryBoy";

// allowRoles("user") ya allowRoles("user", "admin")
export const allowRoles =
  (...roles: Role[]) =>
  (req: Request, res: Response, next: NextFunction) => {
    const role = (req as any).userRole as Role | undefined;
    if (!role || !roles.includes(role)) {
      return res.status(403).json({ message: "Access denied" });
    }
    next();
  };

export const adminOnly = allowRoles("admin");
export const userOnly = allowRoles("user");
// baad mein: export const deliveryOnly = allowRoles("deliveryBoy");
