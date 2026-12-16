import { useState } from "react";
import { ArrowRight, Check, ChevronDown, Loader2, Route } from "lucide-react";
import { toast } from "sonner";
import { confirmTransactionStage } from "./confirmTransactionStage";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";
import { getWorkflowStatusLabel, getWorkflowStepIndex, WORKFLOW_STEPS } from "../lib/workflowStatus";

interface ProgressTrackerProps {
  status?: string | null;
  disabled?: boolean;
  onStepAdvance: (stepIndex: number) => void | Promise<void>;
}

// The ordered workflow controls progression. These group labels are display-only.
const phases = [
  { label: "RFQ", start: "rfq-from-client" },
  { label: "Proposal", start: "prepare-proposal" },
  { label: "Orders", start: "client-draft-po" },
  { label: "Delivery", start: "commercial-arrangements" },
  { label: "Closeout", start: "delivery-docs-submitted" },
].map(({ label, start }) => ({ label, index: getWorkflowStepIndex(start) }));

function clampStepIndex(index: number) {
  return Math.min(Math.max(index, 0), WORKFLOW_STEPS.length - 1);
}

export function ProgressTracker({
  status,
  disabled = false,
  onStepAdvance,
}: ProgressTrackerProps) {
  const activeStepIndex = getWorkflowStepIndex(status);
  const [savingStepIndex, setSavingStepIndex] = useState<number | null>(null);

  if (activeStepIndex < 0) {
    return (
      <section aria-label="Current workflow stage" className="hub-panel tx-workflow">
        <p className="text-sm font-medium text-muted-foreground">Current workflow stage</p>
        <p className="mt-2 text-lg font-semibold">{getWorkflowStatusLabel(status)}</p>
        <p className="mt-1 text-sm text-muted-foreground">Use Update status when this transaction is ready to change stages.</p>
      </section>
    );
  }

  const handleAdvanceStep = async (targetIndex?: number) => {
    const nextIndex = clampStepIndex(targetIndex ?? activeStepIndex + 1);
    if (disabled || nextIndex <= activeStepIndex || savingStepIndex !== null) return;

    const targetStep = WORKFLOW_STEPS[nextIndex];
    if (!confirmTransactionStage(targetStep.id)) return;

    setSavingStepIndex(nextIndex);
    try {
      await onStepAdvance(nextIndex);
      toast.success("Workflow status updated", {
        description: `Transaction moved to ${WORKFLOW_STEPS[nextIndex].label}.`,
      });
    } catch (error) {
      toast.error("Could not update workflow status", {
        description: error instanceof Error
          ? error.message
          : "The transaction was not changed. Please try again.",
      });
    } finally {
      setSavingStepIndex(null);
    }
  };

  const currentStep = WORKFLOW_STEPS[activeStepIndex];
  const nextStep = WORKFLOW_STEPS[activeStepIndex + 1];
  const progressPercent = Math.round(((activeStepIndex + 1) / WORKFLOW_STEPS.length) * 100);
  const isSaving = savingStepIndex !== null;

  return (
    <section className="hub-panel tx-workflow" aria-labelledby="workflow-progress-title" aria-busy={isSaving}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="workflow-progress-title" className="tx-heading"><Route aria-hidden />Workflow</h2>
        <Dialog>
          <DialogTrigger asChild>
            <Button type="button" variant="ghost" size="sm">
              Step {activeStepIndex + 1} of {WORKFLOW_STEPS.length}
              <ChevronDown aria-hidden />
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Workflow stages</DialogTitle>
              <DialogDescription>
                {progressPercent}% through the workflow. Only the next step is available here.
              </DialogDescription>
            </DialogHeader>
            <ol aria-label="Transaction workflow stages" className="space-y-2">
              {WORKFLOW_STEPS.map((step, index) => {
                const complete = index < activeStepIndex;
                const current = index === activeStepIndex;
                return (
                  <li key={step.id} aria-current={current ? "step" : undefined} className="tx-stage">
                    <span className={complete ? "bg-[var(--color-success-soft)]" : "bg-secondary"}>
                      {complete ? <Check aria-label="Completed" role="img" className="size-4" /> : index + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{step.label}</p>
                      <p className="text-xs leading-5 text-muted-foreground">{step.description}</p>
                      {index === activeStepIndex + 1 && (
                        <Button type="button" size="sm" className="mt-2"
                          aria-label={`Move workflow to ${step.label}`} disabled={isSaving || disabled}
                          onClick={() => void handleAdvanceStep(index)}>
                          {isSaving ? "Updating…" : "Move to this step"} <ArrowRight aria-hidden />
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </DialogContent>
        </Dialog>
      </header>
      <div>
        <p className="tx-current-step" aria-live="polite">{currentStep.label}</p>
        <p className="mt-1 text-sm text-muted-foreground">{currentStep.description}</p>
      </div>
      <div className="tx-phases" role="progressbar" aria-label="Transaction workflow progress"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercent}
        aria-valuetext={`${currentStep.label}, step ${activeStepIndex + 1} of ${WORKFLOW_STEPS.length}`}>
        {phases.map(({ label, index }, group) => (
          <div key={label}>
            <div className="mb-2 flex gap-0.5">
              {WORKFLOW_STEPS.slice(index, phases[group + 1]?.index).map((step, offset) => (
                <span key={step.id} title={step.label}
                  data-stage={index + offset === activeStepIndex ? "current" : index + offset < activeStepIndex ? "done" : "pending"} />
              ))}
            </div>
            {label}
          </div>
        ))}
      </div>
      <div className="tx-advance">
        {nextStep ? (
          <>
            <span className="text-sm text-muted-foreground">Next step</span>
            <Button type="button" variant="secondary" onClick={() => void handleAdvanceStep()}
              disabled={disabled || isSaving} className="h-auto max-w-full whitespace-normal text-left">
              {isSaving ? "Updating status..." : `Move to ${nextStep.label}`}
              {isSaving ? <Loader2 aria-hidden className="animate-spin motion-reduce:animate-none" /> : <ArrowRight aria-hidden />}
            </Button>
          </>
        ) : (
          <p className="inline-flex items-center gap-2 font-medium text-[var(--color-success)]">
            <Check aria-hidden size={18} /> Workflow complete
          </p>
        )}
      </div>
    </section>
  );
}
