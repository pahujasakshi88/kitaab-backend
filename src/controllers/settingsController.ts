import { Request, Response } from "express";
import SiteSettings from "../models/SiteSettings";
import redisClient from "../config/redis";
import { SITE_DEFAULTS, ICONS } from "../config/siteDefaults";

const CACHE_KEY = "settings:public";

// saved + default milake poora settings banao
const merge = (saved: any) => {
  const s = saved || {};
  return {
    hero: { ...SITE_DEFAULTS.hero, ...(s.hero || {}) },
    why: {
      ...SITE_DEFAULTS.why,
      ...(s.why || {}),
      features:
        s.why?.features?.length > 0
          ? s.why.features
          : SITE_DEFAULTS.why.features,
    },
    cta: { ...SITE_DEFAULTS.cta, ...(s.cta || {}) },
    footer: { ...SITE_DEFAULTS.footer, ...(s.footer || {}) },
  };
};

// PUBLIC
export const getSettings = async (_req: Request, res: Response) => {
  try {
    const cached = await redisClient.get(CACHE_KEY);
    if (cached) return res.status(200).json(JSON.parse(cached));

    const saved = await SiteSettings.findOne({ key: "main" }).lean();
    const settings = merge(saved);

    await redisClient.set(CACHE_KEY, JSON.stringify(settings), { EX: 3600 });
    return res.status(200).json(settings);
  } catch (error) {
    console.error("Get settings error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

const str = (v: any, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

const url = (v: any) => {
  const s = str(v, 200);
  if (s && !/^https?:\/\//i.test(s))
    throw new Error("Social links must start with http:// or https://");
  return s;
};

// ADMIN
export const updateSettings = async (req: Request, res: Response) => {
  try {
    const b = req.body || {};

    const features = Array.isArray(b.why?.features)
      ? b.why.features.slice(0, 6)
      : [];
    const cleanFeatures = features.map((f: any) => ({
      icon: ICONS.includes(f?.icon) ? f.icon : "BookOpen",
      title: str(f?.title, 60),
      text: str(f?.text, 160),
    }));
    if (cleanFeatures.some((f: any) => !f.title || !f.text)) {
      return res
        .status(400)
        .json({ message: "Every feature needs a title and text" });
    }

    const email = str(b.footer?.email, 100);
    if (email && !/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ message: "Enter a valid footer email" });
    }

    const data = {
      hero: {
        heading: str(b.hero?.heading, 100),
        highlight: str(b.hero?.highlight, 30),
        subheading: str(b.hero?.subheading, 200),
      },
      why: {
        eyebrow: str(b.why?.eyebrow, 40),
        title: str(b.why?.title, 100),
        subtitle: str(b.why?.subtitle, 200),
        features: cleanFeatures,
      },
      cta: {
        title: str(b.cta?.title, 100),
        text: str(b.cta?.text, 200),
        buttonText: str(b.cta?.buttonText, 30),
      },
      footer: {
        about: str(b.footer?.about, 250),
        email,
        phone: str(b.footer?.phone, 20),
        address: str(b.footer?.address, 200),
        instagram: url(b.footer?.instagram),
        facebook: url(b.footer?.facebook),
        twitter: url(b.footer?.twitter),
      },
    };

    await SiteSettings.findOneAndUpdate({ key: "main" }, data, {
      upsert: true,
      new: true,
    });
    await redisClient.del(CACHE_KEY);

    return res.status(200).json(merge(data));
  } catch (error: any) {
    if (error?.message?.startsWith("Social links")) {
      return res.status(400).json({ message: error.message });
    }
    console.error("Update settings error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};
