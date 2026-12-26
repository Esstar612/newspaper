import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

const FeedSchema = new Schema(
    {
        source: { type: String, required: true },
        category: { type: String, required: true },
        reportedAt: { type: Date, required: true },
        itemsAt: { type: Date },
    },
    { _id: false }
);

const CronRunSchema = new Schema({
    job: { type: String, required: true },
    startedAt: { type: Date, required: true },
    finishedAt: { type: Date, required: true },
    status: { type: String, required: true },
    archive: { type: String, default: null },
    feeds: { type: Map, of: FeedSchema, default: undefined },
});

CronRunSchema.index({ job: 1 }, { unique: true });

export type CronRunDoc = InferSchemaType<typeof CronRunSchema>;

export const CronRun: Model<CronRunDoc> =
    (mongoose.models.CronRun as Model<CronRunDoc>) || mongoose.model<CronRunDoc>("CronRun", CronRunSchema);
