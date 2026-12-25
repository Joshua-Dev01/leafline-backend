import { Router } from "express";
import multer from "multer";

import * as c from "../controller/community.controller";
import spaces from "./spaces.routes";
import catchAsync from "../../../utils/catchAsync";
import { protect } from "../../../MainAuth/middleware/protect";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const router = Router();

router.use(catchAsync(protect));
router.use("/spaces", spaces);
router.get("/trending-tags", catchAsync(c.trendingTags));
router.route("/posts").get(catchAsync(c.listPosts)).post(upload.single("image"), catchAsync(c.createPost));
router.route("/posts/:id").patch(catchAsync(c.editPost)).delete(catchAsync(c.deletePost));
router.post("/posts/:id/like", catchAsync(c.toggleLike));
router.post("/posts/:id/save", catchAsync(c.toggleSave));
router.post("/posts/:id/solve", catchAsync(c.solvePost));
router.post("/posts/:id/report", catchAsync(c.reportPost));
router.route("/posts/:id/comments").get(catchAsync(c.listComments)).post(catchAsync(c.addComment));
router.delete("/comments/:commentId", catchAsync(c.deleteComment));

export default router;