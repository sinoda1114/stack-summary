import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { TechMarks } from "../../shared/marks";
import { requestJson, type ApiResult } from "../api";
import {
  findSubcategory,
  insertAfter,
  techsById,
  withRenamed,
  withSubcategoryMoved,
  withTechChanged,
  withTechMoved,
  withTechRemoved,
  type OverviewCategory,
  type OverviewTech,
} from "../shelf";
import type { ShelfDrop } from "./useShelfDrag";

type Request = () => Promise<ApiResult<unknown>>;

/** resetFrom は、スターを 0 に戻す直前に見えていた数。 */
type UnsentMarks = { change: Partial<TechMarks>; resetFrom: number };

type Undoable = { undo: unknown };

export type EditNotice = { text: string; failed: boolean; undo: Request | null };

type Edit<T> = {
  text: string;
  request: () => Promise<ApiResult<T>>;
  /** 保存した結果から、元に戻す要求を作る。 */
  undo: (data: T) => Request;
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
  // まだ送っていない印。続けて押したら、最後の値だけを送る。
  const marks = useRef(new Map<string, UnsentMarks>());

  const dismiss = useCallback(() => setNotice(null), []);

  function enqueue(work: (isLatest: () => boolean) => Promise<void>): void {
    edits.current += 1;
    const edit = edits.current;
    queue.current = queue.current.then(() => work(() => edits.current === edit));
  }

  function run<T>(edit: Edit<T>): void {
    const { preview } = edit;
    // 前の操作だけを後から戻すと、この操作とぶつかる。
    setNotice(null);
    if (preview !== undefined) {
      setCategories((current) => (current === null ? null : preview(current)));
    }
    enqueue(async (isLatest) => {
      const saved = await edit.request();
      if (saved.success) {
        // 続けて次の操作をしたときは、その結果だけを出す。先の操作の失敗は消さない。
        if (isLatest()) {
          const done = { text: edit.text, failed: false, undo: edit.undo(saved.data) };
          setNotice((current) => (current?.failed === true ? current : done));
        }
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
          : { text: `元に戻せませんでした。${restored.error.message}`, failed: true, undo: request },
      );
      reload();
    });
  }

  function moveTech(tech: OverviewTech, fromId: string | null, to: { id: string; name: string }): void {
    run({
      text: `${tech.name} を「${to.name}」へ移しました`,
      request: () => send<Undoable>("POST", `/api/techs/${tech.id}/place`, { fromId, toId: to.id }),
      undo: restore,
    });
  }

  function addPlace(tech: OverviewTech, to: { id: string; name: string }): void {
    run({
      text: `${tech.name} を「${to.name}」にも並べました`,
      request: () => send<Undoable>("POST", `/api/techs/${tech.id}/place`, { fromId: null, toId: to.id }),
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
    const name = techsById(categories).get(techId)?.name;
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
      request: () => send<Undoable>("POST", `/api/techs/${techId}/place`, { fromId, toId, order }),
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
      request: () => send<Undoable>("POST", `/api/subcategories/${id}/place`, { categoryId, order }),
      undo: restore,
      preview: (current) => withSubcategoryMoved(current, { id, categoryId, order }),
    });
  }

  function rename(kind: "categories" | "subcategories", item: { id: string; name: string }, name: string): void {
    const save = (next: string) => () => send("PATCH", `/api/${kind}/${item.id}`, { name: next });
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
      request: () => send<{ id: string }>("POST", "/api/subcategories", { categoryId, name }),
      undo: ({ id }) => () => send("DELETE", `/api/subcategories/${id}`),
    });
  }

  function removeSubcategory(item: { id: string; name: string }, moveTo: { id: string; name: string } | null): void {
    const query = moveTo === null ? "" : `?moveTo=${encodeURIComponent(moveTo.id)}`;
    run({
      text: moveTo === null ? `「${item.name}」を消しました` : `「${item.name}」を消し、技術を「${moveTo.name}」へ移しました`,
      request: () => send<Undoable>("DELETE", `/api/subcategories/${item.id}${query}`),
      undo: restore,
    });
  }

  function unplaceTech(tech: OverviewTech, from: { id: string; name: string }): void {
    run({
      text: `${tech.name} を「${from.name}」から外しました`,
      request: () => send<Undoable>("DELETE", `/api/techs/${tech.id}/subcategories/${encodeURIComponent(from.id)}`),
      undo: restore,
    });
  }

  function removeTech(tech: OverviewTech): void {
    run({
      text: `${tech.name} を消しました`,
      request: () => send<Undoable>("DELETE", `/api/techs/${tech.id}`),
      undo: (data) => () => send("POST", "/api/techs/restore", data.undo),
      preview: (current) => withTechRemoved(current, tech.id),
    });
  }

  function mark(tech: OverviewTech, change: Partial<TechMarks>): void {
    setCategories((current) => (current === null ? null : withTechChanged(current, tech.id, change)));
    const waiting = marks.current.get(tech.id);
    marks.current.set(tech.id, {
      change: { ...waiting?.change, ...change },
      resetFrom: change.stars === 0 ? tech.stars : (waiting?.resetFrom ?? 0),
    });
    enqueue(async () => {
      const unsent = marks.current.get(tech.id);
      if (unsent === undefined) {
        return;
      }
      marks.current.delete(tech.id);
      const save = (next: Partial<TechMarks>) => send("PATCH", `/api/techs/${tech.id}`, next);
      const saved = await save(unsent.change);
      if (!saved.success) {
        setNotice({ text: `保存できませんでした。${saved.error.message}`, failed: true, undo: null });
        reload();
      } else if (unsent.change.stars === 0 && marks.current.get(tech.id)?.change.stars === undefined) {
        // 押しすぎて 0 に戻ったときのために、前の数へ戻せるようにする。
        const reset = {
          text: `${tech.name} のスターを 0 に戻しました`,
          failed: false,
          undo: () => save({ stars: unsent.resetFrom }),
        };
        setNotice((current) => (current?.failed === true ? current : reset));
      }
    });
  }

  return {
    notice,
    dismiss,
    mark,
    undo,
    drop,
    moveTech,
    addPlace,
    unplaceTech,
    removeTech,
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

function restore(data: Undoable): Request {
  return () => send("POST", "/api/arrangement/restore", data.undo);
}

function send<T>(method: string, url: string, body?: unknown): Promise<ApiResult<T>> {
  return requestJson<T>(url, {
    method,
    ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
}
