import type { SiteContent } from './content';

// Merged upstream PRs; add locale copy before adding another entry.
export const openSourceContributions = [
  { name: 'Ruby on Rails', href: 'https://github.com/rails/rails/pull/59043', description: 'Restored Redis subscriptions after an Action Cable listener stopped.' },
  { name: 'CodexView', href: 'https://github.com/codexview/codexview/pull/5', description: 'Automated dependency-ordered npm releases after CI passed, using OIDC.' },
  { name: 'Sinon', href: 'https://github.com/sinonjs/sinon/pull/2785', description: 'Fixed mock expectations for method names inherited from Object.prototype.' },
  { name: 'Resty', href: 'https://github.com/go-resty/resty/pull/1246', description: 'Preserved read errors and partial data for truncated HTTP and gzip responses.' },
  { name: 'OpenWhispr', href: 'https://github.com/OpenWhispr/openwhispr/pull/3126', description: 'Stopped KDE audio meters from triggering false meeting prompts.' },
  { name: 'Valibot', href: 'https://github.com/open-circle/valibot/pull/1702', description: 'Fixed early exit for synchronous array item validation.' },
  { name: 'REA', href: 'https://github.com/morluto/rea/pull/5241', description: 'Co-authored cancellation handling for an installation check.' },
] as const satisfies readonly { name: string; href: string; description: keyof SiteContent['ui'] }[];
