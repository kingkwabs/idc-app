// Fictional operations snapshot for December 15, 2026.
export const clients = ['Keta Bay Power', 'Meridian Offshore', 'Volta Grid', 'Pacific Hydro']
export const suppliers = ['Alder Flow', 'Crestline Marine', 'Haven Electric', 'Rill Works', 'Orlo Controls']

const [keta, meridian, volta, pacific] = clients
const [alder, crestline, haven, rill, orlo] = suppliers

function record(id, date, client, supplier, title, step, value, cost = 0, shipped = '', eta = '') {
  const code = client.split(' ').map(word => word[0]).slice(0, 2).join('')
  const serial = String(id % 1000).padStart(3, '0')
  return {
    id, date, client, supplier, title, step, value, cost,
    rfq: id === 1842 ? 'KB-26-078' : `${code}-${date.slice(2, 4)}-${serial}`,
    clientPO: (step >= 7 && step <= 15) || cost ? `${code}-${id + 2286}` : '',
    supplierPO: cost ? `IDC-${id + 5190}` : '',
    eta, shipped,
    tracking: shipped ? `AWB-${428000 + id}` : '',
  }
}

export const records = [
  record(1842, '2026-12-11', keta, alder, 'Turbine seal kit', 12, 48000, 38400, '2026-12-14', '2026-12-18'),
  record(1841, '2026-12-10', meridian, crestline, 'Subsea cable glands', 5, 72400),
  record(1840, '2026-12-09', volta, haven, 'Switchgear assembly', 9, 126500, 98670),
  record(1839, '2026-12-08', pacific, rill, 'Intake screen panels', 3, 0),
  record(1838, '2026-12-07', keta, orlo, 'Pressure transmitters', 16, 28750),
  record(1837, '2026-12-04', meridian, alder, 'Ballast pump impellers', 11, 64300, 50100),
  record(1836, '2026-12-03', keta, haven, 'Generator bearings', 12, 39600, 31800, '2026-12-10', '2026-12-16'),
  record(1835, '2026-12-02', volta, orlo, 'Protection relay bank', 5, 84500),
  record(1834, '2026-12-01', meridian, crestline, 'Deck crane hoses', 4, 21500),
  record(1833, '2026-11-27', keta, rill, 'Condenser tube bundle', 8, 148000, 119200),
  record(1832, '2026-11-25', keta, orlo, 'Vibration probes', 6, 32900),
  record(1831, '2026-11-23', pacific, alder, 'Penstock valve seats', 12, 97600, 74300, '2026-12-11', '2026-12-21'),
  record(1830, '2026-11-19', meridian, haven, 'Marine power converters', 7, 88400),
  record(1829, '2026-11-17', volta, rill, 'Busbar supports', 10, 35400, 27900),
  record(1828, '2026-11-16', keta, alder, 'Feedwater pump shaft', 5, 46100),
  record(1827, '2026-11-12', meridian, crestline, 'Mooring line dampers', 12, 63200, 51300, '2026-12-09', '2026-12-22'),
  record(1826, '2026-11-09', keta, orlo, 'Combustion monitors', 11, 56200, 41500),
  record(1825, '2026-11-06', volta, haven, 'Transformer bushings', 16, 71400, 57600),
  record(1824, '2026-10-29', meridian, rill, 'Riser clamp sets', 13, 44100, 35280, '2026-11-23', '2026-12-02'),
  record(1823, '2026-10-22', keta, haven, 'Excitation modules', 9, 79100, 64700),
  record(1822, '2026-10-16', pacific, orlo, 'Reservoir level sensors', 14, 24200, 18600, '2026-11-10', '2026-11-17'),
  record(1821, '2026-10-07', volta, haven, 'Disconnect switches', 13, 53800, 44700, '2026-11-24', '2026-12-03'),
  record(1820, '2026-09-28', keta, rill, 'Heat exchanger plates', 14, 111000, 86800, '2026-11-05', '2026-11-15'),
  record(1819, '2026-09-15', meridian, alder, 'Seawater filters', 13, 35900, 29400, '2026-11-18', '2026-11-27'),
  record(1818, '2026-08-05', volta, orlo, 'Substation controllers', 15, 68000, 53720, '2026-09-01', '2026-09-09'),
  record(1817, '2026-06-17', pacific, rill, 'Spillway gate guides', 15, 82300, 61100, '2026-07-13', '2026-07-22'),
  record(1816, '2026-04-22', meridian, crestline, 'Platform access ladders', 15, 29400, 24700, '2026-05-14', '2026-05-21'),
  record(1815, '2026-01-26', keta, alder, 'Boiler check valves', 15, 58200, 46900, '2026-02-18', '2026-02-27'),
  record(1814, '2025-12-10', keta, orlo, 'Flow meter array', 15, 41700, 31500, '2026-01-06', '2026-01-14'),
  record(1813, '2025-11-13', volta, haven, 'Insulator strings', 15, 35500, 28400, '2025-12-03', '2025-12-10'),
  record(1812, '2025-10-02', meridian, crestline, 'Deck lighting retrofit', 15, 47600, 36100, '2025-11-07', '2025-11-14'),
  record(1811, '2025-08-18', pacific, alder, 'Hydraulic power unit', 15, 115000, 92800, '2025-09-16', '2025-09-23'),
]

// Extra contacts with no linked transactions make the unquoted and empty states inspectable.
function profile(name, contact, address, category = '') {
  const domain = name.replaceAll(' ', '').toLowerCase()
  const email = contact.split(' ')[0].toLowerCase() + '@' + domain + '.example'
  return { name, contact, address, category, email }
}
export const contacts = {
  clients: [
    profile(keta, 'Esi Mensah', 'Tema, Ghana'),
    profile(meridian, 'Nathan Grant', 'Aberdeen, UK'),
    profile(volta, 'Amara Osei', 'Accra, Ghana'),
    profile(pacific, 'Elena Torres', 'Vancouver, Canada'),
    profile('Westbridge Renewables', 'Sam Weaver', 'Bristol, UK'),
  ],
  suppliers: [
    profile(alder, 'Joseph Reed', 'Houston, USA', 'OEM parts'),
    profile(crestline, 'Avery Tan', 'Singapore', 'Maintenance services'),
    profile(haven, 'Jasper Klein', 'Hamburg, Germany', 'Electrical components'),
    profile(orlo, 'Priya Rao', 'Pune, India', 'Control systems'),
    profile(rill, 'Tess Brooks', 'Leeds, UK', 'Custom manufacturing'),
    profile('Vale Safety', 'Zara Ahmed', 'Dubai, UAE', 'Safety equipment'),
  ],
}

// Quoted prices are separate offers. A transaction may have several or no quotes.
export const quotes = [
  [1842, '2026-12-12', 38400], [1842, '2026-12-11', 39700],
  [1841, '2026-12-11', 59200], [1840, '2026-12-10', 98670],
  [1838, '2026-12-08', 22100], [1837, '2026-12-05', 50100],
  [1836, '2026-12-04', 31800], [1835, '2026-12-03', 70400],
  [1834, '2026-12-02', 16400], [1833, '2026-11-30', 119200],
  [1832, '2026-11-26', 27400], [1831, '2026-11-24', 74300],
  [1830, '2026-11-20', 69700], [1829, '2026-11-19', 27900],
  [1828, '2026-11-17', 36900], [1827, '2026-11-13', 51300],
  [1826, '2026-11-10', 41500], [1825, '2026-11-09', 57600],
  [1824, '2026-10-30', 35280], [1823, '2026-10-23', 64700],
  [1822, '2026-10-19', 18600], [1821, '2026-10-08', 44700],
  [1820, '2026-09-29', 86800], [1819, '2026-09-16', 29400],
  [1818, '2026-08-06', 53720], [1817, '2026-06-18', 61100],
  [1816, '2026-04-23', 24700], [1815, '2026-01-27', 46900],
  [1814, '2025-12-11', 31500], [1813, '2025-11-14', 28400],
  [1812, '2025-10-03', 36100], [1811, '2025-08-19', 92800],
].map(([transactionId, date, value]) => ({transactionId, date, value}))


// Optional fields for the two profiles connected by the featured RFQ.
Object.assign(contacts.clients[0], {
  phone: '+233 30 555 0140',
  notes: 'Send the packing list to Esi before dispatch. Include the client PO number on all delivery paperwork.'
})
Object.assign(contacts.suppliers[0], {
  phone: '+1 713 555 0148',
  website: 'alderflow.example',
  notes: 'Joseph coordinates the Houston warehouse. Confirm the dispatch window with him before booking collection.'
})
export const invoices = {1811:'2025-09-25',1812:'2025-11-15',1813:'2025-12-11',1814:'2026-01-15',1815:'2026-03-02',1816:'2026-05-22',1817:'2026-07-24',1818:'2026-09-10',1820:'2026-11-17',1822:'2026-11-19'}
export const quoteDetails = {
  '1842/2026-12-12': ['2 days','Revised price for the complete kit.'],
  '1842/2026-12-11': ['4 days','Initial offer.']
}
export const routes = {1842: {from:'Houston',to:'Tema',lead:'2 days',carrier:'Meridian Air Cargo'}}
