import crypto from "crypto";
import { Request, Response } from "express";

import { Event } from "../model/events.model";
import { EventCheckIn, EventPhoto } from "../model/eventExtras.model";
import { LeafLineUser } from "../../../MainAuth/signup/model/user.model";
import { deleteImage, uploadImage } from "../Cloudinary/Cloudinary.helper";
import { AppError } from "../../../utils/AppError";
import { isHost } from "../utils/events.helpers";

const MAX_PHOTOS_EACH = 10;

const loadEvent = async (req: Request) => {
  const event = await Event.findById(req.params.id);
  if (!event) throw new AppError("Event not found", 404);
  return event;
};
type EventDoc = Awaited<ReturnType<typeof loadEvent>>;

const attends = (event: EventDoc, uid: string) => isHost(event, uid) || event.goingUsers.map(String).includes(uid);

/* ── Photo recap ── */
const canUpload = (event: EventDoc, uid: string) =>
  !event.cancelledAt && event.startTime.getTime() <= Date.now() && attends(event, uid);

export const getPhotos = async (req: Request, res: Response) => {
  const uid = req.user!.id;
  const event = await loadEvent(req);
  const photos = await EventPhoto.find({ eventId: event._id }).sort({ createdAt: -1 }).limit(100);
  res.json({
    canUpload: canUpload(event, uid),
    photos: photos.map((p) => ({ id: p.id, url: p.url, canDelete: String(p.userId) === uid || isHost(event, uid) })),
  });
};

export const addPhoto = async (req: Request, res: Response) => {
  const uid = req.user!.id;
  const event = await loadEvent(req);
  if (!canUpload(event, uid)) throw new AppError("Only attendees can add photos once the event starts", 403);
  if (!req.file || !req.file.mimetype.startsWith("image/")) throw new AppError("Choose an image", 400);
  if ((await EventPhoto.countDocuments({ eventId: event._id, userId: uid })) >= MAX_PHOTOS_EACH)
    throw new AppError(`You can add up to ${MAX_PHOTOS_EACH} photos`, 400);
  const { url, publicId } = await uploadImage(req.file.buffer, "leafline/events/recap");
  await EventPhoto.create({ eventId: event._id, userId: uid, url, publicId });
  res.status(201).json({ message: "Photo added" });
};

export const removePhoto = async (req: Request, res: Response) => {
  const uid = req.user!.id;
  const event = await loadEvent(req);
  const photo = await EventPhoto.findOne({ _id: req.params.photoId, eventId: event._id });
  if (!photo) throw new AppError("Photo not found", 404);
  if (String(photo.userId) !== uid && !isHost(event, uid)) throw new AppError("Not allowed", 403);
  await photo.deleteOne();
  await deleteImage(photo.publicId);
  res.json({ message: "Photo removed" });
};

/* ── Check-in ── */
// The ticket is a signature, so nothing needs storing and nobody can make one for another person.
const sign = (eventId: string, userId: string) =>
  crypto.createHmac("sha256", process.env.JWT_SECRET!).update(`checkin:${eventId}:${userId}`).digest("hex").slice(0, 32);

export const getAttendance = async (req: Request, res: Response) => {
  const uid = req.user!.id;
  const event = await loadEvent(req);
  const going = event.goingUsers.map(String).includes(uid);
  const [mine, total, me] = await Promise.all([
    EventCheckIn.exists({ eventId: event._id, userId: uid }),
    EventCheckIn.countDocuments({ eventId: event._id }),
    LeafLineUser.findById(uid).select("name"),
  ]);
  res.json({
    name: me?.name ?? "",
    ticket: going && !event.cancelledAt ? `${uid}.${sign(event.id, uid)}` : null,
    checkedIn: !!mine,
    certificate: !!mine && !event.cancelledAt && event.endsAt.getTime() < Date.now(),
    total: isHost(event, uid) ? total : undefined,
  });
};

export const checkIn = async (req: Request, res: Response) => {
  const event = await loadEvent(req);
  if (!isHost(event, req.user!.id)) throw new AppError("Only the event hosts can check people in", 403);
  if (event.cancelledAt) throw new AppError("This event was cancelled", 400);
  // Doors open two hours early and close when the event ends.
  const now = Date.now();
  if (now < event.startTime.getTime() - 2 * 3600_000 || now > event.endsAt.getTime())
    throw new AppError("Check-in is only open around the event time", 400);
  const [userId = "", sig = ""] = String(req.body?.ticket ?? "").split(".");
  const expected = Buffer.from(sign(event.id, userId));
  const given = Buffer.from(sig);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected))
    throw new AppError("That ticket isn't valid for this event", 400);
  if (!event.goingUsers.map(String).includes(userId)) throw new AppError("That person is no longer on the guest list", 400);
  const result = await EventCheckIn.updateOne(
    { eventId: event._id, userId },
    { $setOnInsert: { checkedInBy: req.user!.id } },
    { upsert: true },
  );
  const user = await LeafLineUser.findById(userId).select("name");
  res.json({ name: user?.name ?? "Attendee", already: result.upsertedCount === 0 });
};