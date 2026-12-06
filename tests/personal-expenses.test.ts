import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  PERSONAL_EXPENSE_SHARED_LABEL,
  buildPersonalExpenseOverview,
  resolvePersonalMonthRange,
  resolvePersonalWeekRange,
  shiftPersonalMonth,
  sumProfitForRange,
  type PersonalExpenseRow,
} from "../src/lib/personal-expenses-overview.ts";

function row(
  partial: Partial<PersonalExpenseRow> &
    Pick<PersonalExpenseRow, "dateKey" | "amountBase">,
): PersonalExpenseRow {
  const isShared = partial.isShared ?? partial.userId === null;
  return {
    id: partial.id ?? "1",
    userId: isShared ? null : (partial.userId ?? "a"),
    isShared,
    userName: isShared
      ? PERSONAL_EXPENSE_SHARED_LABEL
      : (partial.userName ?? "Ana"),
    createdBy: partial.createdBy ?? "a",
    description: partial.description ?? "x",
    amount: partial.amount ?? partial.amountBase,
    amountFmt: "€0",
    amountBaseFmt: "€0",
    currency: "EUR",
    ...partial,
  };
}

describe("resolvePersonalMonthRange / week", () => {
  it("mês civil completo", () => {
    const r = resolvePersonalMonthRange("2026-11");
    assert.equal(r.startKey, "2026-11-01");
    assert.equal(r.endKey, "2026-11-30");
  });

  it("semana seg–dom", () => {
    // 2026-11-18 = quarta
    const r = resolvePersonalWeekRange("2026-11-18");
    assert.equal(r.startKey, "2026-11-16");
    assert.equal(r.endKey, "2026-11-22");
  });

  it("shift mês", () => {
    assert.equal(shiftPersonalMonth("2026-01", -1), "2025-12");
    assert.equal(shiftPersonalMonth("2025-12", 1), "2026-01");
  });
});

describe("buildPersonalExpenseOverview", () => {
  const period = {
    label: "Este mês",
    startKey: "2026-11-01",
    endKey: "2026-11-30",
  };

  it("soma por pessoa, % lucro e comparação", () => {
    const rows = [
      row({
        userId: "a",
        userName: "Ana",
        dateKey: "2026-11-05",
        amountBase: 100,
      }),
      row({
        userId: "a",
        userName: "Ana",
        dateKey: "2026-11-10",
        amountBase: 50,
      }),
      row({
        userId: "b",
        userName: "Bruno",
        dateKey: "2026-11-12",
        amountBase: 250,
      }),
      row({
        userId: "b",
        userName: "Bruno",
        dateKey: "2026-10-31",
        amountBase: 999,
      }),
    ];
    const overview = buildPersonalExpenseOverview(
      rows,
      period,
      1000,
      "EUR",
      [
        { userId: "a", userName: "Ana" },
        { userId: "b", userName: "Bruno" },
      ],
    );
    assert.equal(overview.totalBase, 400);
    assert.equal(overview.pctOfProfit, 40);
    assert.equal(overview.byPerson.length, 2);
    assert.equal(overview.byPerson[0]!.userName, "Bruno");
    assert.equal(overview.byPerson[0]!.totalBase, 250);
    assert.equal(overview.byPerson[0]!.shareOfPersonal, 62.5);
    assert.equal(overview.byPerson[0]!.barPct, 100);
    assert.equal(overview.averagePerPerson, 200);
    assert.equal(overview.shared.totalBase, 0);
    assert.equal(overview.shared.entryCount, 0);
    assert.equal(overview.shared.barPct, 0);
  });

  it("separa despesas dos 2 na barra própria sem distorcer vs média", () => {
    const rows = [
      row({
        userId: "a",
        userName: "Ana",
        dateKey: "2026-11-05",
        amountBase: 100,
      }),
      row({
        userId: "b",
        userName: "Bruno",
        dateKey: "2026-11-12",
        amountBase: 200,
      }),
      row({
        id: "shared-1",
        userId: null,
        isShared: true,
        dateKey: "2026-11-15",
        amountBase: 300,
      }),
      row({
        id: "shared-out",
        userId: null,
        isShared: true,
        dateKey: "2026-10-20",
        amountBase: 500,
      }),
    ];
    const overview = buildPersonalExpenseOverview(
      rows,
      period,
      1000,
      "EUR",
      [
        { userId: "a", userName: "Ana" },
        { userId: "b", userName: "Bruno" },
      ],
    );
    assert.equal(overview.totalBase, 600);
    assert.equal(overview.pctOfProfit, 60);
    assert.equal(overview.personCount, 2);
    assert.equal(overview.averagePerPerson, 300);

    // Barra própria dos 2
    assert.equal(overview.shared.totalBase, 300);
    assert.equal(overview.shared.entryCount, 1);
    assert.equal(overview.shared.shareOfPersonal, 50);
    assert.equal(overview.shared.pctOfProfit, 30);
    assert.equal(overview.shared.perPersonBase, 150);
    assert.equal(overview.shared.barPct, 100);

    // Barras individuais na mesma escala e vsAverage sem distorção
    assert.equal(overview.byPerson.length, 2);
    const bruno = overview.byPerson[0]!;
    const ana = overview.byPerson[1]!;
    assert.equal(bruno.userName, "Bruno");
    assert.equal(bruno.vsAverage, 50);
    assert.equal(Math.round(bruno.barPct * 10) / 10, 66.7);
    assert.equal(ana.userName, "Ana");
    assert.equal(ana.vsAverage, -50);
    assert.equal(Math.round(ana.barPct * 10) / 10, 33.3);
  });

  it("funciona quando só existem despesas partilhadas", () => {
    const rows = [
      row({
        userId: null,
        isShared: true,
        dateKey: "2026-11-08",
        amountBase: 120,
      }),
    ];
    const overview = buildPersonalExpenseOverview(
      rows,
      period,
      600,
      "EUR",
      [
        { userId: "a", userName: "Ana" },
        { userId: "b", userName: "Bruno" },
      ],
    );
    assert.equal(overview.totalBase, 120);
    assert.equal(overview.averagePerPerson, 60);
    assert.equal(overview.shared.totalBase, 120);
    assert.equal(overview.shared.shareOfPersonal, 100);
    assert.equal(overview.shared.barPct, 100);
    assert.equal(overview.byPerson[0]!.vsAverage, 0);
    assert.equal(overview.byPerson[1]!.vsAverage, 0);
  });

  it("% null quando lucro ≤ 0", () => {
    const rows = [
      row({
        userId: "a",
        userName: "Ana",
        dateKey: "2026-11-05",
        amountBase: 100,
      }),
    ];
    const overview = buildPersonalExpenseOverview(rows, period, 0, "EUR");
    assert.equal(overview.pctOfProfit, null);
    assert.equal(overview.pctOfProfitFmt, "—");
  });
});

describe("sumProfitForRange", () => {
  it("soma dias do intervalo", () => {
    const profit = {
      "2026-11-01": 10,
      "2026-11-02": 20,
      "2026-11-15": 5,
    };
    assert.equal(
      sumProfitForRange(profit, {
        label: "x",
        startKey: "2026-11-01",
        endKey: "2026-11-02",
      }),
      30,
    );
  });
});
