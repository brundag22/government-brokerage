// Pure helper determining plain-language status, who acts next, and the single primary action.
export function getNextAction(request, role = 'citizen') {
  if (!request) {
    return {
      statusLabel: 'No request selected',
      whoActsNext: 'You',
      hint: 'Start a new application or pick a request.',
      ctaLabel: 'Browse Services',
      ctaAction: 'catalog',
      tone: 'neutral',
    };
  }

  const stage = request.stage;
  const openDisputes = Number(request.open_dispute_count || 0);
  const escrow = request.escrow_status || 'initiated';
  const flaggedCount = Number(request.flagged_doc_count || 0);

  if (openDisputes > 0) {
    return {
      statusLabel: 'Dispute under review',
      whoActsNext: role === 'admin' ? 'You (Admin)' : 'Admin',
      hint: 'An admin is reviewing this dispute. Completion is paused until resolved.',
      ctaLabel: role === 'admin' ? 'Resolve Dispute' : 'View Dispute',
      ctaAction: role === 'admin' ? 'resolve_dispute' : 'open',
      tone: 'danger',
    };
  }

  switch (stage) {
    case 'submitted':
      if (escrow === 'initiated') {
        return {
          statusLabel: 'Waiting for test payment',
          whoActsNext: role === 'citizen' ? 'You (Citizen)' : 'Citizen',
          hint: 'Complete the Razorpay test-mode payment (test money, not real escrow) so an agent can pick up this request.',
          ctaLabel: role === 'citizen' ? 'Pay Test Amount' : 'View Request',
          ctaAction: role === 'citizen' ? 'pay' : 'open',
          tone: 'warn',
        };
      }
      return {
        statusLabel: 'Submitted — waiting for an agent',
        whoActsNext: role === 'agent' ? 'You (Agent)' : 'Verified Agent',
        hint: role === 'agent'
          ? 'Claim this request to start checking documents.'
          : 'A verified agent will claim your request shortly.',
        ctaLabel: role === 'agent' ? 'Claim Request' : 'View Details',
        ctaAction: role === 'agent' ? 'claim' : 'open',
        tone: 'info',
      };

    case 'assigned':
      return {
        statusLabel: 'Agent assigned',
        whoActsNext: role === 'agent' ? 'You (Agent)' : 'Agent',
        hint: role === 'agent'
          ? 'Open the document workbench and start reviewing files.'
          : 'Your agent has claimed this request and will review your documents.',
        ctaLabel: role === 'agent' ? 'Start Review' : 'View Progress',
        ctaAction: role === 'agent' ? 'start_review' : 'open',
        tone: 'info',
      };

    case 'doc_review':
      return {
        statusLabel: 'Documents under review',
        whoActsNext: role === 'agent' ? 'You (Agent)' : 'Agent',
        hint: role === 'agent'
          ? 'Approve every required file, then record the government portal acknowledgement.'
          : 'Your agent is checking each uploaded file.',
        ctaLabel: role === 'agent' ? 'Open Workbench' : 'View Files',
        ctaAction: 'open',
        tone: 'info',
      };

    case 'action_required':
      return {
        statusLabel: flaggedCount > 0 ? `${flaggedCount} file(s) need replacement` : 'Action required',
        whoActsNext: role === 'citizen' ? 'You (Citizen)' : 'Citizen',
        hint: role === 'citizen'
          ? 'Only replace the flagged file. Already approved files stay safe.'
          : 'Waiting for the citizen to upload a clearer version.',
        ctaLabel: role === 'citizen' ? 'Upload Fixed File' : 'View Details',
        ctaAction: role === 'citizen' ? 'reupload' : 'open',
        tone: 'warn',
      };

    case 'govt_processing':
      return {
        statusLabel: 'With government office',
        whoActsNext: role === 'agent' ? 'You (Agent) / Govt Office' : 'Govt Office',
        hint: request.govt_ack_number
          ? `Tracking acknowledgement ${request.govt_ack_number}. Upload the certificate PDF once issued.`
          : 'Application submitted. Waiting for certificate issuance.',
        ctaLabel: role === 'agent' ? 'Issue Certificate' : 'Check Details',
        ctaAction: role === 'agent' ? 'issue' : 'open',
        tone: 'info',
      };

    case 'issued':
      return {
        statusLabel: 'Certificate ready',
        whoActsNext: role === 'citizen' ? 'You (Citizen)' : 'Citizen',
        hint: role === 'citizen'
          ? 'Download your certificate and confirm receipt to complete this request.'
          : 'Waiting for the citizen to confirm receipt.',
        ctaLabel: role === 'citizen' ? 'Confirm & Complete' : 'View Certificate',
        ctaAction: role === 'citizen' ? 'complete' : 'open',
        tone: 'ok',
      };

    case 'completed':
      return {
        statusLabel: 'Completed',
        whoActsNext: 'None — Done',
        hint: 'Request is closed and test-money payment is finalized.',
        ctaLabel: 'View Receipt',
        ctaAction: 'receipt',
        tone: 'ok',
      };

    default:
      return {
        statusLabel: stage,
        whoActsNext: 'Admin',
        hint: 'Open the request to review details.',
        ctaLabel: 'Open',
        ctaAction: 'open',
        tone: 'neutral',
      };
  }
}
