# IDC Energy · Operations Hub design study

Open [the canvas](index.html) to inspect the visual language of the [Behance reference](https://www.behance.net/gallery/232759773/Clerio-CRM-Financial-AI-UX-UI-Dashboard-Design). The private first screen is ignored by Git. Remove source.png before sharing. The canvas has its own comment tool.

Open [the interactive preview](hub.html) to try the redesign. The preview uses the selected charcoal, red and amber direction throughout. It opens on New transaction. Try entering a description, choosing Today and using Add client directly from the draft. The RFQ document is optional. Create the transaction to land on Documents, or cancel and open the [Clients](hub.html#clients) or [Suppliers](hub.html#suppliers) register to try the standalone forms.

Use Upload document in the Documents tab of any transaction. Only the file name, size, category and any PO number are retained for this page session. The prototype never reads the contents or sends them anywhere. It uses the default 8 MB limit and checks extensions. The real service also checks file contents and available storage. Attaching the RFQ at creation is a design proposal. For implementation, account for separate transaction creation and file upload requests so a failed upload can be retried on the same transaction.

Open the [Turbine seal kit](hub.html#transaction/1842) order. Select [Alder Flow](hub.html#suppliers/Alder%20Flow) or [Keta Bay Power](hub.html#clients/Keta%20Bay%20Power) under Linked companies. The corresponding history row or chart bar opens the transaction again. Hover over a desktop directory row for a quick look. Clicking or tapping a row opens the full record. The header explores a simplified one-color IDC mark. The sample is frozen at December 15, 2026 EST. All preview edits reset on reload. Document summaries, the Houston to Tema route and the shipment data are illustrative. No sign-in, network, database or invoice actions are wired up.

## What to bring into the hub

| Surface | Existing code in idc-operations-hub/src | Recommendation |
| --- | --- | --- |
| Overview | App.tsx, components/KPICards.tsx, components/ActiveClientsOverview.tsx | Pilot the raised client selector here. Scope the counts, orders, quotes and queue together. Keep the full client directory searchable beyond the four shown. |
| Transactions | components/TransactionsTable.tsx | Keep search, filters and sorting visible. Try grouping supplier costs and spreads behind Financials so the everyday register stays readable. Keep existing access rules. |
| Clients and Suppliers | components/ClientsPage.tsx, components/SuppliersPage.tsx | Reuse the directory layout and keep distinct metrics. Keep the desktop profile preview and link to the same full record on all devices. |
| Create records | components/CreateTransactionModal.tsx, components/ClientForm.tsx, components/SupplierForm.tsx, components/DocumentUploadForm.tsx | Reuse the existing validation, submission and upload handling. Keep the parent RFQ draft when opening and dismissing the client form. Read the active upload policy from the document register. |
| Company profiles | components/ClientDetailPage.tsx, components/SupplierDetailPage.tsx | Share contact details and history controls. Keep supplier quote revisions and lead times distinct from client values and invoice dates. Use stable database IDs for links. |
| Transaction detail | components/ProgressTracker.tsx, components/TransactionDetail.tsx, lib/workflowStatus.ts | Pair the current step with the next action. Keep the real validation and confirmation flows, including shipment and finance checks. |
| Visual foundations | styles/globals.css, components/ui, components/Sidebar.tsx | Keep one branded header, labeled navigation, admin restrictions and mobile access. |

The preview calculates client totals, shipment ETAs and approval lists over all fictional rows. For production, add client-scoped aggregates and queue queries before using these panels. A page of the transaction register cannot supply accurate cross-page totals. A recorded value uses the client order amount when present, otherwise the client quote. It does not measure collected revenue.

## Edit the preview

The canvas owns the color and type values and the inline fan artwork. The build reads both and bundles the local Urbanist font, four original glass illustrations and a route diagram, the hub's workflow labels, React and Lucide. Change the palette overrides in [hub/hub.css](hub/hub.css), page layouts in [hub/register.css](hub/register.css) and [hub/detail.css](hub/detail.css), navigation in [hub/app.jsx](hub/app.jsx), directory logic in [hub/directory.jsx](hub/directory.jsx), record views in [hub/transaction.jsx](hub/transaction.jsx) and [hub/company.jsx](hub/company.jsx) and fictional records in [hub/demo.js](hub/demo.js).

The four entry forms share [entry.jsx](hub/entry.jsx) and [entry.css](hub/entry.css). The preview imports document category labels and byte formatting directly from the hub.

From the repository root, with the hub's npm dependencies installed, run `node taste/clerio/hub/build.mjs` to regenerate the standalone hub.html. The build does not read the app environment. The generated file is ignored by Git.
