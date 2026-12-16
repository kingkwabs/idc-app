import { useState } from 'react'
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  FileText,
  Globe,
  Mail,
  MapPin,
  Pencil,
  Phone,
  StickyNote,
} from 'lucide-react'
import { invoices, quoteDetails } from './demo'
import { active, amount, dateLabel, money, DetailTitle, Logo, Popover, SearchBox, Select } from './ui'
import { Status } from './workflow'

function ValueChart({ entries, client }) {
  const [point, highlight] = useState(null)
  if (!entries.length) return <div className="empty">No values recorded yet.</div>
  const selected = point ?? entries.length - 1
  const peak = Math.max(1, ...entries.map((e) => e.value))
  return (
    <div className="value-chart">
      <div className="spread">
        <small>{client ? 'Value by RFQ' : 'Quotation history'}</small>
        <small>USD</small>
      </div>
      <div className="bars" onMouseLeave={() => highlight(null)} onBlur={() => highlight(null)}>
        {entries.map(({ value, date, row }, i) => (
          <a
            key={i}
            href={'#transaction/' + row.id}
            onMouseEnter={() => highlight(i)}
            onFocus={() => highlight(i)}
            aria-label={row.title + ' · ' + dateLabel(date, true) + ' · ' + amount(value)}
            className={selected === i ? 'hot' : ''}
          >
            <i style={{ height: (value ? Math.max(3, (100 * value) / peak) : 0) + '%' }}>
              {selected === i && (
                <span className={i === 0 ? 'first' : i === entries.length - 1 ? 'last' : ''}>
                  {amount(value)}
                </span>
              )}
            </i>
          </a>
        ))}
      </div>
      <div className="spread">
        <small>{dateLabel(entries[0].date, true)}</small>
        <small>{entries.length > 1 ? dateLabel(entries.at(-1).date, true) : ''}</small>
      </div>
    </div>
  )
}
function AccountSummary({ item, client }) {
  const series = client ? item.rows.map((row) => ({ row, date: row.date, value: row.value })) : item.offers
  const stats = client
    ? [
        ['Transactions', item.rows.length],
        ['Active', item.active],
        ['Completed', item.completed],
      ]
    : [
        ['Sourcing records', item.rows.length],
        ['Active', item.active],
        ['Quotations', item.offers.length],
      ]
  const latest = item.offers[0]
  const Icon = client ? CircleDollarSign : FileText
  return (
    <section className="card account-overview">
      <div className="account-numbers">
        <h2>
          <Icon size={20} />
          {client ? 'Recorded client value' : 'Latest quotation'}
        </h2>
        <div className="number">{client ? money(item.value) : amount(latest?.value)}</div>
        <small>
          {client
            ? 'Orders and proposals in USD'
            : latest
            ? latest.row.title + ' · ' + dateLabel(latest.date, true)
            : 'No quotations received'}
        </small>
        <div className="account-stats">
          {stats.map(([key, val]) => (
            <div key={key}>
              <strong>{val}</strong>
              <small>{key}</small>
            </div>
          ))}
        </div>
      </div>
      <ValueChart entries={series.slice().reverse()} client={client} />
    </section>
  )
}
function Contact({ item, show }) {
  const info = [
    [Mail, item.email],
    [Phone, item.phone],
    [MapPin, item.address],
    [Globe, item.website],
  ]
  return (
    <aside className="card contact-card">
      <div className="person">
        <Logo name={item.name} />
        <div className="line-item">
          <small>Primary contact</small>
          <h3>{item.contact || 'Not recorded'}</h3>
        </div>
        <button className="round" aria-label="View internal notes" title="Internal notes" onClick={show}>
          <StickyNote size={18} />
        </button>
      </div>
      <div className="contact">
        {info
          .filter(([, v]) => v)
          .map(([Icon, v], i) => (
            <div key={i}>
              <Icon size={17} />
              {v}
            </div>
          ))}
        {!info.some(([, v]) => v) && <small>No contact details recorded.</small>}
      </div>
    </aside>
  )
}

function EditProfile({ item, client, action }) {
  const fields = [
    ['contact', 'Primary contact'],
    ['email', 'Email', 'email'],
    ['phone', 'Phone', 'tel'],
    ['address', 'Address'],
    ...(client
      ? []
      : [
          ['category', 'Category'],
          ['website', 'Website'],
        ]),
  ]
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        action(Object.fromEntries(new FormData(e.currentTarget)))
      }}
    >
      {fields.map(([k, label, t]) => (
        <label key={k}>
          {label}
          <input name={k} type={t || 'text'} defaultValue={item[k]} maxLength={100} />
        </label>
      ))}
      <label>
        Internal notes
        <textarea name="notes" rows={3} maxLength={600} defaultValue={item.notes} />
      </label>
      <small>Preview only. Changes reset on reload.</small>
      <button className="pill dark">Save changes</button>
    </form>
  )
}
function OfferList({ offers }) {
  if (!offers.length) return <small>Awaiting quote</small>
  return (
    <div className="offer-list">
      {offers.map(({ date, value, transactionId }) => {
        const [lead, note] = quoteDetails[transactionId + '/' + date] || []
        return (
          <div key={date} title={note}>
            <strong>{amount(value)}</strong>
            <small>
              {dateLabel(date)}
              {lead ? ' · ' + lead : ''}
            </small>
          </div>
        )
      })}
    </div>
  )
}
function CompanyHistory({ item, client }) {
  const [query, search] = useState('')
  const [status, setStatus] = useState('All activity')
  const [page, setPage] = useState(0)
  const perPage = 4
  const rows = item.rows.filter(
    (row) =>
      (status === 'All activity' || (status === 'Active' ? active(row) : row.step === 15)) &&
      [row.title, row.rfq, row.client, row.clientPO]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase().trim())
  )
  const start = page * perPage,
    end = Math.min(rows.length, start + perPage)
  const headers = client
    ? ['Transaction and RFQ', 'RFQ date', 'Client PO', 'Status', 'Recorded value', 'Invoice date']
    : ['Product or request', 'Client and RFQ', 'RFQ date', 'Status', 'Quotations']
  return (
    <section className="card order-history">
      <div className="toolbar">
        <h2>
          {client ? 'Transaction history' : 'Products and quotations'}{' '}
          <span className="count">{rows.length}</span>
        </h2>
        <SearchBox
          value={query}
          onChange={(v) => {
            search(v)
            setPage(0)
          }}
          placeholder={client ? 'Search transactions' : 'Search products or RFQs'}
          subject={client ? 'transaction history' : 'products or RFQs'}
        />
        <Select
          label="Activity"
          value={status}
          items={['All activity', 'Active', 'Completed']}
          onChange={(v) => {
            setStatus(v)
            setPage(0)
          }}
        />
      </div>
      <table className={client ? 'orders' : 'offers'}>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
            <th aria-label="Open" />
          </tr>
        </thead>
        <tbody>
          {rows.slice(start, end).map((r) => (
            <tr
              key={r.id}
              onClick={(e) => {
                if (!e.target.closest('a')) location.hash = 'transaction/' + r.id
              }}
            >
              <td>
                <a href={'#transaction/' + r.id} className="line-item">
                  <strong>{r.title}</strong>
                  <small>{client ? r.rfq || 'RFQ pending' : r.supplierPO || 'No PO yet'}</small>
                </a>
              </td>
              {!client && (
                <td>
                  <span className="line-item">
                    {r.client}
                    <small>{r.rfq}</small>
                  </span>
                </td>
              )}
              <td className="rfq-date">{dateLabel(r.date, true)}</td>
              {client && <td>{r.clientPO || '—'}</td>}
              <td className="order-state">
                <Status row={r} />
              </td>
              <td className="order-cost">
                {client ? (
                  <>
                    <strong>{amount(r.value)}</strong>
                    <small>{r.clientPO ? 'Client PO' : r.value ? 'Proposal' : 'Pending'}</small>
                  </>
                ) : (
                  <OfferList offers={item.offers.filter((q) => q.transactionId === r.id)} />
                )}
              </td>
              {client && <td className="invoiced">{dateLabel(invoices[r.id], true)}</td>}
              <td>
                <span className="open-row">
                  <ArrowUpRight size={16} />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length ? (
        <p className="empty">{item.rows.length ? 'No matching records.' : 'No transactions yet.'}</p>
      ) : (
        rows.length > perPage && (
          <div className="spread pagination">
            <small>
              Showing {start + 1}–{end} of {rows.length}
            </small>
            <div className="cluster">
              <button
                className="round"
                aria-label="Previous page"
                disabled={!page}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                className="round"
                aria-label="Next page"
                disabled={end === rows.length}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )
      )}
    </section>
  )
}
export function Company({ config, item, save }) {
  const [dialog, show] = useState('')
  const client = config.key === 'client'
  const kind = config.key + 's'
  return (
    <>
      <DetailTitle
        title={item.name}
        artwork={config.artwork}
        artKey={kind}
        back={'#' + kind}
        label={config.title}
      >
        {item.category && <span className="pill glass category">{item.category}</span>}
        <button className="pill primary" aria-label={'Edit ' + config.key} onClick={() => show('edit')}>
          <Pencil size={16} />
          Edit {config.key}
        </button>
      </DetailTitle>
      <main className="well account">
        <AccountSummary item={item} client={client} />
        <Contact item={item} show={() => show('notes')} />
        <CompanyHistory item={item} client={client} />
      </main>
      {dialog && (
        <Popover title={dialog === 'notes' ? 'Internal notes' : 'Edit ' + config.key} close={() => show('')}>
          {dialog === 'notes' ? (
            <div className="notes">
              <small>{item.name}</small>
              <p>{item.notes || 'No internal notes yet.'}</p>
              <button className="pill dark" onClick={() => show('edit')}>
                Edit profile
              </button>
            </div>
          ) : (
            <EditProfile
              item={item}
              client={client}
              action={(v) => {
                save(v)
                show('')
              }}
            />
          )}
        </Popover>
      )}
    </>
  )
}
