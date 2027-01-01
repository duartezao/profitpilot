import mongoose, { Schema } from "mongoose";

/** Link público só de leitura do Google Competitors: um por workspace. Desligar = apagar. */
const CompetitorShareSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true, unique: true },
    /** «nome-codigo»: o código é aleatório e é ele que protege o link. */
    slug: { type: String, required: true, unique: true },
    /** Mostrar também donos e anunciantes. */
    showOwners: { type: Boolean, default: false },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

export type CompetitorShareDoc = mongoose.InferSchemaType<typeof CompetitorShareSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const CompetitorShare =
  (mongoose.models.CompetitorShare as mongoose.Model<CompetitorShareDoc>) ||
  mongoose.model<CompetitorShareDoc>("CompetitorShare", CompetitorShareSchema);
