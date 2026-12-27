import mongoose, { Schema } from "mongoose";

/** Um site a verificar (ou já verificado) dentro de uma pesquisa. */
const CandidateSchema = new Schema(
  {
    host: { type: String, required: true },
    source: {
      type: String,
      enum: ["google", "list", "known", "manual", "link", "ads"],
      required: true,
    },
    urls: { type: [String], default: [] },
    evidence: {
      type: String,
      enum: ["none", "partial", "full"],
      default: "none",
    },
    /** null = ainda por abrir. */
    status: {
      type: String,
      enum: ["confirmed", "probable", "discarded", null],
      default: null,
    },
    reason: { type: String, default: null },
    /** Ronda em que o site limitou os pedidos (não insistir na mesma ronda). */
    limitedRound: { type: Number, default: null },
    addresses: {
      type: [
        new Schema(
          { country: String, region: { type: String, default: null } },
          { _id: false },
        ),
      ],
      default: [],
    },
  },
  { _id: false },
);

/**
 * Pesquisa de uma empresa, feita por passos: cada passo grava o progresso,
 * por isso pode continuar noutra chamada (página aberta ou cron).
 */
const CompetitorSearchSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
      index: true,
    },
    /** `company` = nome já conhecido; `link` = loja de que falta descobrir o dono. */
    kind: { type: String, enum: ["company", "link"], required: true },
    label: { type: String, required: true },
    host: { type: String, default: null },
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "CompetitorCompany",
      default: null,
    },
    trigger: {
      type: String,
      enum: ["manual", "import", "weekly"],
      default: "manual",
    },
    /** Menor = primeiro (manual 0, lista 1, semanal 2). */
    priority: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["queued", "running", "done", "error"],
      default: "queued",
    },
    phase: {
      type: String,
      enum: ["owner", "google", "verify", "ads", "finish"],
      required: true,
    },
    /** O que a lista importada já dizia sobre a loja. */
    hint: {
      type: new Schema(
        {
          advertisers: { type: [String], default: [] },
          activeAdCount: { type: Number, default: null },
          niche: { type: String, default: null },
          notes: { type: String, default: null },
        },
        { _id: false },
      ),
      default: null,
    },
    candidates: { type: [CandidateSchema], default: [] },
    credits: { type: Number, default: 0 },
    message: { type: String, default: null },
    errorCount: { type: Number, default: 0 },
    steps: { type: Number, default: 0 },
    /** Vezes que voltou à fila porque sites limitaram os pedidos. */
    deferrals: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    notBefore: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

CompetitorSearchSchema.index({ status: 1, priority: 1, createdAt: 1 });
CompetitorSearchSchema.index({ workspaceId: 1, status: 1, finishedAt: -1 });
// O resultado fica nas empresas/lojas; o registo da pesquisa só serve de histórico.
CompetitorSearchSchema.index(
  { finishedAt: 1 },
  { expireAfterSeconds: 60 * 24 * 60 * 60 },
);

export type CompetitorSearchDoc = mongoose.InferSchemaType<
  typeof CompetitorSearchSchema
> & { _id: mongoose.Types.ObjectId };

export const CompetitorSearch =
  (mongoose.models
    .CompetitorSearch as mongoose.Model<CompetitorSearchDoc>) ||
  mongoose.model<CompetitorSearchDoc>(
    "CompetitorSearch",
    CompetitorSearchSchema,
  );
