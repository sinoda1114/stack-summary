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

  it("文の途中で触れるだけの行より、名前から始まる行を選ぶ。別の単語の一部には当てない", () => {
    const passing = { ...RATTLE, id: "passing", body: "MICHAELやAELなどが話題" };
    expect(describeTech(note({ memos: [passing, RATTLE] }))?.text).toBe("AEL：設計制約の機械的な検証");
    expect(describeTech(note({ memos: [{ ...passing, body: "MICHAELの話" }] }))).toBeNull();
  });

  it("別名でも探し、名前だけの見出しなら次の行も続ける。記号を含む名前も探せる", () => {
    const heading = { ...RATTLE, body: "C++\n\n速い言語" };
    expect(describeTech(note({ name: "CPP", aliases: [{ label: "C++" }], memos: [heading] }))?.text).toBe("C++ 速い言語");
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
