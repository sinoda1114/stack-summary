import { describe, expect, it } from "vitest";
import {
  InvalidModelOutput,
  type StructuredGenerator,
} from "../../src/worker/ai/model-output";
import {
  SPLIT_CHUNK_CHARS,
  splitNextMemos,
  type SplitPart,
} from "../../src/worker/ai/split-memos";

type Range = { title: string; from: number; to: number };

describe("メモの分割", () => {
  it("行番号を渡し、本文は原文からそのまま切り出す", async () => {
    const text =
      "Hono がよい\nhttps://hono.dev\n\nお知らせです\n\nCloudflare Workers を見た。採用する。";
    const { generator, contents } = scripted([
      answer([{ title: "Hono", from: 1, to: 2 }, { title: "Workers", from: 4, to: 4 }], 1),
    ]);
    await expect(split(generator, text)).resolves.toEqual({
      memos: [
        { title: "Hono", body: "Hono がよい\nhttps://hono.dev", memoDate: null },
        { title: "Workers", body: "Cloudflare Workers を見た。採用する。", memoDate: null },
      ],
      skippedCount: 1,
      next: null,
    });
    expect(contents).toEqual([
      "1: Hono がよい\n2: https://hono.dev\n3: お知らせです\n4: Cloudflare Workers を見た。採用する。",
    ]);
  });

  it("1 行に 2 つの話題があれば、その行を 1 件にまとめる", async () => {
    const { generator } = scripted([
      answer([{ title: "Hono", from: 1, to: 1 }, { title: "D1", from: 1, to: 1 }]),
    ]);
    const part = await split(generator, "Hono を採用。 D1 も採用。");
    expect(part.memos).toEqual([
      { title: "Hono", body: "Hono を採用。 D1 も採用。", memoDate: null },
    ]);
  });

  it("モデルが数えずに抜かした行も、除いた件数に入れる", async () => {
    const { generator } = scripted([answer([{ title: "四", from: 4, to: 4 }])]);
    const part = await split(generator, "一\n二\n三\n四");
    expect(part.skippedCount).toBe(1);
  });

  it("残りが区切り線だけなら、モデルを呼ばずに終える", async () => {
    const { generator, contents } = scripted([]);
    await expect(split(generator, "Hono\n---\n", 5)).resolves.toEqual({
      memos: [],
      skippedCount: 0,
      next: null,
    });
    expect(contents).toEqual([]);
  });

  it("コードの閉じ括弧だけの行も本文に残す", async () => {
    const { generator } = scripted([answer([{ title: "設定", from: 1, to: 2 }])]);
    const text = "const config = {\n  enabled: true\n};";
    const part = await split(generator, text);
    expect(part.memos[0]?.body).toBe(text);
  });

  it("区切りの端に残った見出しは、次の回で続きと一緒に読む", async () => {
    const line = "あ".repeat(249);
    const text = `${`${line}\n`.repeat(7)}■ Hono を採用\n${line}`;
    const { generator, contents } = scripted([
      answer([{ title: "前", from: 1, to: 7 }], 1),
      answer([{ title: "Hono", from: 1, to: 2 }]),
    ]);
    const first = await split(generator, text);
    expect(contents[0]).toContain("8: ■ Hono を採用");
    expect(first.skippedCount).toBe(0);
    const second = await split(generator, text, first.next ?? 0);
    expect(second.memos[0]?.body).toBe(`■ Hono を採用\n${line}`);
  });

  it("雑談だけの区切りでも、最後の行は次の回で読み直す", async () => {
    const line = "あ".repeat(249);
    const text = `${`${line}\n`.repeat(7)}試した設定\n${line}`;
    const { generator, contents } = scripted([
      answer([], 1),
      answer([{ title: "設定", from: 1, to: 2 }]),
    ]);
    const first = await split(generator, text);
    expect(first.skippedCount).toBe(1);
    await split(generator, text, first.next ?? 0);
    expect(contents[1]).toBe(`1: 試した設定\n2: ${line}`);
  });

  it("300 字を超える URL の最後の = を落とさない", async () => {
    const url = `https://example.com/?q=${"a".repeat(277)}=`;
    const { generator } = scripted([answer([{ title: "url", from: 1, to: 1 }])]);
    const part = await split(generator, url);
    expect(part.memos[0]?.body).toBe(url);
  });

  it("長い行を、URL や絵文字の途中で切らない", async () => {
    const { generator, contents } = scripted([
      answer([], 1),
      answer([], 1),
    ]);
    const url = "https://example.com/a?id=1234567890";
    await split(generator, `採用する。${"あ".repeat(270)} ${url} ${"い".repeat(100)}`);
    expect(contents[0]).toContain(url);
    await split(generator, `x${"😀".repeat(400)}`);
    expect(contents[1]).not.toMatch(/\p{Surrogate}/u);
  });

  it("題が空なら本文の 1 行目を題にする", async () => {
    const { generator } = scripted([answer([{ title: " ", from: 1, to: 2 }])]);
    const part = await split(generator, "D1 を試した\n速かった");
    expect(part.memos[0]?.title).toBe("D1 を試した");
  });

  it.each([
    ["範囲が原文を超える", [{ title: "a", from: 1, to: 3 }]],
    ["順が逆の", [{ title: "a", from: 2, to: 2 }, { title: "b", from: 1, to: 1 }]],
    ["メモも除いた件数も 0 件の", []],
    ["終わりが始まりより前", [{ title: "a", from: 2, to: 1 }]],
  ])("%s 出力は不正として 1 回だけ再試行する", async (_name, ranges) => {
    const { generator, contents } = scripted([answer(ranges), answer(ranges)]);
    await expect(split(generator, "一行目\n二行目")).rejects.toBeInstanceOf(
      InvalidModelOutput,
    );
    expect(contents).toHaveLength(2);
  });

  it("区切りの端にかかるメモは、次の回で先頭から読み直す", async () => {
    const line = "あ".repeat(250);
    const text = Array.from({ length: 9 }, () => line).join("\n");
    const { generator, contents } = scripted([
      answer([{ title: "前", from: 1, to: 5 }, { title: "途中", from: 6, to: 7 }]),
      answer([{ title: "全体", from: 1, to: 4 }]),
    ]);
    const first = await split(generator, text);
    expect(contents[0]?.split("\n")).toHaveLength(7);
    expect(first.memos.map((memo) => memo.title)).toEqual(["前"]);
    expect(first.next).toBe(251 * 5);
    const second = await split(generator, text, first.next ?? 0);
    expect(second.memos.map((memo) => memo.body)).toEqual([
      Array.from({ length: 4 }, () => line).join("\n"),
    ]);
    expect(second.next).toBeNull();
  });

  it.each([
    ["改行のある原文", `${"メモの行です。".repeat(10)}\n`.repeat(700)],
    ["改行の無い原文", "メモの文です。".repeat(7000)],
    ["文の終わりも無い原文", "あ".repeat(49000)],
  ])("%s を最後まで進み、本文を欠かさない", async (_name, raw) => {
    const text = raw.trim();
    const generator: StructuredGenerator = {
      async generate(request) {
        expect(request.contents.length).toBeLessThan(SPLIT_CHUNK_CHARS * 1.5);
        const count = request.contents.split("\n").length;
        return answer([{ title: "題", from: 1, to: count }]);
      },
    };
    let body = "";
    let start: number | null = 0;
    while (start !== null) {
      const part: SplitPart = await split(generator, text, start);
      body += part.memos.map((memo) => memo.body).join("");
      expect(part.next === null || part.next > start).toBe(true);
      start = part.next;
    }
    expect(body.replaceAll("\n", "")).toBe(text.replaceAll("\n", ""));
  });
});

function split(
  generator: StructuredGenerator,
  text: string,
  start = 0,
): Promise<SplitPart> {
  return splitNextMemos(generator, { model: "test-model", text, start });
}

function answer(ranges: readonly Range[], skippedCount = 0): string {
  return JSON.stringify({
    memos: ranges.map((range) => ({ ...range, memoDate: null })),
    skippedCount,
  });
}

function scripted(responses: readonly string[]): {
  generator: StructuredGenerator;
  contents: string[];
} {
  const contents: string[] = [];
  return {
    contents,
    generator: {
      async generate(request) {
        contents.push(request.contents);
        const response = responses[contents.length - 1];
        if (response === undefined) {
          throw new InvalidModelOutput("モックの応答が足りません");
        }
        return response;
      },
    },
  };
}
