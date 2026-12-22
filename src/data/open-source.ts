import type { SiteContent } from './content';

// Selected project contributions; add locale copy before adding another entry.
export const openSourceContributions = [
  { name: 'WinRust', href: 'https://github.com/HuhDept/WinRust', description: 'Improved Windows shell usability and Chinese-language compatibility.' },
  { name: 'REA', href: 'https://github.com/morluto/rea', description: 'Co-authored cancellation handling for an installation check.' },
  { name: 'Resty', href: 'https://github.com/go-resty/resty', description: 'Preserved read errors and partial data for truncated HTTP and gzip responses.' },
  { name: 'REA Video', href: 'https://github.com/JuneYaooo/rea-video', description: 'Improved audio and video pipeline reliability and separated speech recognition from CLI language selection.' },
  { name: 'KVMem', href: 'https://github.com/kvmem/kvmem', description: 'Improved inference console navigation, language selection and RAM expert-budget handling.' },
  { name: 'Ruby on Rails', href: 'https://github.com/rails/rails', description: 'Restored Redis subscriptions after an Action Cable listener stopped.' },
  { name: 'OpenWhispr', href: 'https://github.com/OpenWhispr/openwhispr', description: 'Stopped KDE audio meters from triggering false meeting prompts.' },
  { name: 'Immer', href: 'https://github.com/immerjs/immer', description: 'Fixed edge cases in Set snapshots and Map value equality.' },
  { name: 'Floci', href: 'https://github.com/floci-io/floci', description: 'Corrected IPv6 endpoint formatting and isolated UI test fixtures.' },
  { name: 'Sinon', href: 'https://github.com/sinonjs/sinon', description: 'Fixed mock expectations for method names inherited from Object.prototype.' },
  { name: 'Voicebox', href: 'https://github.com/jamiepine/voicebox', description: 'Preserved custom server URLs across desktop app startup.' },
  { name: 'Valibot', href: 'https://github.com/open-circle/valibot', description: 'Fixed early exit for synchronous array item validation.' },
  { name: 'CodexView', href: 'https://github.com/codexview/codexview', description: 'Automated dependency-ordered npm releases after CI passed, using OIDC.' },
] as const satisfies readonly { name: string; href: string; description: keyof SiteContent['ui'] }[];
