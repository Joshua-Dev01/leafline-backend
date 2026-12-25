import crypto from "crypto";
import { Router, Request, Response } from "express";
import mongoose from "mongoose";
import { AppError } from "../../../utils/AppError";
import { LeafLineUser } from "../../../MainAuth/signup/model/user.model";
import { ProfilePicture } from "../../../MainAuth/pictures/model/profilePicture.model";
import catchAsync from "../../../utils/catchAsync";
import { Message, Space } from "../model/spaces.model";



// Mounted under /community, after the login check.
const router = Router();

const has = (list: unknown[], id: string) => list.map(String).includes(id);
const isAdmin = (s: any, uid: string) => String(s.ownerId) === uid || has(s.admins, uid);

const load = async (req: Request) => {
  const space = mongoose.isValidObjectId(req.params.id) ? await Space.findById(req.params.id) : null;
  if (!space) throw new AppError("Circle not found", 404);
  const uid = req.user!.id;
  if (!has(space.members, uid)) throw new AppError("Join this circle first", 403);
  return { space, uid };
};
const adminOnly = async (req: Request) => {
  const loaded = await load(req);
  if (!isAdmin(loaded.space, loaded.uid)) throw new AppError("Only admins can do this", 403);
  return loaded;
};
const channelOf = (space: any, id: unknown) => {
  const channel = space.channels.find((c: any) => String(c._id) === String(id));
  if (!channel) throw new AppError("Channel not found", 404);
  return channel;
};

const people = async (ids: unknown[]) => {
  const [users, pictures] = await Promise.all([
    LeafLineUser.find({ _id: { $in: ids } }).select("name").lean(),
    ProfilePicture.find({ userId: { $in: ids } }).select("userId url").lean(),
  ]);
  const urls = new Map(pictures.map((p: any) => [String(p.userId), p.url]));
  const names = new Map(users.map((u: any) => [String(u._id), u.name]));
  return (id: unknown) => ({ id: String(id), name: names.get(String(id)) ?? "Former student", picture: urls.get(String(id)) ?? null });
};

router.get("/", catchAsync(async (req: Request, res: Response) => {
  const uid = req.user!.id;
  const [mine, discover] = await Promise.all([
    Space.find({ members: uid }).select("name"),
    Space.find({ isPrivate: false, members: { $ne: uid }, banned: { $ne: uid } }).sort({ createdAt: -1 }).limit(20),
  ]);
  res.json({
    mine: mine.map((s) => ({ id: s.id, name: s.name })),
    discover: discover.map((s) => ({ id: s.id, name: s.name, members: s.members.length })),
  });
}));

router.post("/", catchAsync(async (req: Request, res: Response) => {
  const name = String(req.body?.name ?? "").trim();
  if (name.length < 2 || name.length > 50) throw new AppError("Use 2 to 50 characters", 400);
  const uid = req.user!.id;
  const space = await Space.create({
    name,
    isPrivate: !!req.body?.isPrivate,
    inviteCode: crypto.randomBytes(5).toString("hex"),
    ownerId: uid,
    members: [uid],
    channels: [{ name: "announcements", adminOnly: true }, { name: "general" }, { name: "questions" }],
  });
  res.status(201).json({ id: space.id });
}));

// Join a public server by id, or any server with its invite code.
router.post("/join", catchAsync(async (req: Request, res: Response) => {
  const uid = req.user!.id;
  const { id, code } = req.body ?? {};
  const space = code
    ? await Space.findOne({ inviteCode: String(code).trim() })
    : mongoose.isValidObjectId(id)
      ? await Space.findOne({ _id: id, isPrivate: false })
      : null;
  if (!space) throw new AppError("That invite isn't valid", 404);
  if (has(space.banned, uid)) throw new AppError("You were removed from this circle", 403);
  await Space.updateOne({ _id: space._id }, { $addToSet: { members: uid } });
  res.json({ id: space.id });
}));

router.get("/:id", catchAsync(async (req: Request, res: Response) => {
  const { space, uid } = await load(req);
  const person = await people(space.members);
  res.json({
    id: space.id,
    name: space.name,
    me: uid,
    isAdmin: isAdmin(space, uid),
    isOwner: String(space.ownerId) === uid,
    focusEndsAt: space.focusEndsAt && space.focusEndsAt.getTime() > Date.now() ? space.focusEndsAt : null,
    inviteCode: !space.isPrivate || isAdmin(space, uid) ? space.inviteCode : null,
    channels: space.channels.map((c: any) => ({ id: String(c._id), name: c.name, adminOnly: c.adminOnly })),
    members: space.members.map((m) => ({
      ...person(m),
      role: String(space.ownerId) === String(m) ? "owner" : has(space.admins, String(m)) ? "admin" : "member",
    })),
  });
}));

router.post("/:id/leave", catchAsync(async (req: Request, res: Response) => {
  const { space, uid } = await load(req);
  if (String(space.ownerId) === uid) throw new AppError("The owner can't leave their own circle", 400);
  await Space.updateOne({ _id: space._id }, { $pull: { members: uid, admins: uid } });
  res.json({ ok: true });
}));

// A shared 25-minute study timer: anyone in the circle can start one.
router.post("/:id/focus", catchAsync(async (req: Request, res: Response) => {
  const { space } = await load(req);
  await Space.updateOne(
    { _id: space._id, $or: [{ focusEndsAt: null }, { focusEndsAt: { $lte: new Date() } }] },
    { focusEndsAt: new Date(Date.now() + 25 * 60_000) },
  );
  res.json({ ok: true });
}));

router.post("/:id/channels", catchAsync(async (req: Request, res: Response) => {
  const { space } = await adminOnly(req);
  const name = String(req.body?.name ?? "").trim().toLowerCase().replace(/\s+/g, "-");
  if (!name || name.length > 30) throw new AppError("Use 1 to 30 characters", 400);
  if (space.channels.length >= 25) throw new AppError("A circle can have 25 channels", 400);
  space.channels.push({ name });
  await space.save();
  res.status(201).json({ ok: true });
}));

router.post("/:id/members/:userId/:action", catchAsync(async (req: Request, res: Response) => {
  const { space, uid } = await adminOnly(req);
  const { userId, action } = req.params as Record<string, string>;
  const owner = String(space.ownerId) === uid;
  if (userId === uid || userId === String(space.ownerId) || !has(space.members, userId))
    throw new AppError("You can't do that to this member", 400);
  if (action === "remove") {
    if (has(space.admins, userId) && !owner) throw new AppError("Only the owner can remove an admin", 403);
    await Space.updateOne({ _id: space._id }, { $pull: { members: userId, admins: userId }, $addToSet: { banned: userId } });
  } else if ((action === "promote" || action === "demote") && owner) {
    await Space.updateOne({ _id: space._id }, action === "promote" ? { $addToSet: { admins: userId } } : { $pull: { admins: userId } });
  } else throw new AppError("Not allowed", 403);
  res.json({ ok: true });
}));

router.get("/:id/channels/:channelId/messages", catchAsync(async (req: Request, res: Response) => {
  const { space, uid } = await load(req);
  const channel = channelOf(space, req.params.channelId);
  const rows = (await Message.find({ spaceId: space._id, channelId: channel._id }).sort({ createdAt: -1 }).limit(100).populate("replyTo", "text authorId")).reverse();
  const person = await people(rows.flatMap((r: any) => [r.authorId, r.replyTo?.authorId].filter(Boolean)));
  res.json({
    messages: rows.map((r: any) => ({
      id: r.id,
      text: r.text,
      author: person(r.authorId),
      createdAt: r.createdAt,
      reply: r.replyTo ? { name: person(r.replyTo.authorId).name, text: r.replyTo.text.slice(0, 80) } : null,
      canDelete: String(r.authorId) === uid || isAdmin(space, uid),
    })),
  });
}));

router.post("/:id/channels/:channelId/messages", catchAsync(async (req: Request, res: Response) => {
  const { space, uid } = await load(req);
  const channel = channelOf(space, req.params.channelId);
  if (channel.adminOnly && !isAdmin(space, uid)) throw new AppError("Only admins can post here", 403);
  const text = String(req.body?.text ?? "").trim();
  if (!text || text.length > 2000) throw new AppError("Write up to 2000 characters", 400);
  const { replyTo } = req.body;
  const parent = mongoose.isValidObjectId(replyTo) ? await Message.exists({ _id: replyTo, channelId: channel._id }) : null;
  await Message.create({ spaceId: space._id, channelId: channel._id, authorId: uid, text, replyTo: parent?._id ?? null });
  res.status(201).json({ ok: true });
}));

router.delete("/:id/messages/:messageId", catchAsync(async (req: Request, res: Response) => {
  const { space, uid } = await load(req);
  const message = mongoose.isValidObjectId(req.params.messageId)
    ? await Message.findOne({ _id: req.params.messageId, spaceId: space._id })
    : null;
  if (!message) throw new AppError("Message not found", 404);
  if (String(message.authorId) !== uid && !isAdmin(space, uid)) throw new AppError("Not allowed", 403);
  await message.deleteOne();
  res.json({ ok: true });
}));

export default router;
