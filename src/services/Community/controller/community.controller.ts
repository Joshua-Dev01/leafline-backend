import { Request, Response } from "express";
import mongoose from "mongoose";
import { CATEGORIES, Post, PostComment } from "../model/community.model";
import { LeafLineUser } from "../../../MainAuth/signup/model/user.model";
import { ProfilePicture } from "../../../MainAuth/pictures/model/profilePicture.model";
import { AppError } from "../../../utils/AppError";
import { deleteImage, uploadImage } from "../../Events/Cloudinary/Cloudinary.helper";



const HIDE_AT_REPORTS = 5;
const visible = { [`reports.${HIDE_AT_REPORTS - 1}`]: { $exists: false } };
const tagsIn = (text: string) => [...new Set((text.match(/#\w{2,30}/g) ?? []).map((t) => t.slice(1).toLowerCase()))].slice(0, 8);
const category = (value: unknown) => CATEGORIES.find((c) => c === value);

const authors = async (ids: unknown[]) => {
  const [users, pictures] = await Promise.all([
    LeafLineUser.find({ _id: { $in: ids } }).select("name").lean(),
    ProfilePicture.find({ userId: { $in: ids } }).select("userId url").lean(),
  ]);
  const urls = new Map(pictures.map((p: any) => [String(p.userId), p.url]));
  const names = new Map(users.map((u: any) => [String(u._id), u.name]));
  return (id: unknown) => ({ id: String(id), name: names.get(String(id)) ?? "Former student", picture: urls.get(String(id)) ?? null });
};

const present = async (posts: any[], uid: string) => {
  const author = await authors(posts.map((p) => p.authorId));
  const has = (list: unknown[]) => list.map(String).includes(uid);
  return posts.map((p) => ({
    id: p.id,
    author: author(p.authorId),
    text: p.text,
    category: p.category,
    image: p.image ?? null,
    likeCount: p.likeCount,
    commentCount: p.commentCount,
    liked: has(p.likes),
    saved: has(p.savedBy),
    mine: String(p.authorId) === uid,
    solvedCommentId: p.solvedCommentId ? String(p.solvedCommentId) : null,
    edited: !!p.editedAt,
    createdAt: p.createdAt,
  }));
};

const load = async (id: string) => {
  if (!mongoose.isValidObjectId(id)) throw new AppError("Post not found", 404);
  const post = await Post.findById(id);
  if (!post) throw new AppError("Post not found", 404);
  return post;
};

export const listPosts = async (req: Request, res: Response) => {
  const uid = req.user!.id;
  const { tab, tag, category: cat } = req.query;
  const page = Math.max(1, Number(req.query.page) || 1);
  const filter: Record<string, any> = { ...visible };
  if (typeof tag === "string" && tag) filter.tags = tag.toLowerCase();
  if (category(cat)) filter.category = cat;
  if (tab === "saved") filter.savedBy = uid;
  if (tab === "mine") filter.authorId = uid;
  if (tab === "trending") filter.createdAt = { $gte: new Date(Date.now() - 7 * 86400_000) };
  const sort: Record<string, -1> = tab === "trending" ? { likeCount: -1, commentCount: -1, createdAt: -1 } : { createdAt: -1 };
  const posts = await Post.find(filter).sort(sort).skip((page - 1) * 15).limit(16);
  res.json({ posts: await present(posts.slice(0, 15), uid), next: posts.length > 15 ? page + 1 : null });
};

export const createPost = async (req: Request, res: Response) => {
  const text = String(req.body?.text ?? "").trim();
  if (!text && !req.file) throw new AppError("Write something or add an image", 400);
  if (text.length > 2000) throw new AppError("Posts are limited to 2000 characters", 400);
  if (req.file && !req.file.mimetype.startsWith("image/")) throw new AppError("Only images can be attached", 400);
  const upload = req.file ? await uploadImage(req.file.buffer, "leafline/community") : null;
  await Post.create({
    authorId: req.user!.id,
    text,
    tags: tagsIn(text),
    category: category(req.body?.category) ?? "General",
    image: upload?.url,
    imagePublicId: upload?.publicId,
  });
  res.status(201).json({ message: "Posted" });
};

export const editPost = async (req: Request, res: Response) => {
  const post = await load(req.params.id as string);
  if (String(post.authorId) !== req.user!.id) throw new AppError("You can only edit your own posts", 403);
  const text = String(req.body?.text ?? "").trim();
  if ((!text && !post.image) || text.length > 2000) throw new AppError("Write up to 2000 characters", 400);
  post.set({ text, tags: tagsIn(text), editedAt: new Date() });
  await post.save();
  res.json({ message: "Saved" });
};

export const deletePost = async (req: Request, res: Response) => {
  const post = await load(req.params.id as string);
  if (String(post.authorId) !== req.user!.id) throw new AppError("You can only delete your own posts", 403);
  await Promise.all([post.deleteOne(), PostComment.deleteMany({ postId: post._id })]);
  if (post.imagePublicId) await deleteImage(post.imagePublicId);
  res.json({ message: "Deleted" });
};

export const toggleLike = async (req: Request, res: Response) => {
  const uid = req.user!.id;
  const { id } = await load(req.params.id as string);
  const removed = await Post.updateOne({ _id: id, likes: uid }, { $pull: { likes: uid }, $inc: { likeCount: -1 } });
  if (!removed.modifiedCount)
    await Post.updateOne({ _id: id, likes: { $ne: uid } }, { $addToSet: { likes: uid }, $inc: { likeCount: 1 } });
  res.json({ ok: true });
};

export const toggleSave = async (req: Request, res: Response) => {
  const uid = req.user!.id;
  const { id } = await load(req.params.id as string);
  const removed = await Post.updateOne({ _id: id, savedBy: uid }, { $pull: { savedBy: uid } });
  if (!removed.modifiedCount) await Post.updateOne({ _id: id }, { $addToSet: { savedBy: uid } });
  res.json({ ok: true });
};

export const reportPost = async (req: Request, res: Response) => {
  const post = await load(req.params.id as string);
  await Post.updateOne({ _id: post._id }, { $addToSet: { reports: req.user!.id } });
  res.json({ message: "Thanks, we've recorded your report" });
};

export const listComments = async (req: Request, res: Response) => {
  const post = await load(req.params.id as string);
  const rows = await PostComment.find({ postId: post._id }).sort({ createdAt: 1 }).limit(200);
  const author = await authors(rows.map((r) => r.authorId));
  res.json({
    comments: rows.map((r) => ({
      id: r.id,
      parentId: r.parentId ? String(r.parentId) : null,
      text: r.text,
      author: author(r.authorId),
      mine: String(r.authorId) === req.user!.id,
    })),
  });
};

export const addComment = async (req: Request, res: Response) => {
  const post = await load(req.params.id as string);
  const text = String(req.body?.text ?? "").trim();
  if (!text || text.length > 1000) throw new AppError("Write up to 1000 characters", 400);
  let parentId = null;
  if (req.body?.parentId) {
    const parent = mongoose.isValidObjectId(req.body.parentId)
      ? await PostComment.findOne({ _id: req.body.parentId, postId: post._id })
      : null;
    if (!parent) throw new AppError("That comment was removed", 404);
    parentId = parent.parentId ?? parent._id; // one level of replies
  }
  await PostComment.create({ postId: post._id, parentId, authorId: req.user!.id, text });
  await Post.updateOne({ _id: post._id }, { $inc: { commentCount: 1 } });
  res.status(201).json({ message: "Comment added" });
};

export const deleteComment = async (req: Request, res: Response) => {
  const comment = mongoose.isValidObjectId(req.params.commentId)
    ? await PostComment.findOne({ _id: req.params.commentId, authorId: req.user!.id })
    : null;
  if (!comment) throw new AppError("Comment not found", 404);
  const { deletedCount } = await PostComment.deleteMany({ $or: [{ _id: comment._id }, { parentId: comment._id }] });
  await Post.updateOne({ _id: comment.postId }, { $inc: { commentCount: -deletedCount } });
  await Post.updateOne({ _id: comment.postId, solvedCommentId: comment._id }, { solvedCommentId: null });
  res.json({ message: "Deleted" });
};

// The person who asked picks (or un-picks) the answer that solved it.
export const solvePost = async (req: Request, res: Response) => {
  const post = await load(req.params.id as string);
  if (String(post.authorId) !== req.user!.id || post.category !== "Question")
    throw new AppError("Only the person who asked can choose the answer", 403);
  const id = req.body?.commentId;
  if (id && !(mongoose.isValidObjectId(id) && (await PostComment.exists({ _id: id, postId: post._id }))))
    throw new AppError("That answer was removed", 404);
  await Post.updateOne({ _id: post._id }, { solvedCommentId: id || null });
  res.json({ ok: true });
};

export const trendingTags = async (_req: Request, res: Response) => {
  const tags = await Post.aggregate([
    { $match: { ...visible, createdAt: { $gte: new Date(Date.now() - 14 * 86400_000) } } },
    { $unwind: "$tags" },
    { $group: { _id: "$tags", count: { $sum: 1 } } },
    { $sort: { count: -1 } },
    { $limit: 6 },
  ]);
  res.json({ tags: tags.map((t) => ({ tag: t._id, count: t.count })) });
};
