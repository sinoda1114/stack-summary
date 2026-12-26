/** 別のタブや端末で直した内容を取り込むために、この画面へ戻るたびに呼ぶ。返す関数でやめる。 */
export function onTabReturn(callback: () => void): () => void {
  const listener = () => {
    if (document.visibilityState === "visible") {
      callback();
    }
  };
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}
