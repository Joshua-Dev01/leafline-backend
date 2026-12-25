import mongoose, { Schema } from "mongoose";

const user = { type: Schema.Types.ObjectId, ref: "LeafLineUser" };

const spaceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 50 },
    isPrivate: { type: Boolean, default: false },
    inviteCode: { type: String, required: true, unique: true },
    ownerId: { ...user, required: true },
    admins: [user],
    members: { type: [user], index: true },
    banned: [user],
    focusEndsAt: Date,
    channels: [{ name: { type: String, required: true, trim: true, maxlength: 30 }, adminOnly: { type: Boolean, default: false } }],
  },
  { timestamps: true },
);

const messageSchema = new Schema(
  {
    spaceId: { type: Schema.Types.ObjectId, ref: "CommunitySpace", required: true },
    channelId: { type: Schema.Types.ObjectId, required: true },
    authorId: { ...user, required: true },
    text: { type: String, required: true, trim: true, maxlength: 2000 },
    replyTo: { type: Schema.Types.ObjectId, ref: "CommunityMessage", default: null },
  },
  { timestamps: true },
);
messageSchema.index({ channelId: 1, createdAt: -1 });

export const Space = mongoose.model("CommunitySpace", spaceSchema);
export const Message = mongoose.model("CommunityMessage", messageSchema);
