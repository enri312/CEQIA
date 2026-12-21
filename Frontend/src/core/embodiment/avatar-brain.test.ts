import { describe, expect, it } from "vitest";
import { validateAvatarPresentation } from "./avatar-brain";

describe("verified avatar presentation", () => {
  it("accepts the matching response plan", () => {
    const plan = { responseId: "current", look: "duda", source: "uncertainty" } as const;
    expect(validateAvatarPresentation(plan, "current")).toEqual(plan);
  });
  it("rejects a stale response plan", () => {
    expect(validateAvatarPresentation({ responseId: "previous", look: "alegria", source: "responseCue" }, "current"))
      .toEqual({ responseId: "current", look: "neutral", source: "neutral" });
  });
});
