import type { SupplierMetricOut } from "../lib/api";
import { formatEasternDate } from "../lib/dateTime";
import { CompanyDirectory } from "./CompanyDirectory";

interface SuppliersTableProps {
  suppliers: SupplierMetricOut[];
  loading: boolean;
  error: string | null;
}

export function SuppliersTable({ suppliers, ...props }: SuppliersTableProps) {
  return (
    <CompanyDirectory
      {...props}
      records={suppliers}
      kind="Supplier"
      columns={[
        { label: "Sourcing records", value: (supplier) => supplier.sourcing_records },
        { label: "Quotes", value: (supplier) => supplier.quotes },
        {
          label: "Latest quote",
          value: (supplier) =>
            supplier.last_quoted ? (
              <time dateTime={supplier.last_quoted}>{formatEasternDate(supplier.last_quoted)}</time>
            ) : (
              "Not yet quoted"
            ),
        },
      ]}
    />
  );
}
