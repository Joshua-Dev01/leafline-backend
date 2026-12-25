import nodemailer from "nodemailer";
import QRCode from "qrcode";

import { Event } from "../model/events.model";
import { LeafLineUser } from "../../../MainAuth/signup/model/user.model";
import { env } from "../../../config/env";
import { signTicket } from "./ticket";

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Emails the event details and a QR ticket. Never throws: a mail failure must not undo an RSVP. */
export const sendTicketEmail = async (eventId: string, userId: string): Promise<void> => {
  try {
    const [event, user] = await Promise.all([
      Event.findById(eventId),
      LeafLineUser.findById(userId).select("name email"),
    ]);
    if (!event || !user?.email) return;

    const link = `${env.CLIENT_URLS[0]}/dashboard/events/${event.id}`;
    const qr = await QRCode.toBuffer(`${link}?checkin=${userId}.${signTicket(event.id, userId)}`, { width: 440, margin: 2 });
    const e = event.toObject() as any;
    const cover: string | undefined = typeof e.image === "string" ? e.image : e.image?.url;
    const when = new Intl.DateTimeFormat("en-NG", {
      dateStyle: "full",
      timeStyle: "short",
      timeZone: "Africa/Lagos",
    }).format(event.startTime);
    const where = [e.location, e.onlineLink].filter(Boolean).map(esc).join("<br>");

    const transporter = nodemailer.createTransport({
      service: process.env.EMAIL_SERVICE,
      auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
    });

    await transporter.sendMail({
      from: `"LeafLine" <no-reply@leaflineapp.com>`,
      to: user.email,
      subject: `You're going: ${event.title}`,
      text: `Hi ${user.name}, you're going to ${event.title} on ${when} (WAT). Your ticket: ${link}`,
      attachments: [{ filename: "ticket-qr.png", content: qr, cid: "ticket-qr" }],
      html: `
<div style="background:#f4f1fa;padding:24px 12px;font-family:Arial,sans-serif;color:#262626">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden">
    ${cover ? `<img src="${esc(cover)}" alt="" style="display:block;width:100%;max-height:260px;object-fit:cover">` : `<div style="height:10px;background:#4b0082"></div>`}
    <div style="padding:24px">
      <p style="margin:0 0 6px">Hi ${esc(user.name)}, you're going to</p>
      <h1 style="margin:0 0 16px;font-size:24px;color:#4b0082">${esc(event.title)}</h1>
      <p style="margin:0 0 4px"><strong>${esc(when)} (WAT)</strong></p>
      <p style="margin:0 0 16px">${where}</p>
      <p style="margin:0 0 24px;line-height:1.6;white-space:pre-line">${esc(e.description)}</p>
      <div style="text-align:center;border-top:2px dashed #d8ccec;padding-top:20px">
        <img src="cid:ticket-qr" alt="Your ticket QR code" width="220" height="220">
        <p style="font-size:13px;color:#737373">Show this code to a host at the door.</p>
        <a href="${esc(link)}" style="display:inline-block;background:#4b0082;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:6px">View event</a>
      </div>
    </div>
  </div>
</div>`,
    });
  } catch (err) {
    console.warn("[events] could not send ticket email:", err);
  }
};