import type { ClientMetricOut } from "../lib/api";
import { CompanyDirectory } from "./CompanyDirectory";
import { CurrencyValues } from "./CompanyUI";

interface ClientsTableProps {
  clients: ClientMetricOut[];
  loading: boolean;
  error: string | null;
}

export function ClientsTable({ clients, ...props }: ClientsTableProps) {
  return (
    <CompanyDirectory
      {...props}
      records={clients}
      kind="Client"
      columns={[
        { label: "Completed", value: (client) => client.completed_transactions },
        { label: "Client value", value: (client) => <CurrencyValues totals={client.value_by_currency} /> },
      ]}
    />
  );
}
