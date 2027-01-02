import { describe, expect, it } from "vitest";
import { KNOWN_NAMES, knownNames } from "../../src/client/known-names";
import { subcategoryExamples } from "../../src/worker/ai/category-guidance";

describe("小分類に添える代表の名前", () => {
  it("小分類の ID から、誰でも知っている名前を返す", () => {
    expect(knownNames("app.design", ["Paper", "Pen.dev"])).toEqual(["Figma", "Sketch"]);
  });

  it("その小分類にもう登録してある名前は返さない", () => {
    expect(knownNames("app.design", ["figma"])).toEqual(["Sketch"]);
    expect(knownNames("app.design", ["Figma", "Sketch"])).toEqual([]);
  });

  it("利用者が足した小分類には何も返さない", () => {
    expect(knownNames("0b6f8a52-5a0e-4a57-9d0b-3f0a4f3b2c11", [])).toEqual([]);
  });

  it("対応表の ID は、はじめからある小分類の ID だけである", () => {
    const unknown = Object.keys(KNOWN_NAMES).filter((id) => !Object.hasOwn(subcategoryExamples, id));
    expect(unknown).toEqual([]);
  });
});
