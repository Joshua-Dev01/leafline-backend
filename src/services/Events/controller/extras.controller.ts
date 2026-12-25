import { Request, Response } from "express";
import mongoose from "mongoose";

import { Event } from "../model/events.model";
import { EventMaterial, EventRating } from "../model/eventExtras.model";
import { LibraryResource } from "../../Library/models/resource.model";
import { AppError } from "../../../utils/AppError";
import { isHost } from "../utils/events.helpers";

const MAX_MATERIALS = 10;

const loadEvent = async (id: string) => {
  const event = await Event.findById(id);
  if (!event) throw new AppError("Event not found", 404);
  return event;
};

const requireHost = async (req: Request) => {
  const event = await loadEvent(req.params.id as string);
  if (!isHost(event, req.user!.id)) throw new AppError("Only the event hosts can do this", 403);
  return event;
};

/* ── Study materials ── */
export const getMaterials = async (req: Request, res: Response) => {
  const links = await EventMaterial.find({ eventId: req.params.id }).sort({ createdAt: 1 });
  // Only approved resources: one that is later rejected or removed disappears here too.
  const materials = await LibraryResource.find({
    _id: { $in: links.map((l) => l.resourceId) },
    status: "approved",
  }).select("title courseCode category fileUrl");
  res.json({ materials });
};

export const addMaterial = async (req: Request, res: Response) => {
  const event = await requireHost(req);
  const resourceId = String(req.body?.resourceId ?? "");
  if (!mongoose.isValidObjectId(resourceId)) throw new AppError("Choose a resource", 400);
  if (!(await LibraryResource.exists({ _id: resourceId, status: "approved" })))
    throw new AppError("That resource isn't in the Library", 404);
  if ((await EventMaterial.countDocuments({ eventId: event._id })) >= MAX_MATERIALS)
    throw new AppError(`You can attach up to ${MAX_MATERIALS} resources`, 400);
  await EventMaterial.updateOne(
    { eventId: event._id, resourceId },
    { $setOnInsert: { addedBy: req.user!.id } },
    { upsert: true },
  );
  res.status(201).json({ message: "Material attached" });
};

export const removeMaterial = async (req: Request, res: Response) => {
  const event = await requireHost(req);
  await EventMaterial.deleteOne({ eventId: event._id, resourceId: req.params.resourceId });
  res.json({ message: "Material removed" });
};

/* ── Ratings ── */
const canRate = (event: Awaited<ReturnType<typeof loadEvent>>, uid: string) =>
  !event.cancelledAt &&
  event.endsAt.getTime() < Date.now() &&
  !isHost(event, uid) &&
  event.goingUsers.map(String).includes(uid);

export const getRatings = async (req: Request, res: Response) => {
  const uid = req.user!.id;
  const event = await loadEvent(req.params.id as string);
  const rows = await EventRating.find({ eventId: event._id }).sort({ updatedAt: -1 });
  const mine = rows.find((r) => String(r.userId) === uid);
  res.json({
    count: rows.length,
    average: rows.length ? rows.reduce((t, r) => t + r.rating, 0) / rows.length : 0,
    canRate: canRate(event, uid),
    mine: mine ? { rating: mine.rating, comment: mine.comment } : null,
    // Feedback is shown without names so people can be honest.
    comments: rows.filter((r) => r.comment).slice(0, 30).map((r) => ({ id: r.id, rating: r.rating, comment: r.comment })),
  });
};

export const rateEvent = async (req: Request, res: Response) => {
  const uid = req.user!.id;
  const event = await loadEvent(req.params.id as string);
  if (!canRate(event, uid))
    throw new AppError("Only people who RSVP'd can rate an event after it ends", 403);
  const rating = Number(req.body?.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new AppError("Pick 1 to 5 stars", 400);
  const comment = String(req.body?.comment ?? "").trim().slice(0, 500);
  await EventRating.updateOne({ eventId: event._id, userId: uid }, { $set: { rating, comment } }, { upsert: true });
  res.json({ message: "Thanks for your feedback" });
};