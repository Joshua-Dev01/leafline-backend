import mongoose, { Schema } from "mongoose";

export const CATEGORIES = ["General", "Question", "Tip", "Win", "Academic", "Technology", "Career"] as const;
const user = { type: Schema.Types.ObjectId, ref: "LeafLineUser" };

const postSchema = new Schema(
  {
    authorId: { ...user, required: true, index: true },
    text: { type: String, trim: true, maxlength: 2000, default: "" },
    category: { type: String, enum: CATEGORIES, default: "General" },
    tags: { type: [String], index: true },
    image: String,
    imagePublicId: String,
    likes: [user],
    savedBy: [user],
    reports: [user],
    likeCount: { type: Number, default: 0 },
    commentCount: { type: Number, default: 0 },
    editedAt: Date,
    solvedCommentId: { type: Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);
postSchema.index({ createdAt: -1 });

const commentSchema = new Schema(
  {
    postId: { type: Schema.Types.ObjectId, ref: "CommunityPost", required: true, index: true },
    parentId: { type: Schema.Types.ObjectId, default: null },
    authorId: { ...user, required: true },
    text: { type: String, required: true, trim: true, maxlength: 1000 },
  },
  { timestamps: true },
);

export const Post = mongoose.model("CommunityPost", postSchema);
export const PostComment = mongoose.model("CommunityComment", commentSchema);
