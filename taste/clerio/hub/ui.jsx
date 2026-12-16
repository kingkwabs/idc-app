import { useRef, useEffect } from 'react'
import { ArrowLeft, X } from 'lucide-react'
import { Building2, ChevronDown, Layers3, Search } from 'lucide-react'
import { clients, suppliers } from './demo'

const active = (row) => row.step !== 15 && row.step !== 17
const money = (value) => '$' + value.toLocaleString('en-US', { maximumFractionDigits: 0 })
const amount = (value) => (value ? money(value) : '—')
const total = (rows) => rows.reduce((n, row) => n + row.value, 0)
const dateLabel = (date, year = false) =>
  date
    ? new Date(date + 'T12:00:00-05:00').toLocaleDateString('en-US', {
        timeZone: 'America/New_York',
        month: 'short',
        day: 'numeric',
        year: year ? 'numeric' : undefined,
      })
    : '—'
function Mark({ name }) {
  const shapes = [
    <path d="m2 16 9-14h6L8 16zm5 5 8-13h6l-8 13z" />,
    <path d="M1 18C9 18 10 3 22 3 13 7 16 22 1 18m4 3c12 0 11-11 18-13-4 6-3 15-18 13M1 15C2 6 8 2 15 3 8 4 9 14 1 15" />,
    <path d="M2 3h6l5 10-3 7zm9 0h5l1 2-3 6zm8 0h4l-8 18h-4z" />,
    <path d="M1 10 12 2l11 8-11 3zM1 13l11 3 11-3v3l-11 3-11-3zm0 5 11 3 11-3-11 6z" />,
  ]
  const supplierMarks = [
    <path d="M1 21 10 3h4l9 18h-5l-6-12-6 12zm9-1 2-5 2 5z" />,
    <path d="M2 10 22 1 9 11h13L2 22l13-10H2z" />,
    <path d="M2 2h6v8l8-5V2h6v20h-6v-9l-8 5v4H2z" />,
    <path d="M2 2h13a7 7 0 0 1 0 14l7 6h-8L2 11h13a2 2 0 0 0 0-4H2z" />,
    <path
      fillRule="evenodd"
      d="M12 1a11 11 0 1 1 0 22 11 11 0 0 1 0-22m0 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12m-2 4h4v4h-4z"
    />,
  ]
  const symbol = shapes[clients.indexOf(name)] || supplierMarks[suppliers.indexOf(name)]
  if (name !== 'All clients' && !symbol) return <Building2 size={20} />
  return name === 'All clients' ? (
    <Layers3 size={23} />
  ) : (
    <svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      {symbol}
    </svg>
  )
}
function PageTitle({ title, kicker, children, artwork, artKey = title.toLowerCase() }) {
  return (
    <div className={artwork ? 'title-row illustrated' : 'title-row'}>
      <div>
        <div className="eyebrow">{kicker}</div>
        <h1>{title}</h1>
      </div>
      {artwork && (
        <div
          aria-hidden="true"
          className={'page-art art-' + artKey}
          dangerouslySetInnerHTML={{ __html: artwork }}
        />
      )}
      <div className="cluster">{children}</div>
    </div>
  )
}
function SearchBox({
  value,
  onChange,
  subject = 'transactions',
  placeholder = 'Search transactions or RFQs',
}) {
  return (
    <label className="search">
      <Search size={18} />
      <input
        type="search"
        aria-label={'Search ' + subject}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}
function Select({ label, value, items, onChange }) {
  return (
    <label className="select">
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {items.map((i) => (
          <option key={i}>{i}</option>
        ))}
      </select>
      <ChevronDown size={14} />
    </label>
  )
}

export { active, amount, total, money, dateLabel, Mark, PageTitle, Select, SearchBox }

function Popover({ title, close, children }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      aria-labelledby="directory-popup"
    >
      <div className="modal-inner">
        <div className="spread">
          <h2 id="directory-popup">{title}</h2>
          <button className="round" onClick={close} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
function Logo({ name }) {
  return (
    <span className="org-logo">
      <Mark name={name} />
    </span>
  )
}
function Pairs({ items }) {
  return (
    <dl>
      {items.map(([label, content]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{content || '—'}</dd>
        </div>
      ))}
    </dl>
  )
}
export const profileLink = (kind, name) => '#' + kind + 's/' + encodeURIComponent(name)
export function DetailTitle({ title, back, label, number, artKey, artwork, children }) {
  return (
    <div className="detail-title">
      <PageTitle
        title={title}
        artwork={artwork}
        artKey={artKey}
        kicker={
          <>
            <a className="back" href={back}>
              <ArrowLeft size={16} />
              {label}
            </a>
            {number && <span className="crumb">/ &nbsp; #{number}</span>}
          </>
        }
      >
        {children}
      </PageTitle>
    </div>
  )
}
export { Popover, Logo, Pairs }
