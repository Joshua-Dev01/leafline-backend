import mongoose, { Schema } from "mongoose";

const ref = (model: string) => ({ type: Schema.Types.ObjectId, ref: model, required: true });

const materialSchema = new Schema(
  { eventId: ref("Event"), resourceId: ref("LibraryResource"), addedBy: ref("LeafLineUser") },
  { timestamps: true },
);
materialSchema.index({ eventId: 1, resourceId: 1 }, { unique: true });

const ratingSchema = new Schema(
  {
    eventId: ref("Event"),
    userId: ref("LeafLineUser"),
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, trim: true, maxlength: 500, default: "" },
  },
  { timestamps: true },
);
ratingSchema.index({ eventId: 1, userId: 1 }, { unique: true });

export const EventMaterial = mongoose.model("EventMaterial", materialSchema);
export const EventRating = mongoose.model("EventRating", ratingSchema);

const photoSchema = new Schema(
  { eventId: ref("Event"), userId: ref("LeafLineUser"), url: { type: String, required: true }, publicId: { type: String, required: true } },
  { timestamps: true },
);
photoSchema.index({ eventId: 1, createdAt: -1 });

const checkInSchema = new Schema({ eventId: ref("Event"), userId: ref("LeafLineUser"), checkedInBy: ref("LeafLineUser") }, { timestamps: true });
checkInSchema.index({ eventId: 1, userId: 1 }, { unique: true });

export const EventPhoto = mongoose.model("EventPhoto", photoSchema);
export const EventCheckIn = mongoose.model("EventCheckIn", checkInSchema);