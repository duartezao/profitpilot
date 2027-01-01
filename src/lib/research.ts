import "server-only";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db";
import { ResearchItem } from "@/models/ResearchItem";
import { User } from "@/models/User";
import { formatDateInput, parseDateInput, startOfDay } from "@/lib/period";
import {
  RESEARCH_GENDER_LABEL,
  RESEARCH_KIND_LABEL,
  RESEARCH_STATUS_LABEL,
  type ResearchGender,
  type ResearchKind,
  type ResearchStatus,
} from "@/lib/research-types";
import { nicheCategories } from "@/lib/competitor-search/filters";
import { kpiLabel, marketCountries } from "@/lib/research-sheet/view";
import type { CurrentUser } from "@/lib/auth";

export type ResearchItemView = {
  id: string;
  kind: ResearchKind;
  kindLabel: string;
  name: string;
  reach: number | null;
  activeDays: number | null;
  fbAdLink: string;
  storeLink: string;
  market: string;
  researchedAtKey: string;
  researchedAtLabel: string;
  gender: ResearchGender;
  genderLabel: string;
  notes: string;
  angle: string;
  status: ResearchStatus;
  statusLabel: string;
  createdByName: string | null;
  /** ID na folha Google; null = criada aqui à mão. */
  sheetRef: string | null;
  countries: string[];
  niches: string[];
  kpi: string;
  /** null = não se sabe (entradas à mão). */
  active: boolean | null;
  updatedAtIso: string;
};

function toView(
  doc: {
    _id: mongoose.Types.ObjectId;
    kind: string;
    name: string;
    reach?: number | null;
    activeDays?: number | null;
    fbAdLink?: string | null;
    storeLink?: string | null;
    market?: string | null;
    researchedAt: Date;
    gender?: string | null;
    notes?: string | null;
    angle?: string | null;
    status?: string | null;
    createdBy?: mongoose.Types.ObjectId | null;
    updatedAt?: Date;
    sheetRef?: string | null;
    sheet?: {
      niche?: string | null;
      status?: string | null;
      kpiState?: string | null;
      stillActive?: boolean | null;
    } | null;
  },
  creatorNames: Map<string, string>,
): ResearchItemView {
  const kind = (doc.kind === "collection" ? "collection" : "product") as ResearchKind;
  const gender = (
    doc.gender === "female" ||
    doc.gender === "male" ||
    doc.gender === "unisex"
      ? doc.gender
      : "unknown"
  ) as ResearchGender;
  const status = (
    doc.status === "shortlist" ||
    doc.status === "testing" ||
    doc.status === "winner" ||
    doc.status === "rejected"
      ? doc.status
      : "new"
  ) as ResearchStatus;
  const researchedAt = new Date(doc.researchedAt);
  const createdById = doc.createdBy ? String(doc.createdBy) : null;

  return {
    id: String(doc._id),
    kind,
    kindLabel: RESEARCH_KIND_LABEL[kind],
    name: doc.name,
    reach: doc.reach ?? null,
    activeDays: doc.activeDays ?? null,
    fbAdLink: (doc.fbAdLink ?? "").trim(),
    storeLink: (doc.storeLink ?? "").trim(),
    market: (doc.market ?? "").trim(),
    researchedAtKey: formatDateInput(researchedAt),
    researchedAtLabel: researchedAt.toLocaleDateString("pt-PT", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }),
    gender,
    genderLabel: RESEARCH_GENDER_LABEL[gender],
    notes: (doc.notes ?? "").trim(),
    angle: (doc.angle ?? "").trim(),
    status,
    statusLabel: doc.sheet?.status || RESEARCH_STATUS_LABEL[status],
    createdByName: createdById ? creatorNames.get(createdById) ?? null : null,
    sheetRef: doc.sheetRef ?? null,
    countries: marketCountries((doc.market ?? "").toUpperCase()),
    niches: nicheCategories(doc.sheet?.niche ?? null),
    kpi: kpiLabel(doc.sheet?.kpiState ?? ""),
    active: doc.sheet?.stillActive ?? null,
    updatedAtIso: doc.updatedAt
      ? new Date(doc.updatedAt).toISOString()
      : researchedAt.toISOString(),
  };
}

export async function listResearchItems(
  user: Pick<CurrentUser, "workspaceId">,
): Promise<ResearchItemView[]> {
  await connectToDatabase();
  const wsId = new mongoose.Types.ObjectId(user.workspaceId);
  const rows = await ResearchItem.find({ workspaceId: wsId, deletedAt: null })
    .sort({ researchedAt: -1, createdAt: -1 })
    .limit(5000)
    .lean();

  const creatorIds = [
    ...new Set(
      rows
        .map((r) => (r.createdBy ? String(r.createdBy) : null))
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const creators =
    creatorIds.length > 0
      ? await User.find({ _id: { $in: creatorIds } })
          .select("name email")
          .lean()
      : [];
  const creatorNames = new Map(
    creators.map((u) => [
      String(u._id),
      (u.name?.trim() || u.email?.trim() || "Membro") as string,
    ]),
  );

  // No mesmo dia, as criadas à mão primeiro: as da folha chegam às dezenas
  return rows
    .map((r) => toView(r, creatorNames))
    .sort(
      (a, b) =>
        b.researchedAtKey.localeCompare(a.researchedAtKey) || Number(a.sheetRef !== null) - Number(b.sheetRef !== null),
    );
}

export function resolveResearchDate(dateKey?: string | null): Date {
  const parsed = dateKey?.trim() ? parseDateInput(dateKey.trim()) : null;
  return startOfDay(parsed ?? new Date());
}
