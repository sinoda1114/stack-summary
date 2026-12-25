import { useLayoutEffect } from "react";
import { useLocation, useNavigationType } from "react-router";

/** リンクで別の画面へ移ったら先頭から見せる。戻る操作では動かさない。 */
export function ScrollToTop() {
  const { pathname } = useLocation();
  const navigation = useNavigationType();
  useLayoutEffect(() => {
    if (navigation === "PUSH") {
      window.scrollTo(0, 0);
    }
  }, [pathname, navigation]);
  return null;
}
