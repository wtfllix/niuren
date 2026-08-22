import type { PersonSummary } from "@/lib/types";

export function filterPeople<T extends PersonSummary>(people: T[], query: string): T[] {
  const normalized = query.trim().toLocaleLowerCase("zh-CN").slice(0, 50);
  if (!normalized) return people;

  return people.filter((person) =>
    [person.name, ...person.aliases, ...person.tags]
      .join(" ")
      .toLocaleLowerCase("zh-CN")
      .includes(normalized),
  );
}
