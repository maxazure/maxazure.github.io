import type { SiteContent } from './content';

// Selected project contributions; add locale copy before adding another entry.
export const openSourceContributions = [
  { name: 'Ruby on Rails', href: 'https://github.com/rails/rails', description: 'Restored Redis subscriptions after an Action Cable listener stopped.' },
  { name: 'CodexView', href: 'https://github.com/codexview/codexview', description: 'Automated dependency-ordered npm releases after CI passed, using OIDC.' },
  { name: 'Sinon', href: 'https://github.com/sinonjs/sinon', description: 'Fixed mock expectations for method names inherited from Object.prototype.' },
  { name: 'Resty', href: 'https://github.com/go-resty/resty', description: 'Preserved read errors and partial data for truncated HTTP and gzip responses.' },
  { name: 'OpenWhispr', href: 'https://github.com/OpenWhispr/openwhispr', description: 'Stopped KDE audio meters from triggering false meeting prompts.' },
  { name: 'Valibot', href: 'https://github.com/open-circle/valibot', description: 'Fixed early exit for synchronous array item validation.' },
  { name: 'REA', href: 'https://github.com/morluto/rea', description: 'Co-authored cancellation handling for an installation check.' },
] as const satisfies readonly { name: string; href: string; description: keyof SiteContent['ui'] }[];
