import { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  ArrowDownUp,
  Bell,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  FileCheck2,
  LayoutGrid,
  ListFilter,
  Plus,
  Search,
  Truck,
  Users,
  Warehouse,
  X,
  ReceiptText,
  Layers3,
  ListChecks,
  History,
} from 'lucide-react'
import { steps, status, Status } from './workflow'
import { Transaction } from './transaction'
import { CreateDialog } from './entry'
import { Company } from './company'
import { clients, contacts, records } from './demo'
import { active, amount, total, money, dateLabel, Mark, PageTitle, Select, SearchBox } from './ui'
import { Directory, directories, summarize } from './directory'
import documents from './documents.svg'

const today = '2026-12-15'
const all = 'All clients'
const inTransit = (rows) => rows.filter((r) => r.step === 12)
const due = (rows) =>
  inTransit(rows)
    .filter((r) => r.eta)
    .sort((a, b) => a.eta.localeCompare(b.eta))
const pending = (rows) => rows.filter((r) => r.step === 5)
const open = (row) => {
  location.hash = 'transaction/' + row.id
}
const areas = [
  ['dashboard', 'Dashboard', LayoutGrid],
  ['transactions', 'Transactions', ReceiptText],
  ['clients', 'Clients', Users],
  ['suppliers', 'Suppliers', Warehouse],
]
const defaults = {
  client: all,
  category: 'All statuses',
  year: 'All years',
  supplier: 'All suppliers',
  query: '',
}
const scopes = {
  Active: active,
  'In transit': (r) => r.step === 12,
  'On hold': (r) => r.step === 16,
  Closed: (r) => r.step === 15,
}
function filterRows(rows, filter) {
  const { client, category, year, supplier, query } = filter
  return rows.filter(
    (r) =>
      (client === all || client === r.client) &&
      (supplier === 'All suppliers' || supplier === r.supplier) &&
      (category === 'All statuses' || (scopes[category] ? scopes[category](r) : status(r) === category)) &&
      (year === 'All years' || r.date.startsWith(year)) &&
      [r.client, r.supplier, r.title, r.rfq, r.clientPO, r.supplierPO, r.id, status(r)]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase())
  )
}
function Brand() {
  return (
    <a href="#dashboard" className="brand" aria-label="IDC Energy dashboard">
      <svg width="42" height="40" viewBox="0 0 48 44" aria-hidden="true" fill="currentColor">
        <path d="M2 0h39L2 2.5zm0 5h28L2 7.5zm0 5h18L2 12.5zm1 16h7v16H3z" />
        <circle cx="6.5" cy="20" r="3.8" fill="var(--sun)" />
        <path fillRule="evenodd" d="M23 17h7v25H20a9.5 9.5 0 1 1 0-19h3zm0 12h-2a3.5 3.5 0 0 0 0 7h2z" />
        <path d="M46 24v6c-3-1-8-2-8 2.5s5 3.5 8 2.5v6c-7 3-15 0-15-8.5s8-11 15-8.5" />
      </svg>
      <span>Energy</span>
    </a>
  )
}
function Round({ icon: Icon, label, onClick, children, extra = '' }) {
  return (
    <button className={'round ' + extra} title={label} aria-label={label} onClick={onClick}>
      <Icon size={18} />
      {children}
    </button>
  )
}
function Header({ view, modal, alerts }) {
  const tab = view === 'transaction' ? 'transactions' : view
  return (
    <header className="top">
      <Brand />
      <nav className="nav" aria-label="Main">
        {areas.map(([key, title, Icon]) => (
          <a key={key} href={'#' + key} aria-current={tab === key ? 'page' : undefined} title={title}>
            <Icon size={17} />
            {title}
          </a>
        ))}
      </nav>
      <div className="tools">
        <Round label="Search transactions" icon={Search} onClick={() => modal('search')} />
        <Round label={'Pending approvals (' + alerts + ')'} icon={Bell} onClick={() => modal('alerts')}>
          {alerts > 0 && <span className="alert" />}
        </Round>
        <button className="avatar" onClick={() => modal('about')} aria-label="About the preview">
          KA
        </button>
      </div>
    </header>
  )
}
function NewButton({ modal }) {
  return (
    <button className="pill primary" aria-label="New transaction" onClick={() => modal('new')}>
      <Plus size={18} />
      New transaction
    </button>
  )
}
function ClientsStrip({ rows, selected, onSelect, register }) {
  const tabs = [clients[0], clients[1], all, clients[2], clients[3]]
  const idx = tabs.indexOf(selected)
  return (
    <div className="client-strip" role="group" aria-label="Dashboard by client">
      {[-2, -1, 0, 1, 2].map((offset) => {
        const name = tabs[(idx + offset + 5) % 5]
        const group = rows.filter((r) => name === all || r.client === name)
        const count = group.filter(active).length
        return (
          <button
            key={name}
            className={offset === 0 ? 'client-tab selected' : 'client-tab'}
            aria-pressed={name === selected}
            aria-label={offset ? 'Show ' + name : 'Open transactions for ' + name}
            onClick={() => (offset ? onSelect(name) : register({ client: name }))}
          >
            <Mark name={name} />
            <span className="client-name">
              {name}
              <small>{count} active</small>
            </span>
            <span className="tiny-open">
              <ArrowUpRight size={16} />
            </span>
            {offset === 0 && (
              <span className="tab-meta">
                Client value <strong>{money(total(group))}</strong>
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
function Ticks({ percent, tone = 'green' }) {
  return <div aria-hidden="true" className={'ticks ' + tone} style={{ '--pct': percent + '%' }} />
}
function Heading({ icon: Icon, label, action, onClick }) {
  return (
    <div className="heading">
      <h2>
        <Icon size={19} />
        {label}
      </h2>
      {onClick && <Round label={action || 'View ' + label} onClick={onClick} icon={ArrowUpRight} />}
    </div>
  )
}
function Metric({ icon, label, hint, value, from, to, part, whole, tone, onClick }) {
  return (
    <section className="card metric">
      <Heading icon={icon} label={label} onClick={onClick} />
      <small>{hint}</small>
      <div className="number">
        {value}
        <span aria-hidden="true" className={'flag ' + tone}>
          <ArrowUpRight size={12} />
        </span>
      </div>
      <div className="spread">
        <small>{from}</small>
        <small>{to}</small>
      </div>
      <Ticks percent={whole ? (part / whole) * 100 : 0} tone={tone} />
    </section>
  )
}
function DeliveryList({ rows }) {
  const [mode, setMode] = useState('Shipments')
  const items = mode === 'Shipments' ? due(rows) : pending(rows)
  return (
    <section className="card queue">
      <Heading icon={ListChecks} label="Up next" />
      <div className="segments">
        {['Shipments', 'Approvals'].map((t, i) => (
          <button key={t} aria-pressed={mode === t} onClick={() => setMode(t)}>
            {t} <span>{(i ? pending(rows) : due(rows)).length}</span>
          </button>
        ))}
      </div>
      <div className="queue-list">
        {items.map((r) => (
          <button className="delivery" key={r.id} onClick={() => open(r)}>
            {mode === 'Shipments' ? (
              <time dateTime={r.eta}>
                <span>{dateLabel(r.eta).split(' ')[0]}</span>
                {Number(r.eta.slice(-2))}
              </time>
            ) : (
              <span className="stamp">
                <FileCheck2 size={21} />
              </span>
            )}
            <span className="line-item">
              <strong>{r.title}</strong>
              <small>{r.client}</small>
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
        {!items.length && <p className="empty">No pending {mode.toLowerCase()} for this client.</p>}
      </div>
      {mode === 'Shipments' && items.length > 0 && (
        <div className="schedule">
          <div className="spread">
            <small>Expected arrivals</small>
            <small>Dec 15 – 22</small>
          </div>
          <div className="arrival-chart">
            {Array.from({ length: 8 }, (_, i) => {
              const day = String(i + 15)
              const n = items.filter((r) => r.eta === '2026-12-' + day).length
              return (
                <div
                  key={day}
                  aria-label={'Dec ' + day + ', ' + n + ' expected'}
                  title={'Dec ' + day + ' · ' + n + ' expected'}
                >
                  <div className="lines">
                    {[12, 29, 47, 58, 50, 35, 24, 15].map((h, j) => (
                      <b className={n ? 'live' : ''} key={j} style={{ height: n ? h : 8 }} />
                    ))}
                  </div>
                  <small>{day}</small>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}
function Recent({ rows, go }) {
  return (
    <section className="card recent">
      <div className="heading">
        <h2>
          <History size={19} />
          Recent transactions
        </h2>
        <button className="plain" onClick={go}>
          View all <ArrowUpRight size={15} />
        </button>
      </div>
      <div className="recent-grid recent-labels">
        <span>Transaction</span>
        <span>Client</span>
        <span>Status</span>
        <span>Client value</span>
        <span />
      </div>
      {rows.slice(0, 5).map((r) => (
        <button key={r.id} className="recent-grid recent-row" onClick={() => open(r)}>
          <span className="line-item">
            <strong>{r.title}</strong>
            <small>
              {r.rfq || 'Draft'} · {dateLabel(r.date)}
            </small>
          </span>
          <span className="client">
            <Mark name={r.client} />
            {r.client}
          </span>
          <Status row={r} />
          <span className="money">{amount(r.value)}</span>
          <ChevronRight size={16} />
        </button>
      ))}
    </section>
  )
}
function Dashboard({ data, client, setClient, modal, register }) {
  const rows = data.filter((r) => client === all || r.client === client)
  const count = rows.filter(active).length
  const value = total(rows)
  const orders = total(rows.filter((r) => r.clientPO))
  const deliveries = inTransit(rows)
  const arrivals = due(rows)
  const week = arrivals.filter((r) => r.eta <= '2026-12-20').length
  return (
    <>
      <div className="sky-stage">
        <div className="fan" dangerouslySetInnerHTML={{ __html: GLASS_FAN }} />
        <div className="hero">
          <div>
            <span className="eyebrow">Tuesday, December 15</span>
            <h1>Operations hub</h1>
          </div>
          <div className="cluster">
            <button className="glass pill date" onClick={() => modal('calendar')}>
              <CalendarDays size={16} />
              Dec 2026
              <ChevronDown size={14} />
            </button>
            <NewButton modal={modal} />
          </div>
        </div>
        <ClientsStrip rows={data} selected={client} onSelect={setClient} register={register} />
      </div>
      <main className="well dashboard">
        <div className="work">
          <div className="metrics">
            <Metric
              label="Active transactions"
              icon={Layers3}
              hint={'Across ' + rows.length + ' transactions'}
              value={count}
              from={count + ' active'}
              to={rows.length - count + ' closed'}
              part={count}
              whole={rows.length}
              tone="green"
              onClick={() => register({ client, category: 'Active' })}
            />
            <Metric
              label="Client value"
              icon={CircleDollarSign}
              hint="Orders and quotes in USD"
              value={money(value)}
              from={money(orders) + ' ordered'}
              to={money(value - orders) + ' quoted'}
              part={orders}
              whole={value}
              tone="blue"
              onClick={() => register({ client })}
            />
            <Metric
              label="In transit"
              icon={Truck}
              hint={arrivals.length ? 'Next arrival ' + dateLabel(arrivals[0].eta) : 'No scheduled arrivals'}
              value={deliveries.length}
              from={week + ' this week'}
              to={
                arrivals.length !== deliveries.length
                  ? deliveries.length - week + ' other'
                  : deliveries.length - week + ' later'
              }
              part={week}
              whole={deliveries.length}
              tone="gold"
              onClick={() => register({ client, category: 'In transit' })}
            />
          </div>
          <Recent rows={rows} go={() => register({ client })} />
        </div>
        <DeliveryList rows={rows} />
      </main>
    </>
  )
}

function Register({ data, modal, filters, setFilters, clientNames }) {
  const [sort, setSort] = useState('date')
  const [dir, setDir] = useState(-1)
  const [financial, setFinancial] = useState(false)
  const change = (key, value) => setFilters({ ...filters, [key]: value })
  const rows = filterRows(data, filters).sort(
    (a, b) => dir * (typeof a[sort] === 'number' ? a[sort] - b[sort] : a[sort].localeCompare(b[sort]))
  )
  const years = [...new Set(data.map((r) => r.date.slice(0, 4)))].sort().reverse()
  const sorted = [
    ['date', 'RFQ date'],
    ['client', 'Client'],
    ['title', 'Description'],
    ['step', 'Status'],
    ['value', 'Client value'],
  ]
  const chosen = Object.keys(defaults).some((k) => filters[k] !== defaults[k])
  const SortIcon = dir === 1 ? ArrowUp : ArrowDown
  return (
    <>
      <PageTitle title="Transactions" kicker="RFQs and purchase orders" artwork={documents}>
        <NewButton modal={modal} />
      </PageTitle>
      <div className="scope-tabs" role="group" aria-label="Filter by workflow">
        {['All transactions', ...Object.keys(scopes)].map((label) => {
          const category = label === 'All transactions' ? 'All statuses' : label
          const count = filterRows(data, { ...filters, category }).length
          return (
            <button
              key={label}
              aria-pressed={filters.category === category}
              onClick={() => change('category', category)}
            >
              {label === 'All transactions' ? (
                <b>
                  All<em> transactions</em>
                </b>
              ) : (
                label
              )}
              <span>{count}</span>
            </button>
          )
        })}
      </div>
      <main className="well ledger">
        <section className="card register">
          <div className="toolbar">
            <SearchBox value={filters.query} onChange={(v) => change('query', v)} />
            <div className="filters">
              <Select
                label="Client"
                value={filters.client}
                items={[all, ...clientNames]}
                onChange={(v) => change('client', v)}
              />
              <Select
                label="Status"
                value={filters.category}
                items={[
                  'All statuses',
                  ...Object.keys(scopes),
                  ...steps
                    .filter((s, i) => data.some((r) => r.step === i + 1) && i !== 15)
                    .map((s) => s.label),
                ]}
                onChange={(v) => change('category', v)}
              />
              <Select
                label="RFQ year"
                value={filters.year}
                items={['All years', ...years]}
                onChange={(v) => change('year', v)}
              />
              <button
                className="pill financial-view"
                onClick={() => setFinancial(!financial)}
                aria-pressed={financial}
              >
                <ListFilter size={16} />
                {financial ? 'Overview' : 'Financials'}
              </button>
            </div>
          </div>
          <div className="table-meta">
            <h2>
              {chosen ? 'Filtered transactions' : 'Transaction register'}{' '}
              <span className="count">{rows.length}</span>
            </h2>
            {filters.supplier !== defaults.supplier && <span>{filters.supplier}</span>}
            {chosen && (
              <button className="plain" onClick={() => setFilters(defaults)}>
                Clear filters <X size={15} />
              </button>
            )}
            <span className="subtotal">
              Client value <strong>{money(total(rows))}</strong>
            </span>
          </div>
          <div className="table-wrap">
            <table className={financial ? 'finance' : ''}>
              <thead>
                <tr>
                  {sorted
                    .filter(([key]) => !financial || !['step', 'date'].includes(key))
                    .map(([key, label]) => (
                      <th
                        key={key}
                        className={key === 'value' ? 'num' : ''}
                        aria-sort={sort === key ? (dir > 0 ? 'ascending' : 'descending') : 'none'}
                      >
                        <button
                          onClick={() => {
                            setSort(key)
                            setDir(key === sort ? -dir : key === 'value' || key === 'date' ? -1 : 1)
                          }}
                        >
                          {label}
                          {key === sort ? <SortIcon size={14} /> : <ArrowDownUp size={12} />}
                        </button>
                      </th>
                    ))}
                  {financial && (
                    <>
                      <th className="num">Supplier PO</th>
                      <th className="num">Value spread</th>
                      <th className="num">Spread %</th>
                    </>
                  )}
                  <th>Supplier</th>
                  <th aria-label="Open" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} onClick={() => open(r)}>
                    {!financial && <td>{dateLabel(r.date, true)}</td>}
                    <td>
                      <span className="client">
                        <Mark name={r.client} />
                        {r.client}
                      </span>
                    </td>
                    <td>
                      <a href={'#transaction/' + r.id} className="line-item">
                        <strong>{r.title}</strong>
                        <small>{r.rfq || 'RFQ pending'}</small>
                      </a>
                    </td>
                    {!financial && (
                      <td>
                        <Status row={r} />
                      </td>
                    )}
                    <td className="num">{amount(r.value)}</td>
                    {financial && (
                      <>
                        <td className="num">{amount(r.cost)}</td>
                        <td className="num">{r.cost ? money(r.value - r.cost) : '—'}</td>
                        <td className="num">
                          {r.cost && r.value ? (((r.value - r.cost) / r.value) * 100).toFixed(1) + '%' : '—'}
                        </td>
                      </>
                    )}
                    <td>{r.supplier || '—'}</td>
                    <td>
                      <span className="open-row">
                        <ArrowUpRight size={16} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!rows.length && <div className="empty">No transactions match these filters.</div>}
        </section>
      </main>
    </>
  )
}

function Overlay({ kind, close, data, row, submit, register }) {
  const dialog = useRef(null)
  const [query, setQuery] = useState('')
  useEffect(() => {
    const el = dialog.current
    el.showModal()
    el.querySelector('input')?.focus()
    return () => el.close()
  }, [])
  const titles = {
    step: 'Change status',
    about: 'IDC Energy',
    alerts: 'Pending approvals',
    search: 'Search transactions',
    calendar: 'December 2026',
  }
  const matches =
    kind === 'calendar'
      ? due(data)
      : kind === 'alerts'
      ? pending(data)
      : filterRows(data, { ...defaults, query })
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      onKeyDown={(e) => {
        if (e.key === 'Escape') close()
      }}
      aria-labelledby="modal-title"
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <div className="modal-inner">
        <div className="spread">
          <h2 id="modal-title">{titles[kind]}</h2>
          <Round icon={X} label="Close" onClick={close} />
        </div>
        {kind === 'about' ? (
          <>
            <p>Operations Hub design preview · December 15, 2026</p>
            <p>All records are fictional. The preview runs offline. Reload to reset any changes.</p>
          </>
        ) : kind === 'step' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submit(Object.fromEntries(new FormData(e.currentTarget)))
            }}
          >
            <p>
              {row.title} · {status(row)}
            </p>
            <label>
              New status
              <select name="step" defaultValue={row.step < 15 ? row.step + 1 : row.step}>
                {steps.map((s, i) => (
                  <option value={i + 1} key={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <small>Preview only. Changes reset on reload.</small>
            <button className="pill dark" type="submit">
              Confirm status
              <ArrowRight size={16} />
            </button>
          </form>
        ) : (
          <>
            {kind === 'search' && <SearchBox value={query} onChange={setQuery} />}
            {kind === 'calendar' && <p>Upcoming arrivals this month</p>}
            <div className="results">
              {matches.map((r) => (
                <button
                  key={r.id}
                  className="result"
                  onClick={() => {
                    close()
                    open(r)
                  }}
                >
                  <span className="line-item">
                    <strong>{r.title}</strong>
                    <small>
                      {r.client} · {r.rfq}
                    </small>
                  </span>
                  {kind === 'calendar' ? dateLabel(r.eta) : amount(r.value)}
                  <ArrowUpRight size={17} />
                </button>
              ))}
              {!matches.length && <p className="empty">No matching records.</p>}
            </div>
            <button
              className="plain"
              onClick={() => {
                close()
                register({
                  query,
                  category:
                    kind === 'alerts' ? steps[4].label : kind === 'calendar' ? 'In transit' : 'All statuses',
                })
              }}
            >
              View in transactions <ArrowRight size={16} />
            </button>
          </>
        )}
      </div>
    </dialog>
  )
}

function App() {
  const [path, setPath] = useState(location.hash.slice(1) || 'transactions')
  const [book, setBook] = useState(contacts)
  const clientNames = book.clients.map((profile) => profile.name)
  const [data, setData] = useState(records)
  const [selected, setSelected] = useState({ clients: '', suppliers: '' })
  const [history, setHistory] = useState({})
  const [client, setClient] = useState(all)
  const [filters, setFilters] = useState(defaults)
  const [overlay, modal] = useState(location.hash ? '' : 'new')
  const previous = useRef('')
  const [key, id] = path.split('/')
  const findCompany = (view, name) =>
    (view === 'clients' || view === 'suppliers') &&
    book[view].find((p) => encodeURIComponent(p.name) === name)
  const profile = findCompany(key, id)
  const [origin, originId] = previous.current.split('/')
  const source = findCompany(origin, originId)
  const row = key === 'transaction' && data.find((r) => r.id === Number(id))
  const view = row ? 'transaction' : areas.some(([k]) => k === key) ? key : 'transactions'
  useEffect(() => {
    function change() {
      previous.current = path
      setPath(location.hash.slice(1) || 'transactions')
      modal('')
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [path])
  function register(selection) {
    setFilters({ ...defaults, ...selection })
    location.hash = 'transactions'
  }
  function addCompany(view, entry) {
    setBook((prev) => ({ ...prev, [view]: [...prev[view], entry] }))
    setSelected((prev) => ({ ...prev, [view]: entry.name }))
  }
  function submit(values) {
    if (overlay === 'new') {
      const record = {
        id: Math.max(...data.map((r) => r.id)) + 1,
        client: values.client,
        title: values.title.trim(),
        date: values.date,
        step: 1,
        files: values.file ? [{ category: 'rfq', file: values.file }] : [],
        supplier: '',
        value: 0,
        cost: 0,
        rfq: '',
        clientPO: '',
        supplierPO: '',
        eta: '',
        tracking: '',
        shipped: '',
      }
      setData([record, ...data].sort((a, b) => b.date.localeCompare(a.date)))
      setFilters(defaults)
      open(record)
    } else {
      const step = Number(values.step)
      setData(data.map((r) => (r === row ? { ...row, step } : r)))
      if (step !== row.step)
        setHistory({ ...history, [id]: [[steps[step - 1].label, today], ...(history[id] || [])] })
    }
    modal('')
  }
  return (
    <div className="app idc">
      <div className="sky">
        <Header view={view} modal={modal} alerts={pending(data).length} />
        {view === 'dashboard' ? (
          <Dashboard data={data} client={client} setClient={setClient} modal={modal} register={register} />
        ) : view === 'transactions' ? (
          <Register
            clientNames={clientNames}
            data={data}
            filters={filters}
            setFilters={setFilters}
            modal={modal}
          />
        ) : row ? (
          <Transaction
            key={row.id}
            row={row}
            book={book}
            modal={modal}
            saveRecord={(updated) => setData(data.map((r) => (r === row ? { ...r, ...updated } : r)))}
            history={history[id] || []}
            back={
              '#' +
              (source || areas.some(([k]) => k === previous.current) ? previous.current : 'transactions')
            }
            label={source?.name || areas.find(([k]) => k === origin)?.[1] || 'Transactions'}
          />
        ) : profile ? (
          <Company
            key={path}
            config={directories[view]}
            item={summarize([profile], data, directories[view].key)[0]}
            save={(changes) =>
              setBook((current) => ({
                ...current,
                [view]: current[view].map((p) => (p === profile ? { ...p, ...changes } : p)),
              }))
            }
          />
        ) : (
          <Directory
            key={view}
            view={view}
            selection={selected[view]}
            choose={(name) => setSelected((current) => ({ ...current, [view]: name }))}
            data={data}
            register={register}
            profiles={book[view]}
            onAdd={(entry) => addCompany(view, entry)}
          />
        )}
      </div>
      <footer>IDC Energy · Design preview · Fictional data</footer>
      {overlay === 'new' ? (
        <CreateDialog
          kind="transaction"
          profiles={book.clients}
          close={() => modal('')}
          save={submit}
          addClient={(entry) => addCompany('clients', entry)}
          today={today}
        />
      ) : (
        overlay && (
          <Overlay
            kind={overlay}
            close={() => modal('')}
            data={data}
            row={row}
            submit={submit}
            register={register}
          />
        )
      )}
    </div>
  )
}
createRoot(document.getElementById('root')).render(<App />)
