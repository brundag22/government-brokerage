// Realistic Karnataka sample records strictly for static demo mode (docs/ bundle).
// Live backend mode NEVER seeds these sample users, requests, or transactions.

function makeDocSvgDataUrl({ title, ref, lines, accent = '#0d9488', stamp = '' }) {
  const lineNodes = lines
    .map(
      (line, idx) =>
        `<text x="44" y="${152 + idx * 32}" font-family="Inter, Arial, sans-serif" font-size="14" fill="#334155">${line}</text>`
    )
    .join('');

  const stampNode = stamp
    ? `<g transform="translate(360, 315) rotate(-12)">
         <rect x="0" y="0" width="165" height="44" rx="6" fill="none" stroke="${accent}" stroke-width="2.5"/>
         <text x="82" y="28" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="14" font-weight="700" fill="${accent}">${stamp}</text>
       </g>`
    : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="580" height="420" viewBox="0 0 580 420">
    <rect width="580" height="420" fill="#f8fafc"/>
    <rect x="20" y="20" width="540" height="380" rx="8" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5"/>
    <rect x="20" y="20" width="540" height="72" rx="8" fill="#0f172a"/>
    <rect x="20" y="72" width="540" height="20" fill="#0f172a"/>
    <text x="44" y="54" font-family="Inter, Arial, sans-serif" font-size="18" font-weight="700" fill="#f8fafc">${title}</text>
    <text x="44" y="76" font-family="JetBrains Mono, monospace" font-size="12" fill="#94a3b8">${ref} · SAMPLE DEMO DOCUMENT</text>
    <line x1="44" y1="120" x2="536" y2="120" stroke="#e2e8f0" stroke-width="1"/>
    ${lineNodes}
    <rect x="44" y="330" width="220" height="44" rx="6" fill="#f1f5f9" stroke="#cbd5e1"/>
    <text x="58" y="356" font-family="JetBrains Mono, monospace" font-size="11" fill="#475569">VERIFIED DIGITAL PREVIEW</text>
    ${stampNode}
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();
const daysAhead = (n) => new Date(Date.now() + n * 86400000).toISOString();

export function buildDemoSeed() {
  const users = [
    {
      id: 1,
      name: 'Kavitha Rao',
      email: 'admin@govbridge.demo',
      password: 'demo',
      role: 'admin',
      phone: '+91 98450 11001',
      district: 'Bengaluru Urban',
      is_active: 1,
      created_at: daysAgo(60),
    },
    {
      id: 2,
      name: 'Ananya Deshpande',
      email: 'citizen@govbridge.demo',
      password: 'demo',
      role: 'citizen',
      phone: '+91 98801 44210',
      district: 'Bengaluru Urban',
      is_active: 1,
      created_at: daysAgo(35),
    },
    {
      id: 3,
      name: 'Raghavendra Kulkarni',
      email: 'agent@govbridge.demo',
      password: 'demo',
      role: 'agent',
      phone: '+91 99002 77819',
      district: 'Bengaluru Urban',
      is_active: 1,
      created_at: daysAgo(45),
    },
    {
      id: 4,
      name: 'Meenakshi Bhat',
      email: 'meenakshi@govbridge.demo',
      password: 'demo',
      role: 'agent',
      phone: '+91 94480 65211',
      district: 'Dakshina Kannada (Mangaluru)',
      is_active: 1,
      created_at: daysAgo(12),
    },
    {
      id: 5,
      name: 'Darshan Gowda',
      email: 'darshan@govbridge.demo',
      password: 'demo',
      role: 'citizen',
      phone: '+91 97400 33190',
      district: 'Mysuru',
      is_active: 1,
      created_at: daysAgo(22),
    },
    {
      id: 6,
      name: 'Prakash Shetty',
      email: 'prakash@govbridge.demo',
      password: 'demo',
      role: 'agent',
      phone: '+91 96112 88401',
      district: 'Mysuru',
      is_active: 1,
      created_at: daysAgo(40),
    },
  ];

  const agent_profiles = [
    {
      id: 1,
      user_id: 3,
      license_id: 'KA-FAC-BLR-2041',
      district: 'Bengaluru Urban',
      service_areas: 'Bengaluru Urban, Bengaluru Rural, Ramanagara',
      kyc_status: 'verified',
      kyc_notes: 'License verified against district facilitation registry.',
      bio: 'Specializes in Nadakacheri revenue certificates and Kaveri 2.0 registrations.',
      verified_by: 1,
      verified_at: daysAgo(40),
      avg_rating: 4.8,
      completed_count: 14,
      created_at: daysAgo(45),
    },
    {
      id: 2,
      user_id: 4,
      license_id: 'KA-FAC-MLR-3089',
      district: 'Dakshina Kannada (Mangaluru)',
      service_areas: 'Mangaluru, Udupi',
      kyc_status: 'pending',
      kyc_notes: '',
      bio: 'Former Seva Sindhu operator covering coastal Karnataka districts.',
      verified_by: null,
      verified_at: null,
      avg_rating: 0,
      completed_count: 0,
      created_at: daysAgo(12),
    },
    {
      id: 3,
      user_id: 6,
      license_id: 'KA-FAC-MYS-1194',
      district: 'Mysuru',
      service_areas: 'Mysuru, Mandya, Kodagu',
      kyc_status: 'verified',
      kyc_notes: 'Verified by Admin.',
      bio: 'Property EC, Bhoomi RTC, and civil registration specialist.',
      verified_by: 1,
      verified_at: daysAgo(38),
      avg_rating: 4.6,
      completed_count: 9,
      created_at: daysAgo(40),
    },
  ];

  const service_categories = [
    { id: 1, name: 'Revenue Certificates', slug: 'revenue', description: 'Nadakacheri & Revenue Department statutory certificates.', sort_order: 1, is_active: 1 },
    { id: 2, name: 'Civil Registration', slug: 'civil', description: 'Birth, death, and marriage registration extracts.', sort_order: 2, is_active: 1 },
    { id: 3, name: 'Land & Property', slug: 'land', description: 'Bhoomi RTC, encumbrance, and mutation extracts.', sort_order: 3, is_active: 1 },
    { id: 4, name: 'Social Welfare & Senior', slug: 'welfare', description: 'Senior citizen and welfare identity certificates.', sort_order: 4, is_active: 1 },
  ];

  const services = [
    {
      id: 1, category_id: 1, code: 'KA-INC-01', name: 'Income Certificate',
      department: 'Revenue Department (Nadakacheri)',
      description: 'Official certification of annual household income for scholarships, housing, and welfare schemes.',
      govt_fee_inr: 25, max_agent_fee_inr: 150, sla_days: 7, is_active: 1, created_at: daysAgo(60), updated_at: daysAgo(10),
    },
    {
      id: 2, category_id: 1, code: 'KA-DOM-01', name: 'Domicile / Residence Certificate',
      department: 'Revenue Department (Nadakacheri)',
      description: 'Proof of continuous residence in Karnataka for education quotas and state employment.',
      govt_fee_inr: 25, max_agent_fee_inr: 160, sla_days: 7, is_active: 1, created_at: daysAgo(60), updated_at: daysAgo(10),
    },
    {
      id: 3, category_id: 1, code: 'KA-CAS-01', name: 'Caste & Income Certificate',
      department: 'Revenue Department (Nadakacheri)',
      description: 'Combined statutory certificate required for reservation and educational benefits.',
      govt_fee_inr: 40, max_agent_fee_inr: 180, sla_days: 10, is_active: 1, created_at: daysAgo(60), updated_at: daysAgo(10),
    },
    {
      id: 4, category_id: 2, code: 'KA-BIR-01', name: 'Birth Certificate Extract',
      department: 'Urban Local Bodies / e-JanMa',
      description: 'Certified copy of a registered birth record issued by the municipal registrar.',
      govt_fee_inr: 50, max_agent_fee_inr: 200, sla_days: 5, is_active: 1, created_at: daysAgo(60), updated_at: daysAgo(10),
    },
    {
      id: 5, category_id: 2, code: 'KA-MAR-01', name: 'Marriage Registration Certificate',
      department: 'Sub-Registrar / Kaveri 2.0',
      description: 'Official marriage registration facilitation and certified extract collection.',
      govt_fee_inr: 100, max_agent_fee_inr: 350, sla_days: 12, is_active: 1, created_at: daysAgo(60), updated_at: daysAgo(10),
    },
    {
      id: 6, category_id: 3, code: 'KA-ENC-01', name: 'Encumbrance Certificate (EC Form 15)',
      department: 'Department of Stamps & Registration',
      description: 'Verified transaction history of an immovable property for legal and loan purposes.',
      govt_fee_inr: 120, max_agent_fee_inr: 300, sla_days: 6, is_active: 1, created_at: daysAgo(60), updated_at: daysAgo(10),
    },
    {
      id: 7, category_id: 3, code: 'KA-RTC-01', name: 'Certified RTC / Pahani Extract',
      department: 'Revenue Department (Bhoomi)',
      description: 'Digitally signed land record extract showing ownership, extent, and crop details.',
      govt_fee_inr: 30, max_agent_fee_inr: 140, sla_days: 4, is_active: 1, created_at: daysAgo(60), updated_at: daysAgo(10),
    },
    {
      id: 8, category_id: 4, code: 'KA-SEN-01', name: 'Senior Citizen Identity Card',
      department: 'Dept. for Empowerment of Senior Citizens',
      description: 'State-issued senior citizen card for travel, banking, and healthcare concessions.',
      govt_fee_inr: 50, max_agent_fee_inr: 160, sla_days: 7, is_active: 1, created_at: daysAgo(60), updated_at: daysAgo(10),
    },
  ];

  const service_checklist_items = [
    { id: 1, service_id: 1, doc_type: 'aadhaar_id', label: 'Aadhaar Card / Identity Proof', description: 'Clear front and back scan.', is_required: 1, accepted_formats: 'pdf,jpg,jpeg,png', sort_order: 1 },
    { id: 2, service_id: 1, doc_type: 'address_proof', label: 'Ration Card / Address Proof', description: 'Valid BPL/APL ration card or utility bill.', is_required: 1, accepted_formats: 'pdf,jpg,jpeg,png', sort_order: 2 },
    { id: 3, service_id: 1, doc_type: 'income_proof', label: 'Salary Slip / Self-Declaration', description: 'Employer pay slip or signed declaration.', is_required: 1, accepted_formats: 'pdf,jpg,jpeg,png', sort_order: 3 },
    { id: 4, service_id: 2, doc_type: 'aadhaar_id', label: 'Aadhaar Card', description: 'Applicant identity proof.', is_required: 1, accepted_formats: 'pdf,jpg,jpeg,png', sort_order: 1 },
    { id: 5, service_id: 2, doc_type: 'residence_proof', label: 'BESCOM Bill / Lease', description: 'Recent utility bill.', is_required: 1, accepted_formats: 'pdf,jpg,jpeg,png', sort_order: 2 },
    { id: 6, service_id: 3, doc_type: 'aadhaar_id', label: 'Aadhaar Card', description: 'Applicant Aadhaar copy.', is_required: 1, accepted_formats: 'pdf,jpg,jpeg,png', sort_order: 1 },
    { id: 7, service_id: 3, doc_type: 'parent_tc', label: 'School TC / Caste Record', description: 'Applicant or parent school TC.', is_required: 1, accepted_formats: 'pdf,jpg,jpeg,png', sort_order: 2 },
    { id: 8, service_id: 4, doc_type: 'hospital_record', label: 'Hospital Discharge / Birth Slip', description: 'Hospital birth notification.', is_required: 1, accepted_formats: 'pdf,jpg,jpeg,png', sort_order: 1 },
    { id: 9, service_id: 4, doc_type: 'parents_id', label: 'Parents ID Proof', description: 'Aadhaar or passport of both parents.', is_required: 1, accepted_formats: 'pdf,jpg,jpeg,png', sort_order: 2 },
    { id: 10, service_id: 5, doc_type: 'couple_id', label: 'Age & ID Proof (Both)', description: 'SSLC marks card / Aadhaar.', is_required: 1, accepted_formats: 'pdf,jpg,jpeg,png', sort_order: 1 },
    { id: 11, service_id: 5, doc_type: 'wedding_card', label: 'Wedding Invitation', description: 'Printed invitation or certificate.', is_required: 1, accepted_formats: 'pdf,jpg,jpeg,png', sort_order: 2 },
    { id: 12, service_id: 6, doc_type: 'sale_deed', label: 'Registered Sale Deed / Khata', description: 'Property schedule & SRO details.', is_required: 1, accepted_formats: 'pdf,jpg,jpeg,png', sort_order: 1 },
    { id: 13, service_id: 6, doc_type: 'owner_id', label: 'Applicant ID Proof', description: 'Aadhaar or PAN.', is_required: 1, accepted_formats: 'pdf,jpg,jpeg,png', sort_order: 2 },
    { id: 14, service_id: 7, doc_type: 'survey_details', label: 'Survey No. & Village Record', description: 'Previous RTC or tax receipt.', is_required: 1, accepted_formats: 'pdf,jpg,jpeg,png', sort_order: 1 },
    { id: 15, service_id: 7, doc_type: 'aadhaar_id', label: 'Aadhaar Card', description: 'Applicant identity proof.', is_required: 1, accepted_formats: 'pdf,jpg,jpeg,png', sort_order: 2 },
    { id: 16, service_id: 8, doc_type: 'age_proof', label: 'Age Proof (60+ Years)', description: 'Aadhaar / passport / birth record.', is_required: 1, accepted_formats: 'pdf,jpg,jpeg,png', sort_order: 1 },
    { id: 17, service_id: 8, doc_type: 'photo_id', label: 'Passport Photograph', description: 'Recent color photo.', is_required: 1, accepted_formats: 'jpg,jpeg,png', sort_order: 2 },
  ];

  const requests = [
    {
      id: 1, ref_id: 'GB-KA-2026-0001', citizen_id: 2, agent_id: 3, service_id: 1, stage: 'completed',
      applicant_name: 'Ananya Deshpande', applicant_phone: '+91 98801 44210', district: 'Bengaluru Urban', taluk: 'Bengaluru South',
      purpose: 'Post-matric scholarship renewal', notes: 'Needed before university portal deadline.',
      govt_fee_inr: 25, agent_fee_inr: 150, total_fee_inr: 175,
      govt_ack_number: 'RD0038249102KA', govt_ack_date: daysAgo(11),
      certificate_number: 'KA-INC-2026-88412', certificate_file_path: 'demo-cert-1', certificate_file_name: 'Income_Certificate_GB-KA-2026-0001.svg',
      certificate_file_mime: 'image/svg+xml',
      certificate_data_url: makeDocSvgDataUrl({
        title: 'Income Certificate — Issued',
        ref: 'KA-INC-2026-88412',
        accent: '#059669',
        stamp: 'ISSUED',
        lines: [
          'Applicant: Ananya Deshpande',
          'District / Taluk: Bengaluru Urban · Bengaluru South',
          'Annual Family Income: Verified under Statutory Slab',
          'Govt Ack No.: RD0038249102KA',
        ],
      }),
      sla_due_at: daysAgo(6), submitted_at: daysAgo(14), assigned_at: daysAgo(13), issued_at: daysAgo(8), completed_at: daysAgo(7), updated_at: daysAgo(7),
    },
    {
      id: 2, ref_id: 'GB-KA-2026-0002', citizen_id: 2, agent_id: 3, service_id: 6, stage: 'action_required',
      applicant_name: 'Ananya Deshpande', applicant_phone: '+91 98801 44210', district: 'Bengaluru Urban', taluk: 'Yelahanka',
      purpose: 'Home loan balance transfer', notes: '15-year encumbrance search period (2011–2026).',
      govt_fee_inr: 120, agent_fee_inr: 300, total_fee_inr: 420,
      govt_ack_number: '', govt_ack_date: null,
      certificate_number: '', certificate_file_path: '', certificate_file_name: '', certificate_file_mime: '',
      sla_due_at: daysAhead(3), submitted_at: daysAgo(3), assigned_at: daysAgo(2), issued_at: null, completed_at: null, updated_at: daysAgo(1),
    },
    {
      id: 3, ref_id: 'GB-KA-2026-0003', citizen_id: 5, agent_id: 3, service_id: 2, stage: 'govt_processing',
      applicant_name: 'Darshan Gowda', applicant_phone: '+91 97400 33190', district: 'Mysuru', taluk: 'Mysuru North',
      purpose: 'State government employment verification', notes: 'Residing at Vijayanagar 2nd Stage.',
      govt_fee_inr: 25, agent_fee_inr: 160, total_fee_inr: 185,
      govt_ack_number: 'NK-MYS-7741029', govt_ack_date: daysAgo(2),
      certificate_number: '', certificate_file_path: '', certificate_file_name: '', certificate_file_mime: '',
      sla_due_at: daysAhead(2), submitted_at: daysAgo(5), assigned_at: daysAgo(4), issued_at: null, completed_at: null, updated_at: daysAgo(2),
    },
    {
      id: 4, ref_id: 'GB-KA-2026-0004', citizen_id: 2, agent_id: null, service_id: 4, stage: 'submitted',
      applicant_name: 'Ananya Deshpande', applicant_phone: '+91 98801 44210', district: 'Bengaluru Urban', taluk: 'Bengaluru East',
      purpose: 'Passport application supporting extract', notes: 'Registered at BBMP Indiranagar ward.',
      govt_fee_inr: 50, agent_fee_inr: 200, total_fee_inr: 250,
      govt_ack_number: '', govt_ack_date: null,
      certificate_number: '', certificate_file_path: '', certificate_file_name: '', certificate_file_mime: '',
      sla_due_at: daysAhead(4), submitted_at: daysAgo(1), assigned_at: null, issued_at: null, completed_at: null, updated_at: daysAgo(1),
    },
    {
      id: 5, ref_id: 'GB-KA-2026-0005', citizen_id: 5, agent_id: 6, service_id: 7, stage: 'issued',
      applicant_name: 'Darshan Gowda', applicant_phone: '+91 97400 33190', district: 'Mysuru', taluk: 'Nanjangud',
      purpose: 'Agricultural credit verification', notes: 'Survey No. 142/B.',
      govt_fee_inr: 30, agent_fee_inr: 140, total_fee_inr: 170,
      govt_ack_number: 'BH-MYS-441082', govt_ack_date: daysAgo(4),
      certificate_number: 'KA-RTC-2026-39201', certificate_file_path: 'demo-cert-5', certificate_file_name: 'RTC_Extract_GB-KA-2026-0005.svg',
      certificate_file_mime: 'image/svg+xml',
      certificate_data_url: makeDocSvgDataUrl({
        title: 'Certified RTC / Pahani Extract',
        ref: 'KA-RTC-2026-39201',
        accent: '#0d9488',
        stamp: 'DIGITALLY SIGNED',
        lines: [
          'Holder: Darshan Gowda',
          'Survey No.: 142/B · Nanjangud Taluk, Mysuru',
          'Extent: 2 Acres 14 Guntas (Dry Land)',
          'Govt Ack No.: BH-MYS-441082',
        ],
      }),
      sla_due_at: daysAhead(1), submitted_at: daysAgo(5), assigned_at: daysAgo(5), issued_at: daysAgo(1), completed_at: null, updated_at: daysAgo(1),
    },
    {
      id: 6, ref_id: 'GB-KA-2026-0006', citizen_id: 5, agent_id: null, service_id: 5, stage: 'submitted',
      applicant_name: 'Darshan Gowda', applicant_phone: '+91 97400 33190', district: 'Mysuru', taluk: 'Mysuru South',
      purpose: 'Joint visa documentation', notes: 'Prefer morning Sub-Registrar slot.',
      govt_fee_inr: 100, agent_fee_inr: 350, total_fee_inr: 450,
      govt_ack_number: '', govt_ack_date: null,
      certificate_number: '', certificate_file_path: '', certificate_file_name: '', certificate_file_mime: '',
      sla_due_at: daysAhead(11), submitted_at: daysAgo(0.5), assigned_at: null, issued_at: null, completed_at: null, updated_at: daysAgo(0.5),
    },
  ];

  const request_documents = [
    {
      id: 1, request_id: 1, checklist_item_id: 1, doc_type: 'aadhaar_id', version: 1, is_latest: 1,
      original_name: 'aadhaar_ananya_scan.svg', stored_name: 'demo-doc-1', mime_type: 'image/svg+xml', size_bytes: 142800,
      status: 'approved', reviewer_note: 'Clear scan, matches applicant details.', reviewed_by: 3, reviewed_at: daysAgo(12), uploaded_by: 2, uploaded_at: daysAgo(14),
      data_url: makeDocSvgDataUrl({ title: 'Identity Proof — Aadhaar Scan', ref: 'GB-KA-2026-0001 · v1', accent: '#059669', stamp: 'APPROVED', lines: ['Name: Ananya Deshpande', 'District: Bengaluru Urban', 'ID Ending: ****-****-4821', 'Resolution: 300 DPI · Clear'] }),
    },
    {
      id: 2, request_id: 1, checklist_item_id: 3, doc_type: 'income_proof', version: 1, is_latest: 1,
      original_name: 'income_declaration_2026.svg', stored_name: 'demo-doc-2', mime_type: 'image/svg+xml', size_bytes: 98400,
      status: 'approved', reviewer_note: 'Signed declaration verified.', reviewed_by: 3, reviewed_at: daysAgo(12), uploaded_by: 2, uploaded_at: daysAgo(14),
      data_url: makeDocSvgDataUrl({ title: 'Income Self-Declaration', ref: 'GB-KA-2026-0001 · v1', accent: '#059669', stamp: 'APPROVED', lines: ['Declarant: Ananya Deshpande', 'FY: 2025-26', 'Signature: Present', 'Format: Verified PDF/Image'] }),
    },
    {
      id: 3, request_id: 2, checklist_item_id: 12, doc_type: 'sale_deed', version: 1, is_latest: 1,
      original_name: 'sale_deed_page1_blurry.svg', stored_name: 'demo-doc-3', mime_type: 'image/svg+xml', size_bytes: 215000,
      status: 'flagged', reviewer_note: 'Schedule boundary page is cropped and SRO registration stamp is unreadable. Please upload a clearer full-page v2 scan.',
      reviewed_by: 3, reviewed_at: daysAgo(1), uploaded_by: 2, uploaded_at: daysAgo(3),
      data_url: makeDocSvgDataUrl({ title: 'Sale Deed — Schedule Page', ref: 'GB-KA-2026-0002 · v1', accent: '#d97706', stamp: 'FLAGGED', lines: ['Document: Registered Sale Deed (2014)', 'Issue: Bottom registration seal cropped', 'Action: Upload complete uncropped scan (v2)', 'Note: Approved ID file stays locked'] }),
    },
    {
      id: 4, request_id: 2, checklist_item_id: 13, doc_type: 'owner_id', version: 1, is_latest: 1,
      original_name: 'owner_pan_verified.svg', stored_name: 'demo-doc-4', mime_type: 'image/svg+xml', size_bytes: 112400,
      status: 'approved', reviewer_note: 'PAN card legible and locked.', reviewed_by: 3, reviewed_at: daysAgo(1), uploaded_by: 2, uploaded_at: daysAgo(3),
      data_url: makeDocSvgDataUrl({ title: 'Owner Identity Proof (PAN)', ref: 'GB-KA-2026-0002 · v1', accent: '#059669', stamp: 'APPROVED', lines: ['Holder: Ananya Deshpande', 'Document Type: PAN Card', 'Status: Approved & Locked', 'No re-upload required'] }),
    },
    {
      id: 5, request_id: 3, checklist_item_id: 4, doc_type: 'aadhaar_id', version: 1, is_latest: 1,
      original_name: 'darshan_aadhaar.svg', stored_name: 'demo-doc-5', mime_type: 'image/svg+xml', size_bytes: 134000,
      status: 'approved', reviewer_note: 'Verified.', reviewed_by: 3, reviewed_at: daysAgo(3), uploaded_by: 5, uploaded_at: daysAgo(5),
      data_url: makeDocSvgDataUrl({ title: 'Identity Proof — Aadhaar', ref: 'GB-KA-2026-0003 · v1', accent: '#059669', stamp: 'APPROVED', lines: ['Name: Darshan Gowda', 'District: Mysuru', 'Status: Passed verification'] }),
    },
    {
      id: 6, request_id: 4, checklist_item_id: 8, doc_type: 'hospital_record', version: 1, is_latest: 1,
      original_name: 'bbmp_hospital_birth_slip.svg', stored_name: 'demo-doc-6', mime_type: 'image/svg+xml', size_bytes: 176500,
      status: 'pending', reviewer_note: '', reviewed_by: null, reviewed_at: null, uploaded_by: 2, uploaded_at: daysAgo(1),
      data_url: makeDocSvgDataUrl({ title: 'Hospital Birth Notification', ref: 'GB-KA-2026-0004 · v1', accent: '#3b82f6', stamp: 'PENDING REVIEW', lines: ['Ward: BBMP Indiranagar', 'Issued By: Hospital Records Desk', 'Status: Waiting for agent claim'] }),
    },
  ];

  const escrow_transactions = [
    { id: 1, request_id: 1, payer_id: 2, payee_id: 3, amount_inr: 175, govt_fee_inr: 25, agent_fee_inr: 150, status: 'released', reference_code: 'ESC-KA26-0001', notes: 'Released upon citizen receipt confirmation.', created_at: daysAgo(14), updated_at: daysAgo(7) },
    { id: 2, request_id: 2, payer_id: 2, payee_id: 3, amount_inr: 420, govt_fee_inr: 120, agent_fee_inr: 300, status: 'held', reference_code: 'ESC-KA26-0002', notes: 'Held pending v2 Sale Deed upload & EC issuance.', created_at: daysAgo(3), updated_at: daysAgo(2) },
    { id: 3, request_id: 3, payer_id: 5, payee_id: 3, amount_inr: 185, govt_fee_inr: 25, agent_fee_inr: 160, status: 'held', reference_code: 'ESC-KA26-0003', notes: 'Held while Nadakacheri processes application.', created_at: daysAgo(5), updated_at: daysAgo(2) },
    { id: 4, request_id: 4, payer_id: 2, payee_id: null, amount_inr: 250, govt_fee_inr: 50, agent_fee_inr: 200, status: 'held', reference_code: 'ESC-KA26-0004', notes: 'Awaiting verified agent assignment.', created_at: daysAgo(1), updated_at: daysAgo(1) },
    { id: 5, request_id: 5, payer_id: 5, payee_id: 6, amount_inr: 170, govt_fee_inr: 30, agent_fee_inr: 140, status: 'held', reference_code: 'ESC-KA26-0005', notes: 'Certificate issued; awaiting citizen confirmation.', created_at: daysAgo(5), updated_at: daysAgo(1) },
    { id: 6, request_id: 6, payer_id: 5, payee_id: null, amount_inr: 450, govt_fee_inr: 100, agent_fee_inr: 350, status: 'initiated', reference_code: 'ESC-KA26-0006', notes: 'Simulated escrow initiated for marketplace request.', created_at: daysAgo(0.5), updated_at: daysAgo(0.5) },
  ];

  const ratings = [
    { id: 1, request_id: 1, citizen_id: 2, agent_id: 3, score: 5, comment: 'Clear document feedback and delivered two days ahead of SLA.', created_at: daysAgo(7) },
  ];

  const disputes = [
    {
      id: 1, request_id: 3, opened_by: 5,
      reason: 'Delayed acknowledgement update',
      description: 'Requested status check after 3 days in queue; acknowledgement was subsequently uploaded.',
      status: 'open', resolution_note: '', refund_amount_inr: 0, resolved_by: null, created_at: daysAgo(1), resolved_at: null,
    },
  ];

  const audit_logs = [
    { id: 1, actor_id: 1, actor_name: 'Kavitha Rao', actor_role: 'admin', action: 'SETUP_ADMIN_CREATED', entity_type: 'user', entity_id: '1', details_json: '{"mode":"static-demo"}', ip_address: '127.0.0.1', created_at: daysAgo(60) },
    { id: 2, actor_id: 1, actor_name: 'Kavitha Rao', actor_role: 'admin', action: 'AGENT_KYC_VERIFIED', entity_type: 'agent_profile', entity_id: '1', details_json: '{"license_id":"KA-FAC-BLR-2041"}', ip_address: '127.0.0.1', created_at: daysAgo(40) },
    { id: 3, actor_id: 2, actor_name: 'Ananya Deshpande', actor_role: 'citizen', action: 'REQUEST_SUBMITTED', entity_type: 'request', entity_id: 'GB-KA-2026-0001', details_json: '{"govt_fee_inr":25,"agent_fee_inr":150}', ip_address: '127.0.0.1', created_at: daysAgo(14) },
    { id: 4, actor_id: 3, actor_name: 'Raghavendra Kulkarni', actor_role: 'agent', action: 'CERTIFICATE_ISSUED', entity_type: 'request', entity_id: 'GB-KA-2026-0001', details_json: '{"certificate_number":"KA-INC-2026-88412"}', ip_address: '127.0.0.1', created_at: daysAgo(8) },
    { id: 5, actor_id: 2, actor_name: 'Ananya Deshpande', actor_role: 'citizen', action: 'REQUEST_COMPLETED_ESCROW_RELEASED', entity_type: 'request', entity_id: 'GB-KA-2026-0001', details_json: '{"released_agent_fee":150}', ip_address: '127.0.0.1', created_at: daysAgo(7) },
    { id: 6, actor_id: 3, actor_name: 'Raghavendra Kulkarni', actor_role: 'agent', action: 'DOCUMENT_FLAGGED', entity_type: 'request_document', entity_id: '3', details_json: '{"ref_id":"GB-KA-2026-0002","doc_type":"sale_deed","version":1}', ip_address: '127.0.0.1', created_at: daysAgo(1) },
    { id: 7, actor_id: 5, actor_name: 'Darshan Gowda', actor_role: 'citizen', action: 'DISPUTE_OPENED', entity_type: 'dispute', entity_id: '1', details_json: '{"ref_id":"GB-KA-2026-0003"}', ip_address: '127.0.0.1', created_at: daysAgo(1) },
  ];

  return {
    users,
    agent_profiles,
    service_categories,
    services,
    service_checklist_items,
    requests,
    request_documents,
    escrow_transactions,
    ratings,
    disputes,
    audit_logs,
  };
}
