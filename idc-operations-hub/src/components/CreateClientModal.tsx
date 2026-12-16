import { useState } from "react";
import type { ClientCreate } from "../lib/api";
import { ClientForm } from "./ClientForm";
import { EntryDialog } from "./EntryDialog";

interface CreateClientModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: ClientCreate) => Promise<void>;
}

export function CreateClientModal({ isOpen, onClose, onSubmit }: CreateClientModalProps) {
  const [busy, setBusy] = useState(false);
  return (
    <EntryDialog
      open={isOpen}
      busy={busy}
      onCancel={onClose}
      title="Add client"
      artwork="city"
      description="Only the company name is required."
    >
      <ClientForm
        mode="create"
        onCancel={onClose}
        onSubmittingChange={setBusy}
        onSuccess={onClose}
        onSubmit={onSubmit}
      />
    </EntryDialog>
  );
}
