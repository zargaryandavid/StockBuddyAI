import { api } from "@/lib/api";
import type { MixGroups } from "@/lib/portfolio-mix";

/** The Investment mix groups the person chose by hand, by symbol. */
export const loadMixGroups = () =>
  api<{ groups: MixGroups }>("/api/mix-groups").then((result) =>
    result?.groups && typeof result.groups === "object" ? result.groups : {},
  );

export const saveMixGroups = (groups: MixGroups) =>
  api<{ groups: MixGroups }>("/api/mix-groups", { method: "PUT", body: JSON.stringify({ groups }) }).then(
    (result) => result?.groups ?? groups,
  );
