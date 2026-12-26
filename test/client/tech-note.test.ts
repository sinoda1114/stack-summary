import { describe, expect, it } from "vitest";
import { describeTech, type TechNote } from "../../src/client/techNote";

const RATTLE = {
  id: "rattle",
  title: "形式検証言語「Rattle」を公開",
  body: "形式検証言語「Rattle」を公開\n\n以前の言語と比較すると、\n\n・Bend：AIによる証明\n・AEL：設計制約の機械的な検証\nhttps://example.com/AEL",
  memoDate: "2026-12-18",
  relation: "comparison",
} as const;

describe("技術の説明の選び方", () => {
  it("比較として出るメモからは、その技術の行を取り、メモの主題の紹介は出さない", () => {
    expect(describeTech(note({ memos: [RATTLE] }))?.text).toBe("AEL：設計制約の機械的な検証");
    expect(describeTech(note({ name: "Vera", memos: [RATTLE] }))).toBeNull();
  });

  it("理由、主題のメモ、比較のメモの順に選ぶ", () => {
    const own = { ...RATTLE, id: "ael", body: "AEL の紹介", memoDate: "2026-01-01", relation: "subject" as const };
    expect(describeTech(note({ memos: [RATTLE, own] }))?.text).toBe("AEL の紹介");
    expect(describeTech(note({ reason: "軽いから", memos: [RATTLE, own] }))).toEqual({ text: "軽いから", memo: null });
  });

  it("名前から始まらない行は、別の技術の紹介でありうるので使わない", () => {
    const passing = { ...RATTLE, id: "passing", body: "Rattle を公開。AEL から着想を得た" };
    expect(describeTech(note({ memos: [passing] }))).toBeNull();
    expect(describeTech(note({ memos: [passing, RATTLE] }))?.text).toBe("AEL：設計制約の機械的な検証");
  });

  it("長い名前の一部には当てない", () => {
    const memo = { ...RATTLE, body: "・React Native：モバイル向け\n・React-Router：画面の移動\n・React：部品で組む UI" };
    expect(describeTech(note({ name: "React", memos: [memo] }))?.text).toBe("React：部品で組む UI");
  });

  it("別名でも探す。名前だけの見出しなら続く文をつなぎ、次の箇条書きはつながない", () => {
    const heading = { ...RATTLE, body: "C++\n\n速い言語" };
    expect(describeTech(note({ name: "CPP", aliases: [{ label: "C++" }], memos: [heading] }))?.text).toBe("C++ 速い言語");
    expect(describeTech(note({ memos: [{ ...RATTLE, body: "・AEL\n・Bend：AIによる証明" }] }))).toBeNull();
  });

  it("大文字と小文字が違っても探し、同じ行の URL は消して説明を残す", () => {
    const react = { ...RATTLE, body: "・react：部品で組む UI https://react.dev" };
    expect(describeTech(note({ name: "React", memos: [react] }))?.text).toBe("react：部品で組む UI");
    const linked = { ...RATTLE, body: "[React](https://react.dev)：部品で組む UI" };
    expect(describeTech(note({ name: "React", memos: [linked] }))?.text).toBe("React：部品で組む UI");
    const both = { ...RATTLE, body: "go to the docs\n・Go：速い言語" };
    expect(describeTech(note({ name: "Go", memos: [both] }))?.text).toBe("Go：速い言語");
  });
});

function note(fields: Partial<TechNote>): TechNote {
  return { name: "AEL", aliases: [], reason: null, memos: [], ...fields };
}
