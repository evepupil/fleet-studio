import { useEffect } from "react";

/**
 * 详情页按 Esc 返回：弹层（对话框、菜单、下拉）和编辑控件优先消费 Escape，
 * 只有页面本身获得按键时才执行回退。任务详情和会话详情共用。
 */
export function useEscapeBack(goBack: () => void): void {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key !== "Escape" || event.defaultPrevented) {
        return;
      }
      if (
        document.querySelector(
          '[role="dialog"], [role="menu"], [data-radix-popper-content-wrapper]',
        ) !== null
      ) {
        return;
      }
      const focusedElement = document.activeElement;
      if (
        focusedElement instanceof HTMLElement &&
        (focusedElement.isContentEditable || focusedElement.matches("input, textarea, select"))
      ) {
        return;
      }
      goBack();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [goBack]);
}
