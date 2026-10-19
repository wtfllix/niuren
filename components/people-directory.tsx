"use client";

import { useEffect, useMemo, useState } from "react";
import { PersonCard } from "@/components/person-card";
import { AnimalButton } from "@/components/ui/animal-button";
import { AnimalInput } from "@/components/ui/animal-input";
import { SearchIcon } from "@/components/icons";
import type { PersonSummary } from "@/lib/types";
import { filterPeople } from "@/lib/search";
import { copy } from "@/lib/copy";

export function PeopleDirectory({ people }: { people: PersonSummary[] }) {
  const [query, setQuery] = useState("");
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setQuery(new URL(window.location.href).searchParams.get("q")?.slice(0, 50) ?? "");
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  const results = useMemo(() => filterPeople(people, query), [people, query]);

  function updateQuery(value: string) {
    setQuery(value);
    const url = new URL(window.location.href);
    if (value.trim()) url.searchParams.set("q", value.trim().slice(0, 50));
    else url.searchParams.delete("q");
    window.history.replaceState({}, "", `${url.pathname}${url.search}`);
  }

  return (
    <div className="animal-ui-scope people-pilot">
      <div className="directory-search people-search-bar">
        <label htmlFor="directory-search" className="sr-only">{copy.accessibility.directorySearchLabel}</label>
        <AnimalInput
          id="directory-search"
          type="search"
          value={query}
          maxLength={50}
          size="large"
          prefix={<SearchIcon />}
          allowClear
          clearAriaLabel="清除搜索"
          className="people-search-input"
          onChange={(event) => updateQuery(event.target.value)}
          onClear={() => updateQuery("")}
          placeholder={copy.people.searchPlaceholder}
          autoComplete="off"
        />
        <span className="people-search-count" aria-live="polite">{results.length} {copy.people.resultSuffix}</span>
      </div>
      {results.length ? (
        <div className="people-grid">
          {results.map((person) => <PersonCard key={person.id} person={person} />)}
        </div>
      ) : (
        <div className="empty-state compact">
          <span>{copy.people.emptyBadge}</span><h2>{copy.people.emptyTitle}</h2>
          <AnimalButton type="default" htmlType="button" className="people-clear-button" onClick={() => updateQuery("")}>{copy.people.clearSearch}</AnimalButton>
        </div>
      )}
    </div>
  );
}
