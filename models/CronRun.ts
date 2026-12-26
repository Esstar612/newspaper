import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

const CronRunSchema = new Schema({
    job: { type: String, required: true },
    startedAt: { type: Date, required: true },
    finishedAt: { type: Date, required: true },
    status: { type: String, required: true },
    archive: { type: String, default: null },
});

CronRunSchema.index({ job: 1 }, { unique: true });

export type CronRunDoc = InferSchemaType<typeof CronRunSchema>;

export const CronRun: Model<CronRunDoc> =
    (mongoose.models.CronRun as Model<CronRunDoc>) || mongoose.model<CronRunDoc>("CronRun", CronRunSchema);
