import { useEffect, useRef, type KeyboardEvent } from "react";
import { CheckCircle2, type LucideIcon } from "lucide-react";

interface TabNavigationProps<T extends string> {
  tabs: ReadonlyArray<{ id: T; label: string; icon: LucideIcon }>;
  activeTab: T;
  onTabChange: (tabId: T) => void;
  completedTabs?: Partial<Record<T, boolean>>;
  ariaLabel?: string;
  panelId: string;
}

export function TabNavigation<T extends string>({
  tabs,
  activeTab,
  onTabChange,
  completedTabs,
  ariaLabel = "Workspace sections",
  panelId,
}: TabNavigationProps<T>) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    const selected = tabRefs.current[tabs.findIndex((tab) => tab.id === activeTab)];
    const bounds = selected?.getBoundingClientRect();
    if (bounds && (bounds.left < 0 || bounds.right > window.innerWidth)) {
      selected?.scrollIntoView({ block: "nearest", inline: "center" });
    }
  }, [activeTab, tabs]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
    if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = tabs.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    onTabChange(tabs[nextIndex].id);
    tabRefs.current[nextIndex]?.focus();
  };

  return (
    <div className="hub-tabs transaction-tabs" aria-label={ariaLabel} role="tablist">
      {tabs.map(({ id, label, icon: Icon }, index) => (
        <button
          key={id}
          id={`${panelId}-${id}`}
          ref={(node) => { tabRefs.current[index] = node; }}
          type="button"
          role="tab"
          aria-selected={id === activeTab}
          aria-controls={panelId}
          tabIndex={id === activeTab ? 0 : -1}
          onClick={() => onTabChange(id)}
          onKeyDown={(event) => handleKeyDown(event, index)}
        >
          {completedTabs?.[id] ? (
            <CheckCircle2 aria-label="Complete" role="img" className="size-[18px]" />
          ) : <Icon aria-hidden className="size-[18px]" />}
          {label}
        </button>
      ))}
    </div>
  );
}
