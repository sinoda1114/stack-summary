import { CloseButton } from "@mantine/core";
import { useEffect } from "react";
import type { EditNotice } from "../hooks/useShelfEditor";

const DONE_MS = 4000;

/** 直前の編集の結果と「元に戻す」。見落とさないよう、戻せる間と失敗は、次の編集か「閉じる」まで残す。 */
export function EditNoticeBar(props: { notice: EditNotice | null; onUndo: () => void; onDismiss: () => void }) {
  const { notice, onDismiss } = props;
  const passing = notice !== null && !notice.failed && notice.undo === null;
  useEffect(() => {
    if (!passing) {
      return;
    }
    const timer = setTimeout(onDismiss, DONE_MS);
    return () => clearTimeout(timer);
  }, [passing, onDismiss]);
  return (
    <div className="edit-notice" role={notice?.failed === true ? "alert" : "status"} hidden={notice === null}>
      {notice === null ? null : (
        <>
          <span>{notice.text}</span>
          {notice.undo === null ? null : (
            <button type="button" className="edit-undo" onClick={props.onUndo}>
              元に戻す
            </button>
          )}
          <CloseButton aria-label="閉じる" variant="transparent" c="white" onClick={onDismiss} />
        </>
      )}
    </div>
  );
}
