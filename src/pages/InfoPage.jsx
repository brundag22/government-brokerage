import React, { useState } from 'react';
import { ArrowUpRight, FileText, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api.js';

const officialRoutes = [
  { name: 'Seva Sindhu — Karnataka citizen services', url: 'https://sevasindhu.karnataka.gov.in/Sevasindhu/DepartmentServices', detail: 'Official State citizen-service directory and portal.' },
  { name: 'Nadakacheri — Atalji Janasnehi Kendra', url: 'https://nadakacheri.karnataka.gov.in/ajsk', detail: 'Official Karnataka Revenue Department certificate-service portal.' },
  { name: 'Karnataka Land Records', url: 'https://landrecords.karnataka.gov.in/', detail: 'Official Revenue Department land-records service directory.' },
];

const pageContent = {
  about: {
    title: 'About GovBridge', intro: 'An independent civic-service facilitation pilot designed to make request progress, document handling and fee estimates easier to understand.',
    sections: [['What this service is', 'GovBridge is independent software that can help people organize service requests and connect with facilitator agents. It is not operated, approved, or endorsed by a government department.'], ['What this service is not', 'GovBridge does not issue certificates, decide eligibility, guarantee government processing times, or replace official government portals. Examples and unverified catalog items are explicitly marked.']],
  },
  how: {
    title: 'How It Works', intro: 'Use the official government service route whenever it fits your needs. GovBridge is an optional, independent assistance workflow.',
    sections: [['1. Compare routes', 'Check the relevant government portal for current eligibility, forms, fees and submission instructions. Our catalog links directly to verified official directories where available.'], ['2. Choose assistance', 'If you choose this pilot, review the sample fee cap and the simulated-payment notice before sharing information. Submit only the information needed for the request.'], ['3. Track progress', 'A GovBridge reference ID shows workflow status in this pilot. It is not a government acknowledgement number and does not prove an application was filed with a department.'], ['4. Verify with the department', 'Use the department-issued acknowledgement and official portal to confirm government receipt, decisions and certificate authenticity.']],
  },
  fees: {
    title: 'Fees and Payments', intro: 'This pilot does not publish or collect official government fees as authoritative tariff information.',
    sections: [['Government charges', 'Government fees and eligibility requirements change. Confirm the current amount on the relevant official government portal before applying. GovBridge catalog amounts marked Sample or Unverified are placeholders and must not be relied on.'], ['Facilitation fee caps', 'Where shown, the cap is a pilot-platform setting, not a government-approved charge or official fee. Review the amount and service terms before proceeding.'], ['Payments and escrow', 'All payment/escrow actions in this release are simulated or test-mode only. No real government fee payment or real escrow protection is provided through this demo/pilot.']],
  },
  faq: {
    title: 'Frequently Asked Questions', intro: 'Important distinctions about this independent pilot.',
    sections: [['Is GovBridge a government website?', 'No. GovBridge is an independent pilot and is not affiliated with or endorsed by any government agency.'], ['Does a GovBridge reference mean my application was filed?', 'No. It tracks activity inside GovBridge only. Use the official portal and department acknowledgement to verify an actual government filing.'], ['Are payments real?', 'No. Payments and escrow are test/simulated only. Do not submit a real payment based on this pilot.'], ['Are service fees and timelines official?', 'No. Catalog details labelled Sample / Unverified are illustrative placeholders. Check the official service route for current requirements.'], ['How do I request deletion of my account data?', 'Sign in and use the data-deletion request control on the Privacy page. Requests are recorded for operator review; some records may need to be retained for active cases, security, audit, or legal obligations.']],
  },
  contact: {
    title: 'Contact', intro: 'Contact information has not been provided by the project owner. No support address or telephone number is published here.',
    sections: [['Support contact', '[Placeholder — add a monitored support email before public launch.]'], ['Office address or phone', '[Placeholder — add only verified contact details before public launch.]'], ['For an official application', 'Use the relevant government department or portal directly. GovBridge cannot provide an official government decision or status.']],
  },
  grievance: {
    title: 'Grievance Process', intro: 'This pilot does not represent a government grievance channel.',
    sections: [['GovBridge service complaint', 'For a complaint about this independent platform, contact the operator using the verified support contact published by the project owner. [Placeholder — support contact not yet provided.]'], ['Government service grievance', 'Submit complaints about an official service through the relevant government department’s own grievance channel. Do not send government credentials or identity documents to an unverified address.'], ['Urgent account/privacy issue', 'Use the account data-deletion request control on the Privacy page after signing in. Do not include passwords, OTPs or full identity numbers in a complaint.']],
  },
  privacy: {
    title: 'Privacy Policy', draft: true, intro: 'This draft describes intended pilot data handling and must be reviewed by qualified counsel and the operator before public launch.',
    sections: [['Data collected', 'Depending on the feature used, the pilot may collect account name, email, phone, district, applicant details, request metadata, messages and uploaded documents. Data should be limited to what the chosen workflow needs. Before creating an account, submitting a request or uploading documents, review the notice and provide consent. New account and request records store the consent timestamp and notice version.'], ['Use and sharing', 'Information is used to operate the account and requested workflow. A user’s documents may be made available to the citizen, assigned facilitator agent and authorized administrators for that request. GovBridge is independent and does not submit information to a government portal automatically.'], ['Retention rule', 'Proposed pilot rule: retain account data while the account is active; review deletion requests within 30 days; delete or de-identify personal data and uploaded files when no longer needed, except when a request remains active or records are needed for security, audit, dispute resolution, backups or a legal obligation. The operator must document actual deletion and backup-expiry behavior before launch. No automatic purge job is implemented in this release.'], ['Security and identifiers', 'Documents are private and role-gated. Public reference lookup exposes workflow metadata only. Certificate and acknowledgement identifiers are masked in public results; never enter a full government ID number unless the specific service requires it.'], ['Your choices', 'You can request access, correction or deletion through the control below. A request is not an instant erasure and may be limited by active cases, security needs, records obligations or backups. Contact details remain a marked placeholder until supplied.']],
  },
  terms: {
    title: 'Terms of Use', draft: true, intro: 'Draft: needs legal review before launch. These provisional terms do not create a government relationship.',
    sections: [['Independent service', 'GovBridge is an independent facilitation pilot, not a government website, agent of a department, or official source of service requirements.'], ['No guarantee', 'The pilot does not guarantee eligibility, approval, issuance, processing time, agent availability, or government receipt of an application. Verify all information with the responsible department.'], ['Fees and payments', 'Any payment or escrow control is simulated or test-mode only. Catalog data may be sample/unverified. Do not use it as an official fee schedule.'], ['User responsibilities', 'Provide accurate information, protect credentials and OTPs, and upload only material you are authorized to share. Do not upload passwords or unnecessary sensitive identity data.']],
  },
  refund: {
    title: 'Refund Policy', draft: true, intro: 'Draft: needs legal review before launch. No real payment or escrow is processed in this pilot.',
    sections: [['Test transactions', 'All payments and escrow shown here are simulated/test transactions. They do not move real funds and do not create a claim for a real-world refund.'], ['Future live service', 'If real payments are enabled in a future release, this policy must be replaced with reviewed terms covering payment processor, charges, eligibility, timelines and dispute handling before accepting funds.'], ['Official government charges', 'Government fees are separate from this pilot and must be confirmed and paid through the official government route.']],
  },
};

export function InfoPage({ page = 'about', user, onNavigate, onToast }) {
  const [sending, setSending] = useState(false);
  const [requested, setRequested] = useState(false);
  const content = pageContent[page] || pageContent.about;

  const requestDeletion = async () => {
    if (!user) { onNavigate('login'); return; }
    setSending(true);
    try {
      await apiRequest('/api/auth/data-deletion-request', { method: 'POST', body: { reason: 'User requested account data deletion.' } });
      setRequested(true);
      onToast('Your data-deletion request was recorded for operator review.', 'ok');
    } catch (err) { onToast(err.message, 'error'); }
    finally { setSending(false); }
  };

  return (
    <div className="container info-page stack">
      <header className="info-hero glass-elevated">
        <span className="badge badge-teal">Independent civic-service pilot</span>
        <h1>{content.title}</h1>
        <p>{content.intro}</p>
        {content.draft && <span className="badge badge-warn">Draft: needs legal review</span>}
      </header>

      <div className="info-sections">
        {content.sections.map(([title, body]) => (
          <section className="info-section glass-card" key={title}>
            <h2>{title}</h2><p>{body}</p>
          </section>
        ))}
      </div>

      {(page === 'about' || page === 'how' || page === 'faq' || page === 'fees') && (
        <section className="info-section glass-card">
          <h2>Verified official service routes</h2>
          <p className="text-sm">These public portals were checked during preparation. Their availability and requirements can change; verify directly with the department.</p>
          <div className="official-routes">
            {officialRoutes.map((route) => <a className="official-route" key={route.url} href={route.url} target="_blank" rel="noreferrer">
              <span><strong>{route.name}</strong><small>{route.detail}</small></span><ArrowUpRight size={17} aria-hidden="true" />
            </a>)}
          </div>
        </section>
      )}

      {page === 'privacy' && <section className="info-section glass-card deletion-box">
        <div className="row"><ShieldCheck size={18} /><h2>Account and data deletion request</h2></div>
        {requested ? <p role="status">A deletion request is on record. It is pending operator review; this action does not immediately remove records.</p> : <>
          <p>{user ? 'Submit a request for the operator to review your account and personal-data deletion.' : 'Sign in to submit a data-deletion request.'}</p>
          <button type="button" className="btn btn-primary" onClick={requestDeletion} disabled={sending}>{sending ? 'Submitting…' : user ? 'Request account/data deletion' : 'Sign in to request deletion'}</button>
        </>}
      </section>}

      <aside className="info-notice" role="note"><FileText size={16} /> GovBridge is not an official government service. Use the direct official route for authoritative requirements and submissions.</aside>
    </div>
  );
}

export function NotFoundPage({ onNavigate }) {
  return <div className="container not-found"><span className="badge badge-neutral">404</span><h1>Page not found</h1><p>The page may have moved or the address may be incorrect.</p><button type="button" className="btn btn-primary" onClick={() => onNavigate('landing')}>Return to home</button></div>;
}
