import mongoose, { Schema } from "mongoose";

const CompetitorDomainSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
      index: true,
    },
    host: { type: String, required: true, index: true },
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "CompetitorCompany",
      index: true,
      default: null,
    },
    brandName: { type: String, trim: true, default: null },
    /** ISO country; null = desconhecido / .com global. */
    country: { type: String, trim: true, default: null, index: true },
    isShopify: { type: Boolean, default: null },
    isActive: { type: Boolean, default: true },
    /** Resultado da verificação; null = registo anterior ainda por verificar. */
    matchStatus: {
      type: String,
      enum: ["confirmed", "probable", "discarded", "no_owner", null],
      default: null,
      index: true,
    },
    matchReason: { type: String, default: null },
    /** Empresa confirmada por quem usa a app: a verificação automática não a troca nem a põe em dúvida. */
    companyConfirmed: { type: Boolean, default: false },
    /** Página onde o nome da empresa foi encontrado. */
    foundOn: { type: String, default: null },
    storeState: {
      type: String,
      enum: ["open", "locked", "closed", "unreachable", null],
      default: null,
    },
    language: { type: String, default: null },
    currency: { type: String, default: null },
    countrySource: {
      type: String,
      enum: ["tld", "language", "currency", "shop_country", "city", "list", null],
      default: null,
    },
    adsCheckedAt: { type: Date, default: null },
    firstSeenAt: { type: Date, default: Date.now },
    lastSeenAt: { type: Date, default: Date.now },
    lastScannedAt: { type: Date, default: null },
    activeAdCount: { type: Number, default: 0 },
    advertisers: { type: [String], default: [] },
    niche: { type: String, trim: true, default: null },
    /** Campanhas de saldos vistas na loja; null = não se sabe, [] = nenhuma. */
    campaigns: { type: [String], default: null },
    notes: { type: String, trim: true, default: null },
    discoverySource: {
      type: String,
      enum: [
        "seed",
        "impressum",
        "transparency",
        "manual",
        "loop",
        "google",
        "list",
        "link",
      ],
      default: "manual",
    },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

CompetitorDomainSchema.index(
  { workspaceId: 1, host: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } },
);

export type CompetitorDomainDoc = mongoose.InferSchemaType<
  typeof CompetitorDomainSchema
> & { _id: mongoose.Types.ObjectId };

export const CompetitorDomain =
  (mongoose.models.CompetitorDomain as mongoose.Model<CompetitorDomainDoc>) ||
  mongoose.model<CompetitorDomainDoc>(
    "CompetitorDomain",
    CompetitorDomainSchema,
  );
