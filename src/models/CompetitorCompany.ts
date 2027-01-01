import mongoose, { Schema } from "mongoose";

const CompetitorCompanySchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
      index: true,
    },
    legalName: { type: String, required: true, trim: true },
    legalNameKey: { type: String, required: true, index: true },
    entityId: { type: String, trim: true, default: null },
    registryCountry: { type: String, trim: true, default: null },
    /** Quem está por trás da empresa (nome ou alcunha, posto à mão). */
    ownerName: { type: String, trim: true, default: null },
    notes: { type: String, trim: true, default: "" },
    seedHosts: { type: [String], default: [] },
    lastScannedAt: { type: Date, default: null },
    /** Última pesquisa no Google concluída. */
    lastSearchedAt: { type: Date, default: null },
    /** Próxima sincronização semanal; null = assim que possível. */
    nextSyncAt: { type: Date, default: null, index: true },
    /** Sede (ISO) — da morada junto ao nome ou deduzida da forma jurídica. */
    hqCountry: { type: String, trim: true, default: null },
    hqRegion: { type: String, trim: true, default: null },
    hqSource: {
      type: String,
      enum: ["address", "legal_form", null],
      default: null,
    },
    storeCount: { type: Number, default: 0 },
    activeAdCount: { type: Number, default: 0 },
    /** Países onde tem lojas (ISO), mundo inteiro. */
    countries: { type: [String], default: [] },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

CompetitorCompanySchema.index(
  { workspaceId: 1, legalNameKey: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } },
);

export type CompetitorCompanyDoc = mongoose.InferSchemaType<
  typeof CompetitorCompanySchema
> & { _id: mongoose.Types.ObjectId };

export const CompetitorCompany =
  (mongoose.models
    .CompetitorCompany as mongoose.Model<CompetitorCompanyDoc>) ||
  mongoose.model<CompetitorCompanyDoc>(
    "CompetitorCompany",
    CompetitorCompanySchema,
  );
