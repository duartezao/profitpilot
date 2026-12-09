import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clipSliceForKilledStore,
  isExplicitlyKilledStore,
  resolveStoreOperationStatus,
} from "../src/lib/operation-filters.ts";

describe("archived stores keep financial history", () => {
  const ytd = {
    start: new Date("2026-01-01T00:00:00.000Z"),
    end: new Date("2026-12-09T23:59:59.999Z"),
  };

  it("archived without explicit killed is not clipped", () => {
    const store = { status: "archived", operationStatus: null };
    assert.equal(isExplicitlyKilledStore(store), false);
    assert.equal(resolveStoreOperationStatus(store), "killed"); // UI operação
    const clipped = clipSliceForKilledStore(store, ytd);
    assert.ok(clipped);
    assert.equal(clipped.start.toISOString(), ytd.start.toISOString());
    assert.equal(clipped.end.toISOString(), ytd.end.toISOString());
  });

  it("explicit killed still clips to kill day", () => {
    const store = {
      status: "paused",
      operationStatus: "killed",
      operationKilledAt: new Date("2026-09-16T00:00:00.000Z"),
    };
    assert.equal(isExplicitlyKilledStore(store), true);
    const clipped = clipSliceForKilledStore(store, ytd);
    assert.ok(clipped);
    assert.ok(clipped.end.getTime() < ytd.end.getTime());
  });
});
