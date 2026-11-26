import Notification, { NotificationType } from "../models/Notification";
import User from "../models/User";
interface Payload {
  type: NotificationType;
  title: string;
  message: string;
  link?: string;
}

// Notification fail ho jaye to bhi order/register par koi asar nahi padta
export const notifyAdmin = async (p: Payload) => {
  try {
    await Notification.create({ recipient: "admin", ...p });
  } catch (e) {
    console.error("notifyAdmin failed:", e);
  }
};

const ORDER_TYPES = ["order_placed", "order_status", "order_cancelled"];

export const notifyUser = async (userId: any, p: Payload) => {
  try {
    if (ORDER_TYPES.includes(p.type)) {
      const u: any = await User.findById(userId).select("preferences");
      if (u?.preferences?.orderUpdates === false) return;
    }
    await Notification.create({ recipient: "user", user: userId, ...p });
  } catch (e) {
    console.error("notifyUser failed:", e);
  }
};
type PrefKey = "newBooks" | "promotions";

// Sab active users ko notification, sirf unko jinhone Settings mein ye type on rakha hai
// (preference kabhi save nahi hui to default on maana jaata hai)
export const notifyAllUsers = async (
  prefKey: PrefKey,
  p: Payload,
): Promise<number> => {
  try {
    const filter: any = {
      role: "user",
      status: "active",
      [`preferences.${prefKey}`]: { $ne: false },
    };
    const users = await User.find(filter).select("_id").lean();
    if (users.length === 0) return 0;

    await Notification.insertMany(
      users.map((u) => ({ recipient: "user", user: u._id, ...p })),
      { ordered: false },
    );
    return users.length;
  } catch (e) {
    console.error("notifyAllUsers failed:", e);
    return 0;
  }
};