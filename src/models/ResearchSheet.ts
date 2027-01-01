import mongoose, { Schema } from "mongoose";

/** Folha Google de onde vêm a Pesquisa PR e o Facebook Competitors: uma por workspace. */
const ResearchSheetSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true, unique: true },
    sheetId: { type: String, required: true },
    /** Impressão digital dos dados guardados; muda quando a folha muda. */
    version: { type: String, default: null },
    /** Última vez que a folha foi lida sem erro. */
    checkedAt: { type: Date, default: null },
    /** Última tentativa, com ou sem erro. */
    triedAt: { type: Date, default: null },
    error: { type: String, default: null },
    lockedUntil: { type: Date, default: null },
  },
  { timestamps: true },
);

export type ResearchSheetDoc = mongoose.InferSchemaType<typeof ResearchSheetSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const ResearchSheet =
  (mongoose.models.ResearchSheet as mongoose.Model<ResearchSheetDoc>) ||
  mongoose.model<ResearchSheetDoc>("ResearchSheet", ResearchSheetSchema, "research_sheets");
