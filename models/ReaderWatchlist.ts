import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

const ReaderWatchlistSchema = new Schema(
    {
        userId: { type: String, required: true },
        symbols: { type: [String], default: [] },
    },
    { timestamps: true }
);

ReaderWatchlistSchema.index({ userId: 1 }, { unique: true });

export type ReaderWatchlistDoc = InferSchemaType<typeof ReaderWatchlistSchema>;

export const ReaderWatchlist: Model<ReaderWatchlistDoc> =
    (mongoose.models.ReaderWatchlist as Model<ReaderWatchlistDoc>) ||
    mongoose.model<ReaderWatchlistDoc>("ReaderWatchlist", ReaderWatchlistSchema);
