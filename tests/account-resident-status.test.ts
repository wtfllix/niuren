import { describe, expect, it } from "vitest";
import {
  RESIDENT_STATUSES,
  buildResidentStatusState,
  getHighestUnlockedResidentStatus,
  getNextResidentStatus,
  getUnlockedResidentStatuses,
  isResidentStatusUnlocked,
  resolveDisplayedResidentStatus,
} from "@/lib/account-resident-status";

describe("resident status unlocked by cumulative check-ins", () => {
  it("keeps five stable, ordered IDs", () => {
    expect(RESIDENT_STATUSES.map(({ id, unlockDays }) => [id, unlockDays])).toEqual([
      ["newborn_calf", 0], ["little_calf", 7], ["resident_calf", 30],
      ["cowshed_expert", 100], ["cowshed_old_friend", 365],
    ]);
  });

  it.each([
    [0, "newborn_calf", "little_calf", 7],
    [6, "newborn_calf", "little_calf", 1],
    [7, "little_calf", "resident_calf", 23],
    [29, "little_calf", "resident_calf", 1],
    [30, "resident_calf", "cowshed_expert", 70],
    [99, "resident_calf", "cowshed_expert", 1],
    [100, "cowshed_expert", "cowshed_old_friend", 265],
    [364, "cowshed_expert", "cowshed_old_friend", 1],
    [365, "cowshed_old_friend", null, null],
    [600, "cowshed_old_friend", null, null],
  ] as const)("resolves %i days to %s", (totalDays, highestId, nextId, remainingDays) => {
    expect(getHighestUnlockedResidentStatus(totalDays).id).toBe(highestId);
    expect(getNextResidentStatus(totalDays)?.id ?? null).toBe(nextId);
    expect(getNextResidentStatus(totalDays)?.remainingDays ?? null).toBe(remainingDays);
    expect(getUnlockedResidentStatuses(totalDays).at(-1)?.id).toBe(highestId);
    expect(buildResidentStatusState(totalDays, null).display.id).toBe(highestId);
  });

  it("keeps an explicit earlier selection and safely ignores invalid stored IDs", () => {
    expect(resolveDisplayedResidentStatus({ totalDays: 150, selectedStatusId: "little_calf" }).id).toBe("little_calf");
    expect(buildResidentStatusState(150, "little_calf")).toMatchObject({ selectedId: "little_calf", auto: false, display: { id: "little_calf" } });
    expect(buildResidentStatusState(150, null)).toMatchObject({ selectedId: null, auto: true, display: { id: "cowshed_expert" } });
    expect(buildResidentStatusState(150, "cowshed_old_friend")).toMatchObject({ selectedId: null, auto: true, display: { id: "cowshed_expert" } });
    expect(buildResidentStatusState(150, "unknown")).toMatchObject({ selectedId: null, auto: true, display: { id: "cowshed_expert" } });
    expect(isResidentStatusUnlocked("cowshed_old_friend", 150)).toBe(false);
    expect(isResidentStatusUnlocked("cowshed_old_friend", 365)).toBe(true);
  });
});
