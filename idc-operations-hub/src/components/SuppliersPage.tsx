import { HubHero, HubSurface } from "./HubLayout";
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import {
  createSupplier,
  fetchSupplierMetrics,
  fetchSupplierSummary,
  type SupplierCreate,
  type SupplierMetricOut,
  type SupplierSummary,
} from "../lib/api";
import { CreateSupplierModal } from "./CreateSupplierModal";
import { SupplierKPICards } from "./SupplierKPICards";
import { SuppliersTable } from "./SuppliersTable";
import { Button } from "./ui/button";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Failed to load suppliers";
}

export function SuppliersPage() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [summary, setSummary] = useState<SupplierSummary | null>(null);
  const [suppliers, setSuppliers] = useState<SupplierMetricOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    void Promise.all([fetchSupplierSummary(), fetchSupplierMetrics()])
      .then(([summaryResponse, metricsResponse]) => {
        if (cancelled) return;
        setSummary(summaryResponse);
        setSuppliers(metricsResponse.items);
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setError(errorMessage(loadError));
        setSummary(null);
        setSuppliers([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleCreateSupplier = async (payload: SupplierCreate) => {
    const created = await createSupplier(payload);
    setSuppliers((current) =>
      [
        ...current,
        {
          id: created.id,
          name: created.name,
          sourcing_records: 0,
          active_transactions: 0,
          quotes: 0,
          last_quoted: null,
        },
      ].sort((left, right) => left.name.localeCompare(right.name)),
    );
    setSummary((current) =>
      current ? { ...current, total_suppliers: current.total_suppliers + 1 } : current,
    );
    toast.success(`${created.name} was added`);
  };

  return (
    <>
      <HubHero
        title="Suppliers"
        eyebrow="Procurement network"
        artwork="ship"
        actions={
          <Button type="button" aria-label="Add supplier" onClick={() => setIsModalOpen(true)}>
            <Plus aria-hidden="true" /> Add supplier
          </Button>
        }
      />
      <HubSurface>
        <div className="hub-grid">
          <SupplierKPICards summary={summary} suppliers={suppliers} loading={loading} />
          <SuppliersTable suppliers={suppliers} loading={loading} error={error} />
        </div>
      </HubSurface>
      <CreateSupplierModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSubmit={handleCreateSupplier}
      />
    </>
  );
}
