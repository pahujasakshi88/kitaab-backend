// Delivery charge ka ek hi rule (backend). Frontend ka copy: kittab/src/lib/delivery.ts
export const FREE_DELIVERY_ABOVE = 499; // itne ya zyada ke subtotal par delivery free
export const DELIVERY_CHARGE = 49; // isse kam par ye charge lagta hai

export const deliveryFeeFor = (subtotal: number): number =>
  subtotal >= FREE_DELIVERY_ABOVE ? 0 : DELIVERY_CHARGE;
