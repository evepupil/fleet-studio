import { MessagesSquare } from "lucide-react";
import { ViewBar } from "@/components/ViewBar";
import { Roster } from "@/features/sessions/roster/Roster";

/** 会话 · 名册（第四版）。 */
export function SessionsPage() {
  return (
    <>
      <ViewBar icon={MessagesSquare} title="会话" documentTitle="会话" />
      <div data-page-body className="min-h-0 flex-1 overflow-y-auto">
        <div className="px-6 py-4 max-lg:px-4">
          <Roster />
        </div>
      </div>
    </>
  );
}
