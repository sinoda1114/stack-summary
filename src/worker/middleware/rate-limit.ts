import type { MiddlewareHandler } from "hono";
import { fail } from "../http";

type RateLimiterName = "INQUIRY_LIMIT" | "IMPORT_LIMIT";

export const RATE_LIMITED_MESSAGE =
  "短い時間に続けて使いすぎました。1 分ほど待ってから、もう一度試してください";

// AI を呼ぶ入口だけに付ける。画面の不具合などで呼び続けても、費用が膨らむ前に止める。
// 利用者は本人だけなので、鍵は分けない。上限は wrangler.jsonc の ratelimits にある。
export function rateLimit(name: RateLimiterName): MiddlewareHandler<{ Bindings: Env }> {
  return async (c, next) => {
    const { success } = await c.env[name].limit({ key: "owner" });
    if (!success) {
      return c.json(fail("rate_limited", RATE_LIMITED_MESSAGE), 429);
    }
    await next();
    return undefined;
  };
}
