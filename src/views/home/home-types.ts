import type { Meta } from "@/lib/cinemeta";

export type HomeRow = {
  key: string;
  type: "movie" | "series";
  name: string;
  /** Name of the addon whose catalog this row is. Rows Harbor builds itself have none. */
  addonName?: string;
  metas: Meta[];
  page: number;
  hasMore: boolean;
  noDedup?: boolean;
  fetcher?: (page: number) => Promise<Meta[]>;
  sourceRow?: import("@/lib/custom-sources").SourceRow;
  libraryGroups?: import("@/lib/library-groups").LibraryGroup[];
};

export type RowSpec = {
  key: string;
  type: "movie" | "series";
  name: string;
  noDedup?: boolean;
  fetcher: (page: number) => Promise<Meta[]>;
};
