import { Request, Response } from "express";
import mongoose from "mongoose";
import Address from "../models/Address";

const MAX_ADDRESSES = 5;
const FIELDS = [
  "fullName",
  "phone",
  "line1",
  "line2",
  "city",
  "state",
  "pincode",
];

const pick = (body: any) =>
  FIELDS.reduce((o: any, k) => {
    if (body[k] !== undefined) o[k] = String(body[k]).trim();
    return o;
  }, {});

const validate = (d: any) => {
  if (!d.fullName || !d.phone || !d.line1 || !d.city || !d.state || !d.pincode)
    return "Name, phone, address, city, state and pincode are required";
  if (!/^[6-9]\d{9}$/.test(d.phone))
    return "Enter a valid 10-digit mobile number";
  if (!/^\d{6}$/.test(d.pincode)) return "Enter a valid 6-digit pincode";
  return null;
};

export const getAddresses = async (req: Request, res: Response) => {
  try {
    const addresses = await Address.find({ user: (req as any).userId }).sort({
      isDefault: -1,
      createdAt: -1,
    });
    return res.status(200).json({ addresses });
  } catch (error) {
    console.error("Get addresses error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

export const createAddress = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const data = pick(req.body);
    const err = validate(data);
    if (err) return res.status(400).json({ message: err });

    const count = await Address.countDocuments({ user: userId });
    if (count >= MAX_ADDRESSES) {
      return res
        .status(400)
        .json({ message: `You can save up to ${MAX_ADDRESSES} addresses` });
    }

    // pehla address ya jab user default maange
    const makeDefault = count === 0 || req.body.isDefault === true;
    if (makeDefault) {
      await Address.updateMany({ user: userId }, { isDefault: false });
    }

    const address = await Address.create({
      ...data,
      user: userId,
      isDefault: makeDefault,
    });
    return res.status(201).json({ address });
  } catch (error) {
    console.error("Create address error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

export const updateAddress = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid address ID" });
    }

    const address = await Address.findOne({ _id: id, user: userId });
    if (!address) return res.status(404).json({ message: "Address not found" });

    const merged = { ...address.toObject(), ...pick(req.body) };
    const err = validate(merged);
    if (err) return res.status(400).json({ message: err });

    Object.assign(address, pick(req.body));

    if (req.body.isDefault === true && !address.isDefault) {
      await Address.updateMany({ user: userId }, { isDefault: false });
      address.isDefault = true;
    }

    await address.save();
    return res.status(200).json({ address });
  } catch (error) {
    console.error("Update address error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

export const deleteAddress = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid address ID" });
    }

    const removed = await Address.findOneAndDelete({ _id: id, user: userId });
    if (!removed) return res.status(404).json({ message: "Address not found" });

    // default delete hua to sabse naya address default bana do
    if (removed.isDefault) {
      const next = await Address.findOne({ user: userId }).sort({
        createdAt: -1,
      });
      if (next) {
        next.isDefault = true;
        await next.save();
      }
    }

    return res.status(200).json({ message: "Address deleted" });
  } catch (error) {
    console.error("Delete address error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};
