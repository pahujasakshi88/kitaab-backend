import "dotenv/config";
import { createClient } from "redis";

// dotenv/config upar isliye hai ki server.ts me dotenv.config() imports ke
// BAAD chalta hai, aur yahan env pehle hi padhna padta hai.

const client = createClient({
  url: process.env.REDIS_URL || "redis://localhost:6379",
  socket: {
    // 1s, 2s, 3s ... max 30s ruk kar dobara try karo (spam nahi hoga)
    reconnectStrategy: (retries) => Math.min(retries * 1000, 30000),
  },
});

// Same error baar-baar print na ho, sirf pehli baar
let errorLogged = false;

client.on("error", (err: any) => {
  if (!errorLogged) {
    console.error(
      "Redis unavailable, continuing without cache:",
      err?.code || err?.message || err,
    );
    errorLogged = true;
  }
});

client.on("ready", () => {
  errorLogged = false;
  console.log("Redis connected successfully");
});

type SetOptions = Parameters<typeof client.set>[2];

// Controllers me import redisClient wahi hai, bas ab ye safe hai:
// Redis band ho to get -> null, set/del -> chup-chap skip.
const redisClient = {
  async connect(): Promise<void> {
    try {
      await client.connect();
    } catch {
      console.error("Redis connect failed, app will run without cache");
    }
  },

  async get(key: string): Promise<string | null> {
    if (!client.isReady) return null;
    try {
      return await client.get(key);
    } catch {
      return null;
    }
  },

  async set(key: string, value: string, options?: SetOptions): Promise<void> {
    if (!client.isReady) return;
    try {
      await client.set(key, value, options);
    } catch {
      /* cache optional hai */
    }
  },

  async del(key: string): Promise<void> {
    if (!client.isReady) return;
    try {
      await client.del(key);
    } catch {
      /* cache optional hai */
    }
  },
};

export default redisClient;
