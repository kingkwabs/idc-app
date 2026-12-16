import { useEffect, useState } from "react";
import { AlertCircle, ArrowUpRight, Clock3, History } from "lucide-react";

import { listActivity, type ActivityEntry } from "../lib/api";
import { formatEasternDateTime } from "../lib/dateTime";
import { Button } from "./ui/button";
import { Skeleton } from "./ui/skeleton";

interface ActivityLogProps {
  transactionId: number;
  onViewAll?: () => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Activity history is unavailable";
}

function formatAction(action: string): string {
  const label = action.replace(/[-_]+/g, " ").trim();
  return label ? label.charAt(0).toUpperCase() + label.slice(1) : "Transaction updated";
}

function activityProvenance(activity: ActivityEntry): string {
  if (activity.source !== "server" && activity.source !== "user_note") {
    return "Legacy record · Actor unverified";
  }

  const source = activity.source === "server" ? "Server event" : "Employee note";
  const actor = activity.actor_name?.trim()
    || (activity.actor_employee_id ? `Employee #${activity.actor_employee_id}` : "Actor not recorded");
  return `${source} · ${actor}`;
}

export function ActivityLog({ transactionId, onViewAll }: ActivityLogProps) {
  const [items, setItems] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      setLoading(true);
      setError(null);

      try {
        const response = await listActivity(transactionId);
        if (!cancelled) setItems(response.items);
      } catch (loadError: unknown) {
        if (!cancelled) setError(errorMessage(loadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [transactionId]);

  return (
    <section aria-labelledby="activity-log-title" aria-busy={loading} className="hub-panel tx-log">
      <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 id="activity-log-title" className="tx-heading">
          <History aria-hidden />{onViewAll ? "Recent activity" : "Activity log"}
        </h2>
        {onViewAll ? (
          <Button type="button" size="sm" variant="ghost" onClick={onViewAll}>View all <ArrowUpRight aria-hidden /></Button>
        ) : (
          <span className="text-sm font-medium text-muted-foreground" aria-live="polite">
            {loading ? "Loading" : error ? "Unavailable" : `${items.length} ${items.length === 1 ? "event" : "events"}`}
          </span>
        )}
      </header>

      {loading ? (
        <div className="space-y-1 p-3 sm:p-4">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="flex items-start gap-3 px-2 py-3">
              <Skeleton className="size-8 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-36" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div role="alert" className="flex items-start gap-3 px-5 py-8 text-destructive">
          <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-medium">Activity could not be loaded</p>
            <p className="mt-1 text-sm text-muted-foreground">{error}</p>
          </div>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center px-5 py-10 text-center">
          <span className="flex size-10 items-center justify-center rounded-full bg-secondary text-muted-foreground">
            <Clock3 aria-hidden="true" className="size-5" />
          </span>
          <p className="mt-3 font-medium text-foreground">No activity recorded yet</p>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">Status changes, uploads, and financial updates will appear here.</p>
        </div>
      ) : (
        <ol className="divide-y">
          {(onViewAll ? items.slice(0, 3) : items).map((activity) => (
            <li key={activity.id} className="flex items-start gap-3 py-3">
              <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground">
                <Clock3 aria-hidden="true" className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-foreground [overflow-wrap:anywhere]">
                  <span className="font-medium">{formatAction(activity.action)}</span>
                  {activity.details ? <span className="text-muted-foreground">: {activity.details}</span> : null}
                </p>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                  <span>{activityProvenance(activity)}</span>
                  <time dateTime={activity.created_at}>
                    {formatEasternDateTime(activity.created_at, "Time unavailable")}
                  </time>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
