import { Request, Response } from "express";
import mongoose from "mongoose";
import Cart from "../models/Cart";
import Book from "../models/Book";
import Address from "../models/Address";
import Order, { ORDER_STATUSES, OrderStatus } from "../models/Order";
import redisClient from "../config/redis";
import { notifyAdmin, notifyUser } from "../utils/notify";
import crypto from "crypto";
import { deliveryFeeFor } from "../utils/delivery";
import User from "../models/User";
// kaun sa status kahan jaa sakta hai
const NEXT: Record<OrderStatus, OrderStatus[]> = {
  placed: ["confirmed", "cancelled"],
  confirmed: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
};


const LOW_STOCK_LIMIT = 5; // admin dashboard ke "Low Stock" wala hi limit

const STATUS_MESSAGE: Partial<
  Record<OrderStatus, { title: string; text: (n: string) => string }>
> = {
  confirmed: {
    title: "Order confirmed",
    text: (n) => `Your order #${n} has been confirmed.`,
  },
  shipped: {
    title: "Order shipped",
    text: (n) => `Your order #${n} is on the way.`,
  },
  delivered: {
    title: "Order delivered",
    text: (n) => `Your order #${n} has been delivered!`,
  },
  cancelled: {
    title: "Order cancelled",
    text: (n) => `Your order #${n} has been cancelled.`,
  },
};

// stock limit cross kare ya 0 ho tabhi alert (har order par spam nahi)
const alertLowStock = async (book: any, before: number) => {
  const crossed = before > LOW_STOCK_LIMIT && book.stock <= LOW_STOCK_LIMIT;
  const soldOut = book.stock === 0 && before > 0;
  if (!crossed && !soldOut) return;

  await notifyAdmin({
    type: "low_stock",
    title: book.stock === 0 ? "Out of stock" : "Low stock alert",
    message:
      book.stock === 0
        ? `${book.title} is out of stock.`
        : `${book.title} (${book.stock} left)`,
    link: `/admin/books/${book._id}/edit`,
  });
};

const newOrderNumber = () =>
  `KTB${Date.now().toString().slice(-7)}${Math.floor(Math.random() * 90 + 10)}`;

const restoreStock = async (items: { book: any; quantity: number }[]) => {
  if (items.length === 0) return;
  await Book.bulkWrite(
    items.map((i) => ({
      updateOne: {
        filter: { _id: i.book },
        update: { $inc: { stock: i.quantity } },
      },
    })),
  );
  await redisClient.del("admin:books");
};
// Razorpay order banana (package ke bina, seedha API se)
const razorpayCreateOrder = async (amountRupees: number, receipt: string) => {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw new Error("Razorpay keys missing in .env");

  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const r = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: Math.round(amountRupees * 100), // paise mein
      currency: "INR",
      receipt,
    }),
  });
  const data: any = await r.json();
  if (!r.ok) {
    throw new Error(data?.error?.description || "Razorpay order failed");
  }
  return data as { id: string; amount: number; currency: string };
};
// =========================================
// USER - PLACE ORDER (cart se, COD)
// =========================================
export const placeOrder = async (req: Request, res: Response) => {
  const reserved: { book: any; quantity: number }[] = [];
const lowStockChecks: { book: any; before: number }[] = [];
  
  try {
    const userId = (req as any).userId;
    const { addressId, paymentMethod = "cod", bookId, quantity } = req.body;
    if (paymentMethod !== "cod" && paymentMethod !== "online") {
      return res.status(400).json({ message: "Invalid payment method" });
    }
    const isOnline = paymentMethod === "online";
    if (!addressId || !mongoose.isValidObjectId(addressId)) {
      return res
        .status(400)
        .json({ message: "Please select a delivery address" });
    }

    const address = await Address.findOne({ _id: addressId, user: userId });
    if (!address) return res.status(404).json({ message: "Address not found" });

    // bookId aaye to sirf wahi book (Buy Now), warna poora cart
    const isDirectBuy = !!bookId;
    let cartItems: { book: any; quantity: number }[] = [];

    if (isDirectBuy) {
      if (!mongoose.isValidObjectId(bookId)) {
        return res.status(400).json({ message: "Invalid book" });
      }
      const qty = Math.floor(Number(quantity) || 1);
      if (qty < 1) {
        return res.status(400).json({ message: "Invalid quantity" });
      }
      const directBook = await Book.findById(bookId);
      if (!directBook) {
        return res.status(404).json({ message: "Book not found" });
      }
      cartItems = [{ book: directBook, quantity: qty }];
    } else {
      const cart = await Cart.findOne({ user: userId }).populate("items.book");
      cartItems = (cart?.items || []).filter((i) => i.book) as any;
      if (cartItems.length === 0) {
        return res.status(400).json({ message: "Your cart is empty" });
      }
    }

    // 1) har book ka stock check + kam karna, ek hi atomic step mein
    for (const item of cartItems) {
      const book: any = item.book;
      const updated = await Book.findOneAndUpdate(
        { _id: book._id, stock: { $gte: item.quantity } },
        { $inc: { stock: -item.quantity } },
        { new: true },
      );

      if (!updated) {
        await restoreStock(reserved); // jo pehle kam kiya wo wapas
        return res.status(400).json({
          message: `Not enough stock for "${book.title}". Please update your cart.`,
        });
      }
      reserved.push({ book: book._id, quantity: item.quantity });
      lowStockChecks.push({
        book: updated,
        before: updated.stock + item.quantity,
      });
    }

    // 2) order ki copy (price server se)
    const items = cartItems.map((i) => {
      const b: any = i.book;
      return {
        book: b._id,
        title: b.title,
        author: b.author,
        image: b.image,
        price: b.price,
        quantity: i.quantity,
      };
    });
    const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
    const deliveryFee = deliveryFeeFor(subtotal);

    const order = await Order.create({
      orderNumber: newOrderNumber(),
      user: userId,
      items,
      address: {
        fullName: address.fullName,
        phone: address.phone,
        line1: address.line1,
        line2: address.line2,
        city: address.city,
        state: address.state,
        pincode: address.pincode,
      },
      subtotal,
      deliveryFee,
      total: subtotal + deliveryFee,
      paymentMethod,
      paymentStatus: "pending",
      fromCart: !isDirectBuy,
      status: "placed",
      statusHistory: [{ status: "placed", at: new Date() }],
    });
    // Online payment: order abhi "pending" hai, admin/cart payment verify hone ke baad
    if (isOnline) {
      let rz;
      try {
        rz = await razorpayCreateOrder(order.total, order.orderNumber);
      } catch (e) {
        await Order.deleteOne({ _id: order._id });
        throw e; // neeche catch stock wapas kar dega
      }
      order.razorpayOrderId = rz.id;
      await order.save();
      for (const c of lowStockChecks) await alertLowStock(c.book, c.before);

      return res.status(201).json({
        message: "Complete the payment to confirm your order",
        order,
        razorpay: {
          keyId: process.env.RAZORPAY_KEY_ID,
          orderId: rz.id,
          amount: rz.amount,
          currency: rz.currency,
        },
      });
    }
    await notifyAdmin({
      type: "order_placed",
      title: "New order placed",
      message: `Order #${order.orderNumber} · ₹${order.total}`,
      link: `/admin/orders/${order._id}`,
    });
    for (const c of lowStockChecks) await alertLowStock(c.book, c.before);
    // 3) cart khali + cache clear
    if (!isDirectBuy) {
      await Cart.updateOne({ user: userId }, { $set: { items: [] } });
    }
    await redisClient.del("admin:books");

    return res.status(201).json({ message: "Order placed", order });
  } catch (error) {
    await restoreStock(reserved).catch(() => {});
    console.error("Place order error:", error);
    return res.status(500).json({ message: "Could not place order" });
  }
};

// =========================================
// USER - MY ORDERS
// =========================================
export const getMyOrders = async (req: Request, res: Response) => {
  try {
    const { status } = req.query;
    const filter: any = { user: (req as any).userId };
    if (status && ORDER_STATUSES.includes(status as OrderStatus)) {
      filter.status = status;
    }
    const orders = await Order.find(filter).sort({ createdAt: -1 });
    return res.status(200).json({ orders });
  } catch (error) {
    console.error("Get my orders error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

export const getMyOrderById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }
    const order = await Order.findOne({ _id: id, user: (req as any).userId });
    if (!order) return res.status(404).json({ message: "Order not found" });
    return res.status(200).json({ order });
  } catch (error) {
    console.error("Get my order error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// USER - CANCEL (sirf placed / confirmed)
export const cancelMyOrder = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    // status check aur update ek saath, double cancel se stock do baar wapas na aaye
    const order = await Order.findOneAndUpdate(
      {
        _id: id,
        user: (req as any).userId,
        status: { $in: ["placed", "confirmed"] },
        paymentStatus: { $ne: "paid" }, // paid online order ka refund abhi nahi hai
      },
      {
        $set: { status: "cancelled" },
        $push: { statusHistory: { status: "cancelled", at: new Date() } },
      },
      { new: true },
    );

    if (!order) {
      return res
        .status(400)
        .json({ message: "This order can no longer be cancelled" });
    }

    await restoreStock(order.items);
    await notifyAdmin({
      type: "order_cancelled",
      title: "Order cancelled",
      message: `Order #${order.orderNumber} was cancelled by the customer.`,
      link: `/admin/orders/${order._id}`,
    });
    return res.status(200).json({ message: "Order cancelled", order });
  } catch (error) {
    console.error("Cancel order error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// =========================================
// ADMIN
// =========================================
export const getAllOrders = async (req: Request, res: Response) => {
  try {
    const { status, search, from, to, page = "1", limit = "10" } = req.query;
    const pageNumber = Math.max(Number(page), 1);
    const limitNumber = Math.min(Math.max(Number(limit), 1), 50);

    const filter: any = {};
    if (status && ORDER_STATUSES.includes(status as OrderStatus)) {
      filter.status = status;
    }
    if (search) {
      // user ka text regex mein safe tareeke se (special characters escape)
      const s = String(search)
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.orderNumber = { $regex: s, $options: "i" };
    }
    // date range: from/to "YYYY-MM-DD" format mein, dono din shamil
    const fromDate = from ? new Date(`${String(from)}T00:00:00.000`) : null;
    const toDate = to ? new Date(`${String(to)}T23:59:59.999`) : null;
    if (fromDate && !Number.isNaN(fromDate.getTime())) {
      filter.createdAt = { ...filter.createdAt, $gte: fromDate };
    }
    if (toDate && !Number.isNaN(toDate.getTime())) {
      filter.createdAt = { ...filter.createdAt, $lte: toDate };
    }

    const total = await Order.countDocuments(filter);
    const orders = await Order.find(filter)
      .populate("user", "name email")
      .populate("deliveryBoy", "name phone")
      .sort({ createdAt: -1 })
      .skip((pageNumber - 1) * limitNumber)
      .limit(limitNumber);

    return res.status(200).json({
      orders,
      pagination: {
        currentPage: pageNumber,
        totalPages: Math.ceil(total / limitNumber),
        totalOrders: total,
      },
    });
  } catch (error) {
    console.error("Get all orders error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

export const getOrderByIdAdmin = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }
    const order = await Order.findById(id)
      .populate("user", "name email")
      .populate("deliveryBoy", "name phone");    if (!order) return res.status(404).json({ message: "Order not found" });
    return res.status(200).json({ order });
  } catch (error) {
    console.error("Get order admin error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

export const updateOrderStatus = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { status } = req.body as { status: OrderStatus };

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }
    if (!ORDER_STATUSES.includes(status)) {
      return res.status(400).json({ message: "Invalid status" });
    }

    const current = await Order.findById(id);
    if (!current) return res.status(404).json({ message: "Order not found" });

    if (!NEXT[current.status].includes(status)) {
      return res.status(400).json({
        message: `Cannot change status from ${current.status} to ${status}`,
      });
    }
    // shipped karne se pehle delivery boy assign hona chahiye
    if (status === "shipped" && !current.deliveryBoy) {
      return res
        .status(400)
        .json({ message: "Assign a delivery boy before shipping this order" });
    }
    // online order jab tak paid na ho, usse aage nahi badha sakte
    if (
      current.paymentMethod === "online" &&
      current.paymentStatus !== "paid" &&
      status !== "cancelled"
    ) {
      return res.status(400).json({
        message: "Online payment for this order is not completed yet",
      });
    }

    // purane status par hi update, do admin ek saath karein to ek hi jeete
    const order = await Order.findOneAndUpdate(
      { _id: id, status: current.status },
      {
        $set: {
          status,
          // COD ka paisa delivery par milta hai
          ...(status === "delivered" && current.paymentMethod === "cod"
            ? { paymentStatus: "paid" }
            : {}),
        },
        $push: { statusHistory: { status, at: new Date() } },
      },
      { new: true },
    ).populate("user", "name email");

    if (!order) {
      return res
        .status(409)
        .json({ message: "Order was just updated. Please refresh." });
    }

    if (status === "cancelled") await restoreStock(order.items);
    // paid online order cancel hua to refund Razorpay dashboard se karna padega
    const refundNeeded =
      status === "cancelled" && order.paymentStatus === "paid";
    if (refundNeeded) {
      await notifyAdmin({
        type: "order_cancelled",
        title: "Refund needed",
        message: `Order #${order.orderNumber} was paid online (${order.razorpayPaymentId}) and then cancelled. Refund ₹${order.total} from the Razorpay dashboard.`,
        link: `/admin/orders/${order._id}`,
      });
    }

    const msg = STATUS_MESSAGE[status];
    if (msg) {
      await notifyUser((order.user as any)._id, {
        type: status === "cancelled" ? "order_cancelled" : "order_status",
        title: msg.title,
        message: msg.text(order.orderNumber),
        link: `/dashboard/orders/${order._id}`,
      });
    }
    return res.status(200).json({
      message: refundNeeded
        ? "Status updated. This order was paid online, please refund it from the Razorpay dashboard."
        : "Status updated",
      refundNeeded,
      order,
    });
  } catch (error) {
    console.error("Update order status error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};
// =========================================
// USER - VERIFY RAZORPAY PAYMENT
// =========================================
export const verifyPayment = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).userId;
    const { orderId, razorpayOrderId, razorpayPaymentId, razorpaySignature } =
      req.body;

    if (
      !mongoose.isValidObjectId(orderId) ||
      !razorpayOrderId ||
      !razorpayPaymentId ||
      !razorpaySignature
    ) {
      return res.status(400).json({ message: "Missing payment details" });
    }

    const expected = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET || "")
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest("hex");

    const given = String(razorpaySignature);
    const valid =
      expected.length === given.length &&
      crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(given));

    if (!valid) {
      return res.status(400).json({ message: "Invalid payment signature" });
    }

    const order = await Order.findOneAndUpdate(
      {
        _id: orderId,
        user: userId,
        razorpayOrderId,
        paymentStatus: "pending",
        status: { $in: ["placed", "confirmed"] },
      },
      { $set: { paymentStatus: "paid", razorpayPaymentId } },
      { new: true },
    );

    if (!order) {
      // payment sahi hai par order pehle hi expire ho chuka (stock wapas ja chuka)
      const expired = await Order.findOne({
        _id: orderId,
        user: userId,
        razorpayOrderId,
        status: "cancelled",
        paymentStatus: "pending",
      }).select("orderNumber");
      if (expired) {
        console.error(
          `Payment ${razorpayPaymentId} received for expired order ${expired.orderNumber} - refund needed`,
        );
        return res.status(409).json({
          message: `Your payment (${razorpayPaymentId}) arrived after the order expired. Please contact support for a refund.`,
        });
      }
      return res
        .status(400)
        .json({ message: "Order not found or already processed" });
    }

    await notifyAdmin({
      type: "order_placed",
      title: "New order placed",
      message: `Order #${order.orderNumber} · ₹${order.total} (Paid online)`,
      link: `/admin/orders/${order._id}`,
    });
    if (order.fromCart) {
      await Cart.updateOne({ user: userId }, { $set: { items: [] } });
    }
    await redisClient.del("admin:books");

    return res.status(200).json({ message: "Payment verified", order });
  } catch (error) {
    console.error("Verify payment error:", error);
    return res.status(500).json({ message: "Could not verify payment" });
  }
};// =========================================
// SYSTEM - ADHOORI ONLINE PAYMENT WALE ORDERS EXPIRE KARNA
// =========================================
export const UNPAID_ORDER_TTL_MS = 30 * 60 * 1000; // 30 minute

export const expireUnpaidOnlineOrders = async (): Promise<number> => {
  const cutoff = new Date(Date.now() - UNPAID_ORDER_TTL_MS);
  const stale = await Order.find({
    paymentMethod: "online",
    paymentStatus: "pending",
    status: "placed",
    createdAt: { $lt: cutoff },
  })
    .select("_id")
    .limit(100);

  let expired = 0;
  for (const s of stale) {
    // check + cancel ek saath: verifyPayment / user cancel se takraav par stock do baar wapas na aaye
    const order = await Order.findOneAndUpdate(
      {
        _id: s._id,
        paymentMethod: "online",
        paymentStatus: "pending",
        status: "placed",
      },
      {
        $set: { status: "cancelled" },
        $push: { statusHistory: { status: "cancelled", at: new Date() } },
      },
      { new: true },
    );
    if (!order) continue;

    await restoreStock(order.items);
    await notifyUser(order.user, {
      type: "order_cancelled",
      title: "Order cancelled",
      message: `Order #${order.orderNumber} was cancelled because the payment was not completed.`,
      link: `/dashboard/orders/${order._id}`,
    });
    expired += 1;
  }
  return expired;
};

// =========================================
// RAZORPAY WEBHOOK (payment.captured)
// User payment karke browser band kar de, tab bhi payment record ho jaye
// =========================================
export const razorpayWebhook = async (req: Request, res: Response) => {
  try {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret) {
      console.error("RAZORPAY_WEBHOOK_SECRET missing in .env");
      return res.status(500).json({ message: "Webhook not configured" });
    }

    const raw = req.body as Buffer;
    const given = String(req.headers["x-razorpay-signature"] || "");
    if (!Buffer.isBuffer(raw) || !given) {
      return res.status(400).json({ message: "Bad request" });
    }

    const expected = crypto
      .createHmac("sha256", secret)
      .update(raw)
      .digest("hex");
    const valid =
      expected.length === given.length &&
      crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(given));
    if (!valid) return res.status(400).json({ message: "Invalid signature" });

    const event = JSON.parse(raw.toString("utf8"));
    if (event?.event !== "payment.captured") {
      return res.status(200).json({ received: true });
    }

    const payment = event?.payload?.payment?.entity;
    const razorpayOrderId = payment?.order_id;
    const razorpayPaymentId = payment?.id;
    if (!razorpayOrderId || !razorpayPaymentId) {
      return res.status(200).json({ received: true });
    }

    // verifyPayment pehle chal chuka ho to ye match nahi karega
    const order = await Order.findOneAndUpdate(
      {
        razorpayOrderId,
        paymentStatus: "pending",
        status: { $in: ["placed", "confirmed"] },
      },
      { $set: { paymentStatus: "paid", razorpayPaymentId } },
      { new: true },
    );

    if (order) {
      await notifyAdmin({
        type: "order_placed",
        title: "New order placed",
        message: `Order #${order.orderNumber} · ₹${order.total} (Paid online)`,
        link: `/admin/orders/${order._id}`,
      });
      if (order.fromCart) {
        await Cart.updateOne({ user: order.user }, { $set: { items: [] } });
      }
      await redisClient.del("admin:books");
      return res.status(200).json({ received: true });
    }

    // order pehle hi expire ho chuka tha par paisa kat gaya -> admin ko refund alert
    const expired = await Order.findOne({
      razorpayOrderId,
      status: "cancelled",
      paymentStatus: "pending",
    }).select("orderNumber total");
    if (expired) {
      console.error(
        `Payment ${razorpayPaymentId} captured for expired order ${expired.orderNumber} - refund needed`,
      );
      await notifyAdmin({
        type: "order_cancelled",
        title: "Refund needed",
        message: `Payment ${razorpayPaymentId} arrived after order #${expired.orderNumber} expired. Refund ₹${expired.total} from the Razorpay dashboard.`,
        link: `/admin/orders/${expired._id}`,
      });
    }
    return res.status(200).json({ received: true });
  } catch (error) {
    console.error("Razorpay webhook error:", error);
    return res.status(500).json({ message: "Webhook failed" });
  }
};// ADMIN - DELIVERY BOY ASSIGN
export const assignDeliveryBoy = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { deliveryBoyId } = req.body as { deliveryBoyId?: string | null };

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    // null / khali = assign hatao
    if (!deliveryBoyId) {
      const cleared = await Order.findOneAndUpdate(
        { _id: id, status: { $in: ["placed", "confirmed"] } },
        { $unset: { deliveryBoy: 1, assignedAt: 1 } },
        { new: true },
      ).populate("deliveryBoy", "name phone");
      if (!cleared) {
        return res
          .status(400)
          .json({ message: "Delivery boy can no longer be removed" });
      }
      return res.status(200).json({ message: "Delivery boy removed", order: cleared });
    }

    if (!mongoose.isValidObjectId(deliveryBoyId)) {
      return res.status(400).json({ message: "Invalid delivery boy" });
    }
    const boy = await User.findOne({
      _id: deliveryBoyId,
      role: "deliveryBoy",
      status: "active",
    }).select("_id");
    if (!boy) {
      return res.status(404).json({ message: "Delivery boy not found" });
    }

    const order = await Order.findOneAndUpdate(
      { _id: id, status: { $in: ["placed", "confirmed", "shipped"] } },
      { $set: { deliveryBoy: boy._id, assignedAt: new Date() } },
      { new: true },
    ).populate("deliveryBoy", "name phone");

    if (!order) {
      return res
        .status(400)
        .json({ message: "This order can no longer be assigned" });
    }
    return res.status(200).json({ message: "Delivery boy assigned", order });
  } catch (error) {
    console.error("Assign delivery boy error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// DELIVERY BOY - MERE ORDERS (?tab=active | done)
export const getMyDeliveries = async (req: Request, res: Response) => {
  try {
    const tab = req.query.tab === "done" ? "done" : "active";
    const orders = await Order.find({
      deliveryBoy: (req as any).userId,
      status: tab === "done" ? "delivered" : "shipped",
    })
      .select(
        "orderNumber items.title items.quantity items.image address total paymentMethod paymentStatus status assignedAt updatedAt",
      )
      .sort(tab === "done" ? { updatedAt: -1 } : { assignedAt: 1 })
      .limit(100);

    return res.status(200).json({ orders });
  } catch (error) {
    console.error("Get my deliveries error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// DELIVERY BOY - DELIVERED MARK KARNA
export const markDelivered = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    const current = await Order.findOne({
      _id: id,
      deliveryBoy: (req as any).userId,
    });
    if (!current) return res.status(404).json({ message: "Order not found" });
    if (current.status !== "shipped") {
      return res
        .status(400)
        .json({ message: "Only shipped orders can be marked as delivered" });
    }

    const order = await Order.findOneAndUpdate(
      { _id: id, status: "shipped", deliveryBoy: (req as any).userId },
      {
        $set: {
          status: "delivered",
          // COD ka paisa delivery par milta hai
          ...(current.paymentMethod === "cod" ? { paymentStatus: "paid" } : {}),
        },
        $push: { statusHistory: { status: "delivered", at: new Date() } },
      },
      { new: true },
    );
    if (!order) {
      return res
        .status(409)
        .json({ message: "Order was just updated. Please refresh." });
    }

    const msg = STATUS_MESSAGE.delivered!;
    await notifyUser(order.user, {
      type: "order_status",
      title: msg.title,
      message: msg.text(order.orderNumber),
      link: `/dashboard/orders/${order._id}`,
    });
    await notifyAdmin({
      type: "order_status",
      title: "Order delivered",
      message: `Order #${order.orderNumber} was delivered.`,
      link: `/admin/orders/${order._id}`,
    });

    return res.status(200).json({ message: "Marked as delivered", order });
  } catch (error) {
    console.error("Mark delivered error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};