import { useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  ClipboardList,
  FileText,
  FolderOpen,
  History,
  LayoutGrid,
  Link2,
  Package,
  Pencil,
  Plane,
  Route,
  Truck,
  Upload,
} from 'lucide-react'
import { CreateDialog } from './entry'
import { documentCategories, formatBytes } from '../../../idc-operations-hub/src/lib/documents'
import { quotes, quoteDetails, routes } from './demo'
import { DetailTitle, Logo, Pairs, Popover, amount, dateLabel, money, profileLink } from './ui'
import { status, steps } from './workflow'
import documents from './documents.svg'
import rotor from './rotor.svg'
import route from './route.svg'
import ship from './ship.svg'

const refs = [
  ['rfq', 'RFQ number'],
  ['clientPO', 'Client PO'],
  ['supplierPO', 'Supplier PO'],
]
const stages = ['RFQ', 'Proposal', 'Orders', 'Delivery', 'Closeout']
const sections = [
  ['Overview', LayoutGrid],
  ['Documents', FolderOpen],
  ['Shipment', Truck],
  ['Financials', CircleDollarSign],
  ['Activity', History],
]
const longDate = (date) => dateLabel(date, true)

function Workflow({ row, show }) {
  const paused = row.step > 15
  const next = row.step < 15 && steps[row.step]
  return (
    <section className="card process">
      <div className="spread">
        <h2>
          <Route size={20} />
          Workflow
        </h2>
        <button className="plain" onClick={show}>
          {paused ? 'View steps' : 'Step ' + row.step + ' of 15'}
          <ChevronDown size={15} />
        </button>
      </div>
      <h3>{status(row)}</h3>
      <div className="stage-bar">
        {stages.map((stage, i) => (
          <div className={i === Math.floor((row.step - 1) / 3) ? 'current' : ''} key={stage}>
            <div className="stepper">
              {steps.slice(i * 3, i * 3 + 3).map(({ label }, j) => {
                const n = i * 3 + j + 1
                return (
                  <span
                    key={label}
                    title={label}
                    className={paused ? '' : n < row.step ? 'past' : n === row.step ? 'now' : ''}
                  />
                )
              })}
            </div>
            <small>{stage}</small>
          </div>
        ))}
      </div>
      <div className="next-stage">
        {next ? (
          <>
            <span>Next step</span>
            <ArrowRight size={16} />
            {next.label}
          </>
        ) : row.step === 15 ? (
          'All workflow steps complete'
        ) : (
          steps[row.step - 1].description
        )}
      </div>
    </section>
  )
}
function AllSteps({ row }) {
  return (
    <ol className="all-steps">
      {steps.slice(0, 15).map(({ label }, i) => (
        <li
          key={label}
          className={row.step > 15 ? '' : i + 1 === row.step ? 'present' : i + 1 < row.step ? 'done' : ''}
        >
          <span>{row.step <= 15 && i + 1 < row.step ? <Check size={16} /> : i + 1}</span>
          {label}
        </li>
      ))}
    </ol>
  )
}
function Companies({ row, book }) {
  return (
    <section className="card connected">
      <h2>
        <Link2 size={20} />
        Linked companies
      </h2>
      {['client', 'supplier'].map((kind) => {
        const org = book[kind + 's'].find((item) => item.name === row[kind])
        if (!org)
          return (
            <div key={kind} className="no-supplier">
              No supplier linked yet
            </div>
          )
        return (
          <a key={kind} href={profileLink(kind, org.name)}>
            <Logo name={org.name} />
            <span className="line-item">
              <small>{kind === 'client' ? 'Client' : 'Supplier'}</small>
              <strong>{org.name}</strong>
            </span>
            <span className="open-row">
              <ArrowUpRight size={17} />
            </span>
          </a>
        )
      })}
    </section>
  )
}
function References({ row, edit }) {
  return (
    <section className="card references">
      <div className="spread">
        <h2>
          <ClipboardList size={20} />
          Order details
        </h2>
        <button className="round" aria-label="Edit references" onClick={edit}>
          <Pencil size={15} />
        </button>
      </div>
      <Pairs
        items={[
          [row.clientPO ? 'Client PO value' : 'Client proposal', amount(row.value)],
          ['RFQ received', longDate(row.date)],
          ...refs.map(([key, label]) => [label, row[key]]),
        ]}
      />
    </section>
  )
}
function EditReferences({ row, save }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        save(Object.fromEntries(new FormData(e.currentTarget)))
      }}
    >
      {refs.map(([key, label]) => (
        <label key={key}>
          {label}
          <input name={key} defaultValue={row[key]} maxLength={32} />
        </label>
      ))}
      <small>Preview only. Changes reset on reload.</small>
      <button className="pill dark">Save references</button>
    </form>
  )
}
function Shipment({ row, expand }) {
  const trip = routes[row.id]
  const Icon = trip ? Plane : Truck
  const done = row.step >= 13 && row.step <= 15
  return (
    <section className="card shipment">
      <div className="spread">
        <h2>
          <Icon size={20} />
          Shipment
        </h2>
        {expand && (
          <button className="plain" onClick={expand}>
            View shipment
            <ArrowUpRight size={16} />
          </button>
        )}
      </div>
      {row.shipped ? (
        <>
          <div className="dispatch">
            {trip ? (
              <div className="map" aria-hidden="true" dangerouslySetInnerHTML={{ __html: route }} />
            ) : (
              <div className="ship-art" dangerouslySetInnerHTML={{ __html: ship }} />
            )}
            <div className="dispatch-data">
              <small>{done ? 'Shipment ETA' : 'Estimated arrival'}</small>
              <strong>{longDate(row.eta)}</strong>
              {trip && (
                <div className="itinerary">
                  {trip.from}
                  <ArrowRight size={16} />
                  {trip.to}
                </div>
              )}
              <div className="tracking">
                <Package size={16} />
                {row.tracking}
              </div>
            </div>
          </div>
          <div className="spread flight-bottom">
            <small>
              Shipped <b>{longDate(row.shipped)}</b>
            </small>
            <span className={'status ' + (done ? 'green' : row.step === 12 ? 'blue' : 'slate')}>
              <i />
              {done ? 'Delivery docs submitted' : row.step === 12 ? 'In transit' : status(row)}
            </span>
          </div>
          {!expand && (
            <Pairs
              items={[
                ['Carrier', trip?.carrier],
                ['Tracking number', row.tracking],
                ['Lead time', trip?.lead],
                ['Shipped', longDate(row.shipped)],
                ['Estimated arrival', longDate(row.eta)],
              ]}
            />
          )}
        </>
      ) : (
        <div className="empty">
          <Package size={32} />
          <p>No shipment recorded for this transaction.</p>
        </div>
      )}
    </section>
  )
}
function Documents({ row, save }) {
  const [upload, setUpload] = useState(false)
  const [selected, choose] = useState(null)
  const initial = [
    { category: 'rfq', label: 'Client request', ref: row.rfq },
    { category: 'client-po', label: 'Client purchase order', ref: row.clientPO },
    { category: 'supplier-po', label: 'Supplier purchase order', ref: row.supplierPO },
  ].filter((doc) => doc.ref)
  const docs = [...(row.files || []), ...(row.originalFiles || initial)]
  function attach({ category, po, file }) {
    const updates = {
      files: [{ category, file, ref: po }, ...(row.files || [])],
      originalFiles: row.originalFiles || initial,
    }
    if (category === 'client-po') updates.clientPO = po
    if (category === 'supplier-po') updates.supplierPO = po
    save(updates)
    setUpload(false)
  }
  return (
    <section className="card files">
      <div className="file-heading">
        <h2>
          <FolderOpen size={20} />
          Documents<span className="count">{docs.length}</span>
        </h2>
        <button className="pill primary" onClick={() => setUpload(true)}>
          <Upload size={16} />
          Upload document
        </button>
      </div>
      {docs.map((doc, i) => (
        <button key={i} className="file-link" onClick={() => choose(doc)}>
          <span className="file-icon">
            <FileText size={21} />
          </span>
          <span className="line-item">
            <strong>{doc.file?.name || doc.label}</strong>
            <small>
              {doc.file
                ? [
                    documentCategories[doc.category].label,
                    doc.ref,
                    formatBytes(doc.file.size),
                    'Preview only',
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : doc.ref + ' · PDF'}
            </small>
          </span>
          <ChevronRight size={18} />
        </button>
      ))}
      {!docs.length && <p className="empty">No documents yet.</p>}
      {selected && (
        <Popover
          title={selected.label || documentCategories[selected.category].label}
          close={() => choose(null)}
        >
          <small>
            {selected.file
              ? 'Local preview. File contents were never read or sent.'
              : 'Sample document summary'}
          </small>
          <Pairs
            items={[
              ...(selected.file
                ? [
                    ['File', selected.file.name],
                    ['Size', formatBytes(selected.file.size)],
                  ]
                : []),
              ...(selected.ref ? [['Reference', selected.ref]] : []),
              ['Description', row.title],
              ['Company', selected.category === 'supplier-po' ? row.supplier : row.client],
              ...(selected.category === 'rfq'
                ? [['RFQ date', longDate(row.date)]]
                : selected.category.endsWith('-po')
                ? [['Order value', amount(selected.category === 'supplier-po' ? row.cost : row.value)]]
                : []),
            ]}
          />
        </Popover>
      )}
      {upload && (
        <CreateDialog
          kind="document"
          heading={'#' + row.id + ' · ' + row.title}
          close={() => setUpload(false)}
          save={attach}
        />
      )}
    </section>
  )
}
function Activity({ row, history, offers, expand }) {
  const log = [
    ...history,
    ...(row.shipped ? [['Shipment recorded', row.shipped]] : []),
    ...offers.map((q, i) => [
      row.supplier + (i === offers.length - 1 ? ' sent a quotation' : ' revised the quotation'),
      q.date,
    ]),
    ['RFQ received', row.date],
  ]
  return (
    <section className="card log">
      <div className="spread">
        <h2>
          <History size={20} />
          {expand ? 'Recent activity' : 'Activity log'}
        </h2>
        {expand && (
          <button className="plain" onClick={expand}>
            View all
            <ArrowUpRight size={16} />
          </button>
        )}
      </div>
      {log.slice(0, expand ? 3 : log.length).map(([action, date], i) => (
        <div className="event" key={i}>
          <i />
          <span>{action}</span>
          <small>{longDate(date)}</small>
        </div>
      ))}
    </section>
  )
}
function Financials({ row, offers }) {
  const spread = row.value - row.cost
  return (
    <div className="finance-stack">
      <section className="card">
        <h2>
          <CircleDollarSign size={20} />
          Financials
        </h2>
        <Pairs
          items={[
            [row.clientPO ? 'Client PO value' : 'Client proposal', amount(row.value)],
            ['Supplier PO value', amount(row.cost)],
            ['Value spread', row.cost ? money(spread) : '—'],
            ['Spread %', row.cost && row.value ? ((spread * 100) / row.value).toFixed(1) + '%' : '—'],
            ['Associated costs', 'None recorded'],
          ]}
        />
        <small>Value spread excludes associated costs.</small>
      </section>
      <section className="card">
        <h2>
          <FileText size={19} />
          Supplier quotations<span className="count">{offers.length}</span>
        </h2>
        {offers.map(({ date, value }) => {
          const [lead, note] = quoteDetails[row.id + '/' + date] || []
          return (
            <div className="offer-detail" key={date}>
              <span className="line-item">
                <strong>{row.supplier}</strong>
                <small>
                  {longDate(date)}
                  {lead ? ' · ' + lead + ' lead time' : ''}
                </small>
                {note && <small>{note}</small>}
              </span>
              <strong>{amount(value)}</strong>
            </div>
          )
        })}
        {!offers.length && <p className="empty">No quotations recorded.</p>}
      </section>
    </div>
  )
}
export function Transaction({ row, book, label, back, history, modal, saveRecord }) {
  const [current, change] = useState(row.step === 1 ? 'Documents' : 'Overview')
  const [dialog, show] = useState('')
  const offers = quotes.filter((q) => q.transactionId === row.id)
  const featured = row.id === 1842
  const update = (v) => {
    saveRecord(v)
    show('')
  }
  return (
    <>
      <DetailTitle
        title={row.title}
        label={label}
        back={back}
        number={row.id}
        artwork={featured ? rotor : documents}
        artKey={featured ? 'rotor' : 'transactions'}
      >
        <button className="pill primary" aria-label="Update status" onClick={() => modal('step')}>
          <Pencil size={16} />
          Update status
        </button>
      </DetailTitle>
      <div className="scope-tabs record-tabs" role="group" aria-label="Transaction workspace">
        {sections.map(([section, Icon]) => (
          <button key={section} onClick={() => change(section)} aria-pressed={current === section}>
            <Icon size={18} />
            {section}
          </button>
        ))}
      </div>
      <main className="well record">
        <div className="record-main">
          {current === 'Overview' && (
            <>
              <Workflow row={row} show={() => show('steps')} />
              <Shipment row={row} expand={() => change('Shipment')} />
            </>
          )}
          {current === 'Documents' && <Documents row={row} save={saveRecord} />}
          {current === 'Shipment' && <Shipment row={row} />}
          {current === 'Financials' && <Financials row={row} offers={offers} />}
          {current === 'Activity' && <Activity row={row} history={history} offers={offers} />}
        </div>
        <div className="record-side">
          <Companies row={row} book={book} />
          <References row={row} edit={() => show('refs')} />
        </div>
        {current === 'Overview' && (
          <Activity row={row} history={history} offers={offers} expand={() => change('Activity')} />
        )}
      </main>
      {dialog && (
        <Popover title={dialog === 'steps' ? 'Workflow' : 'Edit references'} close={() => show('')}>
          {dialog === 'steps' ? <AllSteps row={row} /> : <EditReferences row={row} save={update} />}
        </Popover>
      )}
    </>
  )
}
