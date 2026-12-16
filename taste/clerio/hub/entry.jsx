import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  CircleCheck,
  CloudUpload,
  FileText,
  Globe,
  Layers,
  Mail,
  MapPin,
  PenLine,
  Phone,
  Plus,
  Search,
  StickyNote,
  Upload,
  UserRound,
  X,
} from 'lucide-react'
import { documentCategories, formatBytes } from '../../../idc-operations-hub/src/lib/documents'
import { Logo, Mark, dateLabel, profileLink } from './ui'
import city from './city.svg'
import papers from './documents.svg'
import ship from './ship.svg'

const screens = {
  transaction: {
    title: 'New transaction',
    action: 'Create transaction',
    image: papers,
    subtitle: 'Start with the client’s RFQ.',
  },
  client: {
    title: 'Add client',
    action: 'Create client',
    image: city,
    subtitle: 'Only the company name is required.',
  },
  supplier: {
    title: 'Add supplier',
    action: 'Create supplier',
    image: ship,
    subtitle: 'Only the company name is required.',
  },
  document: { title: 'Upload document', action: 'Upload document', image: papers },
}
const categories = [
  'OEM parts',
  'Raw materials',
  'Custom manufacturing',
  'Control systems',
  'Transportation',
  'Electrical components',
  'Safety equipment',
  'Maintenance services',
  'Other',
]

// A single form surface keeps the draft intact when the user adds a missing client.
function Sheet({ kind, heading, onBack, onClose, children, onSubmit }) {
  const ref = useRef(null)
  const { title, action, image, subtitle } = screens[kind]
  const Action = kind === 'document' ? Upload : ArrowRight
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.querySelector('.entry-fields').scrollTop = 0
    dialog.querySelector('h2').focus({ preventScroll: true })
  }, [kind])
  return (
    <dialog
      ref={ref}
      className={'entry-sheet for-' + kind}
      aria-labelledby="create-title"
      aria-describedby="entry-caption"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
    >
      <div className="entry-head">
        <div>
          {onBack && (
            <button className="back" onClick={onBack}>
              <ArrowLeft size={15} />
              New transaction
            </button>
          )}
          <h2 id="create-title" tabIndex={-1}>
            {title}
          </h2>
          <p id="entry-caption">{heading || subtitle}</p>
        </div>
        <img
          className={'entry-art image-' + kind}
          src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(image)}
          alt=""
        />
        <button
          className="round glass"
          type="button"
          onClick={onClose}
          aria-label={onBack ? 'Return to draft' : 'Close'}
        >
          <X size={18} />
        </button>
      </div>
      <form
        key={kind}
        className="entry-form"
        noValidate
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault()
          onSubmit(e.currentTarget)
        }}
      >
        <div className="entry-fields">{children}</div>
        <div className="entry-actions">
          <button className="pill secondary" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="pill primary" type="submit">
            {action}
            <Action size={17} />
          </button>
        </div>
      </form>
    </dialog>
  )
}

function Field({ name, label, icon: Icon, type = 'text', error, wide = false, children, ...props }) {
  const Tag = type === 'textarea' ? 'textarea' : type === 'select' ? 'select' : 'input'
  const id = 'add-' + name
  const ctrl = {
    ...props,
    id,
    name,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? id + '-error' : undefined,
  }
  return (
    <div className={'entry-field' + (wide ? ' wide' : '')}>
      <div className="field-caption">
        <label htmlFor={id}>
          {label}
          {props.required && <em aria-hidden="true"> *</em>}
        </label>
      </div>
      <div className={'control ' + type}>
        <Icon size={18} />
        {Tag === 'input' ? <input {...ctrl} type={type} /> : <Tag {...ctrl}>{children}</Tag>}
        {type === 'select' && <ChevronDown size={16} />}
      </div>
      {error && (
        <div className="field-error" role="alert" id={id + '-error'}>
          {error}
        </div>
      )}
    </div>
  )
}
function CompanyFields({ supplier, data, change, errors }) {
  const field = (name) => ({
    name,
    value: data[name] || '',
    onChange: (e) => change(name, e.target.value),
    error: errors[name],
  })
  return (
    <>
      <Field
        {...field('name')}
        icon={Building2}
        label="Company name"
        placeholder={supplier ? 'Supplier name' : 'Client name'}
        required
        maxLength={160}
      />
      {supplier && (
        <Field {...field('category')} label="Category" type="select" icon={Layers}>
          <option value="">Select category</option>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Field>
      )}
      <Field
        {...field('contact')}
        label="Primary contact"
        icon={UserRound}
        placeholder="Full name"
        maxLength={160}
      />
      {supplier && (
        <Field
          {...field('phone')}
          label="Phone"
          type="tel"
          icon={Phone}
          placeholder="Phone number"
          maxLength={40}
        />
      )}
      <Field {...field('email')} label="Email" icon={Mail} type="email" placeholder="name@company.com" />
      {supplier ? (
        <Field
          {...field('website')}
          label="Website"
          icon={Globe}
          type="url"
          placeholder="https://company.com"
          maxLength={500}
        />
      ) : (
        <Field
          {...field('phone')}
          label="Phone"
          type="tel"
          icon={Phone}
          placeholder="Phone number"
          maxLength={40}
        />
      )}
      <Field
        {...field('address')}
        label="Address"
        type="textarea"
        wide
        icon={MapPin}
        rows={2}
        maxLength={1000}
        placeholder={supplier ? 'Office or shipping address' : 'Billing or office address'}
      />
      <Field
        {...field('notes')}
        label="Internal notes"
        type="textarea"
        wide
        icon={StickyNote}
        rows={2}
        maxLength={5000}
        placeholder={
          supplier ? 'Capabilities, lead times or terms' : 'Payment terms, preferences or other details'
        }
      />
    </>
  )
}

function ClientPicker({ clients, value, pick, add, error }) {
  const [open, setOpen] = useState(false)
  const [query, search] = useState('')
  const [current, highlight] = useState(0)
  const input = useRef(null)
  const choices = clients.filter((p) => p.name.toLowerCase().includes(query.toLowerCase().trim()))
  function select(name) {
    pick(name)
    search('')
    setOpen(false)
    input.current.focus()
  }
  function toggle(show) {
    search('')
    setOpen(show)
    highlight(0)
  }
  function keyboard(event) {
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      toggle(false)
    }
    if (event.key === 'Enter' && open) {
      event.preventDefault()
      if (choices[current]) select(choices[current].name)
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) return toggle(true)
      const n = Math.max(choices.length, 1)
      highlight((current + (event.key === 'ArrowDown' ? 1 : -1) + n) % n)
    }
  }
  useEffect(() => {
    if (open) document.getElementById('choice-' + current)?.scrollIntoView({ block: 'nearest' })
  }, [current, open])
  return (
    <div
      className="entry-field wide client-picker"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) toggle(false)
      }}
    >
      <div className="field-caption">
        <label htmlFor="add-client">
          Client<em aria-hidden="true"> *</em>
        </label>
        <button type="button" onClick={add}>
          <Plus size={15} />
          Add client
        </button>
      </div>
      <div
        className="control"
        onClick={(event) => {
          input.current.focus()
          if (!open || event.target !== input.current) toggle(!open)
        }}
      >
        {open ? <Search size={18} /> : value ? <Mark name={value} /> : <Building2 size={18} />}
        <input
          required
          name="client"
          id="add-client"
          role="combobox"
          aria-autocomplete="list"
          aria-controls="client-options"
          aria-expanded={open}
          aria-activedescendant={open && choices[current] ? 'choice-' + current : undefined}
          ref={input}
          value={open ? query : value || ''}
          placeholder={open ? 'Search clients' : 'Select a client'}
          onChange={(e) => {
            setOpen(true)
            highlight(0)
            search(e.target.value)
          }}
          onKeyDown={keyboard}
          aria-invalid={!!error}
          aria-describedby={error ? 'client-error' : undefined}
        />
        <ChevronDown size={17} />
      </div>
      {open && (
        <div className="client-options" id="client-options" role="listbox" aria-label="Clients">
          {choices.map((c, i) => (
            <div
              role="option"
              key={c.name}
              id={'choice-' + i}
              aria-selected={value === c.name}
              className={i === current ? 'highlight' : ''}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => select(c.name)}
            >
              <Logo name={c.name} />
              <span>{c.name}</span>
              {value === c.name && <Check size={16} />}
            </div>
          ))}
          {!choices.length && <div className="no-choice">No matching clients. Use Add client above.</div>}
        </div>
      )}
      {error && (
        <div id="client-error" role="alert" className="field-error">
          {error}
        </div>
      )}
    </div>
  )
}

// Preview file policy mirrors the default hub categories. File contents never enter the model.
const maxBytes = 8 * 1024 * 1024
const extensions = (category) => [
  'pdf',
  'jpg',
  'jpeg',
  'png',
  ...(['other', 'rfq'].includes(category) ? ['eml'] : []),
]
function fileError(file, category) {
  if (!file) return ''
  if (!extensions(category).some((ext) => file.name.toLowerCase().endsWith('.' + ext)))
    return 'Choose a supported file type for this category.'
  if (!file.size) return 'This file is empty. Choose another file.'
  if (file.size > maxBytes) return 'Choose a file up to 8 MB.'
  if (file.name.length > 255) return 'Use a file name of 255 characters or fewer.'
  return ''
}
function FileDrop({ category = 'rfq', file, change, error, optional }) {
  const [drag, hover] = useState(false)
  const input = useRef(null)
  const select = (files) => {
    if (files.length) change('file', { name: files[0].name, size: files[0].size })
    input.current.value = ''
  }
  const validation = error || fileError(file, category)
  const eml = extensions(category).includes('eml')
  return (
    <div className="entry-field wide">
      <div className="field-caption">
        <label htmlFor="add-file">
          {optional ? 'RFQ document' : 'File'}
          {optional ? <span>Optional</span> : <em aria-hidden="true"> *</em>}
        </label>
      </div>
      <div
        className={'drop-zone' + (drag ? ' over' : '') + (validation ? ' bad' : '')}
        onDragOver={(e) => {
          e.preventDefault()
          hover(true)
        }}
        onDragLeave={() => hover(false)}
        onDrop={(e) => {
          e.preventDefault()
          hover(false)
          select(e.dataTransfer.files)
        }}
      >
        <input
          id="add-file"
          ref={input}
          type="file"
          aria-invalid={!!validation}
          aria-describedby={validation ? 'file-error' : 'file-help'}
          required={!optional}
          accept={extensions(category)
            .map((e) => '.' + e)
            .join(',')}
          onChange={(e) => select(e.target.files)}
        />
        <span className="upload-spot">{file ? <FileText size={22} /> : <CloudUpload size={23} />}</span>
        <div className="file-copy">
          <strong>
            {file?.name || (
              <>
                <span className="drop-label">Drop a file here or </span>
                <u>browse files</u>
              </>
            )}
          </strong>
          <small id="file-help">
            {file ? formatBytes(file.size) : 'PDF, JPG, PNG' + (eml ? ' or EML' : '') + ' · Up to 8 MB'}
          </small>
        </div>
        {file && (
          <button
            className="round"
            aria-label="Remove file"
            type="button"
            onClick={() => change('file', null)}
          >
            <X size={15} />
          </button>
        )}
      </div>
      {validation && (
        <div className="field-error" role="alert" id="file-error">
          {validation}
        </div>
      )}
    </div>
  )
}
function RFQFields({ data, clients, today, errors, change, add }) {
  return (
    <>
      <ClientPicker
        clients={clients}
        value={data.client}
        error={errors.client}
        pick={(name) => change('client', name)}
        add={add}
      />
      <Field
        name="title"
        wide
        required
        icon={PenLine}
        label="Description"
        value={data.title || ''}
        onChange={(e) => change('title', e.target.value)}
        error={errors.title}
        placeholder="e.g. Turbine seal kit"
      />
      <div className="entry-field wide">
        <div className="field-caption">
          <label htmlFor="add-date">
            RFQ received date<em aria-hidden="true"> *</em>
          </label>
        </div>
        <div className="control date-field">
          <CalendarDays size={18} />
          <div className="date-input">
            <span className={data.date ? '' : 'placeholder'}>
              {data.date ? dateLabel(data.date, true) : 'Select a date'}
            </span>
            <input
              name="date"
              id="add-date"
              type="date"
              value={data.date || ''}
              onChange={(e) => change('date', e.target.value)}
              required
              aria-invalid={!!errors.date}
              aria-describedby={errors.date ? 'date-error' : undefined}
              onClick={(e) => {
                try {
                  e.currentTarget.showPicker?.()
                } catch {
                  e.currentTarget.focus()
                }
              }}
            />
          </div>
          <button type="button" onClick={() => change('date', today)}>
            Today
          </button>
        </div>
        {errors.date && (
          <div role="alert" id="date-error" className="field-error">
            {errors.date}
          </div>
        )}
      </div>
      <FileDrop optional file={data.file} change={change} error={errors.file} />
    </>
  )
}
const poCategory = (category) => ['client-po', 'supplier-po'].includes(category)
function DocumentFields({ data, change, errors }) {
  const category = data.category || 'other'
  return (
    <>
      <Field
        name="category"
        label="Category"
        type="select"
        icon={Layers}
        wide
        value={category}
        onChange={(e) => change('category', e.target.value)}
      >
        {Object.entries(documentCategories).map(([key, { label }]) => (
          <option value={key} key={key}>
            {label}
          </option>
        ))}
      </Field>
      {poCategory(category) && (
        <Field
          wide
          name="po"
          label={documentCategories[category].label + ' number'}
          error={errors.po}
          required
          maxLength={160}
          icon={FileText}
          value={data.po || ''}
          onChange={(e) => change('po', e.target.value)}
          placeholder="Enter the PO number"
        />
      )}
      <FileDrop file={data.file} change={change} error={errors.file} category={category} />
      {poCategory(category) && (
        <small className="entry-info wide">
          This updates the {documentCategories[category].label} number on the transaction.
        </small>
      )}
    </>
  )
}
function validate(kind, values, profiles) {
  const errors = {}
  if (kind === 'transaction') {
    if (!values.client) errors.client = 'Choose a client.'
    if (!values.title) errors.title = 'Enter the item or service requested.'
    if (!values.date) errors.date = 'Choose the date you received the RFQ.'
  } else if (kind === 'document') {
    if (poCategory(values.category) && !values.po) errors.po = 'Enter a PO number.'
    if (!values.file) errors.file = 'Choose a file.'
  } else {
    values.name = (values.name || '').replace(/\s+/g, ' ')
    if (values.name.length < 2) errors.name = 'Use at least two characters.'
    else if (profiles.some((p) => p.name.toLowerCase() === values.name.toLowerCase()))
      errors.name = 'This ' + kind + ' is already in the directory.'
    if (values.email && !/^\S+@\S+\.\S+$/.test(values.email)) errors.email = 'Enter a valid email address.'
    if (values.website) {
      try {
        if (!['https:', 'http:'].includes(new URL(values.website).protocol)) throw new Error()
      } catch {
        errors.website = 'Enter a website starting with https:// or http://.'
      }
    }
  }
  const fileMessage = fileError(values.file, kind === 'transaction' ? 'rfq' : values.category || 'other')
  if (fileMessage) errors.file = fileMessage
  return errors
}

export function CreateDialog({ kind, profiles, close, save, addClient, today, heading }) {
  const [draft, setDraft] = useState(kind === 'document' ? { category: 'other' } : {})
  const [inline, setInline] = useState(null)
  const [errors, setErrors] = useState({})
  const screen = inline ? 'client' : kind
  const data = inline || draft
  const change = (name, value) => {
    const update = inline ? setInline : setDraft
    const categoryChanged = name === 'category' && screen === 'document'
    update((old) => ({ ...old, [name]: value, ...(categoryChanged ? { po: '' } : {}) }))
    setErrors((old) => (categoryChanged ? {} : { ...old, [name]: '' }))
  }
  const back = () => {
    setInline(null)
    setErrors({})
  }
  function submit(form) {
    const values = Object.fromEntries(
      Object.entries(data).map(([key, v]) => [key, typeof v === 'string' ? v.trim() : v])
    )
    const issues = validate(screen, values, profiles)
    setErrors(issues)
    if (Object.keys(issues).length) {
      const target = form.querySelector('#add-' + Object.keys(issues)[0])
      target?.focus()
      target?.scrollIntoView({ block: 'nearest' })
      return
    }
    if (inline) {
      addClient(values)
      setDraft((prev) => ({ ...prev, client: values.name }))
      back()
    } else save(values)
  }
  const common = { data, change, errors }
  return (
    <Sheet
      kind={screen}
      heading={inline ? 'Your RFQ draft will be here when you return.' : heading}
      onBack={inline ? back : null}
      onClose={inline ? back : close}
      onSubmit={submit}
    >
      {screen === 'transaction' ? (
        <RFQFields
          {...common}
          clients={profiles}
          today={today}
          add={() => {
            setErrors({})
            setInline({})
          }}
        />
      ) : screen === 'document' ? (
        <DocumentFields {...common} />
      ) : (
        <CompanyFields {...common} supplier={screen === 'supplier'} />
      )}
    </Sheet>
  )
}
export function CreatedNotice({ item, kind, clear }) {
  useEffect(() => {
    const timer = setTimeout(clear, 5500)
    return () => clearTimeout(timer)
  }, [item])
  return (
    <div className="created" role="status">
      <CircleCheck size={19} />
      <span>{item.name} added</span>
      <a href={profileLink(kind, item.name)}>View {kind}</a>
      <button onClick={clear} aria-label="Dismiss">
        <X size={15} />
      </button>
    </div>
  )
}
