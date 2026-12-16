import { useState } from 'react'
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  CircleDollarSign,
  Mail,
  MapPin,
  Plus,
  UserRound,
  Users,
  Warehouse,
} from 'lucide-react'
import { CreateDialog, CreatedNotice } from './entry'
import { quotes } from './demo'
import {
  active,
  amount,
  dateLabel,
  money,
  total,
  Logo,
  profileLink,
  PageTitle,
  SearchBox,
  Select,
} from './ui'
import city from './city.svg'
import ship from './ship.svg'

export const directories = {
  clients: {
    title: 'Clients',
    singular: 'Client',
    kicker: 'Relationships',
    icon: Users,
    artwork: city,
    key: 'client',
  },
  suppliers: {
    title: 'Suppliers',
    singular: 'Supplier',
    kicker: 'Procurement network',
    icon: Warehouse,
    artwork: ship,
    key: 'supplier',
  },
}

export function summarize(profiles, data, key) {
  return profiles
    .map((profile) => {
      const rows = data.filter((r) => r[key] === profile.name)
      const offers =
        key === 'supplier'
          ? quotes.flatMap((quote) => {
              const row = rows.find((r) => r.id === quote.transactionId)
              return row ? [{ ...quote, row }] : []
            })
          : []
      return {
        ...profile,
        rows,
        offers,
        active: rows.filter(active).length,
        completed: rows.filter((r) => r.step === 15).length,
        value: total(rows),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}
function SummaryCard({ icon: Icon, label, value, hint, children }) {
  return (
    <section className="card rollup">
      <h2>
        <Icon size={18} />
        {label}
      </h2>
      <div className="number">{value}</div>
      <small>{hint}</small>
      {children}
    </section>
  )
}

function Summary({ entries, data, config }) {
  const client = config.key === 'client'
  const count = client ? data.filter(active).length : entries.filter((item) => item.active > 0).length
  const denominator = client ? data.length : entries.length
  const valueOf = (r) => (client ? r.value : r.cost)
  const value = data.reduce((sum, r) => sum + valueOf(r), 0)
  const monthly = Array.from({ length: 12 }, (_, index) => {
    const month = '2026-' + String(index + 1).padStart(2, '0')
    return data.filter((r) => r.date.startsWith(month)).reduce((s, r) => s + valueOf(r), 0)
  })
  const max = Math.max(1, ...monthly)
  const share = Math.round((100 * count) / denominator)
  return (
    <div className="rollups">
      <SummaryCard
        icon={config.icon}
        label={config.singular + ' records'}
        value={entries.length}
        hint={client ? 'Registered accounts' : 'Registered vendors'}
      >
        <div className="org-logos" aria-hidden="true">
          {entries.slice(0, 4).map((p) => (
            <Logo key={p.name} name={p.name} />
          ))}
          {entries.length > 4 && <span className="org-logo">+{entries.length - 4}</span>}
        </div>
      </SummaryCard>
      <SummaryCard
        icon={CircleDollarSign}
        label={client ? 'Recorded client value' : 'Supplier PO value'}
        value={money(value)}
        hint={client ? 'Orders and quotes in USD' : 'Purchase orders in USD'}
      >
        <div className="volume" role="img" aria-label="Monthly value by RFQ date in 2026">
          {monthly.map((n, i) => (
            <span
              key={i}
              title={
                dateLabel('2026-' + String(i + 1).padStart(2, '0') + '-01').split(' ')[0] +
                ' 2026 · ' +
                money(n)
              }
            >
              <i style={{ height: Math.max(4, (n / max) * 100) + '%' }} data-empty={!n} />
            </span>
          ))}
        </div>
      </SummaryCard>
      <SummaryCard
        icon={Activity}
        label={client ? 'Active transactions' : 'Engaged suppliers'}
        value={count}
        hint={client ? 'Of ' + denominator + ' transactions' : 'Linked to active work'}
      >
        <div className="dial" style={{ '--share': share + '%' }}>
          {share}%
        </div>
      </SummaryCard>
    </div>
  )
}
function OrganizationTable({ items, config, current, select }) {
  const client = config.key === 'client'
  return (
    <table className="org-table">
      <thead>
        <tr>
          <th>{config.singular}</th>
          <th>Active</th>
          {client ? (
            <>
              <th className="secondary">Completed</th>
              <th>Client value</th>
            </>
          ) : (
            <>
              <th className="secondary">Sourcing records</th>
              <th>Quotes</th>
              <th className="last-offer">Latest quote</th>
            </>
          )}
          <th aria-label="Profile" />
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr
            key={item.name}
            className={item === current ? 'picked' : ''}
            onMouseEnter={() => select(item)}
            onFocus={() => select(item)}
            onClick={(event) => {
              if (!event.target.closest('a')) location.hash = profileLink(config.key, item.name)
            }}
          >
            <td>
              <a
                className="org-name"
                aria-label={'View ' + item.name}
                href={profileLink(config.key, item.name)}
              >
                <Logo name={item.name} />
                <span className="line-item">
                  <strong>{item.name}</strong>
                  <small>{(client ? item.address : item.category) || item.contact || 'New record'}</small>
                </span>
              </a>
            </td>
            <td>
              <span className={'org-active ' + (item.active ? 'green' : 'slate')}>
                <i />
                {item.active}
              </span>
            </td>
            {client ? (
              <>
                <td className="secondary">{item.completed}</td>
                <td>{amount(item.value)}</td>
              </>
            ) : (
              <>
                <td className="secondary">{item.rows.length}</td>
                <td>{item.offers.length}</td>
                <td className="last-offer">
                  {item.offers.length ? dateLabel(item.offers[0].date, true) : 'Not yet quoted'}
                </td>
              </>
            )}
            <td>
              <span className="open-row">
                <ArrowUpRight size={16} />
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
function Profile({ item, config, register }) {
  const client = config.key === 'client'
  // Quotes are newest first. Show the latest revision for each RFQ in the compact profile.
  const history = client
    ? item.rows.map((row) => ({ row, date: row.date, value: row.value }))
    : item.offers.filter(
        (quote, i, offers) => offers.findIndex((q) => q.transactionId === quote.transactionId) === i
      )
  return (
    <>
      <a
        className="profile-title"
        href={profileLink(config.key, item.name)}
        aria-label={'Open ' + item.name + ' profile'}
      >
        <Logo name={item.name} />
        <div>
          <small>{config.singular} profile</small>
          <h3>{item.name}</h3>
        </div>
        <span className="open-row">
          <ArrowUpRight size={17} />
        </span>
      </a>
      <div className="contact">
        <div>
          <UserRound size={17} />
          {item.contact || 'No primary contact'}
        </div>
        <div>
          <Mail size={17} />
          {item.email || 'No email recorded'}
        </div>
        <div>
          <MapPin size={17} />
          {item.address || 'No address recorded'}
        </div>
      </div>
      <div className="profile-log">
        <h2>{client ? 'Recent transactions' : 'Latest quotations'}</h2>
        {history.slice(0, 3).map(({ row, date, value }, index) => (
          <a key={index} href={'#transaction/' + row.id}>
            <span className="line-item">
              <strong>{row.title}</strong>
              <small>
                {row.rfq} · {dateLabel(date)}
              </small>
            </span>
            <span className="money">{amount(value)}</span>
            <ChevronRight size={15} />
          </a>
        ))}
        {!history.length && (
          <p className="empty">{client ? 'No transactions yet.' : 'No quotes recorded.'}</p>
        )}
      </div>
      <button className="pill view-records" onClick={() => register({ [config.key]: item.name })}>
        View transactions ({item.rows.length})<ArrowRight size={16} />
      </button>
    </>
  )
}
export function Directory({ view, data, profiles, onAdd, register, selection, choose }) {
  const config = directories[view]
  const [query, search] = useState('')
  const [filter, filterBy] = useState('All activity')
  const [dialog, setDialog] = useState('')
  const [added, notice] = useState(null)
  const entries = summarize(profiles, data, config.key)
  const items = entries.filter(
    (item) =>
      (filter === 'All activity' || (filter === 'Active' ? item.active > 0 : !item.active)) &&
      [item.name, item.contact, item.address, item.category, item.email]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase())
  )
  const current = items.find((item) => item.name === selection) || items[0]
  const select = (item) => {
    if (item.name !== selection) choose(item.name)
  }
  const save = (entry) => {
    onAdd(entry)
    search('')
    filterBy('All activity')
    notice(entry)
    setDialog('')
  }
  const profile = current && <Profile config={config} item={current} register={register} />
  return (
    <>
      <PageTitle {...config}>
        <button className="pill primary" aria-label={'Add ' + config.key} onClick={() => setDialog('create')}>
          <Plus size={18} />
          Add {config.key}
        </button>
      </PageTitle>
      <main className="well directory">
        <Summary entries={entries} data={data} config={config} />
        <div className="directory-body">
          <section className="card roster">
            <div className="toolbar">
              <h2>
                {config.singular} register <span className="count">{items.length}</span>
              </h2>
              <SearchBox subject={view} placeholder={'Search ' + view} value={query} onChange={search} />
              <Select
                label="Activity"
                value={filter}
                items={['All activity', 'Active', 'No active work']}
                onChange={filterBy}
              />
            </div>
            <OrganizationTable config={config} items={items} current={current} select={select} />
            {!items.length && <div className="empty">No matching {view}.</div>}
          </section>
          <aside className="card profile" aria-live="polite">
            {profile || <p className="empty">Select a record to see its profile.</p>}
          </aside>
        </div>
      </main>
      {dialog && (
        <CreateDialog kind={config.key} profiles={profiles} close={() => setDialog('')} save={save} />
      )}
      {added && <CreatedNotice kind={config.key} item={added} clear={() => notice(null)} />}
    </>
  )
}
