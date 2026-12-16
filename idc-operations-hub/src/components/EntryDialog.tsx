import type { ReactNode } from "react";
import { ArrowRight, LoaderCircle, type LucideIcon } from "lucide-react";

import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Label } from "./ui/label";
import "../styles/entry.css";

type EntryDialogProps = {
  open: boolean;
  busy: boolean;
  onCancel: () => void;
  title: string;
  description: string;
  artwork: "city" | "ship" | "documents";
  children: ReactNode;
};

export function EntryDialog({ open, busy, onCancel, title, description, artwork, children }: EntryDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onCancel();
      }}
    >
      <DialogContent
        className="entry-sheet"
        data-art={artwork}
        aria-busy={busy}
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <DialogHeader className="entry-head">
          <div>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </div>
          <img className="entry-art" src={`/hub/${artwork}.svg`} alt="" />
        </DialogHeader>
        {open && children}
      </DialogContent>
    </Dialog>
  );
}

type EntryFieldProps = {
  id: string;
  label: string;
  icon: LucideIcon;
  required?: boolean;
  wide?: boolean;
  action?: ReactNode;
  error?: string;
  children: ReactNode;
};

export function EntryField({ id, label, icon: Icon, required, wide, action, error, children }: EntryFieldProps) {
  return (
    <div className={wide ? "entry-field entry-wide" : "entry-field"}>
      <div className="entry-caption">
        <Label htmlFor={id}>
          {label}
          {required && (
            <span aria-hidden="true" className="text-destructive">
              {" "}
              *
            </span>
          )}
        </Label>
        {action}
      </div>
      <div className="entry-control">
        <Icon aria-hidden="true" size={18} />
        {children}
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="entry-error">
          {error}
        </p>
      )}
    </div>
  );
}

type EntryActionsProps = {
  busy: boolean;
  disabled?: boolean;
  onCancel: () => void;
  action: string;
  pending: string;
  icon?: LucideIcon;
};
export function EntryActions({
  busy,
  disabled,
  onCancel,
  action,
  pending,
  icon: Icon = ArrowRight,
}: EntryActionsProps) {
  return (
    <div className="entry-actions">
      <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
        Cancel
      </Button>
      <Button type="submit" disabled={busy || disabled}>
        {busy ? (
          <>
            <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />
            {pending}
          </>
        ) : (
          <>
            {action}
            <Icon aria-hidden />
          </>
        )}
      </Button>
    </div>
  );
}
