import type { SupplierCreate, SupplierOut } from "../lib/api";
import { CompanyForm, type CompanyFormProps } from "./CompanyForm";

type SupplierFormProps = CompanyFormProps<SupplierCreate> & { initialSupplier?: SupplierOut };

export function SupplierForm({ initialSupplier, ...props }: SupplierFormProps) {
  return <CompanyForm kind="supplier" initial={initialSupplier} {...props} />;
}
