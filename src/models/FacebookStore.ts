import mongoose, { Schema } from "mongoose";

/** Loja do separador LOJAS da folha. Só a sincronização escreve aqui. */
const FacebookStoreSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    domain: { type: String, required: true },
    name: { type: String, default: "" },
    market: { type: String, default: "" },
    niche: { type: String, default: "" },
    model: { type: String, default: "" },
    signals: { type: String, default: "" },
    productCount: { type: Number, default: null },
    activeAds: { type: Number, default: null },
    monthlyVisits: { type: Number, default: null },
    age: { type: String, default: "" },
    bestCategory: { type: String, default: "" },
    priceRange: { type: String, default: "" },
    state: { type: String, default: "" },
    checkedAt: { type: Date, default: null },
    notes: { type: String, default: "" },
    /** Saiu da folha. */
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

FacebookStoreSchema.index({ workspaceId: 1, domain: 1 }, { unique: true });

export type FacebookStoreDoc = mongoose.InferSchemaType<typeof FacebookStoreSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const FacebookStore =
  (mongoose.models.FacebookStore as mongoose.Model<FacebookStoreDoc>) ||
  mongoose.model<FacebookStoreDoc>("FacebookStore", FacebookStoreSchema, "facebook_stores");
