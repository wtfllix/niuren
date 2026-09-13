// Stable IDs are stored as account preferences; unlocks are derived from cumulative check-ins.
export const RESIDENT_STATUSES = [
  { id: "newborn_calf", label: "初生牛犊", unlockDays: 0 },
  { id: "little_calf", label: "小牛崽", unlockDays: 7 },
  { id: "resident_calf", label: "常住牛崽", unlockDays: 30 },
  { id: "cowshed_expert", label: "牛棚达人", unlockDays: 100 },
  { id: "cowshed_old_friend", label: "牛棚老友", unlockDays: 365 },
] as const;

export type ResidentStatus = (typeof RESIDENT_STATUSES)[number];
export type ResidentStatusId = ResidentStatus["id"];

export function getUnlockedResidentStatuses(totalDays: number): ResidentStatus[] {
  return RESIDENT_STATUSES.filter((status) => totalDays >= status.unlockDays);
}

export function getHighestUnlockedResidentStatus(totalDays: number): ResidentStatus {
  return getUnlockedResidentStatuses(totalDays).at(-1) ?? RESIDENT_STATUSES[0];
}

export function isResidentStatusUnlocked(statusId: string, totalDays: number): statusId is ResidentStatusId {
  return RESIDENT_STATUSES.some((status) => status.id === statusId && totalDays >= status.unlockDays);
}

export function resolveDisplayedResidentStatus({ totalDays, selectedStatusId }: { totalDays: number; selectedStatusId: string | null }): ResidentStatus {
  return selectedStatusId && isResidentStatusUnlocked(selectedStatusId, totalDays)
    ? RESIDENT_STATUSES.find((status) => status.id === selectedStatusId)!
    : getHighestUnlockedResidentStatus(totalDays);
}

export function getNextResidentStatus(totalDays: number): (ResidentStatus & { remainingDays: number }) | null {
  const next = RESIDENT_STATUSES.find((status) => totalDays < status.unlockDays);
  return next ? { ...next, remainingDays: Math.max(next.unlockDays - totalDays, 0) } : null;
}

export function buildResidentStatusState(totalDays: number, selectedStatusId: string | null) {
  const selectedIsValid = selectedStatusId !== null && isResidentStatusUnlocked(selectedStatusId, totalDays);
  return {
    selectedId: selectedIsValid ? selectedStatusId : null,
    display: resolveDisplayedResidentStatus({ totalDays, selectedStatusId }),
    unlocked: getUnlockedResidentStatuses(totalDays),
    all: RESIDENT_STATUSES.map((status) => ({ ...status, unlocked: totalDays >= status.unlockDays, remainingDays: Math.max(status.unlockDays - totalDays, 0) })),
    next: getNextResidentStatus(totalDays),
    auto: !selectedIsValid,
    totalCheckinDays: totalDays,
  };
}

export type ResidentStatusState = ReturnType<typeof buildResidentStatusState>;
