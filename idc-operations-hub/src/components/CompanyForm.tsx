import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Building2, Globe, Layers, Mail, MapPin, Phone, StickyNote, UserRound } from "lucide-react";

import { ApiError, type SupplierCreate } from "../lib/api";
import { EntryActions, EntryField } from "./EntryDialog";
import { Alert, AlertDescription } from "./ui/alert";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";

export interface CompanyFormProps<T> {
  mode: "create" | "edit";
  onCancel: () => void;
  onSubmittingChange?: (isSubmitting: boolean) => void;
  onSuccess?: () => void;
  onSubmit: (data: T) => Promise<void>;
}

const categories = [
  "OEM parts",
  "Raw materials",
  "Custom manufacturing",
  "Control systems",
  "Transportation",
  "Electrical components",
  "Safety equipment",
  "Maintenance services",
  "Other",
];

function isValidWebsite(website: string) {
  try {
    return ["http:", "https:"].includes(new URL(website).protocol);
  } catch {
    return false;
  }
}

type CompanyFields = SupplierCreate;
type CompanyErrors = Partial<Record<keyof CompanyFields, string>>;
type CompanyProps = CompanyFormProps<CompanyFields> & {
  kind: "supplier" | "client";
  initial?: CompanyFields;
};

export function CompanyForm({
  mode,
  kind,
  initial,
  onCancel,
  onSubmit,
  onSubmittingChange,
  onSuccess,
}: CompanyProps) {
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const supplier = kind === "supplier";
  const editing = mode === "edit";
  const [errors, setErrors] = useState<CompanyErrors>({});
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const categoryOptions =
    initial?.category && !categories.includes(initial.category) ? [initial.category, ...categories] : categories;

  // A duplicate response can arrive while the fieldset is disabled. Wait until it can receive focus.
  useEffect(() => {
    if (busy) return;
    if (errors.name) form.current?.querySelector<HTMLInputElement>('[name="name"]')?.focus();
    else if (failure) form.current?.querySelector<HTMLElement>('[role="alert"]')?.focus();
  }, [busy, errors.name, failure]);

  const idFor = (name: keyof CompanyFields) => formId + "-" + name;

  function field(name: keyof CompanyFields) {
    const id = idFor(name);
    return {
      id,
      name,
      defaultValue: initial?.[name] || "",
      "aria-invalid": !!errors[name],
      "aria-describedby": errors[name] ? id + "-error" : undefined,
      onChange: () => {
        setErrors((prev) => ({ ...prev, [name]: undefined }));
        setFailure("");
      },
    };
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const value = (key: keyof CompanyFields) => String(data.get(key) ?? "").trim() || null;
    const name = (value("name") || "").replace(/\s+/g, " ");
    const email = value("email");
    const website = value("website");
    const next: CompanyErrors = {};
    if (name.length < 2) next.name = "Enter a company name with at least 2 characters.";
    if (email && !/^\S+@\S+\.\S+$/.test(email)) next.email = "Enter a valid email address.";
    if (website && !isValidWebsite(website))
      next.website = "Enter a complete website address beginning with http:// or https://.";
    setErrors(next);
    if (Object.keys(next).length) {
      event.currentTarget.querySelector<HTMLElement>(`[name="${Object.keys(next)[0]}"]`)?.focus();
      return;
    }

    setFailure("");
    setBusy(true);
    onSubmittingChange?.(true);
    try {
      await onSubmit({
        name,
        email,
        phone: value("phone"),
        address: value("address"),
        contact_name: value("contact_name"),
        notes: value("notes"),
        ...(supplier ? { website, category: value("category") } : {}),
      });
    } catch (error) {
      if (error instanceof ApiError && error.payload.error === kind + "_exists") {
        setErrors({
          name: editing
            ? `Another ${kind} already uses this name. Choose a different company name.`
            : supplier
            ? "A supplier with this name already exists. Link the existing supplier instead."
            : "A client with this name already exists. Open the existing client instead.",
        });
      } else {
        setFailure(
          error instanceof ApiError
            ? error.message
            : `The ${kind} could not be ${editing ? "updated" : "created"}. Please try again.`
        );
      }
      return;
    } finally {
      setBusy(false);
      onSubmittingChange?.(false);
    }
    onSuccess?.();
  }

  const phone = (
    <EntryField id={idFor("phone")} label="Phone" icon={Phone}>
      <Input {...field("phone")} autoComplete="tel" type="tel" maxLength={40} placeholder="Phone number" />
    </EntryField>
  );

  return (
    <form ref={form} noValidate onSubmit={submit} className="entry-form" aria-busy={busy}>
      <fieldset disabled={busy} className="entry-fields entry-columns">
        {failure && (
          <Alert variant="destructive" role="alert" tabIndex={-1} className="entry-wide">
            <AlertDescription>{failure}</AlertDescription>
          </Alert>
        )}
        <EntryField id={idFor("name")} label="Company name" icon={Building2} required error={errors.name}>
          <Input
            {...field("name")}
            autoFocus
            required
            minLength={2}
            maxLength={160}
            placeholder={supplier ? "Supplier name" : "Client name"}
          />
        </EntryField>
        {supplier && (
          <EntryField id={idFor("category")} label="Category" icon={Layers}>
            <select {...field("category")}>
              <option value="">No category</option>
              {categoryOptions.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </select>
          </EntryField>
        )}
        <EntryField id={idFor("contact_name")} label="Primary contact" icon={UserRound}>
          <Input {...field("contact_name")} autoComplete="name" maxLength={160} placeholder="Full name" />
        </EntryField>
        {supplier && phone}
        <EntryField id={idFor("email")} label="Email" icon={Mail} error={errors.email}>
          <Input {...field("email")} autoComplete="email" type="email" placeholder="name@company.com" />
        </EntryField>
        {supplier ? (
          <EntryField id={idFor("website")} label="Website" icon={Globe} error={errors.website}>
            <Input
              {...field("website")}
              type="url"
              inputMode="url"
              maxLength={500}
              placeholder="https://company.com"
            />
          </EntryField>
        ) : (
          phone
        )}
        <EntryField id={idFor("address")} label="Address" icon={MapPin} wide>
          <Textarea
            {...field("address")}
            maxLength={1000}
            rows={2}
            placeholder={supplier ? "Office or shipping address" : "Billing or office address"}
          />
        </EntryField>
        <EntryField id={idFor("notes")} label="Internal notes" icon={StickyNote} wide>
          <Textarea
            {...field("notes")}
            maxLength={5000}
            rows={2}
            placeholder={
              supplier ? "Capabilities, lead times or terms" : "Payment terms, preferences or other details"
            }
          />
        </EntryField>
      </fieldset>
      <EntryActions
        onCancel={onCancel}
        action={editing ? "Save changes" : "Create " + kind}
        pending={editing ? "Saving..." : "Creating..."}
        busy={busy}
      />
    </form>
  );
}
