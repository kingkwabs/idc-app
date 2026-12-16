import { useState } from "react";
import type { SupplierCreate } from "../lib/api";
import { SupplierForm } from "./SupplierForm";
import { EntryDialog } from "./EntryDialog";

interface CreateSupplierModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: SupplierCreate) => Promise<void>;
}

export function CreateSupplierModal({ isOpen, onClose, onSubmit }: CreateSupplierModalProps) {
  const [busy, setBusy] = useState(false);
  return (
    <EntryDialog
      open={isOpen}
      busy={busy}
      onCancel={onClose}
      title="Add supplier"
      artwork="ship"
      description="Only the company name is required."
    >
      <SupplierForm
        mode="create"
        onCancel={onClose}
        onSubmittingChange={setBusy}
        onSuccess={onClose}
        onSubmit={onSubmit}
      />
    </EntryDialog>
  );
}
