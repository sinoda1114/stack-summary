import { describe, expect, it } from "vitest";
import { shortenAfterTitle } from "../../src/client/format";

describe("shortenAfterTitle", () => {
  it("本文が題名で始まるときだけ、題名の続きから返す", () => {
    expect(shortenAfterTitle("Hono を試す", "Hono を試す\n\nWorkers で動かした")).toBe("Workers で動かした");
    expect(shortenAfterTitle("Workersにも", "Workersにも、ついに来た")).toBe("ついに来た");
    expect(shortenAfterTitle("Go", "Google Cloud で Go を動かした")).toBe("Google Cloud で Go を動かした");
    expect(shortenAfterTitle("Hono", "速いらしい")).toBe("速いらしい");
  });
});
