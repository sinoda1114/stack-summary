import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { TechStatus } from "../../shared/labels";
import { requestJson, type ApiResult } from "../api";
import { useStatuses } from "../statuses";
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

type Undoable = { undo: unknown };

/** before は、サーバーが書く直前に読んだ値。画面が知らない間に変わっていれば、画面の値と違う。 */
type UndoableTo<T> = { undo: { before: T } };

type Preview = (categories: OverviewCategory[]) => OverviewCategory[];

export type EditNotice = { text: string; failed: boolean; undo: Request | null; undoPreview?: Preview };

type Edit<T> = {
  text: string;
  request: () => Promise<ApiResult<T>>;
  /** 保存した結果から、元に戻す要求を作る。 */
  undo: (data: T) => Request;
  /** スターを変える操作では、その技術の id。 */
  starsOf?: string;
  /** 保存を待たずに画面へ出す形。無ければ、保存の後に読み込み直す。 */
  preview?: Preview;
  /** 保存した結果から、元に戻す保存を待たずに画面へ出す形を作る。 */
  undoPreview?: (data: T) => Preview;
  /** 画面に出した後も、保存した結果を読み込み直す。 */
  reloads?: true;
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
  // 「元に戻す」を出す操作のうち、最後のもの。
  const offer = useRef<{ starsOf: string | null } | null>(null);

  const dismiss = useCallback(() => setNotice(null), []);

  function enqueue(work: () => Promise<void>): void {
    edits.current += 1;
    queue.current = queue.current.then(work);
  }

  function run<T>(edit: Edit<T>): void {
    const { preview } = edit;
    const mine = { starsOf: edit.starsOf ?? null };
    offer.current = mine;
    // 前の操作だけを後から戻すと、この操作とぶつかる。
    setNotice(null);
    if (preview !== undefined) {
      setCategories((current) => (current === null ? null : preview(current)));
    }
    enqueue(async () => {
      const saved = await edit.request();
      if (saved.success) {
        // 続けて次の操作をしたときは、その結果だけを出す。先の操作の失敗は消さない。
        if (offer.current === mine) {
          const done = { text: edit.text, failed: false, undo: edit.undo(saved.data), undoPreview: edit.undoPreview?.(saved.data) };
          setNotice((current) => (current?.failed === true ? current : done));
        }
      } else {
        setNotice({ text: `保存できませんでした。${saved.error.message}`, failed: true, undo: null });
      }
      if (!saved.success || preview === undefined || edit.reloads === true) {
        reload();
      }
    });
  }

  function undo(): void {
    const request = notice?.undo;
    if (request === null || request === undefined) {
      return;
    }
    const preview = notice?.undoPreview;
    setNotice(null);
    if (preview !== undefined) {
      setCategories((current) => (current === null ? null : preview(current)));
    }
    enqueue(async () => {
      const restored = await request();
      const retry = restored.error?.code === "changed" ? null : request;
      setNotice(
        restored.success
          ? { text: "元に戻しました", failed: false, undo: null }
          : { text: `元に戻せませんでした。${restored.error.message}`, failed: true, undo: retry, undoPreview: preview },
      );
      reload();
    });
  }

  function moveTech(tech: OverviewTech, fromId: string | null, to: { id: string; name: string }): void {
    run({
      text: `${tech.name} を「${to.name}」へ移しました`,
      request: () => send<Undoable>("POST", `/api/techs/${tech.id}/place`, { fromId, toId: to.id }),
      undo: restore,
      preview: (current) => withTechMoved(current, { techId: tech.id, fromId, toId: to.id }),
      // 移した先での順番と、絞り込みに当てはまるかは、サーバーが決める。
      reloads: true,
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
    const to = findSubcategory(categories, target.toId)?.subcategory;
    const tech = techsById(categories).get(target.techId);
    if (to !== undefined && tech !== undefined) {
      moveTech(tech, target.fromId, to);
    }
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
    run({
      text: `名前を「${name}」に変えました`,
      request: () => send<Undoable>("PATCH", `/api/${kind}/${item.id}`, { name }),
      undo: restoreEdit,
      preview: (current) => withRenamed(current, item.id, name),
    });
  }

  function addSubcategory(categoryId: string, name: string): void {
    run({
      text: `「${name}」を追加しました`,
      request: () => send<Undoable>("POST", "/api/subcategories", { categoryId, name }),
      undo: restoreEdit,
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

  const { nameOf } = useStatuses();
  function setStatus(tech: OverviewTech, status: TechStatus): void {
    const show = (next: TechStatus): Preview => (current) => withTechChanged(current, tech.id, { status: next });
    run({
      text: status === "unrated" ? `${tech.name} の状態を外しました` : `${tech.name} を「${nameOf(status)}」にしました`,
      request: () => send<UndoableTo<TechStatus>>("PATCH", `/api/techs/${tech.id}`, { status }),
      undo: restoreEdit,
      preview: show(status),
      undoPreview: (data) => (current) => show(data.undo.before)(current),
    });
  }

  /** offersUndo は、「元に戻す」を出すか。続けて押して増やす間は出さず、押しすぎて 0 に戻ったときは出す。 */
  function setStars(tech: OverviewTech, stars: number, offersUndo = stars === 0): void {
    const save = () => send<UndoableTo<number>>("PATCH", `/api/techs/${tech.id}`, { stars });
    const show = (next: number): Preview => (current) => withTechChanged(current, tech.id, { stars: next });
    if (offersUndo) {
      run({
        text: stars === 0 ? `${tech.name} のスターを 0 に戻しました` : `${tech.name} をスター ${stars} にしました`,
        starsOf: tech.id,
        request: save,
        undo: restoreEdit,
        preview: show(stars),
        // 続けて押したときに、戻した数から数えられるようにする。
        undoPreview: (data) => (current) => show(data.undo.before)(current),
      });
      return;
    }
    // ほかの操作の「元に戻す」は残し、付け直したスターを上書きするものだけを取り下げる。
    if (offer.current?.starsOf === tech.id) {
      offer.current = null;
      setNotice(null);
    }
    setNotice((current) => (current?.failed === true ? null : current));
    setCategories((current) => (current === null ? null : show(stars)(current)));
    enqueue(async () => {
      const saved = await save();
      if (!saved.success) {
        setNotice({ text: `保存できませんでした。${saved.error.message}`, failed: true, undo: null });
        reload();
      }
    });
  }

  return {
    notice,
    dismiss,
    setStars,
    setStatus,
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

function restoreEdit(data: Undoable): Request {
  return () => send("POST", "/api/edits/restore", data.undo);
}

function send<T>(method: string, url: string, body?: unknown): Promise<ApiResult<T>> {
  return requestJson<T>(url, {
    method,
    ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
}
