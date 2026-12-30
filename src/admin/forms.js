import { CATEGORIES, DOC_TYPES, EXPENSE_CATEGORIES, PAY_MODES, today } from '../lib/format.js';

const vehicleOptions = (vehicles) => (vehicles || []).map((v) => ({ value: v.id, label: `${v.brand} ${v.model} · ${v.reg_no}` }));
const vehicleField = (vehicles, required = true) => (vehicles ? [{ name: 'vehicle_id', label: 'Vehicle', type: 'select', options: vehicleOptions(vehicles), required, full: true, placeholder: required ? 'Select a vehicle…' : 'Not linked to a vehicle' }] : []);

// Whose car it is. Used in the vehicle form and in "Own & attached cars".
export const ownerFields = (required) => {
  const attached = (v) => v.ownership === 'attached';
  return [
    { name: 'ownership', label: 'Own or attached car', type: 'select', options: [{ value: 'own', label: 'Own car' }, { value: 'attached', label: 'Attached car' }], required, placeholder: 'Not marked yet' },
    { name: 'owner_name', label: 'Owner name', hint: 'Needed for an attached car' }, { name: 'owner_phone', label: 'Owner phone', type: 'tel', inputMode: 'tel' },
    { name: 'owner_since', label: 'With us since', type: 'date' }, { name: 'owner_address', label: 'Owner address', full: true },
    { name: 'owner_terms', label: 'Payment to the owner', placeholder: '₹25,000 per month, or 70% of rent', full: true, show: attached },
    { name: 'owner_notes', label: 'Owner notes', type: 'textarea', full: true },
  ];
};

export const vehicleFields = [
  { name: 'reg_no', label: 'Registration number', required: true, placeholder: 'TS09AB1234' }, { name: 'status', label: 'Status', type: 'select', options: ['available', 'maintenance', 'inactive'], default: 'available', required: true },
  { name: 'brand', label: 'Brand', required: true, placeholder: 'Hyundai' }, { name: 'model', label: 'Model', required: true, placeholder: 'Creta' },
  { name: 'variant', label: 'Variant', placeholder: 'SX' }, { name: 'category', label: 'Category', type: 'select', options: CATEGORIES, default: 'hatchback', required: true },
  { name: 'year', label: 'Year', type: 'number' }, { name: 'seats', label: 'Seats', type: 'number', default: 5 },
  { name: 'transmission', label: 'Transmission', type: 'select', options: ['Manual', 'Automatic'], default: 'Manual', required: true }, { name: 'fuel', label: 'Fuel', type: 'select', options: ['Petrol', 'Diesel', 'CNG', 'Electric', 'Hybrid'], default: 'Petrol', required: true },
  { name: 'color', label: 'Colour name', placeholder: 'Midnight Black' }, { name: 'color_hex', label: 'Colour (for the illustration)', type: 'color', default: '#1c1d22' },
  { name: 'daily_rate', label: 'Price per day (₹)', type: 'number', required: true }, { name: 'deposit', label: 'Security deposit (₹)', type: 'number', default: 5000 },
  { name: 'km_per_day', label: 'Km included per day', type: 'number', default: 300 }, { name: 'extra_km_rate', label: 'Extra km rate (₹/km)', type: 'number', default: 10 },
  { name: 'odometer', label: 'Odometer now (km)', type: 'number', default: 0 }, { name: 'location', label: 'Pickup location', default: 'Hyderabad' },
  { name: 'service_interval_km', label: 'Service every (km)', type: 'number', default: 10000 }, { name: 'service_interval_days', label: 'Service every (days)', type: 'number', default: 180 },
  { name: 'last_service_km', label: 'Last service at (km)', type: 'number' }, { name: 'last_service_date', label: 'Last service date', type: 'date' },
  { name: 'purchase_date', label: 'Purchase date', type: 'date' }, { name: 'purchase_price', label: 'Purchase price (₹)', type: 'number' },
  { name: 'chassis_no', label: 'Chassis number' }, { name: 'engine_no', label: 'Engine number' }, { name: 'fastag_id', label: 'FASTag ID' }, { name: 'gps_id', label: 'GPS device ID' },
  ...ownerFields(),
  { name: 'featured', label: 'Show as Featured on the customer site', type: 'checkbox', full: true },
  { name: 'description', label: 'Description for customers', type: 'textarea', full: true }, { name: 'image_file_id', label: 'Car photo for customers (optional — do not put papers here)', type: 'photo', visibility: 'public', full: true },
];

// Front and back photos of every paper inside the vehicle form. They are private and are kept with that paper under Documents.
// A paper that is not on record yet also asks for its expiry date, so that its alert works. `docs`: the papers the car already has.
export const PAPERS = ['RC', ...DOC_TYPES.filter((t) => t !== 'RC')].map((type, i) => ({ type, front: `paper${i}_front`, back: `paper${i}_back`, expiry: `paper${i}_expiry` }));
const EXPIRES = ['Insurance', 'Pollution (PUC)', 'Fitness', 'Permit'];
export const paperFields = (docs = []) => PAPERS.flatMap(({ type, front, back, expiry }) => {
  const name = type === 'Other' ? 'Other paper' : type;
  return [
    { name: front, label: `${name}: front side`, tile: 'Front side', type: 'photo' }, { name: back, label: `${name}: back side`, tile: 'Back side', type: 'photo' },
    ...(type === 'RC' || docs.some((d) => d.type === type) ? [] : [{ name: expiry, label: `${name}: expiry date`, type: 'date', full: true, required: EXPIRES.includes(type), show: (v) => !!(v[front] || v[back]) }]),
  ];
});

export const docFields = (vehicles, isNew) => [
  ...vehicleField(vehicles), { name: 'type', label: 'Document', type: 'select', options: DOC_TYPES, required: true, default: 'Insurance' }, { name: 'number', label: 'Policy / certificate number' },
  { name: 'provider', label: 'Insurer / issued by' }, { name: 'amount', label: 'Amount paid (₹)', type: 'number', hint: isNew ? 'Recorded as an expense automatically' : undefined },
  { name: 'issue_date', label: 'Issue date', type: 'date' }, { name: 'expiry_date', label: 'Expiry date', type: 'date', required: true },
  { name: 'notes', label: 'Notes', full: true }, { name: 'file_id', label: 'Photo: front side', tile: 'Front side', type: 'photo' }, { name: 'back_file_id', label: 'Photo: back side (if any)', tile: 'Back side', type: 'photo' },
];

export const maintFields = (vehicles) => [
  ...vehicleField(vehicles), { name: 'type', label: 'Type', type: 'select', options: ['service', 'repair', 'tyre', 'battery', 'cleaning', 'accident', 'other'], default: 'service', required: true }, { name: 'title', label: 'Work', placeholder: 'Periodic service, brake pads…' },
  { name: 'status', label: 'Status', type: 'select', options: [{ value: 'scheduled', label: 'Scheduled' }, { value: 'in_progress', label: 'In workshop now' }, { value: 'done', label: 'Done' }], default: 'scheduled', required: true },
  { name: 'scheduled_date', label: 'Scheduled date', type: 'date', default: today(), required: true }, { name: 'done_date', label: 'Completed on', type: 'date', show: (v) => v.status === 'done' },
  { name: 'odometer', label: 'Odometer (km)', type: 'number' }, { name: 'cost', label: 'Cost (₹)', type: 'number', hint: 'Recorded as an expense when marked done' }, { name: 'vendor', label: 'Workshop / vendor' },
  { name: 'notes', label: 'Notes', type: 'textarea', full: true },
];

export const loanFields = (vehicles, isNew) => [
  ...vehicleField(vehicles, false), { name: 'lender', label: 'Bank / lender', required: true }, { name: 'account_no', label: 'Loan account number' },
  { name: 'principal', label: 'Loan amount (₹)', type: 'number' }, { name: 'interest_rate', label: 'Interest rate (%)', type: 'number', step: '0.01' },
  ...(isNew ? [{ name: 'emi_amount', label: 'EMI amount (₹)', type: 'number', required: true }, { name: 'tenure_months', label: 'Tenure (months)', type: 'number', required: true },
    { name: 'start_date', label: 'First EMI month', type: 'date', required: true }, { name: 'emi_day', label: 'EMI date each month', type: 'number', min: 1, max: 28, default: 5 },
    { name: 'already_paid', label: 'EMIs already paid', type: 'number', default: 0, hint: 'These are marked paid without creating expenses' }]
    : [{ name: 'status', label: 'Status', type: 'select', options: ['active', 'closed'], required: true }]),
  { name: 'notes', label: 'Notes', full: true },
];

export const expenseFields = (vehicles, campaigns) => [
  { name: 'date', label: 'Date', type: 'date', default: today(), required: true }, { name: 'category', label: 'Category', type: 'select', options: EXPENSE_CATEGORIES, required: true, default: 'other' },
  { name: 'amount', label: 'Amount (₹)', type: 'number', required: true, min: 1 }, { name: 'vendor', label: 'Paid to' },
  { name: 'mode', label: 'Mode', type: 'select', options: PAY_MODES, default: 'upi' }, { name: 'txn_id', label: 'Transaction ID' },
  { name: 'campaign_id', label: 'Ad campaign', type: 'select', options: (campaigns || []).map((c) => ({ value: c.id, label: c.name })), show: (v) => v.category === 'ads', full: true },
  ...vehicleField(vehicles, false), { name: 'note', label: 'Note', full: true },
];
