import { HubHero, HubSurface } from "./HubLayout";
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { createClient, fetchClientMetrics, type ClientCreate, type ClientMetricOut } from "../lib/api";
import { ClientKPICards } from "./ClientKPICards";
import { ClientsTable } from "./ClientsTable";
import { CreateClientModal } from "./CreateClientModal";
import { Button } from "./ui/button";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Failed to load clients";
}

export function ClientsPage() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [clients, setClients] = useState<ClientMetricOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void fetchClientMetrics()
      .then((response) => {
        if (!cancelled) setClients(response.items);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(errorMessage(loadError));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleCreateClient = async (payload: ClientCreate) => {
    const created = await createClient(payload);
    setClients((current) =>
      [
        ...current,
        {
          id: created.id,
          name: created.name,
          active_transactions: 0,
          completed_transactions: 0,
          total_revenue: 0,
          value_by_currency: [],
        },
      ].sort((left, right) => left.name.localeCompare(right.name)),
    );
    toast.success(`${created.name} was added`);
  };

  return (
    <>
      <HubHero
        title="Clients"
        eyebrow="Relationships"
        artwork="city"
        actions={
          <Button type="button" aria-label="Add client" onClick={() => setIsModalOpen(true)}>
            <Plus aria-hidden="true" /> Add client
          </Button>
        }
      />
      <HubSurface>
        <div className="hub-grid">
          <ClientKPICards clients={clients} loading={loading} />
          <ClientsTable clients={clients} loading={loading} error={error} />
        </div>
      </HubSurface>
      <CreateClientModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSubmit={handleCreateClient}
      />
    </>
  );
}
