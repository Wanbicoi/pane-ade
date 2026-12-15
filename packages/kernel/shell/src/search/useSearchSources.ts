import type { PickRequest, SearchProvider, SearchResult } from "@pane-ade/sdk/client";
import { useEffect, useRef, useState } from "react";
import type { SearchFetchStatus } from "./status.ts";

const DEFAULT_DEBOUNCE = 120;

interface SearchPlan {
  filter: string;
  needle: string;
  mixed: boolean;
  providers: readonly SearchProvider[];
}

export function searchPrefixes(providers: readonly SearchProvider[]): string[] {
  return [
    "",
    ...providers.flatMap((provider) => (provider.prefix === undefined ? [] : [provider.prefix])),
  ];
}

// @unit client.search-plan-sources Map the query, a pending pick and the provider scope to the providers that run
// One ladder: a provider scope wins, then a pending pick, then a query prefix a
// provider declared, then the unprefixed search. The needle is the query without
// the prefix the filter consumed.
export function planSearch(
  query: string,
  picking: PickRequest | null,
  scoped: string | null,
  providers: readonly SearchProvider[],
): SearchPlan {
  const only = (kind: string, needle: string): SearchPlan => ({
    filter: kind,
    needle,
    mixed: false,
    providers: providers.filter((provider) => provider.kind === kind),
  });
  if (scoped !== null) return only(scoped, query);
  if (picking) return only(picking.kind, query);
  const prefixed = providers.find(
    (provider) => provider.prefix !== undefined && query.startsWith(provider.prefix),
  );
  if (prefixed) return only(prefixed.kind, query.slice(1).trimStart());
  return {
    filter: "mixed",
    needle: query,
    mixed: true,
    providers: providers.filter((provider) => provider.mixed !== false),
  };
}

// @unit client.search-prefix-for-filter Find the query prefix that selects a filter
export function prefixForFilter(filter: string, providers: readonly SearchProvider[]): string {
  return providers.find((provider) => provider.kind === filter)?.prefix ?? "";
}

interface SearchSources {
  fetched: SearchResult[];
  partial: boolean;
  status: SearchFetchStatus;
  /** The `answerKey` of the plan the last settled request answered; "" before any. */
  answered: string;
}

export function answerKey(plan: Pick<SearchPlan, "filter" | "needle">): string {
  return `${plan.filter}\u0000${plan.needle}`;
}

// @unit client.search-sources Fetch the rows of the providers that need a request
// A request starts after the longest debounce among the planned providers, only
// for a non-empty query (or a provider that asked for `fetchEmpty`), and cleanup aborts a stale response so it never lands.
export function useSearchSources(
  plan: SearchPlan,
  workspaceId: string | null,
  {
    options,
    showHidden,
    within,
    limit,
  }: {
    options: PickRequest["options"];
    showHidden: boolean;
    within: readonly string[] | null;
    limit: number;
  },
): SearchSources {
  const [fetched, setFetched] = useState<SearchResult[]>([]);
  const [partial, setPartial] = useState(false);
  const [status, setStatus] = useState<SearchFetchStatus>("idle");
  const [answered, setAnswered] = useState("");
  const { filter, needle } = plan;
  // NOTE: The providers are fixed for a filter, so the effect reads them through a ref
  // and a new plan object each render does not restart the request.
  const providers = useRef(plan.providers);
  providers.current = plan.providers;

  useEffect(() => {
    const fetching = providers.current.filter(
      (provider) => provider.fetch !== undefined && (needle.length > 0 || provider.fetchEmpty),
    );
    if (fetching.length === 0) {
      setFetched([]);
      setPartial(false);
      setStatus("idle");
      return;
    }
    setStatus("loading");
    const controller = new AbortController();
    const debounce = Math.max(...fetching.map((provider) => provider.debounce ?? DEFAULT_DEBOUNCE));
    const timeout = setTimeout(() => {
      Promise.all(
        fetching.map(async (provider) => {
          const answer = await provider.fetch?.({
            query: needle,
            workspaceId,
            limit,
            options,
            showHidden,
            ...(within ? { within } : {}),
            signal: controller.signal,
          });
          return {
            partial: answer?.partial === true,
            rows: (answer?.results ?? []).map((row) => ({ ...row, kind: provider.kind })),
          };
        }),
      )
        .then((answers) => {
          if (controller.signal.aborted) return;
          setFetched(answers.flatMap((answer) => answer.rows));
          setPartial(answers.some((answer) => answer.partial));
          setAnswered(answerKey({ filter, needle }));
          setStatus("ready");
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setFetched([]);
          setPartial(false);
          setStatus("error");
        });
    }, debounce);
    return () => {
      controller.abort();
      clearTimeout(timeout);
    };
  }, [workspaceId, needle, filter, options, showHidden, within, limit]);

  return { fetched, partial, status, answered };
}
