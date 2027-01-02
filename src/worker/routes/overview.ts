import type { Hono } from "hono";
import { loadOverview, type OverviewFilter } from "../db/overview";
import { statusExists } from "../db/statuses";
import { listTechTags } from "../db/tags";
import { fail, ok } from "../http";

export function registerOverviewRoutes(app: Hono<{ Bindings: Env }>): void {
  app.get("/api/overview", async (c) => {
    const filter = readFilter(c.req.query("status"), c.req.query("tag"), c.req.query("q"));
    if (filter.status !== null && !(await statusExists(c.env.DB, filter.status))) {
      return c.json(fail("invalid", "状態の指定が不正です"), 400);
    }
    return c.json(ok(await loadOverview(c.env.DB, filter)));
  });

  app.get("/api/tags", async (c) => {
    return c.json(ok((await listTechTags(c.env.DB)).map(({ name }) => ({ name }))));
  });
}

function readFilter(
  status: string | undefined,
  tag: string | undefined,
  q: string | undefined,
): OverviewFilter {
  return { status: blankToNull(status), tag: blankToNull(tag), q: blankToNull(q) };
}

function blankToNull(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed.length === 0 ? null : trimmed;
}
