import crypto from "crypto";

/** A signed ticket code, so nobody can make one for another person. */
export const signTicket = (eventId: string, userId: string) =>
  crypto.createHmac("sha256", process.env.JWT_SECRET!).update(`checkin:${eventId}:${userId}`).digest("hex").slice(0, 32);