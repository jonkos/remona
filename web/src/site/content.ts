export type Solution = {
  slug: string;
  label: string;
  headline: string;
  lead: string;
  points: string[];
  example: string;
};

export type Industry = {
  slug: string;
  label: string;
  headline: string;
  lead: string;
  points: string[];
  example: string;
};

export const SOLUTIONS: Solution[] = [
  {
    slug: 'learning-and-development',
    label: 'Learning and development',
    headline: 'Training that shows up in the work.',
    lead: 'Remona walks each learner through the real product, by voice, on the screen, and answers as they go.',
    points: [
      'New hires practise the workflow, not the slides',
      'Every learner gets the same walkthrough',
      'Questions become findings your team can fix',
    ],
    example: 'Onboard a new seller: show how to create a listing, answer questions and finish the first workflow.',
  },
  {
    slug: 'sales-enablement',
    label: 'Sales enablement',
    headline: 'New reps ramp on the real product.',
    lead: 'Remona gives every rep the same live walkthrough, with the answers and guardrails you approved.',
    points: [
      'Reps see the exact flow buyers see',
      'Objection answers stay in approved knowledge',
      'Every call is recorded and summarised',
    ],
    example: 'Ramp a new rep: run the first demo on Acme Invoicing and receive the transcript, questions and lead.',
  },
  {
    slug: 'software-adoption',
    label: 'Software rollouts',
    headline: 'Adoption from go-live onward.',
    lead: 'Every user gets a live guide inside the product, not a help article they will never open.',
    points: [
      'Every user gets a live guide inside the product',
      'The long tail gets the same onboarding as key accounts',
      'Stuck accounts show up in the dashboard',
    ],
    example: 'Roll out a new workspace: guide each team through setup, the first project and the next action.',
  },
  {
    slug: 'customer-success',
    label: 'Customer success',
    headline: 'Accounts use more of the product.',
    lead: 'Remona covers the accounts that never get a call and tells your CSMs who is stuck and why.',
    points: [
      'Covers accounts that never get a call',
      'Answers how-to questions from your docs',
      'Shows who is stuck and why',
    ],
    example: 'A new account asks how to invite the team; Remona shows it and reports the unanswered question.',
  },
  {
    slug: 'customer-revenue',
    label: 'Trial conversion',
    headline: 'More trials become paying customers.',
    lead: 'Remona gets each trial to first value in the first session and hands ready buyers to your team.',
    points: [
      'First value in the first session',
      'Upgrade questions answered only from approved copy',
      'Ready buyers get your call link',
    ],
    example: 'A trial user asks what Pro adds; Remona shows the feature and offers the booking link you approved.',
  },
  {
    slug: 'product-adoption',
    label: 'Product marketing',
    headline: 'Every launch shown in the product.',
    lead: 'Turn a launch into a live demo on your site, with the message and the flow in the same place.',
    points: [
      'Show the new feature where it lives',
      'Keep messaging current from your docs',
      'Turn launches into a live demo on your site',
    ],
    example: 'Launch a new report: demonstrate it on the real screen, answer questions and capture the lead.',
  },
];

export const INDUSTRIES: Industry[] = [
  {
    slug: 'marketplaces',
    label: 'Marketplaces',
    headline: 'From sign-up to first listing.',
    lead: 'Remona shows new sellers how to create a listing, get found and make the first sale.',
    points: ['Walk a new seller through their first listing', 'Answer payout and fee questions from approved docs', 'Show the exact steps for the first sale'],
    example: 'A seller signs up at 10pm; Remona opens the listing form and fills in a sample product with them.',
  },
  {
    slug: 'vertical-saas',
    label: 'Vertical SaaS',
    headline: 'From setup to first booked appointment.',
    lead: 'Remona sets up the workspace with the buyer’s type of business and walks them to the first real result.',
    points: ['Set up a workspace with realistic example data', 'Show the core workflow end to end', 'Answer industry-specific questions'],
    example: 'A clinic signs up; Remona adds a first service, a calendar and a test appointment.',
  },
  {
    slug: 'ecommerce',
    label: 'E-commerce and retail',
    headline: 'From sign-up to the first order.',
    lead: 'Remona connects the store, adds a product and shows the first order where it happens.',
    points: ['Connect a store and add a first product', 'Show order and payout flows', 'Answer shipping and returns questions'],
    example: 'A new merchant asks about payouts; Remona opens the payout page and explains the schedule from docs.',
  },
  {
    slug: 'hospitality',
    label: 'Hospitality',
    headline: 'Until the first room rate is bookable.',
    lead: 'Remona helps a property get its rooms, rates and first direct booking live.',
    points: ['Create a property profile and room types', 'Show rates and availability', 'Walk through the first direct booking'],
    example: 'A small hotel adds a room type; Remona shows pricing, availability and the booking preview.',
  },
  {
    slug: 'proptech',
    label: 'PropTech',
    headline: 'From sign-up to first rental listing.',
    lead: 'Remona sets up a property, a unit and the first listing with the right data in place.',
    points: ['Set up a property and unit', 'Show tenant and lease flows', 'Answer pricing and screening questions'],
    example: 'A landlord adds a flat; Remona shows how to screen a tenant and publish the listing.',
  },
  {
    slug: 'logistics',
    label: 'Logistics and field services',
    headline: 'From setup to first dispatched job.',
    lead: 'Remona configures the team, creates a job and dispatches it in front of the buyer.',
    points: ['Add a team and service area', 'Create and dispatch a job', 'Show proof-of-delivery steps'],
    example: 'A field service team adds a technician; Remona creates a job and shows the dispatch board.',
  },
  {
    slug: 'accounting',
    label: 'Accounting and tax',
    headline: 'To the first bank reconciliation.',
    lead: 'Remona walks a new firm from the chart of accounts to the first matched payment.',
    points: ['Import a chart of accounts', 'Create an invoice and match a payment', 'Explain monthly close steps'],
    example: 'A bookkeeper asks how reconciliation works; Remona opens the bank feed and matches a transaction.',
  },
  {
    slug: 'hr-payroll',
    label: 'HR and payroll',
    headline: 'To the first approved pay run.',
    lead: 'Remona adds employees, walks through a pay period and shows the approval step.',
    points: ['Add employees and contracts', 'Walk through a pay period', 'Answer leave and benefits questions'],
    example: 'An HR lead adds a first employee; Remona shows the contract, pay details and approval flow.',
  },
  {
    slug: 'fintech',
    label: 'FinTech and compliance',
    headline: 'Until the first file is submitted.',
    lead: 'Remona shows an applicant what to upload, how checks work and what happens next.',
    points: ['Show onboarding and document upload', 'Walk through compliance checks', 'Explain status and next steps'],
    example: 'A new customer starts KYC; Remona shows the upload step and explains the review timeline.',
  },
  {
    slug: 'cloud-it',
    label: 'Cloud and IT',
    headline: 'From workspace to first deployment.',
    lead: 'Remona creates a workspace, connects a repository and ships a first deployment.',
    points: ['Create a workspace and invite the team', 'Connect a repo and deploy', 'Show monitoring and rollback'],
    example: 'A developer signs up; Remona connects a sample repo and walks through the first deploy.',
  },
];

export const SOLUTION_MAP: Record<string, Solution> = Object.fromEntries(SOLUTIONS.map((s) => [s.slug, s]));
export const INDUSTRY_MAP: Record<string, Industry> = Object.fromEntries(INDUSTRIES.map((i) => [i.slug, i]));
