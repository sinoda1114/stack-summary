import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { requestJson, type ApiResult } from "../api";
import {
  findSubcategory,
  insertAfter,
  withRenamed,
  withSubcategoryMoved,
  withTechMoved,
  type OverviewCategory,
  type OverviewTech,
} from "../shelf";
import type { ShelfDrop } from "./useShelfDrag";

type Request = () => Promise<ApiResult<unknown>>;

export type EditNotice = { text: string; failed: boolean; undo: Request | null };

type Edit = {
  text: string;
  request: Request;
  /** 保存した結果から、元に戻す要求を作る。 */
  undo: (data: unknown) => Request;
  /** 保存を待たずに画面へ出す形。無ければ、保存の後に読み込み直す。 */
  preview?: (categories: OverviewCategory[]) => OverviewCategory[];
};

/** 全体図の上での編集。操作の順に 1 つずつ保存し、最後の操作を元に戻せるようにする。 */
export function useShelfEditor(
  categories: OverviewCategory[] | null,
  setCategories: Dispatch<SetStateAction<OverviewCategory[] | null>>,
  reload: () => void,
) {
  const [notice, setNotice] = useState<EditNotice | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const edits = useRef(0);

  const dismiss = useCallback(() => setNotice(null), []);

  function enqueue(work: () => Promise<void>): void {
    edits.current += 1;
    queue.current = queue.current.then(work);
  }

  function run(edit: Edit): void {
    const { preview } = edit;
    // 前の操作だけを後から戻すと、この操作とぶつかる。
    setNotice(null);
    if (preview !== undefined) {
      setCategories((current) => (current === null ? null : preview(current)));
    }
    enqueue(async () => {
      const saved = await edit.request();
      if (saved.success) {
        setNotice({ text: edit.text, failed: false, undo: edit.undo(saved.data) });
      } else {
        setNotice({ text: `保存できませんでした。${saved.error.message}`, failed: true, undo: null });
      }
      if (!saved.success || preview === undefined) {
        reload();
      }
    });
  }

  function undo(): void {
    const request = notice?.undo;
    if (request === null || request === undefined) {
      return;
    }
    setNotice(null);
    enqueue(async () => {
      const restored = await request();
      setNotice(
        restored.success
          ? { text: "元に戻しました", failed: false, undo: null }
          : { text: `元に戻せませんでした。${restored.error.message}`, failed: true, undo: null },
      );
      reload();
    });
  }

  function moveTech(tech: OverviewTech, fromId: string | null, to: { id: string; name: string }): void {
    run({
      text: `${tech.name} を「${to.name}」へ移しました`,
      request: () => post(`/api/techs/${tech.id}/place`, { fromId, toId: to.id }),
      undo: restore,
    });
  }

  function drop(target: ShelfDrop): void {
    if (categories === null) {
      return;
    }
    if (target.kind === "subcategory") {
      placeSubcategory(target.id, target.categoryId, target.afterId);
      return;
    }
    const { techId, fromId, toId, afterId } = target;
    const to = findSubcategory(categories, toId)?.subcategory;
    const name = categories
      .flatMap((category) => [...category.subcategories.flatMap((item) => item.techs), ...(category.ungrouped ?? [])])
      .find((tech) => tech.id === techId)?.name;
    if (to === undefined || name === undefined) {
      return;
    }
    const ids = to.techs.map((tech) => tech.id);
    const order = insertAfter(ids, techId, afterId);
    if (fromId === toId && order.join() === ids.join()) {
      return;
    }
    const text =
      fromId !== toId
        ? `${name} を「${to.name}」へ移しました`
        : order[0] === techId
          ? `${name} を左端にしました`
          : `「${to.name}」の順番を変えました`;
    run({
      text,
      request: () => post(`/api/techs/${techId}/place`, { fromId, toId, order }),
      undo: restore,
      preview: (current) => withTechMoved(current, { techId, fromId, toId, order }),
    });
  }

  function placeSubcategory(id: string, categoryId: string, afterId: string | null): void {
    const found = findSubcategory(categories ?? [], id);
    const category = categories?.find((item) => item.id === categoryId);
    if (found === null || category === undefined) {
      return;
    }
    const ids = category.subcategories.map((item) => item.id);
    const order = insertAfter(ids, id, afterId);
    if (order.join() === ids.join()) {
      return;
    }
    run({
      text:
        found.category.id === categoryId
          ? `「${found.subcategory.name}」の順番を変えました`
          : `「${found.subcategory.name}」を ${category.name} へ移しました`,
      request: () => post(`/api/subcategories/${id}/place`, { categoryId, order }),
      undo: restore,
      preview: (current) => withSubcategoryMoved(current, { id, categoryId, order }),
    });
  }

  function rename(kind: "categories" | "subcategories", item: { id: string; name: string }, name: string): void {
    const save = (next: string) => async () => {
      const saved = await send("PATCH", `/api/${kind}/${item.id}`, { name: next });
      return saved.success || saved.error.code !== "name_taken" ? saved : nameTaken(saved, next);
    };
    run({
      text: `名前を「${name}」に変えました`,
      request: save(name),
      undo: () => save(item.name),
      preview: (current) => withRenamed(current, item.id, name),
    });
  }

  function addSubcategory(categoryId: string, name: string): void {
    run({
      text: `「${name}」を追加しました`,
      request: async () => {
        const saved = await post("/api/subcategories", { categoryId, name });
        return saved.success || saved.error.code !== "name_taken" ? saved : nameTaken(saved, name);
      },
      undo: (data) => () => send("DELETE", `/api/subcategories/${(data as { id: string }).id}`),
    });
  }

  function removeSubcategory(item: { id: string; name: string }, moveTo: { id: string; name: string } | null): void {
    const query = moveTo === null ? "" : `?moveTo=${encodeURIComponent(moveTo.id)}`;
    run({
      text: moveTo === null ? `「${item.name}」を消しました` : `「${item.name}」を消し、技術を「${moveTo.name}」へ移しました`,
      request: () => send("DELETE", `/api/subcategories/${item.id}${query}`),
      undo: restore,
    });
  }

  return {
    notice,
    dismiss,
    undo,
    drop,
    moveTech,
    placeSubcategory,
    rename,
    addSubcategory,
    removeSubcategory,
    /** 保存の途中で読んだ古い内容を画面に出さないために、読み込みの前後で使う。 */
    settled: () => queue.current,
    editCount: () => edits.current,
  };
}

export type ShelfEditor = ReturnType<typeof useShelfEditor>;

function restore(data: unknown): Request {
  return () => post("/api/arrangement/restore", (data as { undo: unknown }).undo);
}

function nameTaken(result: ApiResult<unknown>, name: string): ApiResult<unknown> {
  return result.success ? result : { ...result, error: { ...result.error, message: `「${name}」はもうあります` } };
}

function post(url: string, body: unknown): Promise<ApiResult<unknown>> {
  return send("POST", url, body);
}

function send(method: string, url: string, body?: unknown): Promise<ApiResult<unknown>> {
  return requestJson<unknown>(url, {
    method,
    ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
}
