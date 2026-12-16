import type { ClientCreate, ClientOut } from "../lib/api";
import { CompanyForm, type CompanyFormProps } from "./CompanyForm";

type ClientFormProps = CompanyFormProps<ClientCreate> & { initialClient?: ClientOut };

export function ClientForm({ initialClient, ...props }: ClientFormProps) {
  return <CompanyForm kind="client" initial={initialClient} {...props} />;
}
